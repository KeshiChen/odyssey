import { BALANCE } from '../content/catalog'
import { creatureProfile, rollEncounter } from '../content/ecology'
import { personalGold, setPersonalGold } from '../core/party-property'
import { moveQuestGuests } from '../core/quest-guests'
import { clamp, countItem, log, random, REGION_NAME, removeItem, town } from '../core/shared'
import { advanceTime, nextTimeBoundary } from '../core/time'
import type { Actor, GameState, ID, Segment } from '../core/types'
import { worldEdge, worldNode, worldShortestPath } from '../world/access'
import { fightGuards, startCombat } from './combat'
import { borderQuote, borderRestriction, guardResponseSize, settleBorder, wantedAt } from './law'
import { beginMeetings, nextCrossing, openNextMeeting } from './road-encounters'
import { beginRoadMerchant } from './road-merchants'
import { isNpcVisible, knownNpcIds, observeNpc } from './npc-intelligence'
import { canPayShared, payShared, rewardParticipants } from './party-rewards'
import { countryAt } from './politics'
import { finishEscort, nextEscortQuest, offerNightWatcher } from './quests'
import { payTownFine, townFine } from './town-fines'
import { recordTraitEvent } from './trait-events'
import { partyTraitEffect, traitEffect } from './traits'
import { townConditions, worldRoadRisk } from './world-events'

// Keep fractions in hundredths. Rounding 2 G × 80% independently each day
// would erase the discount, and splitting the route must not improve it.
function travelExpense(actor: Actor, days: number) {
  const hundredths = (actor.travelCostFraction ?? 0) + days * BALANCE.travel.goldPerPersonDay * (100 + traitEffect(actor, 'travelCost'))
  return { gold: Math.floor(hundredths / 100), fraction: hundredths % 100 }
}

function partyRoadRisk(base: number, navigation: number) {
  return clamp(base * (1 + navigation / 100), 0, BALANCE.travel.partyRiskLimit)
}

export function travelQuote(state: GameState, nodeId: ID) {
  const origin = state.location.nodeId
  const accessible = worldShortestPath(state, origin, nodeId, state.politics ? (from, to) => !borderRestriction(state, from, to) : undefined)
  const plan = accessible ?? worldShortestPath(state, origin, nodeId)
  if (!plan) return null
  const travellers = rewardParticipants(state)
  const navigation = partyTraitEffect(travellers, 'roadRisk')
  const expenses = travellers.map(actor => {
    const elapsed = state.npcs[actor.id]?.roadHours ?? state.travelRemainder
    const days = Math.floor((elapsed + plan.hours) / BALANCE.time.hoursPerDay)
    return { actorId: actor.id, name: actor.name, gold: travelExpense(actor, days).gold }
  })
  const costs = expenses.map(entry => entry.gold)
  const perPersonGold = expenses.find(entry => entry.actorId === state.player.id)?.gold ?? 0
  const crossings = plan.path.slice(1).map((to, index) => borderQuote(state, plan.path[index], to))
  const borderGold = crossings.reduce((sum, border) => sum + border.duty, 0)
  const blocked = accessible ? undefined : crossings.find(border => border.blocked)?.blocked
  const risk = plan.path.slice(1).reduce((total, to, index) => {
    const from = plan.path[index]
    return total + (1 - total) * partyRoadRisk(worldRoadRisk(state, from, to), navigation)
  }, 0)
  return {
    ...plan, risk, navigation, expenses, borderGold, blocked, gold: costs.reduce((sum, amount) => sum + amount, borderGold),
    perPersonGold, minPerPersonGold: Math.min(...costs), maxPerPersonGold: Math.max(...costs),
  }
}

