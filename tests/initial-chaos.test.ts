import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { validateGameState } from '../src/persistence/validate'
import { diplomacyBetween, initializePolitics } from '../src/systems/politics'
import { offeredQuests } from '../src/systems/quests'
import { travelQuote } from '../src/systems/travel'
import { initializeWarfare } from '../src/systems/warfare'
import { samePair, WARFARE, warFronts } from '../src/systems/warfare-rules'
import { initializeWorldSimulation, worldNews, worldRoadRisk } from '../src/systems/world-events'
import { chaosBand, initialRelations } from '../src/world/initial-chaos'
import type { WorldSize } from '../src/world/world-types'

const day = BALANCE.time.hoursPerDay
const options = { name: '青禾', origin: 'warrior', worldMode: 'random', worldSeed: 42, worldSize: 'small' } as const
const start = (initialChaos: number, worldSeed = 42, worldSize: WorldSize = 'small') =>
  newGame({ ...options, initialChaos, worldSeed, worldSize })

function townTotal(state: GameState, key: 'security' | 'unrest' | 'prosperity') {
  return Object.values(state.politics!.towns).reduce((total, town) => total + town[key], 0)
}

function measurements(state: GameState) {
  const risk = state.world!.edges.reduce((sum, { a, b }) => sum + worldRoadRisk(state, a, b), 0)
  const stock = Object.keys(state.politics!.towns).flatMap(id => Object.values(state.marketState[id]))
  expect(Math.min(...stock)).toBeGreaterThanOrEqual(1)
  return {
    security: townTotal(state, 'security'), unrest: townTotal(state, 'unrest'), prosperity: townTotal(state, 'prosperity'),
    risk, stock: stock.reduce((a, b) => a + b, 0),
  }
}

