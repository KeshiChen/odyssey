import { afterEach, describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import encounters from '../src/content/road-encounters.json'
import rules from '../src/content/road-merchants.json'
import { marketReferencePrice } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { itemSlot } from '../src/core/item-slot'
import type { Command, GameState, MerchantKind, Segment } from '../src/core/types'
import { validateGameState } from '../src/persistence/validate'
import { startNpcRoute } from '../src/systems/life'
import { tradeQuote } from '../src/systems/private-trade'
import { isMerchantContact, merchantTitle, roadMerchantOffer } from '../src/systems/road-merchants'

const initial = structuredClone(rules)
const meetingChance = encounters.meetingChance
afterEach(() => {
  Object.assign(rules, structuredClone(initial))
  encounters.meetingChance = meetingChance
})

const start = (seed = 50) => newGame({ name: '旅人', origin: 'warrior', seed, dynamicWorld: false })
const road: Segment = { from: 'home', to: 'oak', hours: 48, elapsed: 24, encounter: [], resolved: false }
const go = { type: 'TRAVEL_TO', nodeId: 'oak' } as const
const resume = { type: 'CONTINUE_TRAVEL' } as const
function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

describe('路上行商', () => {
  it('相同种子与时刻得到同一商人，不影响玩家随机数、居民、货架、旅程耗时或开销', () => {
    const s = start()
    const met = play(s, go)
    expect(play(s, go)).toEqual(met)
    expect(met.travel?.merchant).toMatchObject({ kind: 'apothecary', hour: 24, referenceNodeId: 'home' })
    const end = play(met, resume)
    expect(end.travel).toBeUndefined()
    expect(end.lastMerchantHour).toBe(24)
    rules.chance = rules.shopRoadBonus = rules.interregionalBonus = 0
    const direct = play(s, go)
    for (const key of ['rngState', 'worldHour', 'travelRemainder', 'gold', 'player', 'npcs', 'knownNpcIds', 'marketState'] as const) {
      expect(end[key]).toEqual(direct[key])
    }
  })

  it('交易仅在现场有效，报价不刷新，库存、钱包和旅途进度按实结算', () => {
    const met = play(start(), go)
    const merchant = met.travel!.merchant!
    const partnerId = merchant.id
    const actorId = met.player.id
    expect(isMerchantContact(met, partnerId)).toBe(true)
    expect(met.npcs[partnerId]).toBeUndefined()
    const saved = structuredClone(merchant)
    const quote = () => tradeQuote(met, partnerId, actorId, 'potion', 'buy', 2)
    expect(quote()).toEqual(quote())
    expect(merchant).toEqual(saved)
    const unitPrice = quote().unitPrice
    const buy = { type: 'PRIVATE_TRADE', partnerId, actorId, itemId: 'potion', quantity: 2, side: 'buy', unitPrice } as const
    const bought = play(met, buy)
    expect(bought.travel!.merchant!.inventory.potion).toBe(merchant.inventory.potion - 2)
    expect(bought.travel!.merchant!.gold).toBe(merchant.gold + 2 * unitPrice)
    expect(bought.gold).toBe(met.gold - 2 * unitPrice)
    expect(bought.marketState).toEqual(met.marketState)
    expect(bought.travel!.segments).toEqual(met.travel!.segments)
    expect(bought.worldHour).toBe(met.worldHour)
    for (const command of [{ type: 'TALK', npcId: partnerId }, { type: 'RECRUIT', npcId: partnerId },
      { type: 'NPC_ACTION', npcId: partnerId, action: 'assault' }] as const) {
      expect(dispatch(bought, command).ok).toBe(false)
    }
    const end = play(bought, resume)
    expect(end.inventory.potion).toBe(met.inventory.potion + 2)
    expect(end.worldHour).toBe(48)
    expect(dispatch(end, buy).ok).toBe(false)
    expect(validateGameState(JSON.parse(JSON.stringify(end)))).toBe(true)
  })

  it('折价皮甲只有一件，售罄后不能重放原订单或重复结算', () => {
    const s = newGame({ name: '旅人', origin: 'warrior', seed: 74, worldMode: 'classic', dynamicWorld: true })
    const met = play(s, go)
    const merchant = met.travel!.merchant!
    expect(merchant).toMatchObject({ kind: 'clearance', inventory: { leather: 1 } })
    const actorId = met.player.id
    const unitPrice = tradeQuote(met, merchant.id, actorId, 'leather', 'buy').unitPrice
    expect(unitPrice).toBeLessThan(marketReferencePrice(met, 'leather', 'home'))
    const buy = { type: 'PRIVATE_TRADE', partnerId: merchant.id, actorId, itemId: 'leather', quantity: 1, side: 'buy', unitPrice } as const
    const bought = play(met, buy)
    expect(bought.travel?.merchant?.inventory.leather).toBeUndefined()
    expect(bought.travel?.merchant?.gold).toBe(merchant.gold + unitPrice)
    expect(bought.inventory.leather).toBe(1)
    expect(dispatch(bought, buy).ok).toBe(false)
    const end = play(bought, resume)
    const direct = play(met, resume)
    expect(end.gold).toBe(direct.gold - unitPrice)
    expect(end.inventory.leather).toBe(1)
    expect(end.npcs).toEqual(direct.npcs)
    expect(end.knownNpcIds).toEqual(direct.knownNpcIds)
    expect(end.marketState).toEqual(direct.marketState)
  })

  it('同一时刻依次处理真实旅人、商人和敌袭，和平通行后同段不会再次触发', () => {
    const s = start(42)
    s.quests = {}
    encounters.meetingChance = 1
    rules.chance = 2
    expect(startNpcRoute(s, s.npcs.home_aran, 'oak', 'travel', 'visit')).toBe(true)
    s.location.nodeId = s.recentTown = 'oak'
    s.discovered.push('oak')
    s.rngState = 1
    const met = play(s, { type: 'TRAVEL_TO', nodeId: 'home' })
    expect(met.travel!.meeting?.npcId).toBe('home_aran')
    expect(met.travel!.merchant).toBeUndefined()
    const vendor = play(met, resume)
    expect(vendor.travel!.paused).toBe('merchant')
    const hostile = play(vendor, resume)
    expect(hostile.travel!.paused).toBe('encounter')
    expect(hostile.travel!.merchant).toBeUndefined()
    expect(hostile.worldHour).toBe(met.worldHour)
    expect(hostile.travel!.segments).toEqual(met.travel!.segments)
    const end = play(hostile, { type: 'PEACE_TRAVEL' })
    expect(end.location.nodeId).toBe('home')
    expect(end.history.filter(e => e.type === 'RoadMerchant')).toHaveLength(1)
  })

  it('中途进城仅保留冷却时间，拒绝篡改时刻和残留的交易对象', () => {
    const met = play(start(), { type: 'TRAVEL_TO', nodeId: 'iron' })
    expect(validateGameState(met)).toBe(false)
    const stop = play(met, resume)
    expect(stop.travel?.paused).toBe('town')
    expect(stop.travel?.merchantChecked).toBeUndefined()
    expect(stop.travel?.merchant).toBeUndefined()
    expect(validateGameState(stop)).toBe(true)
    for (const lastMerchantHour of [-1, 1.25, stop.worldHour + 1]) {
      expect(validateGameState({ ...stop, lastMerchantHour })).toBe(false)
    }
    for (const extra of [{ merchant: met.travel!.merchant }, { merchantChecked: true }]) {
      expect(validateGameState({ ...stop, travel: { ...stop.travel, ...extra } })).toBe(false)
    }
    rules.chance = 2
    expect(roadMerchantOffer(stop, road)).toBeUndefined()
    stop.worldHour = stop.lastMerchantHour! + rules.cooldownHours
    expect(roadMerchantOffer(stop, road)).toBeDefined()
  })

  it('八种行商都有适用商品并遵守背包、秘宝、剧情及黑市限制', () => {
    const s = start()
    s.worldHour = 24
    rules.chance = 2
    for (const kind of Object.keys(rules.kinds) as MerchantKind[]) {
      for (const [id, spec] of Object.entries(rules.kinds)) spec.weight = id === kind ? 1 : 0
      s.underworldReputation = 0
      if (kind === 'black') expect(roadMerchantOffer(s, road)).toBeUndefined()
      s.underworldReputation = 100
      for (const expanded of [true, false]) {
        s.settings.expandedArsenal = expanded
        const m = roadMerchantOffer(s, road)!
        expect(m.kind).toBe(kind)
        expect(m.name).toBe(merchantTitle(kind))
        expect(m.gold).toBeGreaterThan(0)
        const total = Object.values(m.inventory).reduce((n, qty) => n + qty, 0)
        expect(total).toBeGreaterThan(0)
        expect(total).toBeLessThanOrEqual(BALANCE.economy.capacity)
        for (const [id, amount] of Object.entries(m.inventory)) {
          const item = ITEMS[id]
          expect(item.price).toBeGreaterThan(0)
          expect(item.unique || item.tags?.includes('bound') || id === 'clock_charm').toBeFalsy()
          if (!expanded) expect(item.rarity).toBeUndefined()
          expect(amount).toBeLessThanOrEqual(itemSlot(item) ? 1 : item.stackLimit ?? BALANCE.economy.capacity)
        }
        if (kind === 'purchasing') {
          expect(m.sellRate).toBeGreaterThan(100)
          expect(m.inventory[m.request!.itemId]).toBeUndefined()
        } else expect(m.buyRate).toBeGreaterThan(m.sellRate)
        if (kind === 'clearance') expect(m.buyRate).toBeLessThan(100)
      }
    }
  })

  it('随机地图按世界种子和实际道路生成，不依赖玩家随机流或居民运输', () => {
    const s = newGame({ name: '行脚', seed: 42, origin: 'warrior', worldMode: 'random', worldSize: 'small', worldSeed: 2 })
    const edge = s.world!.edges.find(e => e.a === s.location.nodeId && s.world!.nodes[e.b].kind === 'town')!
    const leg = { ...road, from: edge.a, to: edge.b, hours: edge.hours, elapsed: edge.hours / 2 }
    s.worldHour = leg.elapsed
    rules.chance = 4
    const m = roadMerchantOffer(s, leg)
    expect(m).toMatchObject({ from: edge.a, to: edge.b, hour: leg.elapsed })
    s.rngState = 17
    s.npcs = {}
    expect(roadMerchantOffer(s, leg)).toEqual(m)
  })
})
