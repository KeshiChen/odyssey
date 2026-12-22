import rules from '../content/road-encounters.json'
import { changeAffinity, log } from '../core/shared'
import type { Command, GameState, ID } from '../core/types'
import { worldNode } from '../world/access'
import { startCombat } from './combat'
import { adjustReputation } from './law'
import { recordJourney } from './npc-routes'
import { adjustCountryReputation } from './politics'
import { isRoadContact, resolveMeeting } from './road-encounters'
import { clearIncident, resolveIncident } from './road-incidents'
import { continueTravel } from './travel'

export function intervene(state: GameState, command: Extract<Command, { type: 'ROAD_INTERVENTION' }>) {
  const { npcId, action } = command
  const npc = state.npcs[npcId]
  const incident = npc?.activity?.road?.incident
  if (!incident || !isRoadContact(state, npcId, 'incident')) return '这场路边袭击已经结束。'
  // Leaving keeps the original deadline in the NPC scheduler.
  if (action === 'leave') return continueTravel(state)
  if (action === 'observe') {
    const summary = resolveIncident(state, npc)
    resolveMeeting(state, summary)
    log(state, 'RoadIncident', summary, [npcId])
    return
  }
  if (action !== 'assist') return '请选择如何应对这场袭击。'
  const error = startCombat(state, incident.enemies, { type: 'roadRescue', npcId })
  if (error) return error
  // ATB takes ownership now. The independent roll can no longer run.
  clearIncident(state, npc)
}

export function finishIntervention(state: GameState, npcId: ID, victory: boolean) {
  const meeting = state.travel?.meeting
  if (meeting?.npcId !== npcId || meeting.kind !== 'incident') return
  const npc = state.npcs[npcId]
  let summary = npc.alive ? `你们与${npc.name}在混战中分开了。` : `${npc.name}没能活下来。`
  if (victory && npc.alive) {
    changeAffinity(state, npcId, rules.rescueAffinity, '路上相救')
    adjustReputation(state, worldNode(state, meeting.jurisdictionId).region, rules.rescueReputation)
    adjustCountryReputation(state, meeting.jurisdictionId, rules.rescueReputation)
    recordJourney(state, npc, 'rescued')
    summary = `你们救下了${npc.name}。对方向你道谢，重整行装准备继续上路。`
  }
  resolveMeeting(state, summary)
  log(state, 'RoadIncident', summary, [npcId])
}