describe('P4.1.1 随机世界初始混乱度', () => {
  it('七档覆盖所有整数，省略时等同 50，拒绝越界、非整数和非数值', () => {
    const bands = [
      [0, 0, '太平盛世'], [1, 20, '和平'], [21, 40, '安定'], [41, 60, '动荡'],
      [61, 80, '混乱'], [81, 99, '乱世'], [100, 100, '天下大乱'],
    ] as const
    for (const [min, max, label] of bands) {
      for (let n = min; n <= max; n++) expect(chaosBand(n).label).toBe(label)
    }
    expect(newGame(options)).toEqual(start(50))
    for (const value of [-1, 101, 50.1, NaN, Infinity, null, true, '0']) {
      expect(() => start(value as number)).toThrow('初始混乱度')
    }
  })

  it('同种子和混乱度可复现，角色种子不改变外交，初始战争只登记一次', () => {
    const first = start(74)
    expect(start(74)).toEqual(first)
    const other = newGame({ ...options, initialChaos: 74, seed: 330 })
    expect(first.politics).toEqual(other.politics)
    expect(first.warfare).toEqual(other.warfare)
    const before = structuredClone(first)
    initializePolitics(first)
    initializeWorldSimulation(first)
    initializeWarfare(first)
    expect(first).toEqual(before)
  })

  it.each(['small', 'standard', 'large'] as const)('%s 地图的地形、道路、原始货源、居民和各随机流保持独立', size => {
    const peaceful = start(0, 0, size)
    const ordinary = start(50, 0, size)
    const turmoil = start(100, 0, size)
    for (const game of [peaceful, ordinary, turmoil]) {
      expect(game.world).toEqual({ ...ordinary.world, initialChaos: game.world!.initialChaos })
      expect(game.npcs).toEqual(ordinary.npcs)
      expect(game.rngState).toBe(ordinary.rngState)
      expect(game.worldSimulation!.rngState).toBe(ordinary.worldSimulation!.rngState)
      expect(game.warfare!.seed).toBe(ordinary.warfare!.seed)
      expect(game.politics!.identities).toEqual(ordinary.politics!.identities)
      expect(game.politics!.orderChaos).toBe(0)
      expect(game.marketState.blackmarket).toEqual(ordinary.marketState.blackmarket)
      expect(validateGameState(game)).toBe(true)
    }
    const [low, mid, high] = [peaceful, ordinary, turmoil].map(measurements)
    for (const key of ['security', 'prosperity', 'stock'] as const) {
      expect(low[key]).toBeGreaterThan(mid[key])
      expect(mid[key]).toBeGreaterThan(high[key])
    }
    for (const key of ['unrest', 'risk'] as const) {
      expect(low[key]).toBeLessThan(mid[key])
      expect(mid[key]).toBeLessThan(high[key])
    }
  })

  it('不同种子会产生不同外交，增大混乱度只会提高初始交战机会，每国限一场', () => {
    const state = start(0)
    const countries = Object.keys(state.politics!.countries)
    const fronts = warFronts(state)
    const totals = Array(101).fill(0)
    const conflicts = new Set<string>()
    for (let seed = 1; seed <= 24; seed++) {
      let previous: string[] = []
      for (let level = 0; level <= 100; level++) {
        const pairs = initialRelations(level, seed, countries, fronts, WARFARE.declaration.maxWars)
        const wars = pairs.filter(pair => pair.status === 'war')
        const keys = wars.map(pair => pair.left + '/' + pair.right)
        expect(keys).toEqual(expect.arrayContaining(previous))
        expect(new Set(wars.flatMap(pair => [pair.left, pair.right])).size).toBe(2 * wars.length)
        expect(wars.length).toBeLessThanOrEqual(WARFARE.declaration.maxWars)
        if (level === 50 && keys.length) conflicts.add(keys[0])
        totals[level] += wars.length
        previous = keys
      }
    }
    expect(totals[40]).toBe(0)
    expect(totals[50]).toBeGreaterThan(0)
    expect(totals[50]).toBeLessThan(24)
    expect(totals[75]).toBeGreaterThan(totals[50])
    expect(totals[100]).toBe(48)
    expect(conflicts.size).toBeGreaterThan(1)
  })

  it('太平盛世无敌对和战争，天下大乱优先选择两条独立战线并同步外交、战报和围城', () => {
    const peaceful = start(0)
    expect(peaceful.warfare!.wars).toHaveLength(0)
    expect(Object.values(peaceful.politics!.countries).every(country =>
      Object.values(country.diplomacy).every(relation => relation.status === 'friendly'))).toBe(true)
    const state = start(100)
    const fronts = warFronts(state)
    expect(state.warfare!.wars).toHaveLength(2)
    expect(worldNews(state).filter(news => news.templateId === 'warfare')).toHaveLength(2)
    for (const { attackerId, defenderId, phase, startedDay } of state.warfare!.wars) {
      expect(phase).toBe('mobilizing')
      expect(startedDay).toBe(0)
      expect(fronts.some(f => samePair(f.attackerId, f.defenderId, attackerId, defenderId))).toBe(true)
      expect(diplomacyBetween(state, attackerId, defenderId)?.status).toBe('war')
      expect(diplomacyBetween(state, attackerId, defenderId)).toEqual(diplomacyBetween(state, defenderId, attackerId))
    }
    advanceTime(state, day * (WARFARE.mobilizationDays + 1))
    expect(state.warfare!.wars.every(war => war.siege)).toBe(true)
    expect(validateGameState(state)).toBe(true)
  })

  it('孤立战线无合法进攻目标时只动员和议和，不能跨过迷宫攻城', () => {
    const state = start(100, 0)
    const fronts = warFronts(state)
    const remote = state.warfare!.wars.find(war =>
      !fronts.some(f => samePair(f.attackerId, f.defenderId, war.attackerId, war.defenderId)))!
    expect(remote).toBeDefined()
    advanceTime(state, (WARFARE.maxWarDays + WARFARE.talksDays) * day)
    expect(remote.phase).toBe('ended')
    expect(remote.reports.map(report => report.kind)).not.toContain('siege')
    expect(remote.captures).toHaveLength(0)
  })

  it('开局补货不会重复加成，当前治安转差时巡防效果消失，清除压力可恢复道路', () => {
    const calm = start(0)
    const edge = calm.world!.edges.find(({ a, b, risk }) => risk > 0 && calm.politics!.towns[a] && calm.politics!.towns[b])!
    const { a, b, risk } = edge
    expect(worldRoadRisk(calm, a, b)).toBeLessThan(risk)
    const town = calm.politics!.towns[a]
    town.security = 40
    expect(worldRoadRisk(calm, a, b)).toBeGreaterThan(risk)
    town.security = 65
    expect(worldRoadRisk(calm, a, b)).toBe(risk)
    const startTown = calm.politics!.towns[calm.location.nodeId]
    expect(startTown.marketModifiers.worldStock).toBeGreaterThan(1)
    calm.worldSimulation!.rngState = 10000
    advanceTime(calm, day)
    expect(startTown.marketModifiers.worldStock).toBe(1)
  })

  it('初始值不锁定一年后的局势，和平世界也能开战，乱世也会休战和恢复', () => {
    const peace = start(0)
    const chaos = start(100)
    const before = measurements(chaos)
    const firstWars = [...chaos.warfare!.wars]
    for (const state of [peace, chaos]) {
      advanceTime(state, BALANCE.time.daysPerYear * day)
      expect(validateGameState(state)).toBe(true)
    }
    expect(peace.warfare!.wars.length).toBeGreaterThan(0)
    expect(firstWars.every(war => war.phase === 'ended')).toBe(true)
    const after = measurements(chaos)
    expect(after.security).toBeGreaterThan(before.security)
    expect(after.prosperity).toBeGreaterThan(before.prosperity)
    expect(after.stock).toBeGreaterThan(before.stock)
  })

  it('最高混乱度起步线路可通行，有首封驿信、补给和满足采购数量的货源', () => {
    let state = start(100)
    const { originNodeId, targetNodeId } = state.world!.starterDelivery
    const starter = offeredQuests(state).find(q => q.templateId === 'delivery' && q.targetNodeId === targetNodeId)!
    expect(travelQuote(state, targetNodeId)).toMatchObject({ risk: 0, blocked: undefined })
    expect(state.marketState[originNodeId].potion).toBeGreaterThan(0)
    const purchases = Object.values(state.quests).filter(q => q.templateId === 'purchase')
    expect(purchases.length).toBeGreaterThan(0)
    for (const q of purchases) expect(state.marketState[q.targetNodeId][q.itemId!]).toBeGreaterThanOrEqual(q.quantity!)
    const play = (command: Command) => {
      const step = dispatch(state, command)
      if (!step.ok) throw new Error(step.error)
      state = step.state
    }
    play({ type: 'ACCEPT_QUEST', questId: starter.id })
    play({ type: 'TRAVEL_TO', nodeId: targetNodeId })
    play({ type: 'DELIVER_QUEST_ITEM', questId: starter.id })
    play({ type: 'TRAVEL_TO', nodeId: originNodeId })
    play({ type: 'REPORT_QUEST', questId: starter.id })
    expect(state.quests[starter.id].status).toBe('reported')
  })
})
