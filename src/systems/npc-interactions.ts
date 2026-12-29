import { recordTraitEvent } from './trait-events'
import { BALANCE, ITEMS } from '../content/catalog'
import { questGuests } from '../core/quest-guests'
import { changeAffinity, clamp, derived, isSafeLocation, log, npcIsLocal, random } from '../core/shared'
import type { AssaultSource, Combat, Command, GameState, HistoryEvent, ID, NPC, NpcAction } from '../core/types'
import { activeBounty } from './bounties'
import { startNpcCombat } from './combat'
import { adjustAlignment, recordRoadAssault } from './law'
import { loseCompanion } from './life'
import { observeNpc } from './npc-intelligence'
import { ensurePoliticalIdentities } from './politics'
import { replaceVacancies } from './population'
import { onNpcDeath } from './quests'
import { isRoadContact } from './road-encounters'
import { stealthPreview, theftError, transferTheft } from './stealth'
import { recordAssault } from './town-fines'

export function interactionError(state: GameState, npcId: ID): string | undefined {
  const roadside = isRoadContact(state, npcId)
  const inTown = state.location.kind === 'town' && isSafeLocation(state)
  if (state.ending || (!inTown && !roadside) || !state.player.alive || state.player.hp <= 0) {
    return '只能在安全停靠的城镇或旅途偶遇时采取行动。'
  }
  const npc = Object.hasOwn(state.npcs, npcId) && state.npcs[npcId]
  if (!npc || npc.hp <= 0) return '这位居民目前无法接触。'
  if (inTown && (npc.status !== 'alive' || !npcIsLocal(state, npc) || npc.activity?.kind === 'travel' ||
      npc.activity?.path)) return '这位居民目前无法接触。'
  if (state.partyIds.includes(npcId) || questGuests(state).includes(npc)) return '不能对同行者采取这种行动。'
}

// Both lethal paths go through the same death, family, intelligence and quest
// hooks as other NPC losses. A new settler has their own ID and possessions.
function killTarget(state: GameState, npc: NPC, reason: string) {
  if (!npc.alive) return
  loseCompanion(state, npc.id, reason, true)
  onNpcDeath(state, npc.id)
  if (replaceVacancies(state, [npc.id])) ensurePoliticalIdentities(state)
}

export function syncAssaultTarget(state: GameState, combat: Combat) {
  const { source } = combat
  if (source.type !== 'assault') return
  const npc = state.npcs[source.npcId]
  const target = combat.enemies.find(unit => unit.npcId === source.npcId)
  if (!npc?.alive || !target) return
  npc.hp = target.hp
  npc.mp = target.mp
  if (target.sp !== undefined) npc.sp = clamp(target.sp, 0, derived(npc).maxSP)
  if (target.hp === 0) killTarget(state, npc, '在与你的交战中身亡')
}

function assault(state: GameState, npc: NPC, trigger: NpcAction) {
  const wanted = Boolean(activeBounty(state, npc.id))
  const source: AssaultSource = { type: 'assault', npcId: npc.id, wanted, trigger }
  if (state.location.kind === 'travel') {
    const { from, to, jurisdictionId } = state.travel!.meeting!
    source.road = { from, to, jurisdictionId }
  }
  const error = startNpcCombat(state, npc.id, source)
  if (error) return error
  // Save the cause, target and legal status as they were at the start of
  // combat. A later bounty or change in sovereignty cannot change this event.
  const text = wanted ? `你向通缉犯${npc.name}发起挑战，卫兵没有介入。`
    : source.road ? `你在路上袭击了${npc.name}，对方奋起反击。`
    : `你袭击了${npc.name}，${state.combat!.enemies.length - 1} 名巡城卫士赶来保护对方。`
  const event: HistoryEvent = log(state, 'NpcAssault', text, [npc.id])
  event.battleSource = { ...source }
  changeAffinity(state, npc.id, -BALANCE.npcActions.assaultAffinityLoss, '遭到袭击')
  if (wanted) return
  adjustAlignment(state, -BALANCE.npcActions.assaultAlignmentLoss)
  if (source.road) {
    recordRoadAssault(state, source.road.jurisdictionId, npc.name, event.id)
    return
  }
  return recordAssault(state, npc.id)
}

export function actOnNpc(state: GameState, command: Extract<Command, { type: 'NPC_ACTION' }>): string | undefined {
  const { npcId, action, itemId } = command
  const error = interactionError(state, npcId)
  if (error) return error
  const npc = state.npcs[npcId]
  if (action === 'assault') {
    observeNpc(state, npcId)
    return assault(state, npc, action)
  }
  if (action !== 'assassinate' && action !== 'theft') return '未知的居民互动。'
  if (action === 'theft') {
    if (!itemId) return '请选择一件背包物品。'
    const reason = theftError(state, npcId, itemId)
    if (reason) return reason
  }
  const preview = stealthPreview(state, npcId, action)
  if (!preview) return '没有可以执行潜行行动的队员。'
  const actor = preview.actorId === state.player.id ? state.player : state.npcs[preview.actorId]
  observeNpc(state, npcId)
  const participants = [actor.id, npcId]
  if (random(state) * 100 >= preview.chance) {
    const actionName = action === 'theft' ? '偷窃' : '暗杀'
    log(state, 'StealthFailed', `${actor.name}的${actionName}被${npc.name}发现了！`, participants)
    return assault(state, npc, action)
  }
  if (action === 'theft') {
    const failed = transferTheft(state, npcId, itemId!)
    if (failed) return failed
    recordTraitEvent(state, actor, 'theft')
    adjustAlignment(state, -BALANCE.npcActions.theftAlignmentLoss)
    log(state, 'TheftSucceeded', `${actor.name}从${npc.name}的背包取走了${ITEMS[itemId!].name} ×1，已放入主角背包。`, participants)
    return
  }
  if (!activeBounty(state, npcId)) adjustAlignment(state, -BALANCE.npcActions.assassinationAlignmentLoss)
  recordTraitEvent(state, actor, 'assassination')
  log(state, 'AssassinationSucceeded', `${actor.name}完成了暗杀，未惊动卫兵。`, participants)
  killTarget(state, npc, '遭到暗杀，已身亡')
}
