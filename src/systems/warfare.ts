import { clamp } from '../core/shared'
import type { GameState, ID } from '../core/types'
import { worldEdge, worldEdges } from '../world/access'
import { integerRoll, pick, randomStream, streamSeed, type Roll } from '../world/generation-rng'
import type { Country, PoliticalState } from '../world/politics-types'
import type { MilitaryState, Siege, War, WarfareState } from '../world/warfare-types'
import { changeTownOwner, diplomacyBetween, setDiplomacy } from './politics'
import { involves, samePair, WARFARE, warDay, warId, warSeed } from './warfare-rules'

const { military, battle, declaration } = WARFARE
const percent = (value: number) => clamp(Math.round(value), 0, 100)

function reserves(politics: PoliticalState, country: Country): MilitaryState {
  const towns = country.memberTownIds
  const average = towns.reduce((sum, id) => sum + politics.towns[id].garrisonStrength, 0) / towns.length
  return {
    strength: percent(military.baseStrength + towns.length * military.strengthPerTown + average * military.garrisonShare),
    manpower: percent(military.baseManpower + towns.length * military.manpowerPerTown),
    supplies: percent(military.baseSupplies + towns.length * military.suppliesPerTown),
    exhaustion: 0, mobilization: 0,
  }
}

function newWar(attackerId: ID, defenderId: ID, day: number): War {
  return {
    id: warId(day, attackerId, defenderId), attackerId, defenderId, startedDay: day,
    phase: 'mobilizing', captures: [], reports: [{ day, kind: 'declaration' }],
  }
}

export function initializeWarfare(state: GameState) {
  const politics = state.politics
  if (!politics || !state.worldSimulation || state.settings.dynamicWorld === false || state.warfare) return
  const day = warDay(state)
  const ledger: WarfareState = { version: 1, seed: warSeed(state), lastDay: day, forces: {}, wars: [], truces: [] }
  const countries = Object.keys(politics.countries).sort().map(id => politics.countries[id])
  for (const [index, country] of countries.entries()) {
    const leftId = country.id
    ledger.forces[leftId] = reserves(politics, country)
    // A P3 war can be remote or already cut off. Keep it, even if it cannot launch a siege.
    for (const { id: rightId } of countries.slice(index + 1)) {
      const status = country.diplomacy[rightId]?.status
      if (status === 'war') ledger.wars.push(newWar(leftId, rightId, day))
      if (status === 'truce') ledger.truces.push({ leftId, rightId, untilDay: day + WARFARE.truceDays })
    }
  }
  state.warfare = ledger
}

function ready(force: MilitaryState) {
  return force.exhaustion <= declaration.maxExhaustion &&
    Math.min(force.strength, force.manpower, force.supplies) >= declaration.readiness
}

function borders(state: GameState) {
  const { towns, countries } = state.politics!
  const fronts = []
  for (const { a, b } of worldEdges(state)) {
    const left = towns[a]?.ownerCountryId
    const right = towns[b]?.ownerCountryId
    if (!left || !right || left === right) continue
    if (countries[right].capitalNodeId !== b) fronts.push({ attackerId: left, defenderId: right, fromId: a, townId: b })
    if (countries[left].capitalNodeId !== a) fronts.push({ attackerId: right, defenderId: left, fromId: b, townId: a })
  }
  return fronts
}

function eligible(ledger: WarfareState, left: ID, right: ID) {
  const open = ledger.wars.filter(war => war.phase !== 'ended')
  return left !== right && open.length < declaration.maxWars &&
    !open.some(war => involves(war, left) || involves(war, right)) &&
    !ledger.truces.some(entry => samePair(entry.leftId, entry.rightId, left, right)) &&
    ready(ledger.forces[left]) && ready(ledger.forces[right])
}

function recordDeclaration(state: GameState, attackerId: ID, defenderId: ID) {
  const ledger = state.warfare!
  ledger.wars.push(newWar(attackerId, defenderId, ledger.lastDay))
  if (setDiplomacy(state, attackerId, defenderId, 'war')) return true
  ledger.wars.pop()
  return false
}

