import type { GameState, ID, NPC } from './types'

export function guestAssignments(state: GameState) {
  const guests = []
  for (const quest of Object.values(state.quests)) {
    if (quest.status !== 'accepted' || !quest.escorting || !quest.targetNpcId ||
        (quest.templateId !== 'escort' && quest.templateId !== 'rescue')) continue
    const npc = state.npcs[quest.targetNpcId]
    if (npc?.alive && npc.status === 'alive' && !state.partyIds.includes(npc.id)) guests.push({ quest, npc })
  }
  return guests
}

export function questGuests(state: GameState): NPC[] {
  return [...new Set(guestAssignments(state).map(({ npc }) => npc))]
}

export function moveQuestGuests(state: GameState, nodeId: ID) {
  for (const npc of questGuests(state)) npc.nodeId = nodeId
}
