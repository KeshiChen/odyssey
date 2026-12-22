import rules from '../content/bounties.json'
import { BALANCE, REGIONS } from '../content/catalog'
import { clamp, log } from '../core/shared'
import type { Bounty, GameState, HistoryEvent, ID, NPC, Quest } from '../core/types'
import { worldNode } from '../world/access'
import { streamSeed } from '../world/generation-rng'
import { goldShareText, shareGold } from './party-rewards'
import { countryAt } from './politics'

// One warrant per resident. A posting may disappear or move to another tavern,
// but only the issuing town can pay out the original warrant.
export function activeBounty(state: GameState, npcId: ID): Bounty | undefined {
  const entry = state.bounties?.[npcId]
  return entry?.status === 'active' && state.npcs[npcId]?.alive ? entry : undefined
}

export function claimableBounties(state: GameState) {
  return Object.values(state.bounties ?? {}).filter(entry => entry.status === 'claimable')
    .sort((a, b) => b.resolvedHour! - a.resolvedHour! || a.id.localeCompare(b.id))
}

export function bountyAuthority(state: GameState, entry: Bounty) {
  return state.politics?.countries[entry.jurisdictionId]?.name ?? REGIONS[worldNode(state, entry.townId).region].name
}

function issueBounty(state: GameState, npcId: ID, townId: ID, reward: number) {
  const npc = state.npcs[npcId]
  const town = worldNode(state, townId)
  if (!npc?.alive || state.eventFlags[`custody:${npcId}`] || !town?.facilities.includes('tavern')) return
  const registry = state.bounties ??= {}
  registry[npcId] ??= {
    id: `bounty/${npcId}`, targetNpcId: npcId, townId, jurisdictionId: countryAt(state, townId)?.id ?? town.region,
    rewardGold: clamp(reward, rules.minimumGold, rules.maximumGold), issuedHour: state.worldHour, status: 'active',
  }
}

// Use a stable sample, never a fresh roll at each board refresh. Otherwise every
// resident with negative alignment would eventually acquire a warrant.
export function canIssueCapture(state: GameState, npc: NPC) {
  if (activeBounty(state, npc.id)) return true
  if (state.bounties?.[npc.id] || npc.alignment > 0 || npc.id.startsWith('family-')) return false
  const seed = state.world?.streamSeeds.residents ?? state.seed
  return streamSeed(seed, `capture/${npc.id}`) % 100 < rules.captureCandidatePercent
}

export function registerCaptureOffer(state: GameState, quest: Quest) {
  if (quest.templateId === 'capture' && quest.targetNpcId) {
    issueBounty(state, quest.targetNpcId, quest.originNodeId, quest.rewardGold)
  }
}

export function initializeBounties(state: GameState) {
  if (state.bounties !== undefined) return
  state.bounties = {}
  // Existing contracts take precedence when migrating an older save with
  // competing offers. Do not infer a reward for any past death or arrest.
  for (const status of ['accepted', 'offered']) {
    for (const quest of Object.values(state.quests)) {
      if (quest.status === status && !quest.settled) registerCaptureOffer(state, quest)
    }
  }
  const townId = state.world?.startNodeId ?? BALANCE.start.nodeId
  const starter = state.world
    ? Object.values(state.npcs).filter(npc => npc.homeNodeId === townId && npc.recruitable && npc.alignment <= 0)
      .sort((a, b) => a.alignment - b.alignment || a.id.localeCompare(b.id))[0]
    : state.npcs[rules.classicStarterId]
  if (starter?.status === 'alive' && starter.id !== state.partner?.npcId && !starter.id.startsWith('family-')) {
    issueBounty(state, starter.id, townId, rules.starterGold)
  }
}

// A live arrest is paid only through the original quest report. An unrelated
// death or black-market contract must never issue an additional cash reward.
export function cancelBounty(state: GameState, npcId: ID) {
  const entry = state.bounties?.[npcId]
  if (entry?.status !== 'active') return
  entry.status = 'cancelled'
  entry.resolvedHour = state.worldHour
}

function recordReceipt(state: GameState, entry: Bounty, type: 'BountyClaimable' | 'BountyClaimed', message: string) {
  const event: HistoryEvent = log(state, type, message, [entry.targetNpcId, entry.id, entry.townId, entry.jurisdictionId])
  // Opposing travellers have different last nodes. The proof of death must
  // use the victim's recorded location, while payout uses the actual tavern.
  if (type === 'BountyClaimable') event.locationId = state.npcs[entry.targetNpcId].nodeId
  event.bountyGold = entry.rewardGold
}

