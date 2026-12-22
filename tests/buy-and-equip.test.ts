import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import { itemPrice, marketTransactionTax } from '../src/core/economy'
import { equipmentPreview } from '../src/core/equipment'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { countryAt } from '../src/systems/politics'

const capacity = BALANCE.economy.capacity
const start = () => newGame({ name: '行商', origin: 'ranger', worldMode: 'classic', seed: 42 })
const buyGear = (itemId: string, actorId?: string) => ({ type: 'BUY_AND_EQUIP', itemId, actorId } as const)

function run(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result
}

function rejected(state: GameState, command: Command, error: string) {
  const before = structuredClone(state)
  expect(dispatch(state, command)).toMatchObject({ ok: false, error: expect.stringContaining(error) })
  expect(state).toEqual(before)
}

describe('购买并装备', () => {
  it('使用所选队友的个人金币，旧装备归还本人，库存、税金和市场与分开买入再装备相同', () => {
    const state = run(start(), { type: 'RECRUIT', npcId: 'home_aran' }).state
    const trader = state.npcs.home_aran
    const itemId = 'leather'
    const price = itemPrice(state, itemId, 'buy')
    const tax = marketTransactionTax(state, itemId, 'buy')
    expect(tax).toBeGreaterThan(0)
    state.gold = 0
    trader.gold = price
    trader.inventory = { leather: 1 }
    const result = run(state, buyGear(itemId, trader.id))
    const bought = result.state
    expect(result.autosave).toBe(true)
    expect(result.events.filter(e => e.type === 'ItemBought')).toHaveLength(1)
    expect(result.events.filter(e => e.type === 'EquipmentChanged')).toHaveLength(1)
    expect(bought.npcs.home_aran).toMatchObject({
      gold: 0, equipment: { body: itemId }, inventory: { cloth: 1, leather: 1 },
    })
    expect(bought.player).toEqual(state.player)
    expect(bought.inventory).toEqual(state.inventory)
    expect(bought.gold).toBe(0)
    expect(bought.marketState.home[itemId]).toBe(state.marketState.home[itemId] - 1)
    expect(countryAt(bought, 'home')!.treasury).toBe(countryAt(state, 'home')!.treasury + tax)

    const separate = run(state, { type: 'BUY_ITEM', actorId: trader.id, itemId }).state
    const equipped = run(separate, { type: 'EQUIP_ITEM', actorId: trader.id, itemId }).state
    expect(bought.npcs.home_aran).toEqual(equipped.npcs.home_aran)
    expect(bought.politics).toEqual(equipped.politics)
    expect(bought.marketState).toEqual(equipped.marketState)
  })

  it('背包满且同种物品已达上限时，仍能直接装备到空位', () => {
    const state = start()
    const limit = ITEMS.willow_buckler.stackLimit!
    state.inventory = { grain: capacity - limit, willow_buckler: limit }
    rejected(state, { type: 'BUY_ITEM', itemId: 'willow_buckler' }, '背包')
    const bought = run(state, buyGear('willow_buckler')).state
    expect(bought.inventory).toEqual(state.inventory)
    expect(bought.player.equipment.offHand).toBe('willow_buckler')
    expect(bought.gold).toBe(state.gold - itemPrice(state, 'willow_buckler', 'buy'))
    rejected(bought, buyGear('staff'), '背包')
  })

  it('双手武器必须能收下原来两件装备，预览计入失去的格挡且与结果相同', () => {
    const state = start()
    state.player.equipment.offHand = 'willow_buckler'
    state.inventory = { grain: capacity - 1 }
    const before = structuredClone(state)
    const preview = equipmentPreview(state.player, 'mainHand', ITEMS.reed_bow)
    expect(state).toEqual(before)
    expect(preview.removed.map(entry => entry.id)).toEqual(['sword', 'willow_buckler'])
    expect(preview.before.block).toBeGreaterThan(0)
    expect(preview.after.block).toBe(0)
    rejected(state, buyGear('reed_bow'), '背包')
    state.inventory.grain--
    const bought = run(state, buyGear('reed_bow')).state
    expect(bought.inventory).toEqual({ grain: capacity - 2, sword: 1, willow_buckler: 1 })
    expect(bought.player.equipment).toEqual({ mainHand: 'reed_bow', body: 'cloth' })
    expect(derived(bought.player)).toEqual(preview.after)
    rejected(bought, buyGear('willow_buckler'), '副手')
  })

  it('退回旧装备时仍检查同类堆叠上限，买入同款也不得覆盖或凭空复制', () => {
    const state = start()
    const limit = ITEMS.reed_bow.stackLimit!
    state.player.equipment.mainHand = 'reed_bow'
    state.inventory = { reed_bow: limit }
    rejected(state, buyGear('reed_bow'), '数量上限')
    state.inventory.reed_bow--
    const bought = run(state, buyGear('reed_bow')).state
    expect(bought.player.equipment.mainHand).toBe('reed_bow')
    expect(bought.inventory).toEqual({ reed_bow: limit })
    expect(bought.marketState.home.reed_bow).toBe(state.marketState.home.reed_bow - 1)
  })

  it('拒绝未入队、倒下或缺钱的交易者，不使用主角财产兜底', () => {
    const state = run(start(), { type: 'RECRUIT', npcId: 'home_aran' }).state
    rejected(state, buyGear('staff', 'home_yin'), '正式队员')
    rejected(state, buyGear('staff', 'missing'), '正式队员')
    state.npcs.home_aran.gold = itemPrice(state, 'staff', 'buy') - 1
    rejected(state, buyGear('staff', 'home_aran'), '金币不足')
    state.npcs.home_aran.hp = 0
    rejected(state, buyGear('staff', 'home_aran'), '正式队员')
  })

  it('属性、版本、物品或库存不符时不扣款、不收税、不改装备', () => {
    const state = start()
    state.player.stats.AGI = 1
    rejected(state, buyGear('reed_bow'), '敏捷')
    state.settings.expandedArsenal = false
    rejected(state, buyGear('reed_bow'), '扩展战斗')
    rejected(state, buyGear('potion'), '无法装备')
    rejected(state, buyGear('parcel'), '不能交易')
    rejected(state, buyGear('nonexistent'), '不能交易')
    state.marketState.home.staff = 0
    rejected(state, buyGear('staff'), '缺货')
  })

  it('黑市检查准入，独立计价与扣减库存，免征普通商铺的交易税', () => {
    const state = start()
    state.location = { kind: 'town', nodeId: 'frost' }
    state.gold = 500
    const command = { ...buyGear('iron_sword'), market: 'blackmarket' } as const
    rejected(state, command, '黑市')
    state.underworldReputation = 20
    const bought = run(state, command).state
    expect(bought.player.equipment.mainHand).toBe('iron_sword')
    expect(bought.gold).toBe(state.gold - itemPrice(state, 'iron_sword', 'buy', 'frost', 'blackmarket'))
    expect(bought.marketState.blackmarket.iron_sword).toBe(state.marketState.blackmarket.iron_sword - 1)
    expect(bought.marketState.frost).toEqual(state.marketState.frost)
    expect(countryAt(bought, 'frost')!.treasury).toBe(countryAt(state, 'frost')!.treasury)
  })
})
