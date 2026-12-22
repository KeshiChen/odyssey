import { BALANCE } from '../content/catalog'
import { log } from '../core/shared'
import type { GameState, HistoryEvent, ID, TownFine } from '../core/types'
import { worldNode } from '../world/access'
import { adjustReputation, recordViolation } from './law'
import { adjustCountryReputation, countryAt } from './politics'

const rules = BALANCE.townJustice
export const ASSAULT_FINE = rules.assaultFine

export function townFine(state: GameState, townId: ID): TownFine | undefined {
  return state.townFines && Object.hasOwn(state.townFines, townId) ? state.townFines[townId] : undefined
}

// Called once when combat is opened. The town bills the party instead of
// applying a second, decaying wanted-score fine in the entire jurisdiction.
export function recordAssault(state: GameState, npcId: ID): string | undefined {
  const node = worldNode(state, state.location.nodeId)
  const victim = state.npcs[npcId]
  if (state.location.kind !== 'town' || !victim?.alive || victim.nodeId !== node.id) return '无法在此登记袭击。'
  const jurisdictionId = countryAt(state, node.id)?.id ?? node.region
  const accounts = state.townFines ??= {}
  const fine = accounts[node.id] ??= { townId: node.id, jurisdictionId, outstanding: 0, enforced: false, incidents: [] }
  const index = state.history.length
  fine.incidents.push({
    type: 'assault', targetId: npcId, jurisdictionId, hour: state.worldHour,
    amount: ASSAULT_FINE, paid: 0, balanceBefore: fine.outstanding, historyIndex: index,
  })
  fine.outstanding += ASSAULT_FINE
  if (fine.outstanding >= rules.enforcementThreshold) fine.enforced = true
  adjustReputation(state, node.region, -rules.assaultReputationLoss)
  adjustCountryReputation(state, node.id, -rules.assaultReputationLoss)
  const reason = `袭击${victim.name}`
  const event: HistoryEvent = log(state, 'TownFineIssued', `${reason}，${node.name}处以 ${ASSAULT_FINE} G 重罪罚款。尚欠 ${fine.outstanding} G。`, [npcId, jurisdictionId])
  event.fineGold = ASSAULT_FINE
  recordViolation(state, node.region, 0, reason, node.id, event.id, rules.assaultSeverity, true)
}

// Settle oldest incidents first. The issuing authority keeps its right to
// the money even if a different country has since taken over the town.
export function payTownFine(state: GameState, townId: ID, amount: number): string | undefined {
  if (state.location.kind !== 'town' || state.ending || (state.travel && !['town', 'guard'].includes(state.travel.paused)) ||
      (state.guard && (!state.guard.awaitingDecision || state.guard.to !== townId)) ||
      (state.combat && !(state.guard?.awaitingDecision && state.combat.source.type === 'guard'))) return '现在无法缴纳重罪罚款。'
  const fine = townFine(state, townId)
  if (!fine?.outstanding) return '该城镇没有未清重罪罚款。'
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > fine.outstanding) return '请输入有效的缴款金额。'
  if (state.gold < amount) return '主角持有的金币不足。'

  let left = amount
  for (const incident of fine.incidents) {
    const received = Math.min(left, incident.amount - incident.paid)
    if (state.politics) {
      const issuer = state.politics.countries[incident.jurisdictionId]
      if (!issuer || !Number.isSafeInteger(issuer.treasury + received)) return '原辖区目前无法收取这笔款项。'
      issuer.treasury += received
    }
    incident.paid += received
    left -= received
    if (!left) break
  }
  state.gold -= amount
  fine.outstanding -= amount
  if (!fine.outstanding) fine.enforced = false
  const balance = fine.outstanding ? `尚欠 ${fine.outstanding} G。` : '已结清该城重罪罚款。'
  const event: HistoryEvent = log(state, 'TownFinePaid', `向${worldNode(state, townId).name}缴纳重罪罚款 ${amount} G。${balance}`, [townId])
  event.fineGold = amount
}
