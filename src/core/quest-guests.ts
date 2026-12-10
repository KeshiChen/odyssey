import type { GameState, ID, NPC } from './types'

export function questGuests(state: GameState): NPC[] {
  const guests = new Map<ID, NPC>()
  for (const quest of Object.values(state.quests)) {
    if (quest.status !== 'accepted' || !quest.escorting || !quest.targetNpcId ||
        (quest.templateId !== 'escort' && quest.templateId !== 'rescue')) continue
    const npc = state.npcs[quest.targetNpcId]
    if (npc?.alive && npc.status === 'alive' && !state.partyIds.includes(npc.id)) guests.set(npc.id, npc)
  }
  return [...guests.values()]
}

export function moveQuestGuests(state: GameState, nodeId: ID) {
  for (const npc of questGuests(state)) npc.nodeId = nodeId
}
