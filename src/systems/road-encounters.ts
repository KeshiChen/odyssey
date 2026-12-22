import rules from '../content/road-encounters.json'
import { activeQuest, log } from '../core/shared'
import type { GameState, ID, IntelPin, NPC, RoadMeeting, Segment, Travel } from '../core/types'
import { worldEdge } from '../world/access'
import { randomStream, streamSeed } from '../world/generation-rng'
import { scheduleLocks } from './life'
import { observeNpc } from './npc-intelligence'

function roadView(route: Travel, segment: Segment) {
  return route.turnBack
    ? { from: segment.to, to: segment.from, elapsed: segment.hours - segment.elapsed, hours: segment.hours }
    : segment
}

export function jurisdictionNode(from: ID, to: ID, elapsed: number, hours: number) {
  if (elapsed * 2 === hours) return from < to ? from : to
  return elapsed * 2 < hours ? from : to
}

function eligible(state: GameState, npc: NPC) {
  if (!npc.alive || npc.hp <= 0 || npc.status !== 'travel' || state.partyIds.includes(npc.id) ||
      state.eventFlags[`custody:${npc.id}`]) return false
  const locks = scheduleLocks(state)
  return !locks.reserved.has(npc.id) && !locks.detained.has(npc.id) &&
    !Object.values(state.quests).some(q => activeQuest(q) && q.targetNpcId === npc.id)
}

type Leg = Pick<Segment, 'from' | 'to' | 'hours' | 'elapsed'>

// Distance is measured in hours of uninterrupted movement. A delayed
// traveller remains at the midpoint, then covers the second half normally.
function trajectory(state: GameState, npc: NPC, leg: Leg) {
  const a = npc.activity
  if (npc.status !== 'travel' || !a?.path || a.edgeIndex === undefined || a.arrivalHour === undefined ||
      a.arrivalHour <= state.worldHour || a.path[a.edgeIndex] !== npc.nodeId) return
  const next = a.path[a.edgeIndex + 1]
  const forward = npc.nodeId === leg.from && next === leg.to
  if (!forward && !(npc.nodeId === leg.to && next === leg.from)) return
  const start = a.arrivalHour - leg.hours - (a.road?.delay ?? 0)
  if (start > state.worldHour) return
  const stopped = a.road && state.worldHour < a.road.checkedAt + a.road.delay
  const elapsed = stopped ? leg.hours / 2 : leg.hours - (a.arrivalHour - state.worldHour)
  if (elapsed < 0 || elapsed >= leg.hours) return
  return { elapsed, start, position: forward ? elapsed : leg.hours - elapsed, closing: stopped ? 1 : forward ? 0 : 2 }
}

// Called only up to the next clock boundary. Crossings between adjacent hours
// are rounded up by integer division. The road endpoints belong to arrivals.
export function nextCrossing(state: GameState, limit: number) {
  const route = state.travel!
  const leg = roadView(route, route.segments[route.edgeIndex])
  let hours = limit
  const ids: ID[] = []
  for (const npc of Object.values(state.npcs)) {
    if (npc.status !== 'travel' || route.metIds?.includes(npc.id)) continue
    const movement = trajectory(state, npc, leg)
    if (!movement?.closing || movement.position <= leg.elapsed) continue
    const distance = movement.position - leg.elapsed
    const delta = Math.floor((distance + movement.closing - 1) / movement.closing)
    if (delta > hours || delta + leg.elapsed >= leg.hours || state.worldHour + delta >= npc.activity!.arrivalHour!) continue
    if (!eligible(state, npc)) continue
    if (delta < hours) ids.length = 0
    hours = delta
    ids.push(npc.id)
  }
  return { hours, ids }
}

function reported(state: GameState, npcId: ID, leg: Leg) {
  const matches = (pin?: IntelPin) => !!pin && pin.npcId === npcId && state.worldHour - pin.hour <= rules.reportHours &&
    ((pin.nodeId === leg.from && pin.nextNodeId === leg.to) || (pin.nodeId === leg.to && pin.nextNodeId === leg.from))
  return matches(state.npcIntel?.[npcId]) || state.itemIntel?.some(report => report.holders.some(matches))
}

function stillHere(state: GameState, meeting: RoadMeeting) {
  const route = state.travel!
  const segment = route.segments[route.edgeIndex]
  const leg = roadView(route, segment)
  const npc = state.npcs[meeting.npcId]
  if (!npc || !eligible(state, npc) || leg.from !== meeting.from || leg.to !== meeting.to ||
      !route.metIds?.includes(npc.id) || meeting.hour > state.worldHour || leg.elapsed !== meeting.playerElapsed ||
      worldEdge(state, leg.from, leg.to)?.hours !== leg.hours ||
      jurisdictionNode(leg.from, leg.to, leg.elapsed, leg.hours) !== meeting.jurisdictionId) return false
  const movement = trajectory(state, npc, leg)
  return !!movement && movement.elapsed === meeting.npcElapsed && Math.abs(leg.elapsed - movement.position) <= 1 &&
    Boolean(npc.activity?.road?.incident) === (meeting.kind === 'incident')
}

