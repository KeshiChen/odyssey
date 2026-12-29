import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import worldEventTemplates from '../src/content/world-events.json'
import { localQuote, marketTransactionTax } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { advanceTime, refillMarkets } from '../src/core/time'
import type { GameState } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { countryAt, diplomacyBetween, setDiplomacy } from '../src/systems/politics'
import {
  advanceWorldSimulation, facilityUnavailable, initializeWorldSimulation, recordTownCrime, recordTownRecovery,
  recordTownTrade, townConditions, validateWorldSimulation, worldNews, worldRoadRisk,
} from '../src/systems/world-events'
import { worldEdge, worldEdges } from '../src/world/access'

const traveler = () => newGame({ name: '渡梁人', origin: 'warrior', seed: 172, dynamicWorld: true })
const hoursPerDay = BALANCE.time.hoursPerDay

function nextDay(state: GameState) {
  state.worldHour += hoursPerDay
  advanceWorldSimulation(state)
}

describe('P3 地方秩序与离屏事件', () => {
  it('区分治安和混乱，未发现的实际影响每日封顶，同一案件只进入一次', () => {
    const state = traveler()
    const home = state.politics!.towns.home
    Object.assign(home, { security: 70, unrest: 30, prosperity: 50, garrisonStrength: 50 })
    const simulation = state.worldSimulation!
    simulation.rngState = 10000
    const control = structuredClone(state)
    recordTownCrime(state, 'home', 3, 'fixture-case-1')
    recordTownCrime(state, 'home', 3, 'fixture-case-1')
    expect(simulation.pending.home.crime).toBe(3)
    recordTownCrime(state, 'home', 15, 'fixture-case-2')
    expect(simulation.pending.home.crime).toBe(8)

    nextDay(state)
    nextDay(control)
    expect(home.security).toBeCloseTo(control.politics!.towns.home.security - 8)
    expect(home.unrest).toBeCloseTo(control.politics!.towns.home.unrest + 0.24)
    expect(home.security + home.unrest).not.toBeCloseTo(100)
    expect(simulation.pending).toEqual({})
    expect(state.wanted).toEqual(control.wanted)
    expect(state.politics!.wanted).toEqual(control.politics!.wanted)
    const sameDay = structuredClone(state)
    advanceWorldSimulation(state)
    expect(state).toEqual(sameDay)
  })

  it('当地动向不需要玩家抵达，固定种子重现且全地图每日最多新增两个事件', () => {
    const left = traveler()
    const right = structuredClone(left)
    right.location.nodeId = 'frost'
    const initialRng = left.rngState
    for (let day = 1; day <= 160; day++) {
      nextDay(left)
      nextDay(right)
      expect(left.worldSimulation!.events.filter(event => event.startedHour === left.worldHour).length).toBeLessThanOrEqual(2)
    }
    expect(left.rngState).toBe(initialRng)
    expect(left.worldSimulation).toEqual(right.worldSimulation)
    expect(left.politics).toEqual(right.politics)
    expect(worldNews(left).some(event => event.nodeId !== 'home')).toBe(true)
    expect(left.worldSimulation!.events.some(event => event.status === 'expired' || event.status === 'resolved')).toBe(true)
    expect(left.history.filter(event => event.type === 'WorldEventStarted').some(event => event.locationId !== left.location.nodeId)).toBe(true)
    expect(validateWorldSimulation(JSON.parse(JSON.stringify(left)))).toBe(true)
    for (const id of Object.keys(left.politics!.towns)) {
      const town = townConditions(left, id)!
      expect(town.security).toBeGreaterThanOrEqual(0)
      expect(town.unrest).toBeLessThanOrEqual(100)
    }
  })

  it('十二类大事各自满足条件后真实开始，并改变对应城镇或外交状态', () => {
    type Template = (typeof worldEventTemplates)[number]
    expect(new Set(worldEventTemplates.map(event => event.id)).size).toBeGreaterThanOrEqual(12)
    for (const template of worldEventTemplates) {
      const state = traveler()
      const simulation = state.worldSimulation!
      const at = state.politics!.towns.oak
      const neighbors = worldEdges(state).flatMap(edge => edge.a === 'oak' ? [edge.b] : edge.b === 'oak' ? [edge.a] : [])
      const abroad = neighbors.find(id => Object.hasOwn(state.politics!.towns, id) &&
        state.politics!.towns[id].ownerCountryId !== at.ownerCountryId)!
      const when: Template['when'] = template.when
      Object.assign(at, {
        security: when.securityMin !== undefined ? when.securityMin + 9 : when.securityMax !== undefined ? when.securityMax - 9 : 62,
        unrest: when.unrestMin !== undefined ? when.unrestMin + 6 : when.unrestMax !== undefined ? when.unrestMax - 6 : 23,
        prosperity: 50, population: 500,
      })
      if (when.troubledNeighbor) state.politics!.towns[abroad].unrest = 65
      if (when.border) setDiplomacy(state, at.ownerCountryId, state.politics!.towns[abroad].ownerCountryId,
        when.border === 'hostile' ? 'hostile' : 'neutral')
      const priorDay = (when.months?.[0] ?? 1) * BALANCE.time.daysPerMonth - 3
      state.worldHour = priorDay * hoursPerDay
      simulation.lastDay = priorDay
      // This fixture starts on a chosen calendar date. Seed both simulations there,
      // without playing out a month of wars before the single event under test.
      delete state.warfare
      initializeWorldSimulation(state)
      simulation.rngState = 1
      if (when.recentTrouble) {
        simulation.events.push({ id: 'world-1', templateId: 'outbreak', nodeId: 'oak', status: 'resolved', progress: 4,
          startedHour: Math.max(0, priorDay - 7) * hoursPerDay, expiresHour: (priorDay + 2) * hoursPerDay,
          resolvedHour: (priorDay - 1) * hoursPerDay, resolution: '居民已经恢复。' })
        simulation.nextEventId = 2
      }
      for (const id of Object.keys(state.politics!.towns)) {
        simulation.cooldowns[id] = Object.fromEntries(worldEventTemplates.filter(event => id !== 'oak' || event.id !== template.id)
          .map(event => [event.id, priorDay + 2]))
      }
      const control = structuredClone(state)
      control.worldSimulation!.cooldowns.oak[template.id] = priorDay + 2
      nextDay(state)
      nextDay(control)
      expect(worldNews(state, 'oak')[0]?.templateId, template.id).toBe(template.id)
      expect(worldNews(state, 'oak')[0]?.status).toBe('active')
      expect(state.politics!.towns.oak, template.id).not.toEqual(control.politics!.towns.oak)
    }
  })

  it('歉收减少真实粮食库存、抬高物价，赈济扣粮并经商队完成恢复', () => {
    const state = traveler()
    // A struggling town needs player relief. Allow time for consumption to
    // drain the grain reserves, without automatic local self-help on day 3.
    Object.assign(state.politics!.towns.home, { security: 36, prosperity: 32 })
    const baseline = localQuote(state, 'grain').buy
    const baselineStock = state.marketState.home.grain
    const baseRisk = worldEdge(state, 'home', 'oak')!.risk
    state.worldSimulation!.events.push({
      id: 'world-1', templateId: 'failed_harvest', nodeId: 'home', status: 'active',
      startedHour: 0, expiresHour: 10 * hoursPerDay, progress: 0,
    })
    state.worldSimulation!.nextEventId = 2
    initializeWorldSimulation(state)
    refillMarkets(state)
    expect(state.marketState.home.grain).toBe(baselineStock)
    advanceTime(state, 4 * hoursPerDay)
    expect(state.marketState.home.grain).toBeLessThan(baselineStock)
    expect(localQuote(state, 'grain').buy).toBeGreaterThan(baseline)
    expect(worldRoadRisk(state, 'home', 'oak')).toBeGreaterThan(baseRisk)

    state.inventory.grain = 3
    const relieved = dispatch(state, { type: 'TOWN_RELIEF', mode: 'grain' })
    if (!relieved.ok) throw new Error(relieved.error)
    const updated = relieved.state
    expect(updated.inventory.grain ?? 0).toBe(0)
    expect(updated.worldHour).toBe(state.worldHour + 2)
    expect(updated.worldSimulation!.events[0].progress).toBe(3)
    expect(dispatch(updated, { type: 'TOWN_RELIEF', mode: 'grain' }).ok).toBe(false)
    const stored = new Map<string, string>()
    const storage = { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) }
    expect(saveGame('1', updated, false, storage).ok).toBe(true)
    const restored = loadGame('1', storage)
    if (!restored.ok) throw new Error(restored.error)
    const reloaded = restored.value.state
    expect(reloaded.worldSimulation).toEqual(updated.worldSimulation)
    recordTownRecovery(reloaded, 'home', 'convoy', 1, 'world-1')
    recordTownRecovery(updated, 'home', 'convoy', 1, 'world-1')
    expect(reloaded.worldSimulation).toEqual(updated.worldSimulation)
    expect(worldNews(updated, 'home').find(event => event.id === 'world-1')).toMatchObject({ status: 'resolved', progress: 4 })
    refillMarkets(updated)
    expect(updated.marketState.home.grain).toBeLessThan(baselineStock)
    advanceTime(updated, 5 * hoursPerDay)
    expect(updated.marketState.home.grain).toBeGreaterThanOrEqual(baselineStock)
    const snapshot = structuredClone(updated)
    recordTownRecovery(updated, 'home', 'convoy', 1, 'world-1')
    expect(updated).toEqual(snapshot)
  })

  it('边境事件只改变涉事道路，争端结束后才能为双方开启停战', () => {
    const state = traveler()
    const from = countryAt(state, 'oak')!.id
    const to = countryAt(state, 'iron')!.id
    setDiplomacy(state, from, to, 'hostile')
    const simulation = state.worldSimulation!
    simulation.events.push({ id: 'world-1', templateId: 'border_dispute', nodeId: 'oak', relatedNodeId: 'iron',
      status: 'active', startedHour: 0, expiresHour: 10 * hoursPerDay, progress: 0 })
    simulation.nextEventId = 2
    const inland = worldEdge(state, 'oak', 'home')!.risk
    const border = worldEdge(state, 'oak', 'iron')!.risk
    expect(worldRoadRisk(state, 'oak', 'home')).toBe(inland)
    expect(worldRoadRisk(state, 'oak', 'iron')).toBeGreaterThan(border)
    const malformed = structuredClone(state)
    malformed.worldSimulation!.events[0].relatedNodeId = 'frost'
    expect(validateWorldSimulation(malformed)).toBe(false)

    simulation.rngState = 1
    for (const id of Object.keys(state.politics!.towns)) {
      simulation.cooldowns[id] = Object.fromEntries(worldEventTemplates
        .filter(event => id !== 'oak' || event.id !== 'armistice').map(event => [event.id, 20]))
    }
    for (let day = 0; day < 9; day++) nextDay(state)
    expect(diplomacyBetween(state, from, to)?.status).toBe('hostile')
    expect(simulation.events).toHaveLength(1)
    nextDay(state)
    expect(simulation.events[0].status).toBe('expired')
    expect(simulation.events[1]?.templateId).toBe('armistice')
    expect(diplomacyBetween(state, from, to)?.status).toBe('truce')
    expect(diplomacyBetween(state, to, from)?.status).toBe('truce')
  })

  it('协助巡守和鼓动抗议改变秩序倾向，而善恶留给实际道德行为', () => {
    const state = traveler()
    const result = dispatch(state, { type: 'TOWN_RELIEF', mode: 'agitation' })
    if (!result.ok) throw new Error(result.error)
    expect(result.state.alignment).toBe(state.alignment)
    expect(result.state.politics!.orderChaos).toBeLessThan(state.politics!.orderChaos)
    expect(result.state.politics!.towns.home.unrest).toBeGreaterThan(state.politics!.towns.home.unrest)
    expect(result.state.politics!.towns.home.security).toBeLessThan(state.politics!.towns.home.security)
  })

  it('临时停课按期解除，补给与休息一直可用，损坏模拟结构被拒绝', () => {
    const state = traveler()
    state.worldSimulation!.events.push({
      id: 'world-1', templateId: 'outbreak', nodeId: 'oak', status: 'active',
      startedHour: 0, expiresHour: 9 * hoursPerDay, progress: 0,
    })
    state.worldSimulation!.nextEventId = 2
    state.worldSimulation!.cooldowns.oak = { outbreak: 42 }
    expect(facilityUnavailable(state, 'oak', 'training')).toContain('暂停')
    expect(facilityUnavailable(state, 'oak', 'inn')).toBeUndefined()
    expect(facilityUnavailable(state, 'oak', 'shop')).toBeUndefined()
    const corrupted = structuredClone(state)
    corrupted.worldSimulation!.events[0].nodeId = 'unreachable'
    expect(validateWorldSimulation(corrupted)).toBe(false)

    for (let day = 0; day < 9; day++) nextDay(state)
    expect(state.worldSimulation!.events.find(event => event.id === 'world-1')?.status).toBe('expired')
    expect(facilityUnavailable(state, 'oak', 'training')).toBeUndefined()
  })

  it('正式交易的税收入库并有每日繁荣上限，随机地图使用快照货源', () => {
    const state = traveler()
    state.location.nodeId = 'iron'
    state.gold = 500
    const treasury = countryAt(state, 'iron')!.treasury
    const quote = localQuote(state, 'iron_sword')
    const tax = marketTransactionTax(state, 'iron_sword', 'buy')
    expect(tax).toBeGreaterThan(0)
    const purchased = dispatch(state, { type: 'BUY_ITEM', itemId: 'iron_sword' })
    if (!purchased.ok) throw new Error(purchased.error)
    expect(purchased.state.gold).toBe(state.gold - quote.buy)
    expect(countryAt(purchased.state, 'iron')!.treasury).toBe(treasury + tax)
    const before = purchased.state.politics!.towns.iron.prosperity
    for (let step = 0; step < 10; step++) recordTownTrade(purchased.state, 'iron', 1000)
    expect(purchased.state.politics!.towns.iron.prosperity - before).toBeLessThanOrEqual(2.00000001)

    const generated = newGame({ name: '渡梁人', origin: 'warrior', seed: 72, worldMode: 'random', worldSize: 'small', worldSeed: 72 })
    const world = generated.world!
    expect(world).toBeDefined()
    expect(generated.worldSimulation!.rngState).toBe(world.streamSeeds.events)
    expect(generated.marketState[world.startNodeId]).toEqual(world.marketStock[world.startNodeId])
    expect(generated.marketState.home).toBeUndefined()
    expect(generated.marketState[world.startNodeId].potion).toBeGreaterThan(0)
    expect(ITEMS[Object.keys(generated.marketState[world.startNodeId])[0]]).toBeDefined()
  })
})
