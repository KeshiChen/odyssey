import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { itemPrice, marketTransactionTax } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { questGuests } from '../src/core/quest-guests'
import type { Command, GameState, Quest } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { countryAt } from '../src/systems/politics'
import { townConditions } from '../src/systems/world-events'

const COMPANION = 'home_aran'
const TRAVELER = 'home_tovin'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}：${result.error}`)
  return result.state
}

function recruit() {
  return play(newGame({ name: '经商旅人', origin: 'warrior', seed: 62 }), { type: 'RECRUIT', npcId: COMPANION })
}

function expectRejected(state: GameState, command: Command) {
  const before = structuredClone(state)
  expect(dispatch(state, command)).toMatchObject({ ok: false })
  expect(state).toEqual(before)
}

function roundTripSave(state: GameState) {
  const values = new Map<string, string>()
  const storage = {
    setItem: (key: string, value: string) => { values.set(key, value) },
    getItem: (key: string) => values.get(key) ?? null,
  }
  const saved = saveGame('1', state, false, storage)
  if (!saved.ok) throw new Error(saved.error)
  const loaded = loadGame('1', storage)
  if (!loaded.ok) throw new Error(loaded.error)
  return loaded.value.state
}

describe('队员在商店和黑市独立交易', () => {
  it('队友用自己的金币买入并卖回物品，只改动自己的背包与同一处库存', () => {
    const state = recruit()
    state.gold = 0
    state.inventory = { grain: BALANCE.economy.capacity }
    const itemId = 'staff'
    const stock = state.marketState.home[itemId]
    const price = itemPrice(state, itemId, 'buy')
    state.npcs[COMPANION].gold = price

    const purchase = dispatch(state, { type: 'BUY_ITEM', itemId, actorId: COMPANION })
    if (!purchase.ok) throw new Error(purchase.error)
    expect(purchase.autosave).toBe(true)
    expect(purchase.events).toContainEqual(expect.objectContaining({
      type: 'ItemBought', text: expect.stringContaining(state.npcs[COMPANION].name),
      subjectIds: expect.arrayContaining([itemId, COMPANION]),
    }))
    const bought = purchase.state
    expect(bought.npcs[COMPANION]).toMatchObject({ gold: 0, inventory: { [itemId]: 1 } })
    expect(bought.marketState.home[itemId]).toBe(stock - 1)
    expect(bought.gold).toBe(0)
    expect(bought.inventory).toEqual(state.inventory)

    const proceeds = itemPrice(bought, itemId, 'sell')
    const sale = dispatch(bought, { type: 'SELL_ITEM', itemId, actorId: COMPANION })
    if (!sale.ok) throw new Error(sale.error)
    expect(sale.autosave).toBe(true)
    expect(sale.events).toContainEqual(expect.objectContaining({
      type: 'ItemSold', text: expect.stringContaining(state.npcs[COMPANION].name),
      subjectIds: expect.arrayContaining([itemId, COMPANION]),
    }))
    const sold = sale.state
    expect(sold.npcs[COMPANION].gold).toBe(proceeds)
    expect(sold.npcs[COMPANION].inventory?.[itemId]).toBeUndefined()
    expect(sold.marketState.home[itemId]).toBe(stock)
    expect(sold.gold).toBe(0)
    expect(sold.inventory).toEqual(state.inventory)
  })

  it('队员在围城时买入，读档并等到城镇易主后卖出，交易税分别归入当时的国库', () => {
    const start = newGame({ name: '行商', origin: 'warrior', worldMode: 'classic', seed: 42 })
    const state = play(start, { type: 'RECRUIT', npcId: COMPANION })
    const town = 'cedar'
    state.location = { kind: 'town', nodeId: town }
    state.recentTown = town
    state.discovered.push(town)
    const siege = play(state, { type: 'WAIT', days: 24 })
    expect(townConditions(siege, town)?.siege?.townId).toBe(town)
    const previous = countryAt(siege, town)!
    const itemId = 'leather'
    const price = itemPrice(siege, itemId, 'buy')
    const tax = marketTransactionTax(siege, itemId, 'buy')
    expect(tax).toBeGreaterThan(0)
    siege.npcs[COMPANION].gold = price
    const bought = play(siege, { type: 'BUY_ITEM', actorId: COMPANION, itemId })
    expect(bought.npcs[COMPANION]).toMatchObject({ gold: 0, inventory: { [itemId]: 1 } })
    expect(bought.marketState[town][itemId]).toBe(siege.marketState[town][itemId] - 1)
    expect(countryAt(bought, town)!.treasury).toBe(previous.treasury + tax)
    expect(bought.warfare).toEqual(siege.warfare)

    const captured = play(roundTripSave(bought), { type: 'WAIT', days: 6 })
    const owner = countryAt(captured, town)!
    expect(owner.id).not.toBe(previous.id)
    expect(captured.marketState[town][itemId]).toBeGreaterThan(siege.marketState[town][itemId])
    expect(itemPrice(captured, itemId, 'buy')).toBeLessThan(price)
    const revenue = itemPrice(captured, itemId, 'sell')
    const saleTax = marketTransactionTax(captured, itemId, 'sell')
    expect(saleTax).toBeGreaterThan(0)
    const sold = play(captured, { type: 'SELL_ITEM', actorId: COMPANION, itemId })
    expect(sold.npcs[COMPANION].gold).toBe(revenue)
    expect(sold.npcs[COMPANION].inventory?.[itemId]).toBeUndefined()
    expect(sold.marketState[town][itemId]).toBe(captured.marketState[town][itemId] + 1)
    expect(countryAt(sold, town)!.treasury).toBe(owner.treasury + saleTax)
    expect(sold.politics!.countries[previous.id].treasury).toBe(captured.politics!.countries[previous.id].treasury)
    expect(sold.warfare).toEqual(captured.warfare)
    expect(sold.gold).toBe(siege.gold)
    expect(sold.inventory).toEqual(siege.inventory)
  })

  it('未指定交易者时由主角买卖，显式选择主角的账目一致', () => {
    const state = recruit()
    const itemId = 'potion'
    const count = state.inventory[itemId]
    const stock = state.marketState.home[itemId]
    const price = itemPrice(state, itemId, 'buy')
    const explicit = play(state, { type: 'BUY_ITEM', itemId, actorId: state.player.id })
    const bought = play(state, { type: 'BUY_ITEM', itemId })
    expect(bought.gold).toBe(state.gold - price)
    expect(bought.inventory[itemId]).toBe(count + 1)
    expect(bought.marketState.home[itemId]).toBe(stock - 1)
    expect(explicit.inventory).toEqual(bought.inventory)
    expect(explicit.gold).toBe(bought.gold)
    expect(explicit.marketState).toEqual(bought.marketState)

    const sold = play(bought, { type: 'SELL_ITEM', itemId })
    expect(sold.gold).toBe(bought.gold + itemPrice(bought, itemId, 'sell'))
    expect(sold.inventory[itemId]).toBe(count)
    expect(sold.marketState.home[itemId]).toBe(stock)
    expect(sold.npcs[COMPANION]).toEqual(state.npcs[COMPANION])
  })

  it('队友缺钱、背包已满或物品属于他人时拒绝交易', () => {
    let state = recruit()
    state = play(state, { type: 'RECRUIT', npcId: TRAVELER })
    state.gold = 500
    state.inventory = { potion: 1 }
    state.npcs[TRAVELER].inventory = { potion: 1 }
    const itemId = 'potion'
    const buy = { type: 'BUY_ITEM', itemId, actorId: COMPANION } as const
    const sell = { type: 'SELL_ITEM', itemId, actorId: COMPANION } as const
    state.npcs[COMPANION].gold = itemPrice(state, itemId, 'buy') - 1
    expectRejected(state, buy)

    state.npcs[COMPANION].gold = 100
    state.npcs[COMPANION].inventory = { grain: BALANCE.economy.capacity }
    expectRejected(state, buy)
    expectRejected(state, sell)
    expectRejected(state, { ...sell, itemId: state.npcs[COMPANION].equipment.mainHand! })
  })

  it('卖出导致队友钱包溢出时保留其物品和市场库存', () => {
    const state = recruit()
    state.npcs[COMPANION].gold = Number.MAX_SAFE_INTEGER
    state.npcs[COMPANION].inventory = { potion: 1 }
    expectRejected(state, { type: 'SELL_ITEM', itemId: 'potion', actorId: COMPANION })
  })

  it('拒绝为本地居民、临时护送对象、不存在及倒下的角色交易', () => {
    let state = recruit()
    const escort: Quest = {
      id: `quest-${state.nextQuestId++}`, templateId: 'escort', status: 'offered', title: '护送旅人',
      description: '护送旅人至白橡镇。', issuerId: 'home_yin', originNodeId: 'home', targetNodeId: 'oak',
      targetNpcId: TRAVELER, quantity: 1, progress: 0, risk: 2, illegal: false, discovered: false,
      offerExpiryHour: 72, rewardGold: 20, rewardXP: 10, reimbursement: 0, settled: false,
    }
    state.quests[escort.id] = escort
    state = play(state, { type: 'ACCEPT_QUEST', questId: escort.id })
    expect(questGuests(state).map(guest => guest.id)).toEqual([TRAVELER])
    for (const actorId of [COMPANION, TRAVELER, 'home_yin']) {
      state.npcs[actorId].gold = 100
      state.npcs[actorId].inventory = { potion: 1 }
    }
    state.npcs[COMPANION].hp = 0
    state.npcs[COMPANION].alive = false
    for (const actorId of [COMPANION, TRAVELER, 'home_yin', 'missing']) {
      expectRejected(state, { type: 'BUY_ITEM', itemId: 'potion', actorId })
      expectRejected(state, { type: 'SELL_ITEM', itemId: 'potion', actorId })
    }
  })

  it('检查黑市准入，并在存读档后保留队友的钱包、物品与黑市库存', () => {
    const state = recruit()
    state.location = { kind: 'town', nodeId: 'frost' }
    state.recentTown = 'frost'
    const itemId = 'potion'
    const market = 'blackmarket'
    const stock = state.marketState[market][itemId]
    const localStock = state.marketState.frost[itemId]
    const buy = { type: 'BUY_ITEM', itemId, actorId: COMPANION, market } as const
    expectRejected(state, buy)

    state.underworldReputation = 20
    const price = itemPrice(state, itemId, 'buy', 'frost', market)
    const wallet = state.npcs[COMPANION].gold
    const bought = play(state, buy)
    const loaded = roundTripSave(bought)
    expect(loaded.npcs[COMPANION]).toMatchObject({ gold: wallet - price, inventory: { [itemId]: 1 } })
    expect(loaded.marketState[market][itemId]).toBe(stock - 1)
    expect(loaded.marketState.frost[itemId]).toBe(localStock)
    expect(loaded.gold).toBe(state.gold)
    expect(loaded.inventory).toEqual(state.inventory)

    const proceeds = itemPrice(loaded, itemId, 'sell', 'frost', market)
    const sold = play(loaded, { type: 'SELL_ITEM', itemId, actorId: COMPANION, market })
    expect(sold.npcs[COMPANION].gold).toBe(wallet - price + proceeds)
    expect(sold.npcs[COMPANION].inventory?.[itemId]).toBeUndefined()
    expect(sold.marketState[market][itemId]).toBe(stock)
    expect(sold.marketState.frost[itemId]).toBe(localStock)
    expect(sold.gold).toBe(state.gold)
    expect(sold.inventory).toEqual(state.inventory)
  })
})