// Existing party members share the old travel clock. Road recruits join
// partway through the day, so their own clock starts at the point of contact.
function chargeMovement(state: GameState, hours: number) {
  const { fatiguePerDay, fatigueIfPoor } = BALANCE.travel
  const { hoursPerDay } = BALANCE.time
  const unpaid: string[] = []
  for (const actor of rewardParticipants(state)) {
    const npc = state.npcs[actor.id]
    const elapsed = (npc?.roadHours ?? state.travelRemainder) + hours
    if (npc?.roadHours !== undefined) npc.roadHours = elapsed % hoursPerDay
    if (elapsed < hoursPerDay) continue
    const wallet = personalGold(state, actor.id)
    const { gold, fraction } = travelExpense(actor, 1)
    const enough = wallet >= gold
    if (enough) setPersonalGold(state, actor.id, wallet - gold)
    else unpaid.push(actor.name)
    if (fraction) actor.travelCostFraction = fraction
    else delete actor.travelCostFraction
    const fatigue = (actor.travelFatigueFraction ?? 0) + (enough ? fatiguePerDay : fatigueIfPoor) * (100 + traitEffect(actor, 'travelFatigue'))
    actor.fatigue = clamp(actor.fatigue + Math.floor(fatigue / 100), 0, 100)
    if (fatigue % 100 && actor.fatigue < 100) actor.travelFatigueFraction = fatigue % 100
    else delete actor.travelFatigueFraction
    recordTraitEvent(state, actor, 'journey')
  }
  state.travelRemainder = (state.travelRemainder + hours) % hoursPerDay
  if (unpaid.length) log(state, 'TravelFatigue', `${unpaid.join('、')}付不起当天的旅费，脚步变得沉重。`)
}

export function roadEncounterDanger(from: ID, to: ID, risk: number, state: Pick<GameState, 'world'> = {}) {
  return Math.max(worldNode(state, from).danger, worldNode(state, to).danger,
    1 + BALANCE.travel.encounterRiskBands.filter(threshold => risk >= threshold).length)
}

function roadEncounter(state: GameState, from: ID, to: ID, risk: number): ID[] {
  if (state.settings.expandedArsenal === false) {
    const highRisk = worldNode(state, from).region === 'north' || worldNode(state, to).region === 'north' || risk >= .29
    const candidates = highRisk ? ['bandit', 'skeleton'] : ['rat', 'wolf']
    const count = random(state) < (highRisk ? 0.34 : 0.24) ? 2 : 1
    return Array.from({ length: count }, () => candidates[Math.floor(random(state) * candidates.length)])
  }
  return rollEncounter(state, worldNode(state, to).region, roadEncounterDanger(from, to, risk, state))
}

function createSegment(state: GameState, from: ID, to: ID, navigation: number): Segment {
  const edge = worldEdge(state, from, to)!
  const risk = worldRoadRisk(state, from, to, edge.risk)
  const encounter = random(state) < partyRoadRisk(risk, navigation) ? roadEncounter(state, from, to, risk) : []
  return { from, to, hours: edge.hours, elapsed: 0, encounter, resolved: false }
}

export function peacefulPassage(state: GameState, enemies: ID[]) {
  const wild = enemies.every(id => creatureProfile(id)?.family === 'beast')
  const gold = wild ? 3 : 12
  const grain = wild && countItem(state, 'grain') > 0
  return { grain, gold, affordable: grain || canPayShared(state, gold) }
}

export function startTravel(state: GameState, destination: ID) {
  if (!worldNode(state, destination)) return '地图上没有这个地点。'
  if (state.location.kind === 'dungeon' && state.location.floor) return '请先回到迷宫外。'
  if (state.travel && state.travel.paused !== 'town') return '请先处理当前路段。'
  if (destination === state.location.nodeId) return '你已经位于这里。'
  const plan = travelQuote(state, destination)
  if (!plan) return '当前没有可通行的道路。'
  if (plan.blocked) return plan.blocked
  const current = state.dungeonState[state.location.nodeId]
  if (current) current.leftHour ??= state.worldHour
  const segments = plan.path.slice(1).map((to, index) => createSegment(state, plan.path[index], to, plan.navigation))
  state.travel = { path: plan.path, segments, edgeIndex: 0, paused: 'road' }
  log(state, 'TravelStarted', `启程前往${worldNode(state, destination).name}。`, [destination])
  runSegment(state)
}

function placeAt(state: GameState, nodeId: ID, arrived: boolean) {
  const node = worldNode(state, nodeId)
  state.location = { kind: node.kind, nodeId }
  moveQuestGuests(state, nodeId)
  if (!state.discovered.includes(nodeId)) state.discovered.push(nodeId)
  if (node.kind === 'town') {
    state.recentTown = nodeId
    // Refresh only acquaintances the protagonist actually sees on arriving.
    if (arrived) {
      for (const id of knownNpcIds(state)) {
        if (isNpcVisible(state, id)) observeNpc(state, id)
      }
    }
  }
  if (arrived) log(state, 'Arrived', `抵达${node.name}。`, [nodeId])
}

