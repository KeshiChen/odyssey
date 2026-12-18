import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import templates from '../src/content/world-events.json'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { GameState } from '../src/core/types'
import { changeTownOwner, countryAt, diplomacyBetween, setDiplomacy, validatePolitics } from '../src/systems/politics'
import { advanceWarfare, declareWar, initializeWarfare } from '../src/systems/warfare'
import { warNews } from '../src/systems/warfare-news'
import { currentWar, samePair, WARFARE } from '../src/systems/warfare-rules'
import { validateWarfare } from '../src/systems/warfare-validation'
import { advanceWorldSimulation, townConditions, worldNews } from '../src/systems/world-events'
import { worldEdge } from '../src/world/access'
import { legacyRandomGame } from './legacy-random'

const river = 'oak_charter'
const coast = 'tidal_league'
const north = 'iron_crown'
const south = 'oasis_compact'
const west = 'cedar_concord'
const DAY = BALANCE.time.hoursPerDay
const classic = (seed = 42) => newGame({ name: '望城', origin: 'warrior', seed, worldMode: 'classic' })

function tick(state: GameState, days = 1) {
  for (let i = 0; i < days; i++) {
    state.worldHour += DAY
    advanceWorldSimulation(state)
  }
}

describe('P4.1 自主战争与领土交接', () => {
  it('已有战争和停战各登记一次，无共同边界的初始战争不能隔空攻城', () => {
    const state = classic()
    const first = structuredClone(state)
    initializeWarfare(state)
    advanceWarfare(state)
    expect(state).toEqual(first)
    const ledger = state.warfare!
    expect(ledger.wars).toHaveLength(1)
    expect(ledger.truces).toHaveLength(2)
    const remote = currentWar(state, south, north)!
    expect(remote.phase).toBe('mobilizing')
    const reserves = structuredClone(ledger.forces[north])
    advanceTime(state, DAY - 1)
    expect(ledger.forces[north]).toEqual(reserves)
    advanceTime(state, 1)
    expect(ledger.forces[north].mobilization).toBeGreaterThan(0)
    expect(ledger.forces[north].supplies).toBeLessThan(reserves.supplies)
    expect(ledger.forces[north].manpower).toBeLessThan(reserves.manpower)
    expect(ledger.forces[north].exhaustion).toBeGreaterThan(0)
    tick(state, WARFARE.mobilizationDays - 1)
    expect(remote.phase).toBe('active')
    tick(state, WARFARE.maxWarDays + WARFARE.talksDays)
    expect(remote.phase).toBe('ended')
    expect(remote.reports.map(report => report.kind)).toEqual(['declaration', 'mobilized', 'talks', 'peace'])
    expect(remote.captures).toHaveLength(0)
    expect(validateWarfare(state)).toBe(true)
  })

  it('非法宣战不改动状态，地方停战事件、直接改写外交都不能越过议和', () => {
    const state = classic()
    const initial = structuredClone(state)
    for (const [left, right] of [[river, river], [river, west], [coast, west], [south, coast], [north, south], ['missing', river], [river, '__proto__']]) {
      expect(declareWar(state, left, right)).toBe(false)
    }
    expect(setDiplomacy(state, river, coast, 'war')).toBe(false)
    expect(state).toEqual(initial)
    expect(declareWar(state, river, coast)).toBe(true)
    expect(declareWar(state, coast, river)).toBe(false)
    for (const status of ['hostile', 'neutral', 'truce', 'friendly'] as const) {
      expect(setDiplomacy(state, coast, river, status)).toBe(false)
    }
    for (const id of Object.keys(state.politics!.towns)) {
      state.worldSimulation!.cooldowns[id] = Object.fromEntries(templates
        .filter(t => id !== 'port' || t.id !== 'armistice').map(t => [t.id, 4]))
    }
    state.worldSimulation!.rngState = 1
    tick(state)
    expect(diplomacyBetween(state, river, coast)?.status).toBe('war')
    expect(diplomacyBetween(state, coast, river)?.status).toBe('war')
    expect(state.worldSimulation!.events).toHaveLength(0)
    expect(validateWarfare(state)).toBe(true)
  })

  it('军务独立于主角、事件随机数与所在地点，逐日和跨日计算一致', () => {
    const a = classic()
    const b = structuredClone(a)
    b.rngState = 9876
    b.worldSimulation!.rngState = 1337
    b.location.nodeId = 'iron'
    const original = structuredClone(b)
    a.worldHour = 150 * DAY
    advanceWarfare(a)
    for (let i = 0; i < 150; i++) {
      b.worldHour += DAY
      advanceWarfare(b)
      advanceWarfare(b)
    }
    expect(a.warfare).toEqual(b.warfare)
    expect(a.politics).toEqual(b.politics)
    for (const key of ['worldSimulation', 'rngState', 'history', 'player', 'npcs', 'quests', 'gold', 'inventory'] as const) {
      expect(b[key]).toEqual(original[key])
    }
    expect(b.warfare!.wars.length).toBeGreaterThan(1)
  })

  it.each([
    ['classic', 42, 20, 10], ['legacy', 9, 16, 6], ['random', 1, 25, 9],
  ] as const)('%s 地图上只在旅店等待就会宣战、围城、易主并签约', (worldMode, seed, siegeDays, captureDays) => {
    const options = { name: '行云', origin: 'warrior', seed, worldSize: 'small', worldSeed: seed } as const
    let state = worldMode === 'legacy' ? legacyRandomGame(options) : newGame({ ...options, worldMode })
    const start = structuredClone(state)
    const wait = (days: number) => {
      const result = dispatch(state, { type: 'WAIT', days })
      if (!result.ok) throw new Error(result.error)
      state = result.state
    }
    wait(siegeDays)
    const war = state.warfare!.wars.find(item => item.siege)!
    expect(war.startedDay).toBeGreaterThan(0)
    expect(war.siege!.progress).toBeGreaterThan(0)
    const { fromId, townId, attackerId } = war.siege!
    expect(townConditions(state, townId)?.siege).toEqual(war.siege)
    const previousId = countryAt(state, townId)!.id
    expect(countryAt(state, fromId)?.id).toBe(attackerId)
    expect(previousId).not.toBe(attackerId)
    expect(worldEdge(state, fromId, townId)).toBeDefined()
    expect(worldNews(state, townId).some(news => news.templateId === 'warfare')).toBe(true)
    wait(captureDays)
    const talks = currentWar(state, attackerId, previousId)!
    expect(talks.phase).toBe('negotiating')
    expect(talks.siege).toBeUndefined()
    expect(townConditions(state, townId)?.siege).toBeUndefined()
    expect(talks.captures).toMatchObject([{ townId, fromId, attackerId }])
    expect(diplomacyBetween(state, attackerId, previousId)?.status).toBe('war')
    expect(countryAt(state, townId)?.id).toBe(attackerId)
    expect(state.politics!.countries[previousId].memberTownIds).not.toContain(townId)
    expect(state.politics!.countries[attackerId].memberTownIds.filter(id => id === townId)).toHaveLength(1)
    expect(warNews(state, townId)[0].kind).toBe('capture')
    expect(state.world).toEqual(start.world)
    for (const country of Object.values(start.politics!.countries)) {
      expect(countryAt(state, country.capitalNodeId)?.id).toBe(country.id)
    }
    wait(WARFARE.talksDays)
    expect(currentWar(state, attackerId, previousId)).toBeUndefined()
    expect(diplomacyBetween(state, attackerId, previousId)?.status).toBe('truce')
    expect(validatePolitics(state)).toBe(true)
    expect(validateWarfare(state)).toBe(true)
  })

  it('对峙中断补给或出发地易主时撤围，失去进攻依据的旧进度不能占领城镇', () => {
    for (const reason of ['shortage', 'lost']) {
      const state = classic(1)
      expect(declareWar(state, river, coast)).toBe(true)
      tick(state, WARFARE.mobilizationDays + 3)
      const war = currentWar(state, river, coast)!
      const { attackerId, townId, fromId } = war.siege!
      const previous = countryAt(state, townId)!.id
      if (reason === 'shortage') state.warfare!.forces[attackerId].supplies = WARFARE.military.shortage
      else expect(changeTownOwner(state, fromId, west)).toBe(true)
      tick(state)
      expect(war.siege).toBeUndefined()
      expect(war.reports.at(-1)?.kind).toBe('repelled')
      expect(countryAt(state, townId)?.id).toBe(previous)
      expect(validateWarfare(state)).toBe(true)
    }
  })

  it.each([1, 2])('种子 %i 的停战期内不能再战，期满后仍须考虑其他战线', seed => {
    const state = classic(seed)
    expect(declareWar(state, river, coast)).toBe(true)
    const war = currentWar(state, river, coast)!
    for (let i = 0; i < WARFARE.maxWarDays + WARFARE.talksDays && war.phase !== 'ended'; i++) tick(state)
    const armistice = state.warfare!.truces.find(t => samePair(t.leftId, t.rightId, river, coast))!
    expect(armistice.untilDay).toBe(war.endedDay! + WARFARE.truceDays)
    for (let days = 0; days < WARFARE.truceDays; days++) {
      expect(declareWar(state, coast, river)).toBe(false)
      expect(setDiplomacy(state, river, coast, 'neutral')).toBe(false)
      expect(diplomacyBetween(state, river, coast)?.status).toBe('truce')
      tick(state)
    }
    expect(state.warfare!.truces).not.toContain(armistice)
    expect(state.warfare!.forces[river].exhaustion).toBe(0)
    expect(diplomacyBetween(state, river, coast)?.status).toBe('neutral')
    // Seed 1 has another active front on the coast. Seed 2 has none.
    expect(Boolean(currentWar(state, coast, south))).toBe(seed === 1)
    expect(declareWar(state, river, coast)).toBe(seed === 2)
    expect(validateWarfare(state)).toBe(true)
  })

  it('数年战争仅保留有限战报和协定，国都与兵源始终保留', () => {
    const state = classic()
    const capitals = Object.values(state.politics!.countries).map(country => [country.id, country.capitalNodeId])
    for (let month = 0; month < 48; month++) {
      tick(state, BALANCE.time.daysPerMonth)
      const data = state.warfare!
      expect(data.wars.length).toBeLessThanOrEqual(WARFARE.retainedWars + WARFARE.declaration.maxWars)
      expect(data.wars.filter(war => war.phase === 'ended').length).toBeLessThanOrEqual(WARFARE.retainedWars)
      expect(validatePolitics(state)).toBe(true)
      expect(validateWarfare(state)).toBe(true)
      for (const [id, node] of capitals) {
        expect(countryAt(state, node)?.id).toBe(id)
        expect(Math.min(data.forces[id].strength, data.forces[id].supplies, data.forces[id].manpower))
          .toBeGreaterThanOrEqual(WARFARE.military.reserveFloor)
      }
    }
    expect(state.warfare!.wars.some(war => war.startedDay === 0)).toBe(false)
    expect(warNews(state).length).toBeLessThanOrEqual(24)
  })
})
