import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import rules from '../src/content/commodity-market.json'
import events from '../src/content/world-events.json'
import { commodityIds, equilibriumStock, isCommodity, localQuote, marketReferencePrice, supplyStatus } from '../src/core/economy'
import { newGame, dispatch } from '../src/core/game'
import { advanceTime, refillMarkets } from '../src/core/time'
import type { GameState } from '../src/core/types'
import { advanceCommodityMarkets, MARKET_SCALE } from '../src/systems/commodity-market'
import { startNpcRoute } from '../src/systems/life'
import { declareWar } from '../src/systems/warfare'
import { currentWar } from '../src/systems/warfare-rules'
import { initializeWorldSimulation, townMarketFactors, worldNews } from '../src/systems/world-events'
import { worldEdges, worldNode } from '../src/world/access'

const fresh = (dynamicWorld = true) => newGame({ worldMode: 'classic', seed: 62, origin: 'warrior', name: '盐商', dynamicWorld })
const day = BALANCE.time.hoursPerDay

function days(state: GameState, n: number) {
  for (let i = 0; i < n; i++) {
    state.worldHour += day
    advanceCommodityMarkets(state)
  }
}
function trade(state: GameState, type: 'BUY_ITEM' | 'SELL_ITEM', itemId: string) {
  const result = dispatch(state, { type, itemId })
  if (!result.ok) throw Error(result.error)
  return result.state
}

