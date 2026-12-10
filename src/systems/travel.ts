import { BALANCE, edgeBetween, NODES, shortestPath } from '../content/catalog'
import { creatureProfile, rollEncounter } from '../content/ecology'
import { moveQuestGuests } from '../core/quest-guests'
import { clamp, countItem, log, party, random, REGION_NAME, removeItem, town } from '../core/shared'
import { advanceTime } from '../core/time'
import type { GameState, ID, Segment } from '../core/types'
import { startCombat } from './combat'
import { finishEscort, nextEscortQuest, offerNightWatcher } from './quests'

export function travelQuote(state: GameState, nodeId: ID) {
  const plan = shortestPath(state.location.nodeId, nodeId)
  if (!plan) return null
  const gold = Math.floor((state.travelRemainder + plan.hours) / 24) * party(state).length * BALANCE.travel.goldPerPersonDay
  return { ...plan, gold }
}

function spendRoadHours(state: GameState, hours: number) {
  const { goldPerPersonDay, fatiguePerDay, fatigueIfPoor } = BALANCE.travel
  let remaining = hours
  while (remaining > 0) {
    const interval = Math.min(remaining, 24 - state.travelRemainder)
    advanceTime(state, interval)
    if (state.ending) return
    state.travelRemainder += interval
    remaining -= interval
    if (state.travelRemainder < 24) continue
    state.travelRemainder = 0
    const travelers = party(state)
    const fee = travelers.length * goldPerPersonDay
    const enough = state.gold >= fee
    if (enough) state.gold -= fee
    else log(state, 'TravelFatigue', '旅费不足，队伍在路上变得更加疲惫。')
    for (const actor of travelers) actor.fatigue = clamp(actor.fatigue + (enough ? fatiguePerDay : fatigueIfPoor), 0, 100)
  }
}

export function roadEncounterDanger(from: ID, to: ID, risk: number) {
  return Math.max(NODES[from].danger, NODES[to].danger,
    1 + BALANCE.travel.encounterRiskBands.filter(threshold => risk >= threshold).length)
}

function roadEncounter(state: GameState, from: ID, to: ID, risk: number): ID[] {
  if (state.settings.expandedArsenal === false) {
    const highRisk = NODES[from].region === 'north' || NODES[to].region === 'north' || risk >= .29
    const candidates = highRisk ? ['bandit', 'skeleton'] : ['rat', 'wolf']
    const count = random(state) < (highRisk ? 0.34 : 0.24) ? 2 : 1
    return Array.from({ length: count }, () => candidates[Math.floor(random(state) * candidates.length)])
  }
  return rollEncounter(state, NODES[to].region, roadEncounterDanger(from, to, risk))
}

function createSegment(state: GameState, from: ID, to: ID): Segment {
  const edge = edgeBetween(from, to)!
  const encounter = random(state) < edge.risk ? roadEncounter(state, from, to, edge.risk) : []
  return { from, to, hours: edge.hours, elapsed: 0, encounter, resolved: false }
}

export function peacefulPassage(state: GameState, enemies: ID[]) {
  const wild = enemies.every(id => creatureProfile(id)?.family === 'beast')
  return { grain: wild && countItem(state, 'grain') > 0, gold: wild ? 3 : 12 }
}

export function startTravel(state: GameState, destination: ID) {
  if (!NODES[destination]) return '地图上没有这个地点。'
  if (state.location.kind === 'dungeon' && state.location.floor) return '请先回到迷宫外。'
  if (state.travel && state.travel.paused !== 'town') return '请先处理当前路段。'
  if (destination === state.location.nodeId) return '你已经位于这里。'
  const plan = travelQuote(state, destination)
  if (!plan) return '当前没有可通行的道路。'
  const current = state.dungeonState[state.location.nodeId]
  if (current) current.leftHour ??= state.worldHour
  const segments = plan.path.slice(1).map((to, index) => createSegment(state, plan.path[index], to))
  state.travel = { path: plan.path, segments, edgeIndex: 0, paused: 'road' }
  log(state, 'TravelStarted', `启程前往${NODES[destination].name}。`, [destination])
  runSegment(state)
}

function placeAt(state: GameState, nodeId: ID, arrived: boolean) {
  const node = NODES[nodeId]
  state.location = { kind: node.kind, nodeId }
  moveQuestGuests(state, nodeId)
  if (!state.discovered.includes(nodeId)) state.discovered.push(nodeId)
  if (node.kind === 'town') state.recentTown = nodeId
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

function arrive(state: GameState, segment: Segment) {
  const node = NODES[segment.to]
  placeAt(state, node.id, true)
  if (node.kind === 'town') {
    const wanted = state.wanted[node.region]
    if (wanted >= 50 && !state.travel?.bypassGuard) {
      state.guard = { region: node.region, from: segment.from, to: segment.to, hours: segment.hours }
      state.travel!.paused = 'guard'
      log(state, 'GuardIntercepted', `${node.name}的卫兵拦下了队伍。`)
      return
    }
    if (wanted >= 20) log(state, 'WantedNotice', `${REGION_NAME[node.region]}仍有你的通缉记录（${wanted}）。`)
  }
  finishArrival(state)
}

function runSegment(state: GameState) {
  const route = state.travel!
  const segment = route.segments[route.edgeIndex]
  while (segment.elapsed < segment.hours) {
    placeOnRoad(state, segment.from)
    const encounter = segment.encounter.length > 0 && !segment.resolved
    const stop = encounter ? segment.hours / 2 : segment.hours
    spendRoadHours(state, stop - segment.elapsed)
    if (state.ending) return
    segment.elapsed = stop
    if (encounter) {
      route.paused = 'encounter'
      log(state, 'Encounter', `队伍在前往${NODES[segment.to].name}的半路遇到了拦截。`)
      return
    }
  }
  arrive(state, segment)
}

export function continueTravel(state: GameState) {
  const route = state.travel
  if (!route) return '没有进行中的旅行。'
  if (route.paused === 'guard') return '请先处理卫兵拦截。'
  if (route.paused === 'encounter') {
    startCombat(state, route.segments[route.edgeIndex].encounter, { type: 'travel' })
    return
  }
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
    if (state.gold < fee) return `和平通过需要 ${fee} G。`
    state.gold -= fee
    log(state, 'EncounterResolved', `花费 ${fee} G 后，队伍避开冲突并继续上路。`)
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
  route.returning = true
  state.guard = undefined
  placeOnRoad(state, segment.from)
  spendRoadHours(state, segment.elapsed)
  if (state.ending) return
  placeAt(state, segment.from, true)
  state.travel = undefined
  log(state, 'TravelRetreated', `队伍折返${NODES[segment.from].name}。`)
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
