import { BALANCE, type Route } from '../content/catalog'
import rules from '../content/npc-travel.json'
import incidentRules from '../content/road-incidents.json'
import { derived } from '../core/shared'
import type { GameState, ID, NPC, NpcActivity, NpcJourneyEvent, TravelPurpose } from '../core/types'
import { worldEdge, worldNode, worldRoutesFrom } from '../world/access'
import { borderRestriction } from './law'
import { worldRoadRisk } from './world-events'

export function dynamicSchedules(state: GameState) {
  return Boolean(state.worldSimulation && state.politics && state.settings.dynamicWorld !== false)
}

// Admission uses the traveller's own identity. No player customs, inventory or treasury side effects.
function passable(state: GameState, npc: NPC, from: ID, to: ID) {
  return !borderRestriction(state, from, to, npc.id) && worldRoadRisk(state, from, to) <= rules.maxRoadRisk
}

// Shared only within a single decision. A later crossing sees fresh borders and hazards.
export function npcRoutes(state: GameState, npc: NPC) {
  // A rescue or a legacy journey may start outside a town. Allow the way out,
  // but never use a dungeon as a new shortcut between two settlements.
  const leavingDungeon = worldNode(state, npc.nodeId)?.kind === 'dungeon'
  return worldRoutesFrom(state, npc.nodeId, (from, to) =>
    (worldNode(state, to).kind === 'town' || (leavingDungeon && worldNode(state, from).kind === 'dungeon')) &&
    passable(state, npc, from, to))
}

export function nearestShelter(state: GameState, npc: NPC, routes: ReadonlyMap<ID, Route>) {
  let nearest: Route | undefined
  for (const [id, route] of routes) {
    if (id !== npc.nodeId && worldNode(state, id).kind === 'town' && (!nearest || route.hours < nearest.hours)) nearest = route
  }
  return nearest
}

function intent(npc: NPC, activity: NpcActivity, destination: ID): TravelPurpose {
  return activity.kind === 'quest' ? 'quest' : destination === npc.homeNodeId ? 'return_home' : 'visit'
}

export function recordJourney(state: GameState, npc: NPC, kind: NpcJourneyEvent['kind'], outcome?: NpcJourneyEvent['outcome']) {
  const activity = npc.activity
  const destinationId = activity?.destinationId ?? activity?.path?.at(-1)
  if (!activity || !destinationId) return
  const history = npc.travelHistory ??= []
  history.push({
    kind, ...(outcome && { outcome }), nodeId: npc.nodeId, destinationId, hour: state.worldHour,
    purpose: activity.purpose ?? intent(npc, activity, destinationId),
    departureHour: activity.departureHour ?? state.worldHour,
  })
  if (history.length > rules.historyLimit) history.splice(0, history.length - rules.historyLimit)
}

export function embark(state: GameState, npc: NPC, route: Route, purpose: TravelPurpose, previous?: NpcActivity) {
  const path = [...route.path]
  const edge = worldEdge(state, npc.nodeId, path[1])
  if (!edge || path[0] !== npc.nodeId || worldNode(state, path.at(-1)!)?.kind !== 'town') return false
  npc.status = 'travel'
  npc.activity = {
    kind: purpose === 'quest' ? 'quest' : 'travel', purpose, path, edgeIndex: 0,
    originId: previous?.originId ?? npc.nodeId, destinationId: path.at(-1)!,
    departureHour: previous?.departureHour ?? state.worldHour, lastEvaluationHour: state.worldHour,
    arrivalHour: state.worldHour + edge.hours, estimatedArrivalHour: state.worldHour + route.hours,
    replans: previous ? (previous.replans ?? 0) + 1 : 0,
  }
  recordJourney(state, npc, previous ? 'rerouted' : 'departure')
  return true
}

function finish(state: GameState, npc: NPC, cancelled = false) {
  const quest = npc.activity?.kind === 'quest' && !cancelled
  recordJourney(state, npc, cancelled ? 'cancelled' : npc.activity?.purpose === 'return_home' ? 'return_home' : 'arrival')
  npc.status = 'alive'
  if (quest) npc.gold += 5
  npc.activity = { kind: cancelled ? 'rest' : quest ? 'quest' : 'work' }
  npc.travelCooldownUntil = state.worldHour + rules.cooldownDays * BALANCE.time.hoursPerDay
}

// Called by arriveNpc only at an elapsed edge boundary. A failed crossing consumes
// the edge's time, but cannot move the NPC into the now-closed territory.
export function advanceJourney(state: GameState, npc: NPC) {
  const route = npc.activity!
  const path = route.path!
  const index = route.edgeIndex! + 1
  const destination = path.at(-1)!
  if (!route.purpose) {
    // v0.5.2 saved the next edge deadline only. Preserve that deadline exactly.
    const hours = path.slice(1).map((id, i) => worldEdge(state, path[i], id)!.hours)
    route.purpose = intent(npc, route, destination)
    route.originId = path[0]
    route.destinationId = destination
    route.departureHour = Math.max(0, route.arrivalHour! - hours.slice(0, index).reduce((a, b) => a + b, 0))
    route.estimatedArrivalHour = route.arrivalHour! + hours.slice(index).reduce((a, b) => a + b, 0)
    route.replans = 0
  }
  if (passable(state, npc, npc.nodeId, path[index])) {
    npc.nodeId = path[index]
    if (index === path.length - 1) return finish(state, npc)
    // A badly injured traveller breaks off at the first legal town. They
    // still pay the distance to get there, and never receive quest pay.
    if (route.road && worldNode(state, npc.nodeId).kind === 'town' &&
        npc.hp <= derived(npc).maxHP * incidentRules.retreatHealth) {
      recordJourney(state, npc, 'interrupted')
      return finish(state, npc, true)
    }
    const edge = worldEdge(state, npc.nodeId, path[index + 1])
    if (edge && passable(state, npc, npc.nodeId, path[index + 1])) {
      if (route.road?.delay) route.delayHours = (route.delayHours ?? 0) + route.road.delay
      delete route.road
      route.edgeIndex = index
      route.lastEvaluationHour = state.worldHour
      route.arrivalHour = state.worldHour + edge.hours
      return
    }
  }
  recordJourney(state, npc, 'interrupted')
  if ((route.replans ?? 0) < rules.maxReplans) {
    const routes = npcRoutes(state, npc)
    const alternative = routes.get(destination)
    if (alternative && embark(state, npc, alternative, route.purpose, route)) return
    if (worldNode(state, npc.nodeId).kind === 'dungeon') {
      const exit = nearestShelter(state, npc, routes)
      if (exit) {
        // Retreat can lead back to the original departure point. End the old
        // contract and begin a distinct escape without awarding its quest pay.
        recordJourney(state, npc, 'cancelled')
        embark(state, npc, exit, 'avoid_danger')
        return
      }
    }
  }
  finish(state, npc, true)
}