function placeOnRoad(state: GameState, nodeId: ID) {
  state.location = { kind: 'travel', nodeId }
  moveQuestGuests(state, nodeId)
}

function finishArrival(state: GameState) {
  const route = state.travel
  if (!route) return
  const escort = nextEscortQuest(state)
  if (state.location.kind === 'town' && escort && !route.returning) {
    route.paused = 'escort'
    startCombat(state, ['bandit'], { type: 'escort', questId: escort.id })
    return
  }
  offerNightWatcher(state)
  if (route.edgeIndex === route.segments.length - 1 || route.returning) {
    state.travel = undefined
  } else if (state.location.kind === 'town') {
    route.paused = 'town'
  } else {
    route.edgeIndex++
    route.paused = 'road'
    runSegment(state)
  }
}

export function settleTownFine(state: GameState, townId: ID, amount: number) {
  const error = payTownFine(state, townId, amount)
  if (error) return error
  const guard = state.guard
  if (!guard?.awaitingDecision || townFine(state, townId)?.outstanding) return
  // The ATB clock was suspended before the first tick. Cancelling a paid
  // interception must not spend a battle hour, drop loot or bypass other holds.
  state.combat = undefined
  delete guard.awaitingDecision
  if (guard.townOnly) afterFine(state)
  else log(state, 'GuardIntercepted', '本城重罪罚款已清，还须处理辖区通缉。')
}

function intercept(state: GameState, segment: Segment, national: boolean) {
  const node = worldNode(state, segment.to)
  const municipal = townFine(state, node.id)?.enforced
  if (!municipal && !national) return false
  state.guard = {
    region: node.region, from: segment.from, to: node.id, hours: segment.hours,
    countryId: countryAt(state, node.id)?.id, count: guardResponseSize(state, node.id),
  }
  state.travel!.paused = 'guard'
  if (municipal) {
    state.guard.townOnly = !national
    state.guard.awaitingDecision = true
    fightGuards(state)
  }
  log(state, 'GuardIntercepted', `${node.name}的 ${state.guard.count} 名卫兵拦下了队伍。`)
  return true
}

// Even turning back halfway down a road counts as entering the original town
// again. Keep the actual return leg so the guards never trap a returning party.
function returnToOrigin(state: GameState, segment: Segment, retreat = false) {
  placeAt(state, segment.from, true)
  if (retreat) log(state, 'TravelRetreated', `队伍折返${worldNode(state, segment.from).name}。`)
  state.travel = undefined
  if (!townFine(state, segment.from)?.enforced) return
  const reverse = { ...segment, from: segment.to, to: segment.from, resolved: true }
  state.travel = { path: [reverse.from, reverse.to], segments: [reverse], edgeIndex: 0, paused: 'guard', returning: true }
  intercept(state, reverse, false)
}

function arrive(state: GameState, segment: Segment) {
  const node = worldNode(state, segment.to)
  const refused = settleBorder(state, segment.from, segment.to)
  if (refused) {
    log(state, 'BorderTurnedBack', `${refused} 队伍折返${worldNode(state, segment.from).name}。`, [segment.to])
    state.travel!.turnBack = 'border'
    runSegment(state)
    return
  }
  placeAt(state, node.id, true)
  if (node.kind === 'town') {
    const wanted = wantedAt(state, node.id)
    const conditions = townConditions(state, node.id)
    const interceptionThreshold = conditions && conditions.security < 25 ? 70 : 50
    const national = wanted >= interceptionThreshold && !state.travel?.bypassGuard
    if (intercept(state, segment, national)) return
    if (wanted >= 20) log(state, 'WantedNotice', `${countryAt(state, node.id)?.name ?? REGION_NAME[node.region]}仍有你的通缉记录（${wanted}）。`)
  }
  finishArrival(state)
}

