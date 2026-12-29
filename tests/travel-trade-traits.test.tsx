import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { commodityIds, itemPrice, localQuote, marketReferencePrice, marketTransactionTax } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { clampEquipmentResources } from '../src/core/party-property'
import type { Actor, Command, GameState } from '../src/core/types'
import { validateGameState } from '../src/persistence/validate'
import { advanceCommodityMarkets } from '../src/systems/commodity-market'
import { purchaseMarketIntel } from '../src/systems/market-intelligence'
import { countryAt } from '../src/systems/politics'
import { tradeQuote } from '../src/systems/private-trade'
import { travelQuote } from '../src/systems/travel'
import { worldRoadRisk } from '../src/systems/world-events'
import { Facilities } from '../src/ui/Facilities'

const companion = 'home_aran'
const other = 'home_tovin'
const travel = { type: 'TRAVEL_TO', nodeId: 'cave' } as const
const fresh = (seed = 42, dynamicWorld = false) => newGame({ name: '行旅', origin: 'warrior', seed, dynamicWorld })

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

function setTraits(actor: Actor, ...ids: string[]) {
  actor.traits = ids.map(id => ({ id, source: id === 'seasoned_trader' ? 'experience' : 'innate', hour: 0 }))
  clampEquipmentResources(actor)
}

function recruit(dynamicWorld = false) {
  const state = play(fresh(42, dynamicWorld), { type: 'RECRUIT', npcId: companion })
  state.gold = state.npcs[companion].gold = 1000
  state.npcs[companion].inventory = {}
  return state
}

describe('队伍导航与个人旅费特质', () => {
  it('正负导航各取最强一次，当前预览与启程时的同一随机判定一致', () => {
    const state = play(recruit(), { type: 'RECRUIT', npcId: other })
    const base = worldRoadRisk(state, 'home', 'cave')
    setTraits(state.player, 'navigator')
    setTraits(state.npcs[companion], 'navigator')
    setTraits(state.npcs[other])
    state.rngState = 2222 // 首次抽取约为 13.94%，介于 12.75% 与 15% 之间
    const before = structuredClone(state)
    expect(travelQuote(state, 'cave')!.risk).toBeCloseTo(base * .85)
    expect(state).toEqual(before)
    expect(play(state, travel).travel).toBeUndefined()
    setTraits(state.npcs[other], 'lost')
    expect(travelQuote(state, 'cave')!.risk).toBeCloseTo(base)
    expect(play(state, travel).travel?.paused).toBe('encounter')
    setTraits(state.player)
    setTraits(state.npcs[companion], 'lost')
    state.rngState = 2600 // 首次抽取约为 16.36%，介于 15% 与 17.25% 之间
    expect(travelQuote(state, 'cave')!.risk).toBeCloseTo(base * 1.15)
    expect(play(state, travel).travel?.paused).toBe('encounter')
    expect(worldRoadRisk(state, 'home', 'cave')).toBe(base)
  })

  it('荒野生存与疲劳按人累计小数，往返分段的报价与每个钱包一致', () => {
    let state = recruit()
    setTraits(state.player, 'survivalist', 'swift_walker')
    setTraits(state.npcs[companion], 'weary')
    for (let i = 0; i < 5; i++) {
      const nodeId = i % 2 ? 'home' : 'cave'
      state.rngState = 8000
      const quote = travelQuote(state, nodeId)!
      const next = play(state, { type: 'TRAVEL_TO', nodeId })
      expect(next.travel).toBeUndefined()
      expect(next.gold).toBe(state.gold - quote.perPersonGold)
      expect(next.gold + next.npcs[companion].gold).toBe(state.gold + state.npcs[companion].gold - quote.gold)
      state = JSON.parse(JSON.stringify(next))
      expect(validateGameState(state)).toBe(true)
    }
    expect(state.gold).toBe(992)
    expect(state.npcs[companion].gold).toBe(990)
    expect(state.player.fatigue).toBe(20)
    expect(state.npcs[companion].fatigue).toBe(31)
    expect(state.npcs[companion].travelFatigueFraction).toBe(25)
    expect(state.player.traitProgress?.counters.journey).toBe(5)
    expect(state.npcs[companion].traitProgress?.counters.journey).toBe(5)
    state.player.travelCostFraction = 100
    expect(validateGameState(state)).toBe(false)
    delete state.player.travelCostFraction
    state.npcs[companion].travelFatigueFraction = -.1
    expect(validateGameState(state)).toBe(false)
  })

  it('缺钱时按自己的疲劳特质承受惩罚，余时未满一天的路上新队友不扣费', () => {
    const state = recruit()
    state.gold = 0
    setTraits(state.player, 'swift_walker')
    state.travelRemainder = 12
    state.npcs[companion].roadHours = 0
    state.rngState = 1
    const met = play(state, travel)
    expect(met.travel?.paused).toBe('encounter')
    expect(met.player.fatigue).toBe(12)
    expect(met.npcs[companion].fatigue).toBe(0)
    expect(met.npcs[companion].gold).toBe(1000)
    expect(met.npcs[companion].traitProgress?.counters.journey).toBeUndefined()
  })
})

