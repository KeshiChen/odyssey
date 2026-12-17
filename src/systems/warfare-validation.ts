import type { GameState, ID } from '../core/types'
import { worldEdge } from '../world/access'
import { NATIONS } from '../world/politics-content'
import type { Front, War, WarReport, WarfareState } from '../world/warfare-types'
import { involves, WARFARE, warDay, warId, warSeed } from './warfare-rules'

const nations = Object.values(NATIONS).map(nation => nation.id)
const maxPairs = nations.length * (nations.length - 1) / 2
const metrics = ['strength', 'manpower', 'supplies', 'mobilization', 'exhaustion'] as const
const frontKeys = ['attackerId', 'fromId', 'townId', 'startedDay']

function fields(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return (proto === Object.prototype || proto === null) && Object.keys(value).every(key => keys.includes(key))
}

function integer(value: number, min: number, max: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max
}

function pair(a: ID, b: ID) {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

function validPair(a: ID, b: ID) {
  return a !== b && nations.includes(a) && nations.includes(b)
}

function validFront(state: GameState, front: Front, report: WarReport) {
  const { countries, towns } = state.politics!
  return front.attackerId === report.attackerId && front.townId === report.townId &&
    front.startedDay === report.day && typeof front.fromId === 'string' && Object.hasOwn(towns, front.fromId) &&
    !nations.some(id => id !== front.attackerId && countries[id].capitalNodeId === front.fromId) &&
    Boolean(worldEdge(state, front.fromId, front.townId))
}

// Replay the bounded report sequence. Each successful assault accounts for exactly
// one ownership transfer, and only the final assault can still be in progress.
function validWar(state: GameState, war: War, day: number) {
  if (!fields(war, ['id', 'attackerId', 'defenderId', 'phase', 'startedDay', 'talksDay', 'endedDay', 'siege', 'captures', 'reports']) ||
      !validPair(war.attackerId, war.defenderId) || !integer(war.startedDay, 0, day) ||
      war.id !== warId(war.startedDay, war.attackerId, war.defenderId) ||
      !Array.isArray(war.captures) || war.captures.length > WARFARE.maxCaptures ||
      !Array.isArray(war.reports) || war.reports.length > 4 + 2 * WARFARE.maxWarDays) return false

  const { startedDay, talksDay, endedDay, reports, siege } = war
  const mobilized = startedDay + WARFARE.mobilizationDays
  const deadline = startedDay + WARFARE.maxWarDays
  if (talksDay === undefined) {
    if (day >= deadline || endedDay !== undefined) return false
  } else {
    if (!integer(talksDay, startedDay + WARFARE.minWarDays, Math.min(day, deadline))) return false
    const peaceDay = talksDay + WARFARE.talksDays
    if (endedDay !== (day >= peaceDay ? peaceDay : undefined)) return false
  }
  const phase = endedDay !== undefined ? 'ended' : talksDay !== undefined ? 'negotiating' :
    day >= mobilized ? 'active' : 'mobilizing'
  if (phase !== war.phase || (siege !== undefined && phase !== 'active')) return false

  let index = 0
  function milestone(kind: WarReport['kind'], date: number) {
    const report = reports[index++]
    return fields(report, ['kind', 'day']) && report.kind === kind && report.day === date
  }
  if (!milestone('declaration', startedDay) || (day >= mobilized && !milestone('mobilized', mobilized))) return false

  const { towns, countries } = state.politics!
  const captured = new Set<ID>()
  let lastAction = mobilized
  let open = false
  while (reports[index]?.kind === 'siege') {
    const start = reports[index++]
    const { attackerId, townId } = start
    if (!fields(start, ['kind', 'day', 'attackerId', 'townId']) ||
        !integer(start.day, lastAction + 1, talksDay ?? day) ||
        !attackerId || !involves(war, attackerId) || typeof townId !== 'string' || !Object.hasOwn(towns, townId) ||
        nations.some(id => countries[id].capitalNodeId === townId) ||
        captured.has(townId) || captured.size >= WARFARE.maxCaptures) return false
    if (index === reports.length) {
      const defender = war.attackerId === attackerId ? war.defenderId : war.attackerId
      if (!siege || !fields(siege, [...frontKeys, 'progress']) || !validFront(state, siege, start) ||
          !integer(siege.progress, 0, Math.min(99, (day - start.day) * WARFARE.battle.maxProgress)) ||
          day - start.day >= WARFARE.siegeDays || towns[siege.fromId]?.ownerCountryId !== attackerId ||
          towns[townId]?.ownerCountryId !== defender) return false
      open = true
      break
    }
    const result = reports[index++]
    if (!fields(result, ['kind', 'day', 'attackerId', 'townId']) ||
        !integer(result.day, start.day + 1, Math.min(talksDay ?? day, start.day + WARFARE.siegeDays)) ||
        result.attackerId !== attackerId || result.townId !== townId) return false
    if (result.kind === 'capture') {
      const record = war.captures[captured.size]
      if (!fields(record, [...frontKeys, 'day']) || record.day !== result.day ||
          (result.day - start.day) * WARFARE.battle.maxProgress < 100 || !validFront(state, record, start)) return false
      captured.add(townId)
    } else if (result.kind !== 'repelled') return false
    lastAction = result.day
  }
  if (open !== (siege !== undefined) || captured.size !== war.captures.length) return false
  if (captured.size === WARFARE.maxCaptures && day >= startedDay + WARFARE.minWarDays &&
      talksDay !== Math.max(lastAction, startedDay + WARFARE.minWarDays)) return false
  if (talksDay !== undefined && !milestone('talks', talksDay)) return false
  if (endedDay !== undefined && !milestone('peace', endedDay)) return false
  return index === reports.length
}

function validDiplomacy(state: GameState, data: WarfareState) {
  const { countries } = state.politics!
  const day = data.lastDay
  const until = new Map<string, number>()
  for (const truce of data.truces) {
    if (!fields(truce, ['leftId', 'rightId', 'untilDay']) || !validPair(truce.leftId, truce.rightId) ||
        !integer(truce.untilDay, day + 1, day + WARFARE.truceDays)) return false
    const key = pair(truce.leftId, truce.rightId)
    if (until.has(key)) return false
    until.set(key, truce.untilDay)
  }

  const nextWar = new Map<string, number>()
  const contested = new Set<ID>()
  let ended = 0
  let previousDay = 0
  for (const [index, war] of data.wars.entries()) {
    if (!validWar(state, war, day) || war.startedDay < previousDay) return false
    // On migration all existing diplomatic wars begin together, even if a
    // country already has multiple fronts. Later declarations obey normal limits.
    if (war.startedDay > data.wars[0].startedDay) {
      const active = data.wars.slice(0, index).filter(other => other.endedDay === undefined || other.endedDay > war.startedDay)
      if (active.length >= WARFARE.declaration.maxWars ||
          active.some(other => involves(other, war.attackerId) || involves(other, war.defenderId))) return false
    }
    previousDay = war.startedDay
    const key = pair(war.attackerId, war.defenderId)
    if (war.startedDay < (nextWar.get(key) ?? 0)) return false
    if (war.endedDay !== undefined) {
      if (++ended > WARFARE.retainedWars) return false
      const expires = war.endedDay + WARFARE.truceDays
      if (expires > day && until.get(key) !== expires) return false
      nextWar.set(key, expires)
    } else {
      if (until.has(key)) return false
      nextWar.set(key, Infinity)
      if (war.siege) {
        if (contested.has(war.siege.townId) || contested.has(war.siege.fromId)) return false
        contested.add(war.siege.townId)
        contested.add(war.siege.fromId)
      }
    }
  }

  for (const id of nations) {
    const country = countries[id]
    if (country.id !== id || !fields(country.diplomacy, nations) || Object.hasOwn(country.diplomacy, id)) return false
    for (const otherId of nations) {
      if (otherId === id) continue
      const key = pair(id, otherId)
      const relation = country.diplomacy[otherId]
      const reverse = countries[otherId].diplomacy?.[id]
      if (!relation || !reverse || relation.status !== reverse.status || relation.attitude !== reverse.attitude ||
          (relation.status === 'war') !== (nextWar.get(key) === Infinity) ||
          (relation.status === 'truce') !== until.has(key)) return false
    }
  }
  return true
}

export function validateWarfare(state: GameState): boolean {
  const { warfare, politics, worldSimulation, settings } = state
  if (!worldSimulation || !politics) {
    return worldSimulation === undefined && politics === undefined && warfare === undefined && !settings?.dynamicWorld
  }
  if (settings?.dynamicWorld === false || !warfare ||
      !fields(warfare, ['version', 'seed', 'lastDay', 'forces', 'wars', 'truces']) || warfare.version !== 1 ||
      warfare.seed !== warSeed(state) || warfare.lastDay !== warDay(state) ||
      !integer(warfare.lastDay, 0, Number.MAX_SAFE_INTEGER) || !integer(worldSimulation.lastDay, 0, warfare.lastDay) ||
      !fields(politics.countries, nations) || !politics.towns || !fields(warfare.forces, nations) ||
      !Array.isArray(warfare.wars) || warfare.wars.length > WARFARE.retainedWars + maxPairs ||
      !Array.isArray(warfare.truces) || warfare.truces.length > maxPairs) return false
  for (const id of nations) {
    const force = warfare.forces[id]
    const capital = politics.countries[id]?.capitalNodeId
    if (typeof capital !== 'string' || politics.towns[capital]?.ownerCountryId !== id ||
        !fields(force, metrics) || !metrics.every(metric => integer(force[metric], 0, 100))) return false
  }
  return validDiplomacy(state, warfare)
}
