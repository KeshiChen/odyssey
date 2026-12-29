import { consultationGold } from '../content/npc-intelligence.json'
import { questGuests } from '../core/quest-guests'
import { activeQuest, isNpcDetained, log, npcIsLocal } from '../core/shared'
import type { GameState, ID, IntelCategory, IntelPin, NPC, NpcIntel, TravelPurpose } from '../core/types'
import { worldEdge, worldNode } from '../world/access'
import { isCloseRelative } from './dynasty'
import { activeBounty } from './bounties'
import { actorIdentity } from './politics'
import { facilityUnavailable } from './world-events'

export const INTEL_FEE = consultationGold

export const TRAVEL_PURPOSE_LABELS: Record<TravelPurpose, string> = {
  visit: '拜访', explore: '游历', trade: '经商', seek_work: '寻找工作',
  return_home: '返回故乡', avoid_danger: '逃离危险', quest: '执行任务',
}

export const INTEL_STATUS_LABELS: Record<NpcIntel['status'], string> = {
  resident: '居住中', work: '工作中', rest: '休息中', travel: '旅行中', party: '随队同行',
  detained: '被拘押', unavailable: '行踪不明', dead: '已故', interrupted: '旅程中断',
}

// A world event mentioning a resident (e.g. a birth, death or settlement) is not
// evidence that the player met them. Only recover direct interactions in old saves.
const meetings = new Set([
  'Talked', 'Gifted', 'CompanionJoined', 'CompanionLeft', 'QuestGuestJoined', 'QuestGuestLeft',
  'QuestDialogue', 'QuestEncounter', 'CourtshipAccepted', 'CourtshipRefused', 'Marriage', 'Separated',
])

export function knownNpcIds(state: GameState): ID[] {
  const known = new Set(state.knownNpcIds)
  if (!state.knownNpcIds) {
    for (const npc of Object.values(state.npcs)) {
      if (npc.lastTalkDay !== undefined || npc.lastGiftDay !== undefined || npc.interactionDays?.length ||
          npc.affinity > 0 || npc.courtship) known.add(npc.id)
    }
    for (const event of state.history.slice(state.dynasty.historyStart)) {
      if (meetings.has(event.type)) for (const id of event.subjectIds) known.add(id)
    }
  }
  for (const id of state.partyIds) known.add(id)
  for (const guest of questGuests(state)) known.add(guest.id)
  if (state.partner) known.add(state.partner.npcId)
  for (const child of state.dynasty.children) {
    for (const id of [child.id, child.parentId, child.coParentId]) {
      if (isCloseRelative(state, id)) known.add(id)
    }
  }
  return [...known].filter(id => Object.hasOwn(state.npcs, id)).sort()
}

function questReferences(state: GameState, concealed?: Set<ID>) {
  const titles = new Map<ID, Set<string>>()
  function include(id: ID, title: string) {
    if (!Object.hasOwn(state.npcs, id)) return
    if (!titles.has(id)) titles.set(id, new Set())
    titles.get(id)!.add(title)
  }
  for (const quest of Object.values(state.quests)) {
    if (!activeQuest(quest) || quest.settled || (quest.deadlineHour !== undefined && state.worldHour > quest.deadlineHour)) continue
    include(quest.issuerId, quest.title)
    // Only the current contract's named parties. A monster/relic objective does
    // not identify a contact unless the existing clue has explicitly named one.
    if (!quest.targetNpcId) continue
    if (quest.intel || !['hunt', 'retrieve'].includes(quest.templateId)) include(quest.targetNpcId, quest.title)
    else concealed?.add(quest.targetNpcId)
  }
  return titles
}

function matchingNames(state: GameState, input?: string) {
  if (typeof input !== 'string' || !input.trim()) return []
  const name = input.trim()
  const concealed = new Set<ID>()
  const named = questReferences(state, concealed)
  return Object.values(state.npcs).filter(npc => npc.name === name &&
    (!concealed.has(npc.id) || named.has(npc.id) || knownNpcIds(state).includes(npc.id))).map(npc => npc.id)
}

export function intelOptions(state: GameState, category: IntelCategory, name?: string): { npcId: ID; label: string }[] {
  const titles = category === 'quest' ? questReferences(state) : undefined
  const ids = titles ? [...titles.keys()] : category === 'known' ? knownNpcIds(state) :
    category === 'name' ? matchingNames(state, name) : []
  const counts = new Map<string, number>()
  const options = ids.sort().map(npcId => {
    const npc = state.npcs[npcId]
    const label = `${npc.name}（${npc.role}·${worldNode(state, npc.homeNodeId).name}）`
    const ordinal = (counts.get(label) ?? 0) + 1
    counts.set(label, ordinal)
    return { npcId, label, ordinal }
  })
  return options.map(({ npcId, label, ordinal }) => {
    const suffix = counts.get(label)! > 1 ? ` · ${ordinal}` : ''
    const quests = titles ? [...titles.get(npcId)!].sort().map(title => `「${title}」`).join('') : ''
    return { npcId, label: label + suffix + quests }
  }).sort((a, b) => a.label.localeCompare(b.label, 'zh-CN') || a.npcId.localeCompare(b.npcId))
}

function townId(state: GameState, id?: ID) {
  return id && worldNode(state, id)?.kind === 'town' ? id : undefined
}

// The marker is a property of the report. Never follow the live actor or
// recalculate a route to obtain its location.
export function intelMapNode(state: GameState, intel: IntelPin): ID | undefined {
  return townId(state, intel.nodeId)
}