export function isRoadContact(state: GameState, npcId: ID, kind: 'meeting' | 'incident' = 'meeting') {
  const route = state.travel
  return !state.guard && !state.combat && !state.ending && state.location.kind === 'travel' && route?.paused === 'npc' &&
    route.meeting?.npcId === npcId && route.meeting.kind === kind && stillHere(state, route.meeting)
}

export function openNextMeeting(state: GameState) {
  const route = state.travel!
  delete route.meeting
  while (route.waiting?.length) {
    const meeting = route.waiting.shift()!
    if (!stillHere(state, meeting)) continue
    route.meeting = meeting
    route.paused = 'npc'
    const npc = state.npcs[meeting.npcId]
    observeNpc(state, npc.id)
    log(state, 'RoadEncounter', meeting.kind === 'incident'
      ? `前方传来呼救声，${npc.name}正在遭受袭击！` : `在路上遇见了${npc.name}。`, [npc.id])
    return true
  }
  delete route.waiting
  return false
}

export function beginMeetings(state: GameState, ids: ID[]) {
  const route = state.travel!
  const leg = roadView(route, route.segments[route.edgeIndex])
  // Equal-speed travellers do not overtake. But when an attack begins
  // alongside the player, both are at the midpoint at this exact hour.
  if (leg.elapsed * 2 === leg.hours) {
    for (const npc of Object.values(state.npcs)) {
      const road = npc.activity?.road
      if (!road?.incident || road.checkedAt !== state.worldHour || route.metIds?.includes(npc.id) ||
          ids.includes(npc.id) || trajectory(state, npc, leg)?.position !== leg.elapsed) continue
      ids.push(npc.id)
    }
  }
  if (!ids.length) return false
  const candidates: RoadMeeting[] = []
  for (const id of ids.sort()) {
    const npc = state.npcs[id]
    const movement = trajectory(state, npc, leg)
    if (!movement || !eligible(state, npc)) continue
    const incident = npc.activity?.road?.incident
    const key = `meeting/${leg.from}/${leg.to}/${state.worldHour - leg.elapsed}/${id}/${movement.start}`
    const roll = randomStream(streamSeed(state.world?.streamSeeds.residents ?? state.seed, key))
    const chance = incident ? rules.incidentChance : reported(state, id, leg) ? rules.reportedChance : rules.meetingChance
    if (roll() >= chance) continue
    candidates.push({
      id: key, npcId: id, from: leg.from, to: leg.to, playerElapsed: leg.elapsed, npcElapsed: movement.elapsed,
      hour: state.worldHour, kind: incident ? 'incident' : 'meeting',
      jurisdictionId: jurisdictionNode(leg.from, leg.to, leg.elapsed, leg.hours),
    })
  }
  if (!candidates.length) return false
  route.waiting = candidates.sort((a, b) => Number(b.kind === 'incident') - Number(a.kind === 'incident'))
  ;(route.metIds ??= []).push(...candidates.map(c => c.npcId))
  return openNextMeeting(state)
}

// Talking, gifts and actual battles advance the world clock. Hold just the
// people at this crossing. Everyone else continues on the normal schedule.
export function holdCrossing(state: GameState, hours: number) {
  const route = state.travel
  if (route?.paused !== 'npc' || !route.meeting) return
  for (const meeting of [route.meeting, ...(route.waiting ?? [])]) {
    if (meeting.kind === 'resolved') continue
    const npc = state.npcs[meeting.npcId]
    const a = npc?.activity
    if (npc?.status !== 'travel' || !a?.arrivalHour) continue
    a.arrivalHour += hours
    if (a.lastEvaluationHour !== undefined) {
      a.lastEvaluationHour += hours
      a.delayHours = (a.delayHours ?? 0) + hours
    }
    if (a.estimatedArrivalHour !== undefined) a.estimatedArrivalHour += hours
    if (a.road) {
      a.road.checkedAt += hours
      if (a.road.incident) a.road.incident.until += hours
    }
  }
}

export function resolveMeeting(state: GameState, summary: string) {
  const meeting = state.travel?.meeting
  if (!meeting || meeting.kind === 'resolved') return
  observeNpc(state, meeting.npcId)
  meeting.kind = 'resolved'
  meeting.summary = summary
}
