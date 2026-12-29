import { afterEach, describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import road from '../src/content/road-encounters.json'
import merchants from '../src/content/road-merchants.json'
import { marketReferencePrice } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { purchaseItemIntel } from '../src/systems/item-intelligence'
import { startNpcRoute } from '../src/systems/life'
import { executePrivateTrade, privateTradeError, privateTradeStock, tradeQuote } from '../src/systems/private-trade'
import { theftItems } from '../src/systems/stealth'

type Trade = Extract<Command, { type: 'PRIVATE_TRADE' }>
const npcId = 'home_aran'
const companionId = 'home_tovin'
const originalMerchants = structuredClone(merchants)
const originalChance = road.meetingChance
afterEach(() => {
  Object.assign(merchants, structuredClone(originalMerchants))
  road.meetingChance = originalChance
})

function setup() {
  const state = newGame({ name: '行商', origin: 'warrior', seed: 42, dynamicWorld: false })
  state.gold = 500
  state.inventory = { grain: 4, sword: 1 }
  state.npcs[npcId].gold = 120
  state.npcs[npcId].inventory = { potion: 3, staff: 1 }
  return state
}

function trade(state: GameState, overrides: Partial<Trade> = {}): Trade {
  const cmd: Trade = { type: 'PRIVATE_TRADE', side: 'buy', partnerId: npcId, actorId: state.player.id,
    itemId: 'potion', quantity: 1, unitPrice: 0, ...overrides }
  const { partnerId, actorId, itemId, quantity, side, equip } = cmd
  cmd.unitPrice = overrides.unitPrice ?? tradeQuote(state, partnerId, actorId, itemId, side, quantity, equip).unitPrice
  return cmd
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

// Exercise the mutating command handler too. A discarded dispatch clone alone
// would not catch an accidental partial transfer.
function rejected(state: GameState, overrides: Partial<Trade>) {
  const before = structuredClone(state)
  const command = trade(state, overrides)
  expect(executePrivateTrade(state, command)).toBeTruthy()
  expect(state).toEqual(before)
  expect(dispatch(state, command).ok).toBe(false)
}

describe('面对面的私人交易', () => {
  it('报价不消耗随机数，批量买卖守恒，既无倒卖套利也不动公共库存、税金和声望', () => {
    const state = setup()
    const before = structuredClone(state)
    const buy = trade(state, { quantity: 3 })
    expect(privateTradeStock(state, npcId, state.player.id, 'buy')).toContainEqual(['potion', 3])
    expect(state).toEqual(before)
    const bought = play(state, buy)
    expect(bought.gold).toBe(500 - 3 * buy.unitPrice)
    expect(bought.npcs[npcId].gold).toBe(120 + 3 * buy.unitPrice)
    expect(bought.inventory.potion).toBe(3)
    expect(bought.npcs[npcId].inventory).toEqual({ staff: 1 })
    expect(theftItems(bought, npcId)).toEqual([['staff', 1]])
    rejected(bought, buy)
    const sell = trade(bought, { side: 'sell', quantity: 3 })
    expect(sell.unitPrice).toBeLessThan(buy.unitPrice)
    const sold = play(bought, sell)
    expect(sold.inventory).toEqual(before.inventory)
    expect(sold.npcs[npcId].inventory).toEqual(before.npcs[npcId].inventory)
    expect(sold.gold + sold.npcs[npcId].gold).toBe(620)
    expect(sold.gold).toBeLessThan(500)
    for (const key of ['marketState', 'politics', 'regionalReputation', 'worldHour', 'rngState'] as const) {
      expect(sold[key]).toEqual(before[key])
    }
    expect(sold.knownNpcIds).toContain(npcId)
  })

  it('交易后情报快照不追踪现状，主动再查才更新，入队和离队不刷新财产', () => {
    const state = setup()
    expect(purchaseItemIntel(state, 'potion')).toBeUndefined()
    const bought = play(state, trade(state, { quantity: 2 }))
    expect(bought.itemIntel).toEqual(state.itemIntel)
    expect(purchaseItemIntel(bought, 'potion')).toBeUndefined()
    expect(bought.itemIntel?.[0].holders.find(holder => holder.npcId === npcId)?.carried).toBe(1)
    const hired = play(bought, { type: 'RECRUIT', npcId })
    rejected(hired, {})
    const dismissed = play(hired, { type: 'DISMISS', npcId })
    const saved = new Map<string, string>()
    const storage = { setItem: (key: string, value: string) => { saved.set(key, value) },
      getItem: (key: string) => saved.get(key) ?? null }
    expect(saveGame('1', dismissed, false, storage).ok).toBe(true)
    const result = loadGame('1', storage)
    if (!result.ok) throw Error(result.error)
    const npc = result.value.state.npcs[npcId]
    expect(npc.gold).toBe(bought.npcs[npcId].gold)
    expect(npc.inventory).toEqual({ potion: 1, staff: 1 })
    expect(npc.equipment).toEqual(state.npcs[npcId].equipment)
  })

  it('卖出的实物能被偷回，复查才更新持有人，已取走的最后一件不能再次转手', () => {
    const state = setup()
    const sale = trade(state, { side: 'sell', itemId: 'grain' })
    const sold = play(state, sale)
    expect(sold.npcs[npcId].inventory?.grain).toBe(1)
    expect(purchaseItemIntel(sold, 'grain')).toBeUndefined()
    sold.rngState = 1
    const theft = { type: 'NPC_ACTION', action: 'theft', npcId, itemId: 'grain' } as const
    const stolen = play(sold, theft)
    expect(stolen.inventory.grain).toBe(state.inventory.grain)
    expect(stolen.npcs[npcId].inventory).toEqual(state.npcs[npcId].inventory)
    expect(stolen.npcs[npcId].gold).toBe(state.npcs[npcId].gold - sale.unitPrice)
    expect(dispatch(stolen, theft).ok).toBe(false)
    rejected(stolen, { itemId: 'grain' })
    expect(stolen.itemIntel?.[0].holders.find(row => row.npcId === npcId)?.carried).toBe(1)
    expect(purchaseItemIntel(stolen, 'grain')).toBeUndefined()
    expect(stolen.itemIntel?.[0].holders.some(row => row.npcId === npcId)).toBe(false)
  })

  it('使用所选队员的钱袋、装备和背包，满包时按换装后的空间结算', () => {
    const state = play(setup(), { type: 'RECRUIT', npcId: companionId })
    state.gold = 0
    const actor = state.npcs[companionId]
    actor.gold = 100
    actor.inventory = { grain: BALANCE.economy.capacity }
    actor.equipment = { mainHand: 'sword' }
    const options = { actorId: companionId, itemId: 'staff', equip: true }
    rejected(state, options)
    delete actor.equipment.mainHand
    rejected(state, { ...options, equip: false })
    const buy = trade(state, options)
    const bought = play(state, buy)
    expect(bought.npcs[companionId]).toMatchObject({
      equipment: { mainHand: 'staff' }, inventory: actor.inventory, gold: 100 - buy.unitPrice,
    })
    expect(bought.npcs[npcId].inventory).toEqual({ potion: 3 })
    const sell = trade(bought, { actorId: companionId, side: 'sell', itemId: 'grain', quantity: 2 })
    const sold = play(bought, sell)
    expect(sold.npcs[companionId].gold).toBe(100 - buy.unitPrice + sell.unitPrice * 2)
    expect(sold.npcs[npcId].inventory?.grain).toBe(2)
    expect(sold.gold).toBe(0)
    expect(sold.inventory).toEqual(state.inventory)
  })

  it('换装归还旧装备，禁止出售穿戴中的装备、任务物品、绑定物品和无效引用', () => {
    const state = setup()
    state.inventory = {}
    state.npcs[npcId].equipment = { mainHand: 'sword' }
    state.npcs[npcId].inventory = { staff: 1, parcel: 1, clock_charm: 1, contraband: 1, invalid: 9, grain: 0 }
    expect(privateTradeStock(state, npcId, state.player.id, 'buy')).toEqual([['staff', 1]])
    for (const itemId of ['sword', 'parcel', 'clock_charm', 'contraband', 'invalid', 'grain', '__proto__']) {
      rejected(state, { itemId })
    }
    rejected(state, { itemId: 'sword', side: 'sell' })
    const bought = play(state, trade(state, { itemId: 'staff', equip: true }))
    expect(bought.inventory).toEqual({ [state.player.equipment.mainHand!]: 1 })
    expect(bought.player.equipment.mainHand).toBe('staff')
  })

  it('角色偏好改变收购范围、数量和报价，谨慎者为自己留药', () => {
    const state = setup()
    const npc = state.npcs[npcId]
    npc.personality = ['谨慎']
    npc.role = '村民'
    npc.affinity = 0
    expect(privateTradeStock(state, npcId, state.player.id, 'buy')).toContainEqual(['potion', 2])
    rejected(state, { quantity: 3 })
    rejected(state, { itemId: 'sword', side: 'sell' })
    const neutral = trade(state, { itemId: 'staff' })
    npc.affinity = 100
    expect(trade(state, { itemId: 'staff' }).unitPrice).toBeLessThan(neutral.unitPrice)
    rejected(state, neutral)
    npc.affinity = 0
    npc.personality = ['逐利']
    expect(trade(state, { itemId: 'staff' }).unitPrice).toBeGreaterThan(neutral.unitPrice)
    npc.personality = ['正直']
    npc.role = '集市商人'
    expect(privateTradeStock(state, npcId, state.player.id, 'sell')).toContainEqual(['sword', 1])
    npc.inventory!.grain = 15
    expect(privateTradeStock(state, npcId, state.player.id, 'sell')).toContainEqual(['grain', 1])
    npc.inventory!.grain++
    rejected(state, { itemId: 'grain', side: 'sell' })
  })

  it('按当下供需报价，私人交易不使用店铺折扣，也不改变官营库存', () => {
    const state = newGame({ name: '旅商', origin: 'warrior', seed: 42, dynamicWorld: true })
    state.gold = 500
    state.npcs[npcId].inventory = { grain: 4 }
    state.marketState.home.grain = 0
    const scarce = trade(state, { itemId: 'grain' })
    state.regionalReputation.river = 100
    expect(trade(state, { itemId: 'grain' })).toEqual(scarce)
    state.marketState.home.grain = 32
    const surplus = trade(state, { itemId: 'grain' })
    expect(surplus.unitPrice).toBeLessThan(scarce.unitPrice)
    rejected(state, scarce)
    const bought = play(state, surplus)
    expect(bought.marketState).toEqual(state.marketState)
    expect(bought.politics).toEqual(state.politics)
  })

  it('通缉本身不阻止交易，交战或卫兵拦截期间不允许交易', () => {
    const state = setup()
    state.bounties = { [npcId]: { id: 'wanted', targetNpcId: npcId, townId: 'home',
      jurisdictionId: 'river', rewardGold: 150, issuedHour: 0, status: 'active' } }
    const bought = play(state, trade(state))
    expect(bought.bounties).toEqual(state.bounties)
    const battle = play(state, { type: 'NPC_ACTION', action: 'assault', npcId })
    expect(battle.combat).toBeDefined()
    rejected(battle, {})
    state.guard = { region: 'river', to: 'home', hours: 0, count: 2 }
    rejected(state, {})
  })

  it('拒绝远程、死亡、敌对、羁押、任务随行或不在场的交易双方', () => {
    const state = setup()
    const npc = state.npcs[npcId]
    for (const id of ['oak_loran', '__proto__', 'invalid', state.player.id]) rejected(state, { partnerId: id })
    rejected(state, { actorId: companionId })
    npc.affinity = -100
    rejected(state, {})
    npc.affinity = 0
    state.eventFlags['custody:' + npcId] = true
    rejected(state, {})
    delete state.eventFlags['custody:' + npcId]
    const q = Object.values(state.quests)[0]
    for (const templateId of ['escort', 'rescue'] as const) {
      state.quests = { [q.id]: { ...q, templateId, status: 'accepted', targetNpcId: npcId, escorting: true } }
      rejected(state, {})
    }
    state.quests = {}
    npc.alive = false
    rejected(state, {})
  })

  it('任何一方金币、容量、堆叠上限或输入不合法时，拒绝整个交易', () => {
    const state = setup()
    for (const quantity of [0, -1, 0.5, NaN, Infinity, 4, Number.MAX_SAFE_INTEGER + 1]) rejected(state, { quantity })
    for (const unitPrice of [-1, NaN, 1, Number.MAX_SAFE_INTEGER]) rejected(state, { unitPrice })
    rejected(state, { side: 'bad' as Trade['side'] })
    rejected(state, { equip: true })
    rejected(state, { side: 'sell', itemId: 'grain', equip: true })
    const npc = state.npcs[npcId]
    state.gold = 0
    rejected(state, {})
    state.gold = 500
    npc.gold = Number.MAX_SAFE_INTEGER
    rejected(state, {})
    npc.gold = 0
    const sale = { side: 'sell' as const, itemId: 'grain' }
    rejected(state, sale)
    npc.gold = 100
    npc.inventory = { salt: BALANCE.economy.capacity }
    rejected(state, sale)
    npc.inventory = { road_sabre: 1 }
    state.inventory = { road_sabre: ITEMS.road_sabre.stackLimit! }
    rejected(state, { itemId: 'road_sabre' })
  })
})

describe('旅途交易', () => {
  it('仅在实际偶遇时交易，继续赶路时双方持有交易后的物品且不额外计时', () => {
    road.meetingChance = 1
    merchants.chance = -10
    const s = setup()
    s.quests = {}
    expect(startNpcRoute(s, s.npcs[npcId], 'oak', 'travel', 'trade')).toBe(true)
    s.location.nodeId = s.recentTown = 'oak'
    s.discovered.push('oak')
    s.rngState = 15000
    rejected(s, {})
    const met = play(s, { type: 'TRAVEL_TO', nodeId: 'home' })
    expect(met.travel?.meeting?.npcId).toBe(npcId)
    rejected(met, { partnerId: 'home_yin' })
    const bought = play(met, trade(met))
    expect(bought.travel).toEqual(met.travel)
    expect(bought.worldHour).toBe(met.worldHour)
    expect(bought.npcs[npcId].activity).toEqual(met.npcs[npcId].activity)
    const end = play(bought, { type: 'CONTINUE_TRAVEL' })
    expect(end.npcs[npcId].inventory?.potion).toBe(2)
    expect(end.worldHour).toBe(48)
    rejected(end, {})
  })

  it('求购商人仅按限额和预算购买指定货物，货物不会回售，商人离场后禁止交易', () => {
    merchants.chance = 10
    for (const kind of Object.values(merchants.kinds)) kind.weight = 0
    merchants.kinds.purchasing.weight = 10
    const met = play(setup(), { type: 'TRAVEL_TO', nodeId: 'oak' })
    const merchant = met.travel!.merchant!
    expect(merchant.kind).toBe('purchasing')
    const { itemId } = merchant.request!
    merchant.request!.remaining = 2
    met.inventory = { [itemId]: 3, sword: 1 }
    const sale = { side: 'sell' as const, partnerId: merchant.id, itemId }
    rejected(met, { ...sale, itemId: 'sword' })
    rejected(met, { ...sale, quantity: 3 })
    const cmd = trade(met, { ...sale, quantity: 2 })
    expect(cmd.unitPrice).toBeGreaterThan(marketReferencePrice(met, itemId, merchant.referenceNodeId))
    merchant.gold = cmd.unitPrice
    rejected(met, cmd)
    merchant.gold *= 2
    const sold = play(met, cmd)
    expect(sold.travel!.merchant).toMatchObject({ request: { remaining: 0 }, gold: 0, inventory: { [itemId]: 2 } })
    expect(sold.inventory[itemId]).toBe(1)
    expect(sold.gold).toBe(met.gold + cmd.unitPrice * 2)
    expect(sold.knownNpcIds).toEqual(met.knownNpcIds)
    expect(sold.npcs).toEqual(met.npcs)
    rejected(sold, sale)
    rejected(sold, { partnerId: merchant.id, itemId })
    const end = play(sold, { type: 'CONTINUE_TRAVEL' })
    expect(end.travel?.merchant).toBeUndefined()
    expect(privateTradeError(end, merchant.id)).toBeTruthy()
  })
})