export function isNpcVisible(state: GameState, npcId: ID) {
  if (!Object.hasOwn(state.npcs, npcId)) return false
  if (state.location.kind === 'travel' && state.travel?.paused === 'npc' && state.travel.meeting?.npcId === npcId) return true
  return state.partyIds.includes(npcId) || questGuests(state).some(npc => npc.id === npcId) ||
    npcIsLocal(state, state.npcs[npcId])
}

function travellingIntel(state: GameState, npc: NPC, base: NpcIntel): NpcIntel {
  const route = npc.activity
  if (!route?.path || route.edgeIndex === undefined || route.arrivalHour === undefined) return base
  const { path, edgeIndex } = route
  const originId = townId(state, route.originId ?? path[0])
  const destinationId = townId(state, route.destinationId ?? path.at(-1))
  if (!originId || !destinationId) return base
  let estimatedArrivalHour = route.estimatedArrivalHour
  if (estimatedArrivalHour === undefined) {
    // Legacy arrivalHour is the end of this edge, not the end of the journey.
    estimatedArrivalHour = route.arrivalHour
    for (let i = edgeIndex + 1; i + 1 < path.length; i++) {
      const edge = worldEdge(state, path[i], path[i + 1])
      if (!edge) return base
      estimatedArrivalHour += edge.hours
    }
  }
  // For roads through a dungeon, report the last settlement only. Never draw
  // a fictional direct road between the towns on opposite sides of a dungeon.
  const current = townId(state, path[edgeIndex])
  let nodeId = current
  for (let i = edgeIndex - 1; i >= 0 && !nodeId; i--) nodeId = townId(state, path[i])
  return {
    ...base, status: 'travel', nodeId: nodeId ?? originId, nextNodeId: current && townId(state, path[edgeIndex + 1]),
    originId, destinationId, estimatedArrivalHour, purpose: route.purpose ?? (route.kind === 'quest' ? 'quest' : 'visit'),
  }
}

export function snapshot(state: GameState, npc: NPC, source: NpcIntel['source']): NpcIntel {
  const base: NpcIntel = {
    npcId: npc.id, hour: state.worldHour, source, status: 'unavailable', wanted: !!activeBounty(state, npc.id),
    name: npc.name, role: npc.role, homeNodeId: npc.homeNodeId, citizenshipId: actorIdentity(state, npc.id)?.citizenshipId,
  }
  const nodeId = townId(state, npc.nodeId)
  if (!npc.alive || npc.status === 'dead') {
    const death = state.history.find(event => event.type === 'NpcDied' && event.subjectIds.includes(npc.id))
    return { ...base, status: 'dead', nodeId: death?.onRoad ? undefined : nodeId, deathHour: death?.hour }
  }
  if (isNpcDetained(state, npc.id)) return { ...base, status: 'detained', nodeId }
  if (state.partyIds.includes(npc.id) || questGuests(state).some(guest => guest.id === npc.id)) {
    return { ...base, status: 'party', nodeId: state.location.kind === 'town' ? state.location.nodeId : undefined }
  }
  if (npc.status === 'travel') return travellingIntel(state, npc, base)
  if (!nodeId || npc.status !== 'alive') return base
  const last = npc.travelHistory?.at(-1)
  if (last && (last.kind === 'interrupted' || last.kind === 'cancelled') && last.nodeId === nodeId &&
      (npc.travelCooldownUntil === undefined || npc.travelCooldownUntil > state.worldHour)) {
    return { ...base, status: 'interrupted', nodeId, purpose: last.purpose, destinationId: townId(state, last.destinationId) }
  }
  const kind = npc.activity?.kind
  return { ...base, status: kind === 'rest' || kind === 'work' ? kind : 'resident', nodeId }
}

export function observeNpc(state: GameState, npcId: ID): void {
  if (!Object.hasOwn(state.npcs, npcId)) return
  const known = state.knownNpcIds ??= knownNpcIds(state)
  if (!known.includes(npcId)) known.push(npcId)
  const npc = state.npcs[npcId]
  // A conversation can span a schedule boundary. Never learn the new route
  // just because the character was present before the clock advanced.
  if (isNpcVisible(state, npcId) || (npc.status !== 'travel' && npc.nodeId === state.location.nodeId)) {
    ;(state.npcIntel ??= {})[npcId] = snapshot(state, npc, 'encounter')
  }
}

export function latestIntel(state: GameState, npcId: ID): NpcIntel | undefined {
  if (!Object.hasOwn(state.npcs, npcId)) return
  if (isNpcVisible(state, npcId) && knownNpcIds(state).includes(npcId)) {
    return snapshot(state, state.npcs[npcId], 'encounter')
  }
  return state.npcIntel?.[npcId]
}

export function agencyUnavailable(state: GameState): string | undefined {
  const { nodeId, kind } = state.location
  if (state.combat || state.guard || state.ending || kind !== 'town' || (state.travel && state.travel.paused !== 'town') ||
      !worldNode(state, nodeId)?.facilities.includes('info')) return '请在情报所查询。'
  return facilityUnavailable(state, nodeId, 'info')
}

export function purchaseNpcIntel(state: GameState, category: IntelCategory, npcId: ID, name?: string): string | undefined {
  const closed = agencyUnavailable(state)
  if (closed) return closed
  if (!Object.hasOwn(state.npcs, npcId) || !intelOptions(state, category, name).some(option => option.npcId === npcId)) {
    return '请选择有效的查询对象。'
  }
  if (state.gold < INTEL_FEE) return `查询行踪需要 ${INTEL_FEE} G。`
  const report = snapshot(state, state.npcs[npcId], 'agency')
  state.gold -= INTEL_FEE
  ;(state.npcIntel ??= {})[npcId] = report
  log(state, 'NpcIntelQueried', `支付 ${INTEL_FEE} G，从情报所取得了${report.name}的行踪记录。`, [npcId])
}