// Both explicit simulation scenarios and the daily AI must have a legal launch point.
export function declareWar(state: GameState, attackerId: ID, defenderId: ID) {
  const ledger = state.warfare
  if (!ledger || !state.politics || !state.worldSimulation || state.ending || state.settings.dynamicWorld === false ||
      !Object.hasOwn(ledger.forces, attackerId) || !Object.hasOwn(ledger.forces, defenderId) ||
      diplomacyBetween(state, attackerId, defenderId)?.status === 'friendly' ||
      !eligible(ledger, attackerId, defenderId) ||
      !borders(state).some(front => front.attackerId === attackerId && front.defenderId === defenderId)) return false
  return recordDeclaration(state, attackerId, defenderId)
}

function considerWar(state: GameState, roll: Roll) {
  const ledger = state.warfare!
  const candidates = new Map<string, { attackerId: ID; defenderId: ID }>()
  for (const { attackerId, defenderId } of borders(state)) {
    const relation = diplomacyBetween(state, attackerId, defenderId)
    if (relation?.status !== 'hostile' && relation?.status !== 'neutral') continue
    if (!eligible(ledger, attackerId, defenderId)) continue
    candidates.set(`${attackerId}:${defenderId}`, { attackerId, defenderId })
  }
  if (!candidates.size) return
  const { attackerId, defenderId } = pick([...candidates.values()], roll)
  const relation = diplomacyBetween(state, attackerId, defenderId)!
  const chance = relation.status === 'hostile' ? declaration.hostileChance : declaration.neutralChance
  if (roll() < chance * (1 - relation.attitude / 100)) recordDeclaration(state, attackerId, defenderId)
}

function updateForces(ledger: WarfareState, politics: PoliticalState) {
  for (const [id, force] of Object.entries(ledger.forces)) {
    const fighting = ledger.wars.some(war => (war.phase === 'mobilizing' || war.phase === 'active') && involves(war, id))
    if (!fighting) {
      const target = reserves(politics, politics.countries[id])
      for (const key of ['strength', 'manpower', 'supplies', 'exhaustion'] as const) {
        force[key] += clamp(target[key] - force[key], -military.peaceRecovery, military.peaceRecovery)
      }
      force.mobilization = percent(force.mobilization - military.demobilizationStep)
      continue
    }
    // Charge once per country and day, including imported countries fighting on two fronts.
    const besieging = ledger.wars.some(war => war.siege?.attackerId === id)
    const shortage = force.supplies <= military.shortage || force.manpower <= military.shortage
    force.mobilization = percent(force.mobilization + military.mobilizationStep)
    force.supplies = Math.max(military.reserveFloor, force.supplies - military.supplyCost)
    force.manpower = Math.max(military.reserveFloor, force.manpower - military.manpowerCost)
    force.strength = Math.max(military.reserveFloor, force.strength - (shortage ? military.dailyFatigue : military.manpowerCost))
    force.exhaustion = percent(force.exhaustion + military.dailyFatigue + (besieging ? battle.siegeFatigue : 0))
  }
}

function power(force: MilitaryState) {
  return force.strength * force.mobilization / 100 *
    (1 + (force.manpower + force.supplies - force.exhaustion) / 200)
}

function canAssault(state: GameState, war: War, siege: Siege) {
  const { towns, countries } = state.politics!
  const { attackerId, fromId, townId } = siege
  const enemy = war.attackerId === attackerId ? war.defenderId : war.attackerId
  return towns[fromId]?.ownerCountryId === attackerId && towns[townId]?.ownerCountryId === enemy &&
    countries[enemy].capitalNodeId !== townId && countries[enemy].memberTownIds.length > 1 &&
    Boolean(worldEdge(state, fromId, townId))
}

function startSiege(state: GameState, war: War, roll: Roll) {
  const ledger = state.warfare!
  const busy = new Set(ledger.wars.flatMap(other => other.siege ? [other.siege.fromId, other.siege.townId] : []))
  const candidates = borders(state).filter(front =>
    samePair(front.attackerId, front.defenderId, war.attackerId, war.defenderId) &&
    !busy.has(front.fromId) && !busy.has(front.townId) &&
    !war.captures.some(capture => capture.townId === front.townId) &&
    ledger.forces[front.attackerId].supplies > military.shortage)
  if (!candidates.length) return
  const { attackerId, fromId, townId } = pick(candidates, roll)
  const day = ledger.lastDay
  war.siege = { attackerId, fromId, townId, startedDay: day, progress: 0 }
  war.reports.push({ day, kind: 'siege', attackerId, townId })
}