describe('交易特质按本次经手人结算', () => {
  it('队友商店买入、立即装备、税金、报价与显示一致，仅本人记一次有效交易', () => {
    const state = recruit(true)
    const actor = state.npcs[companion]
    setTraits(state.player, 'spendthrift')
    setTraits(actor, 'business')
    const itemId = 'leather'
    const price = itemPrice(state, itemId, 'buy', 'home', undefined, actor)
    const tax = marketTransactionTax(state, itemId, 'buy', 'home', undefined, actor)
    expect(price).toBeLessThan(itemPrice(state, itemId, 'buy'))
    expect(itemPrice(state, itemId, 'sell', 'home', undefined, actor)).toBeGreaterThan(itemPrice(state, itemId, 'sell'))
    const blocked = (): never => { throw Error('预览不可结算') }
    const view = renderToStaticMarkup(<Facilities state={state} screen="shop" send={blocked} onLocate={blocked} onLeave={blocked} />)
    expect(view).toContain('买价 -5% · 卖价 +5%')
    expect(view).toContain('买价 +8%')
    expect(actor.traitProgress).toBeUndefined()
    const bought = play(state, { type: 'BUY_ITEM', itemId, actorId: actor.id })
    const equipped = play(state, { type: 'BUY_AND_EQUIP', itemId, actorId: actor.id })
    for (const result of [bought, equipped]) {
      expect(result.npcs[companion].gold).toBe(actor.gold - price)
      expect(countryAt(result, 'home')!.treasury).toBe(countryAt(state, 'home')!.treasury + tax)
      expect(result.npcs[companion].traitProgress?.counters.trade).toBe(1)
      expect(result.player.traitProgress?.counters.trade).toBeUndefined()
    }
    const sold = play(bought, { type: 'SELL_ITEM', itemId, actorId: actor.id })
    expect(sold.npcs[companion].gold).toBeLessThan(actor.gold)
    expect(sold.npcs[companion].traitProgress?.counters.trade).toBe(1)
    const cheap = play(state, { type: 'BUY_ITEM', itemId: 'herb', actorId: actor.id })
    expect(cheap.npcs[companion].traitProgress?.counters.trade).toBeUndefined()
  })

  it('与居民的老练商人优惠可和经商头脑合用，不改公共参考价或库存，不支持原路套利', () => {
    const state = recruit()
    const npc = state.npcs[other]
    npc.affinity = 100
    npc.gold = 1000
    npc.inventory = { iron_sword: 1 }
    npc.role = '商人'
    const trader = state.npcs[companion]
    const itemId = 'iron_sword'
    const quote = () => tradeQuote(state, npc.id, trader.id, itemId, 'buy').unitPrice
    setTraits(trader)
    const standard = quote()
    const reference = marketReferencePrice(state, itemId, 'home')
    setTraits(trader, 'business')
    const discounted = quote()
    expect(discounted).toBeLessThan(standard)
    setTraits(trader, 'business', 'seasoned_trader')
    expect(quote()).toBeLessThan(discounted)
    expect(marketReferencePrice(state, itemId, 'home')).toBe(reference)
    const buy = { type: 'PRIVATE_TRADE', partnerId: npc.id, actorId: trader.id, itemId, side: 'buy', quantity: 1, unitPrice: quote() } as const
    expect(dispatch(state, { ...buy, unitPrice: discounted }).ok).toBe(false)
    expect(trader.traitProgress).toBeUndefined()
    const bought = play(state, buy)
    expect(bought.npcs[companion].traitProgress?.counters.trade).toBe(1)
    const bid = tradeQuote(bought, npc.id, trader.id, itemId, 'sell')
    expect(bid.unitPrice).toBeLessThan(buy.unitPrice)
    const sold = play(bought, { ...buy, side: 'sell', unitPrice: bid.unitPrice })
    expect(sold.npcs[companion].gold).toBeLessThan(trader.gold)
    expect(sold.marketState).toEqual(state.marketState)
  })

  it('旅途行商采用经手人的普通优惠，老练商人的居民议价不重复生效', () => {
    const state = play(fresh(50), { type: 'TRAVEL_TO', nodeId: 'oak' })
    const merchant = state.travel!.merchant!
    merchant.inventory = { iron_sword: 1 }
    state.gold = 500
    const quote = () => tradeQuote(state, merchant.id, state.player.id, 'iron_sword', 'buy').unitPrice
    const standard = quote()
    setTraits(state.player, 'seasoned_trader')
    expect(quote()).toBe(standard)
    setTraits(state.player, 'seasoned_trader', 'business')
    expect(quote()).toBeLessThan(standard)
    const bought = play(state, { type: 'PRIVATE_TRADE', partnerId: merchant.id, actorId: state.player.id,
      itemId: 'iron_sword', side: 'buy', quantity: 1, unitPrice: quote(), equip: true })
    expect(bought.gold).toBe(state.gold - quote())
    expect(bought.player.traitProgress?.counters.trade).toBe(1)
    expect(bought.travel?.merchant?.gold).toBe(merchant.gold + quote())
  })

  it('行情快照不跟随新特质，离屏商品供需与公共道路风险不受队员影响', () => {
    const state = fresh(42, true)
    expect(purchaseMarketIntel(state, 'river_flax')).toBeUndefined()
    const control = structuredClone(state)
    setTraits(state.player, 'business', 'navigator')
    expect(state.marketIntel).toEqual(control.marketIntel)
    const risk = worldRoadRisk(state, 'home', 'oak')
    expect(travelQuote(state, 'oak')!.risk).toBeCloseTo(risk * .85)
    expect(worldRoadRisk(control, 'home', 'oak')).toBe(risk)
    for (const s of [control, state]) {
      s.worldHour += 24
      advanceCommodityMarkets(s)
    }
    expect(state.commodityMarket).toEqual(control.commodityMarket)
    expect(state.marketState).toEqual(control.marketState)
    expect(state.marketIntel).toEqual(control.marketIntel)
    expect(purchaseMarketIntel(state, 'river_flax')).toBeUndefined()
    expect(state.marketIntel![0].towns).not.toEqual(control.marketIntel![0].towns)
  })

  it('满声望和特质折扣同时生效时，出售任一商货再原地买回仍有价差', () => {
    const state = fresh(42, true)
    state.regionalReputation.river = 100
    setTraits(state.player, 'business', 'seasoned_trader')
    for (const itemId of commodityIds) {
      for (const stock of [0, 1, 5, 24, 200]) {
        state.marketState.home[itemId] = stock
        const { sell } = localQuote(state, itemId)
        state.marketState.home[itemId]++
        expect(localQuote(state, itemId).buy).toBeGreaterThan(sell)
      }
    }
  })
})