describe('城镇商货的库存、产销与交易价格', () => {
  it('仅启用贸易品和选定物资，保留药品、装备和黑市日常补货', () => {
    const state = fresh()
    expect(commodityIds).toContain('grain')
    expect(commodityIds).toContain('salt')
    expect(commodityIds).toContain('cold_iron')
    expect(commodityIds).toContain('trail_bread')
    for (const id of ['potion', 'ether', 'herb', 'sword', 'parcel', 'clock_charm', 'missing'])
      expect(isCommodity(state, id)).toBe(false)
    state.settings.expandedArsenal = false
    expect(isCommodity(state, 'trail_bread')).toBe(false)
    const stock = state.marketState.home
    const potion = stock.potion
    const illicit = { ...state.marketState.blackmarket }
    stock.grain = stock.potion = 0
    state.marketState.blackmarket = {}
    refillMarkets(state)
    expect(state.marketState.blackmarket).toEqual(illicit)
    expect(stock.potion).toBe(potion)
    expect(stock.grain).toBe(0)
    advanceTime(state, day)
    expect(stock.grain).toBeGreaterThan(0)
    expect(stock.grain).toBeLessThan(ITEMS.grain.stock!)
    expect(stock.potion).toBeGreaterThan(0)
  })

  it('一次只结算最后一天，小额产销按千分之一件积累，不补算旧存档的过去', () => {
    const state = fresh()
    state.marketState.home.grain = 0
    const other = structuredClone(state)
    other.worldHour = 420 * day
    days(state, 1)
    days(other, 1)
    expect(other.marketState).toEqual(state.marketState)
    expect(other.commodityMarket!.fractions).toEqual(state.commodityMarket!.fractions)
    const same = structuredClone(state)
    refillMarkets(state)
    advanceCommodityMarkets(state)
    expect(state).toEqual(same)
    days(state, 50)
    for (const fractions of Object.values(state.commodityMarket!.fractions))
      for (const carry of Object.values(fractions)) expect(Number.isInteger(carry) && Math.abs(carry) < MARKET_SCALE).toBe(true)
  })

  it('不读取居民资产和行程，没人送货也可恢复；遍历顺序不改变结果', () => {
    const state = fresh()
    for (const stock of Object.values(state.marketState)) if ('grain' in stock) stock.grain = 0
    const other = structuredClone(state)
    other.npcs = {}
    other.marketState = Object.fromEntries(Object.entries(other.marketState).reverse())
    const before = structuredClone(state.npcs)
    const rng = [state.rngState, state.worldSimulation!.rngState, state.warfare!.seed]
    days(other, 45)
    days(state, 45)
    expect(other.marketState).toEqual(state.marketState)
    expect(state.npcs).toEqual(before)
    expect(state.marketState.home.grain).toBeGreaterThan(7)
    expect([state.rngState, state.worldSimulation!.rngState, state.warfare!.seed]).toEqual(rng)
  })

  it('经商旅人正常抵达时没有凭空进货或获利，也不改写目的地库存', () => {
    const state = fresh()
    state.quests = {}
    const npc = state.npcs.home_tovin
    const control = structuredClone(state)
    const bag = structuredClone(npc.inventory)
    const wealth = npc.gold
    expect(startNpcRoute(state, npc, 'oak', 'travel', 'trade')).toBe(true)
    const travel = npc.activity!.arrivalHour!
    advanceTime(state, travel)
    advanceTime(control, travel)
    expect(npc.nodeId).toBe('oak')
    expect(npc.inventory).toEqual(bag)
    expect(npc.gold).toBe(wealth)
    expect(state.marketState).toEqual(control.marketState)
    expect(state.commodityMarket).toEqual(control.commodityMarket)
  })

  it('仅有荒野道路的矿城也能在没有商人到访时摆脱长期缺粮', () => {
    const state = newGame({ name: '山口', seed: 42, origin: 'warrior', worldMode: 'random', worldSize: 'standard', initialChaos: 50 })
    const id = 'w-town-4'
    const roads = worldEdges(state).filter(edge => edge.a === id || edge.b === id)
    expect(roads.length).toBeGreaterThan(0)
    expect(roads.every(edge => worldNode(state, edge.a === id ? edge.b : edge.a).kind === 'dungeon')).toBe(true)
    const baseline = equilibriumStock(state, worldNode(state, id), 'grain')
    state.npcs = {}
    state.marketState[id].grain = 0
    days(state, 60)
    expect(state.marketState[id].grain).toBeGreaterThanOrEqual(baseline * rules.bands[1])
    expect(state.marketState[id].grain).toBeLessThanOrEqual(baseline * rules.bands[2])
  })

  it('同一批库存的产出受产地和人口影响，邻路畅通能更快补足缺货', () => {
    const state = fresh()
    const port = state.marketState.port
    const home = state.marketState.home
    Object.assign(state.politics!.towns.port, { population: 50, security: 70, prosperity: 50 })
    Object.assign(state.politics!.towns.home, { population: 50, security: 70, prosperity: 50 })
    port.salt = equilibriumStock(state, worldNode(state, 'port'), 'salt')
    home.salt = equilibriumStock(state, worldNode(state, 'home'), 'salt')
    const dense = structuredClone(state)
    dense.politics!.towns.home.population = 500
    days(state, 15)
    days(dense, 15)
    expect(port.salt / ITEMS.salt.stock!).toBeGreaterThan(home.salt / rules.importBaseline.village)
    expect(dense.marketState.home.grain).toBeLessThan(home.grain)
    home.grain = 0
    const blocked = structuredClone(state)
    for (const town of Object.values(blocked.politics!.towns)) {
      if (town !== blocked.politics!.towns.home) town.ownerCountryId = 'tidal_league'
    }
    blocked.politics!.countries.tidal_league.lawProfile.entryPolicy = 'closed'
    days(state, 3)
    days(blocked, 3)
    expect(home.grain).toBeGreaterThan(blocked.marketState.home.grain)
  })

  it('玩家卖入异地商品实际入库，盈余逐步出口且上限拒收时完全回滚', () => {
    let state = fresh()
    state.inventory.salt = 1
    expect(state.marketState.home.salt).toBeUndefined()
    state = trade(state, 'SELL_ITEM', 'salt')
    expect(state.marketState.home.salt).toBe(1)
    refillMarkets(state)
    expect(state.marketState.home.salt).toBe(1)
    state.marketState.home.salt = rules.maxStock
    state.inventory.salt = 1
    const before = structuredClone(state)
    expect(dispatch(state, { type: 'SELL_ITEM', itemId: 'salt' }).ok).toBe(false)
    expect(state).toEqual(before)
    days(state, 1)
    expect(state.marketState.home.salt).toBeLessThan(rules.maxStock)
    expect(state.marketState.home.salt).toBeGreaterThan(5)
    days(state, 100)
    expect(state.marketState.home.salt).toBeLessThan(10)
    expect(state.marketState.home.salt).toBeGreaterThan(0)
  })

  it('商店逐件计价，缺货抬价，盈余压价，买卖来回消耗金币且背包与市场守恒', () => {
    let state = fresh()
    state.gold = 2000
    const id = 'river_flax'
    const stock = state.marketState.home[id]
    const price = localQuote(state, id)
    for (let i = 0; i < 10; i++) state = trade(state, 'BUY_ITEM', id)
    expect(localQuote(state, id).buy).toBeGreaterThan(price.buy)
    expect(state.marketState.home[id]).toBe(stock - 10)
    for (let i = 0; i < 10; i++) state = trade(state, 'SELL_ITEM', id)
    expect(state.inventory[id] ?? 0).toBe(0)
    expect(state.marketState.home[id]).toBe(stock)
    expect(localQuote(state, id)).toEqual(price)
    expect(state.gold).toBeLessThan(2000)
    state.marketState.home[id] *= 2
    expect(localQuote(state, id).sell).toBeLessThan(price.sell)
    expect(localQuote(state, 'salt', 'iron').sell).toBeGreaterThan(localQuote(state, 'salt', 'harbor').buy)
  })

  it('边际收购价始终低于卖出后回购同一件的含税报价，区域声望只影响商店', () => {
    const state = fresh()
    const reference = marketReferencePrice(state, 'river_flax', 'home')
    state.regionalReputation.river = 100
    expect(marketReferencePrice(state, 'river_flax', 'home')).toBe(reference)
    for (const item of commodityIds) for (let stock = 0; stock < 48; stock++) {
      state.marketState.home[item] = stock
      const { sell } = localQuote(state, item)
      state.marketState.home[item]++
      const { buy } = localQuote(state, item)
      expect(sell).toBeGreaterThanOrEqual(1)
      expect(buy).toBeGreaterThan(sell)
      expect(buy).toBeLessThan(ITEMS[item].price * 5)
    }
  })

  it('供应分级的四个边界和关闭动态模拟的基准补货', () => {
    expect([24,25,59,60,139,140,199,200].map(n => supplyStatus(n, 100)))
      .toEqual(['严重短缺','短缺','短缺','正常','正常','充足','充足','过剩'])
    const state = fresh(false)
    const stock = state.marketState.home.grain
    state.marketState.home.grain = 0
    advanceTime(state, day)
    expect(state.marketState.home.grain).toBe(stock)
    expect(state.commodityMarket).toBeUndefined()
  })

  it('同种子分段推进和一次推进产生完全相同的市场、战争和动态事件', () => {
    const single = newGame({ name: '商路', seed: 23, origin: 'scholar', worldMode: 'random', worldSize: 'small', initialChaos: 100 })
    const chunks = structuredClone(single)
    advanceTime(single, 31 * day)
    for (let i = 0; i < 31; i++) {
      advanceTime(chunks, 7)
      advanceTime(chunks, day - 7)
    }
    expect(chunks.marketState).toEqual(single.marketState)
    expect(chunks.commodityMarket).toEqual(single.commodityMarket)
    expect(chunks.warfare).toEqual(single.warfare)
    expect(chunks.worldSimulation).toEqual(single.worldSimulation)
  })
})