function liftSiege(war: War, day: number) {
  if (!war.siege) return
  const { attackerId, townId } = war.siege
  war.reports.push({ kind: 'repelled', day, attackerId, townId })
  delete war.siege
}

function advanceSiege(state: GameState, war: War, roll: Roll) {
  const { forces, lastDay: day } = state.warfare!
  const siege = war.siege!
  const { attackerId, fromId, townId, startedDay } = siege
  if (!canAssault(state, war, siege) || forces[attackerId].supplies <= military.shortage) return liftSiege(war, day)
  const town = state.politics!.towns[townId]
  const defender = forces[town.ownerCountryId]
  const difference = power(forces[attackerId]) - power(defender)
  const change = battle.baseProgress + difference * battle.powerWeight - town.garrisonStrength * battle.garrisonWeight +
    integerRoll(roll, -battle.variation, battle.variation)
  siege.progress = Math.max(0, siege.progress + Math.min(battle.maxProgress, Math.round(change)))
  if (siege.progress >= 100 && changeTownOwner(state, townId, attackerId)) {
    war.captures.push({ day, startedDay, attackerId, fromId, townId })
    war.reports.push({ day, kind: 'capture', attackerId, townId })
    defender.exhaustion = percent(defender.exhaustion + battle.captureExhaustion)
    delete war.siege
  } else if (day - startedDay >= WARFARE.siegeDays) liftSiege(war, day)
}

function advanceWar(state: GameState, war: War, roll: Roll) {
  const { lastDay: day, forces } = state.warfare!
  const age = day - war.startedDay
  if (war.phase === 'mobilizing') {
    if (age >= WARFARE.mobilizationDays) {
      war.phase = 'active'
      war.reports.push({ day, kind: 'mobilized' })
    }
    return
  }
  if (war.phase === 'negotiating') {
    if (day - war.talksDay! >= WARFARE.talksDays) {
      war.phase = 'ended'
      war.endedDay = day
      war.reports.push({ day, kind: 'peace' })
      setDiplomacy(state, war.attackerId, war.defenderId, 'truce')
    }
    return
  }

  const ongoing = Boolean(war.siege)
  if (ongoing) advanceSiege(state, war, roll)
  const exhausted = [war.attackerId, war.defenderId].some(id => forces[id].exhaustion >= military.exhaustionLimit)
  const settle = age >= WARFARE.maxWarDays || exhausted || war.captures.length >= WARFARE.maxCaptures ||
    (!war.siege && roll() < battle.proposePeaceChance)
  if (age >= WARFARE.minWarDays && settle) {
    liftSiege(war, day)
    war.phase = 'negotiating'
    war.talksDay = day
    war.reports.push({ day, kind: 'talks' })
  } else if (!ongoing && war.captures.length < WARFARE.maxCaptures) startSiege(state, war, roll)
}

export function advanceWarfare(state: GameState) {
  const ledger = state.warfare
  if (!ledger || !state.politics || !state.worldSimulation || state.settings.dynamicWorld === false || state.ending) return
  const target = warDay(state)
  while (ledger.lastDay < target) {
    const day = ++ledger.lastDay
    // Deriving substreams by day and war isolates unrelated fronts, saves and player actions.
    const dailySeed = streamSeed(ledger.seed, String(day))
    for (const truce of ledger.truces.slice()) {
      if (day >= truce.untilDay) setDiplomacy(state, truce.leftId, truce.rightId, 'neutral')
    }
    updateForces(ledger, state.politics)
    for (const war of ledger.wars) {
      if (war.phase !== 'ended') advanceWar(state, war, randomStream(streamSeed(dailySeed, war.id)))
    }
    const expired = ledger.wars.filter(war => war.phase === 'ended').sort((a, b) => b.endedDay! - a.endedDay!)
      .slice(WARFARE.retainedWars)
    if (expired.length) ledger.wars = ledger.wars.filter(war => !expired.includes(war))
    considerWar(state, randomStream(streamSeed(dailySeed, 'declarations')))
  }
}
