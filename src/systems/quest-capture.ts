import { ITEMS } from '../content/catalog'
import { itemSlot } from '../core/equipment'
import { clampEquipmentResources } from '../core/party-property'
import { log } from '../core/shared'
import type { GameState, ID, NPC, Quest } from '../core/types'
import { worldNode } from '../world/access'
import { awardLoot, goldShareText, lootAwardText, shareGold } from './party-rewards'

export function takeCaptureAssets(state: GameState, quest: Quest, npc: NPC, eligibleIds?: readonly ID[]) {
  const gold = npc.gold
  npc.gold = 0
  const shares = shareGold(state, gold, eligibleIds)
  const collected: string[] = []
  const held: string[] = []
  const equipment: [ID, number][] = Object.values(npc.equipment).map(itemId => [itemId, 1])
  npc.equipment = {}
  clampEquipmentResources(npc)
  const bag = npc.inventory
  if (bag) {
    for (const [itemId, quantity] of Object.entries(bag)) {
      if (!ITEMS[itemId] || !itemSlot(ITEMS[itemId])) continue
      equipment.push([itemId, quantity])
      delete bag[itemId]
    }
  }
  for (const [itemId, quantity] of equipment) {
    const result = awardLoot(state, itemId, quantity, eligibleIds, true)
    if (result.awards.length) collected.push(lootAwardText(itemId, result.awards))
    if (result.unclaimed) {
      const loot = quest.captureLoot ??= {}
      loot[itemId] = (loot[itemId] ?? 0) + result.unclaimed
      held.push(`${ITEMS[itemId].name}${result.unclaimed > 1 ? ` ×${result.unclaimed}` : ''}`)
    }
  }
  const distribution = [shares.length ? `队伍分配了金币（${goldShareText(shares)}）。` : '', collected.length ? `${collected.join('、')}。` : ''].join('')
  log(state, 'CaptureLootTaken', `清点了${npc.name}的随身财物。${distribution}`, [quest.id, npc.id])
  if (held.length) {
    log(state, 'CaptureLootStored', `背包空间不足，${held.join('、')}已交${worldNode(state, quest.targetNodeId)?.name ?? '当地'}卫兵代管，可在委托日志领取。`, [quest.id])
  }
}

export function claimCaptureLoot(state: GameState, quest: Quest | undefined) {
  if (!quest?.captureLoot) return '没有待领的缴获装备。'
  if (state.location.kind !== 'town' || state.location.nodeId !== quest.targetNodeId) return '请回拘捕地点领取缴获装备。'
  const collected: string[] = []
  for (const [itemId, quantity] of Object.entries(quest.captureLoot)) {
    const result = awardLoot(state, itemId, quantity, undefined, true)
    if (!result.awards.length) continue
    if (result.unclaimed) quest.captureLoot[itemId] = result.unclaimed
    else delete quest.captureLoot[itemId]
    collected.push(lootAwardText(itemId, result.awards))
  }
  if (!collected.length) return '请先腾出背包空间。'
  if (!Object.keys(quest.captureLoot).length) delete quest.captureLoot
  log(state, 'CaptureLootClaimed', `从当地卫兵处领回了装备。${collected.join('、')}。`, [quest.id])
}
