import { recordTraitEvent } from './trait-events'
import { BALANCE, ENEMIES, ITEMS } from '../content/catalog'
import rules from '../content/road-merchants.json'
import { addPersonalItem, personalItemError } from '../core/party-property'
import { actorById, log, random } from '../core/shared'
import type { BattleOutcome, Command, GameState, ID, MerchantRaid, RoadMerchant } from '../core/types'
import { fightMerchant } from './combat'
import { itemIntelAvailable } from './item-intelligence'
import { adjustAlignment, recordRoadAssault } from './law'
import { awardLoot, goldShareText, lootAwardText, shareGold } from './party-rewards'
import { jurisdictionNode } from './road-encounters'
import { isMerchantContact } from './road-merchants'
import { bestStealthCheck } from './stealth'

export function merchantSecurity(state: GameState) {
  const trip = state.travel!
  const leg = trip.segments[trip.edgeIndex]
  const escorts = rules.escorts[trip.merchant!.kind]
  const agility = ENEMIES.bandit.agi + escorts * rules.escortAgilityBonus
  return {
    escorts, check: bestStealthCheck(state, 'theft', agility),
    jurisdictionId: jurisdictionNode(leg.from, leg.to, leg.elapsed, leg.hours),
  }
}

// Closed premium orders are cargo too. Their remaining order size never resets.
export function merchantCargo(state: GameState, merchant: RoadMerchant) {
  return Object.entries(merchant.inventory).filter(([id, amount]) =>
    Number.isSafeInteger(amount) && amount > 0 && amount <= BALANCE.economy.capacity &&
    itemIntelAvailable(state, id) && !ITEMS[id].unique && ITEMS[id].price > 0)
}

function removeCargo(merchant: RoadMerchant, id: ID, quantity: number) {
  merchant.inventory[id] -= quantity
  if (!merchant.inventory[id]) delete merchant.inventory[id]
}

export function actOnMerchant(state: GameState, command: Extract<Command, { type: 'MERCHANT_ACTION' }>) {
  const { action, merchantId, itemId } = command
  if (!isMerchantContact(state, merchantId) || state.player.hp <= 0) return '只能对正在路上偶遇的商人采取行动。'
  if (action !== 'rob' && action !== 'theft') return '请选择打劫或偷窃。'
  const merchant = state.travel!.merchant!
  const { escorts, check, jurisdictionId } = merchantSecurity(state)
  if (action === 'theft') {
    if (!itemId || !merchantCargo(state, merchant).some(([id]) => id === itemId)) return '商人没有这件可偷取的货物。'
    if (!check) return '暂无能执行潜行的正式队员。'
    const reason = personalItemError(state, state.player.id, itemId, 1, true)
    if (reason) return reason
    const actor = actorById(state, check.actorId)!
    if (random(state) * 100 < check.chance) {
      if (!addPersonalItem(state, state.player.id, itemId, 1, true)) return '主角背包无法收下这件物品。'
      removeCargo(merchant, itemId, 1)
      recordTraitEvent(state, actor, 'theft')
      adjustAlignment(state, -BALANCE.npcActions.theftAlignmentLoss)
      log(state, 'TheftSucceeded', `${actor.name}从${merchant.name}的货包里取走了${ITEMS[itemId].name} ×1，已放入主角背包。`, [actor.id, itemId])
      return
    }
    log(state, 'StealthFailed', `${actor.name}的偷窃被${merchant.name}当场发现！`, [actor.id])
  }

  const error = fightMerchant(state, { type: 'merchantRaid', merchantId, trigger: action }, escorts)
  if (error) return error
  const text = action === 'rob' ? `你拦下${merchant.name}索要财物，对方拔出了武器。` : `${merchant.name}向队伍发起反击。`
  const event = log(state, 'MerchantAttacked', text)
  adjustAlignment(state, -BALANCE.npcActions.assaultAlignmentLoss)
  recordRoadAssault(state, jurisdictionId, merchant.name, event.id)
}

export function finishMerchantRaid(state: GameState, source: MerchantRaid, outcome: BattleOutcome, rewardIds: ID[]) {
  const merchant = state.travel?.merchant
  if (!merchant || merchant.id !== source.merchantId || merchant.summary) return
  let summary = '商人趁乱离开了，队伍没有拿到财物。'
  if (outcome === 'victory' && source.trigger === 'rob') {
    const shares = shareGold(state, merchant.gold, rewardIds)
    merchant.gold -= shares.reduce((sum, share) => sum + share.amount, 0)
    const results = shares.length ? [goldShareText(shares)] : []
    // Give scarce backpack space to the most valuable goods first.
    const cargo = merchantCargo(state, merchant).sort(([a], [b]) => ITEMS[b].price - ITEMS[a].price)
    for (const [id, quantity] of cargo) {
      const { awards, unclaimed } = awardLoot(state, id, quantity, rewardIds, true)
      if (!awards.length) continue
      removeCargo(merchant, id, quantity - unclaimed)
      results.push(lootAwardText(id, awards))
    }
    summary = results.length ? `打劫所得：${results.join('、')}。` : '没有可带走的财物。'
    if (merchantCargo(state, merchant).length) summary += '背包装不下的货物已留下。'
  }
  merchant.summary = summary + ' 通缉记录仍然有效。'
  log(state, 'MerchantDeparted', merchant.summary)
}