describe('商路事件、战时需求和战后复苏', () => {
  it.each([['harvest','grain',1.5], ['drought','grain',.4], ['mining_accident','cold_iron',.45]] as const)(
    '%s 只改变当地对应货物，重复初始化不叠加，期满后清除', (templateId, itemId, multiplier) => {
      const state = fresh()
      const duration = events.find(event => event.id === templateId)!.durationDays
      state.worldSimulation!.events.push({ templateId, id: 'world-1', nodeId: 'oak', status: 'active', startedHour: 0, expiresHour: duration * day, progress: 0 })
      state.worldSimulation!.nextEventId = 2
      const normal = townMarketFactors(state, 'oak', itemId)
      initializeWorldSimulation(state)
      initializeWorldSimulation(state)
      expect(worldNews(state, 'oak')[0].templateId).toBe(templateId)
      expect(townMarketFactors(state, 'oak', itemId).stock).toBeCloseTo(multiplier)
      expect(townMarketFactors(state, 'oak', 'potion')).toEqual(normal)
      expect(townMarketFactors(state, 'home', itemId)).toEqual(normal)
      for (const node of Object.keys(state.politics!.towns))
        state.worldSimulation!.cooldowns[node] = Object.fromEntries(events.map(data => [data.id, 99]))
      advanceTime(state, duration * day)
      expect(state.worldSimulation!.events[0].status).not.toBe('active')
      expect(townMarketFactors(state, 'oak', itemId)).toEqual(townMarketFactors(state, 'oak', 'potion'))
    })

  it('围城在当前城镇产生一次供给冲击，停战后以真实库存逐步复苏', () => {
    const state = fresh()
    expect(declareWar(state, 'tidal_league', 'oak_charter')).toBe(true)
    const war = currentWar(state, 'tidal_league', 'oak_charter')!
    Object.assign(war, { phase: 'active', siege: { townId: 'oak', fromId: 'port' } })
    const peace = structuredClone(state)
    delete peace.warfare
    const before = state.marketState.oak.grain
    expect(townMarketFactors(state, 'oak', 'grain').stock).toBe(.55)
    days(state, 9)
    days(peace, 9)
    expect(state.marketState.oak.grain).toBeLessThan(peace.marketState.oak.grain)
    expect(state.marketState.oak.grain).toBeLessThan(before)
    const low = state.marketState.oak.grain
    war.phase = 'ended'
    war.endedDay = 9
    delete war.siege
    days(state, 6)
    expect(state.marketState.oak.grain).toBeGreaterThan(low)
  })
})