export function resolveBountyDeath(state: GameState, npcId: ID, byPlayer: boolean) {
  const npc = state.npcs[npcId]
  const entry = state.bounties?.[npcId]
  if (!npc || npc.alive || entry?.status !== 'active') return
  if (!byPlayer) return cancelBounty(state, npcId)
  entry.status = 'claimable'
  entry.resolvedHour = state.worldHour
  recordReceipt(state, entry, 'BountyClaimable',
    `击杀通缉犯${npc.name}。${bountyAuthority(state, entry)}悬赏 ${entry.rewardGold} G，请前往${worldNode(state, entry.townId).name}酒馆领取赏金。`)
}

export function claimBounty(state: GameState, bountyId: ID) {
  const entry = Object.values(state.bounties ?? {}).find(record => record.id === bountyId)
  if (!entry || entry.status !== 'claimable' || state.npcs[entry.targetNpcId]?.status !== 'dead') return '没有这笔待领取的赏金。'
  const town = worldNode(state, entry.townId)
  if (state.location.kind !== 'town' || state.location.nodeId !== entry.townId || !town?.facilities.includes('tavern')) {
    return `请到${town.name}酒馆领取赏金。`
  }
  if (state.combat || state.guard || state.ending || (state.travel && state.travel.paused !== 'town')) return '请先处理眼前的情况。'
  const shares = shareGold(state, entry.rewardGold)
  if (!shares.length) return '队伍暂时无法收下这笔赏金。'
  entry.status = 'claimed'
  entry.claimedHour = state.worldHour
  recordReceipt(state, entry, 'BountyClaimed',
    `在${town.name}领取了${state.npcs[entry.targetNpcId].name}的赏金 ${entry.rewardGold} G（${goldShareText(shares)}）。`)
}

export function validateBounties(state: GameState) {
  const registry = state.bounties
  if (registry !== undefined && (!registry || typeof registry !== 'object' || Array.isArray(registry))) return false
  // Cross-check the permanent receipts so an already paid reward cannot be
  // reopened by reverting just its status or removing its collection time.
  const earned = new Map<ID, number>()
  const paid = new Map<ID, number>()
  for (const [index, event] of state.history.entries()) {
    if (event.type !== 'BountyClaimable' && event.type !== 'BountyClaimed') {
      if (event.bountyGold !== undefined) return false
      continue
    }
    const [npcId, bountyId, townId, issuer] = event.subjectIds
    const entry = registry?.[npcId]
    const records = event.type === 'BountyClaimable' ? earned : paid
    if (!entry || entry.id !== bountyId || entry.townId !== townId || entry.jurisdictionId !== issuer ||
        event.subjectIds.length !== 4 || event.bountyGold !== entry.rewardGold || records.has(npcId)) return false
    if (records === paid) {
      if (event.locationId !== townId || !earned.has(npcId)) return false
    } else {
      const death = state.history[index - 1]
      if (death?.type !== 'NpcDied' || death.subjectIds[0] !== npcId ||
          death.hour !== event.hour || death.locationId !== event.locationId) return false
    }
    records.set(npcId, event.hour)
  }
  if (!registry) return true // Migrated after the remainder of the save has validated.
  for (const [npcId, entry] of Object.entries(registry)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.targetNpcId !== npcId ||
        entry.id !== `bounty/${npcId}` || !Object.hasOwn(state.npcs, npcId) ||
        typeof entry.townId !== 'string' || typeof entry.jurisdictionId !== 'string') return false
    const npc = state.npcs[npcId]
    const town = worldNode(state, entry.townId)
    if (town?.kind !== 'town' || !town.facilities.includes('tavern') ||
        (entry.jurisdictionId !== town.region && !Object.hasOwn(state.politics?.countries ?? {}, entry.jurisdictionId)) ||
        !Number.isSafeInteger(entry.rewardGold) || entry.rewardGold < rules.minimumGold || entry.rewardGold > rules.maximumGold ||
        !Number.isSafeInteger(entry.issuedHour) || entry.issuedHour < 0 || entry.issuedHour > state.worldHour) return false
    const { status, resolvedHour, claimedHour } = entry
    const custody = state.eventFlags[`custody:${npcId}`]
    if (paid.get(npcId) !== claimedHour || (status === 'claimed') !== paid.has(npcId) ||
        (status === 'claimable' || status === 'claimed') !== earned.has(npcId)) return false
    if (status === 'active') {
      if (resolvedHour !== undefined || !npc.alive || custody) return false
      continue
    }
    if (resolvedHour === undefined || !Number.isSafeInteger(resolvedHour) || resolvedHour < entry.issuedHour || resolvedHour > state.worldHour) return false
    if (status === 'cancelled') {
      if (npc.alive && !custody) return false
    } else if ((status !== 'claimable' && status !== 'claimed') || npc.alive || custody || earned.get(npcId) !== resolvedHour ||
        (claimedHour !== undefined && (!Number.isSafeInteger(claimedHour) || claimedHour < resolvedHour || claimedHour > state.worldHour))) return false
  }
  return true
}