function runSegment(state: GameState) {
  const route = state.travel!
  const segment = route.segments[route.edgeIndex]
  route.paused = 'road'
  placeOnRoad(state, segment.from)
  const hostile = !route.turnBack && segment.encounter.length > 0 && !segment.resolved
  const midpoint = segment.hours / 2
  const stop = route.turnBack ? 0 : hostile ? midpoint : segment.hours
  const day = BALANCE.time.hoursPerDay
  // At a shared midpoint, drain real NPC meetings first, then the merchant,
  // then the hostile encounter. Each pause owns a distinct completion marker.
  while (true) {
    if (beginRoadMerchant(state, segment)) return
    if (segment.elapsed === stop) break
    const nextStop = !route.turnBack && segment.elapsed < midpoint ? midpoint : stop
    // Stop before any change in a traveller's trajectory, including new
    // departures at midnight. Recompute only on these boundaries.
    const limit = Math.min(Math.abs(nextStop - segment.elapsed), nextTimeBoundary(state) - state.worldHour,
      day - state.travelRemainder,
      ...state.partyIds.map(id => day - (state.npcs[id].roadHours ?? 0)))
    const { hours, ids } = nextCrossing(state, limit)
    advanceTime(state, hours)
    if (state.ending) return
    segment.elapsed += route.turnBack ? -hours : hours
    chargeMovement(state, hours)
    if (!route.turnBack && segment.elapsed === midpoint) route.merchantChecked = false
    if (beginMeetings(state, ids)) return
  }
  if (hostile) {
    route.paused = 'encounter'
    log(state, 'Encounter', `队伍在前往${worldNode(state, segment.to).name}的半路遇到了拦截。`)
    return
  }
  delete route.merchantChecked
  delete route.metIds
  if (route.turnBack) returnToOrigin(state, segment, route.turnBack === 'retreat')
  else arrive(state, segment)
}

export function continueTravel(state: GameState) {
  const route = state.travel
  if (!route) return '没有进行中的旅行。'
  if (route.paused === 'guard') return '请先处理卫兵拦截。'
  if (route.paused === 'encounter') {
    startCombat(state, route.segments[route.edgeIndex].encounter, { type: 'travel' })
    return
  }
  if (route.paused === 'npc' && openNextMeeting(state)) return
  if (route.paused === 'merchant') delete route.merchant
  if (route.paused === 'town') route.edgeIndex++
  route.paused = 'road'
  runSegment(state)
}

export function peaceTravel(state: GameState) {
  const route = state.travel
  if (!route || route.paused !== 'encounter') return '道路上没有需要交涉的遭遇。'
  const segment = route.segments[route.edgeIndex]
  const passage = peacefulPassage(state, segment.encounter)
  if (passage.grain && removeItem(state, 'grain')) {
    log(state, 'EncounterResolved', '队伍用谷物引开了野兽。')
  } else {
    const fee = passage.gold
    if (!payShared(state, fee)) return `和平通过需要共同支付 ${fee} G，有队员付不起分摊的金额。`
    log(state, 'EncounterResolved', `队伍分摊 ${fee} G，避开冲突继续上路。`)
  }
  segment.resolved = true
  runSegment(state)
}

export function retreatTravel(state: GameState) {
  const route = state.travel
  if (!route) return '没有进行中的旅行。'
  const segment = route.segments[route.edgeIndex]
  if (route.paused === 'town') {
    state.travel = undefined
    log(state, 'TravelStopped', `在${town(state).name}结束了当前路线。`)
    return
  }
  if (route.paused !== 'encounter' && route.paused !== 'guard') return '现在无法主动折返。'
  state.guard = undefined
  if (route.returning) {
    // A second retreat is a new full crossing, subject to current border checks.
    const forward = { ...segment, from: segment.to, to: segment.from, elapsed: 0, resolved: true }
    state.travel = { path: [forward.from, forward.to], segments: [forward], edgeIndex: 0, paused: 'road' }
    runSegment(state)
    return
  }
  route.turnBack = 'retreat'
  runSegment(state)
}

export function afterFine(state: GameState) {
  if (!state.guard) return
  state.guard = undefined
  finishArrival(state)
}

export function afterTravelBattle(state: GameState) {
  const route = state.travel
  if (!route) return
  route.segments[route.edgeIndex].resolved = true
  runSegment(state)
}

export function afterEscortBattle(state: GameState, questId: ID, victory: boolean) {
  finishEscort(state, questId, victory)
  finishArrival(state)
}
