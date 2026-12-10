import { ITEMS, NODES } from '../content/catalog'
import { addItem, log } from '../core/shared'
import type { GameState, NPC, Quest } from '../core/types'

export function takeCaptureAssets(state: GameState, quest: Quest, npc: NPC) {
  const gold = npc.gold
  npc.gold = 0
  state.gold += gold
  const collected: string[] = []
  const held: string[] = []
  for (const itemId of Object.values(npc.equipment)) {
    if (addItem(state, itemId, 1, true)) collected.push(ITEMS[itemId].name)
    else {
      const loot = quest.captureLoot ??= {}
      loot[itemId] = (loot[itemId] ?? 0) + 1
      held.push(ITEMS[itemId].name)
    }
  }
  npc.equipment = {}
  log(state, 'CaptureLootTaken', `清点${npc.name}的随身财物，队伍收下 ${gold} G${collected.length ? `及${collected.join('、')}` : ''}。`, [quest.id, npc.id])
  if (held.length) {
    log(state, 'CaptureLootStored', `背包空间不足，${held.join('、')}已交${NODES[quest.targetNodeId].name}卫兵代管，可在委托日志领取。`, [quest.id])
  }
}

export function claimCaptureLoot(state: GameState, quest: Quest | undefined) {
  if (!quest?.captureLoot) return '没有待领的缴获装备。'
  if (state.location.kind !== 'town' || state.location.nodeId !== quest.targetNodeId) return '请回拘捕地点领取缴获装备。'
  const collected: string[] = []
  for (const [itemId, quantity] of Object.entries(quest.captureLoot)) {
    let remaining = quantity
    while (remaining && addItem(state, itemId, 1, true)) remaining--
    if (remaining === quantity) continue
    if (remaining) quest.captureLoot[itemId] = remaining
    else delete quest.captureLoot[itemId]
    collected.push(ITEMS[itemId].name)
  }
  if (!collected.length) return '请先腾出背包空间。'
  if (!Object.keys(quest.captureLoot).length) delete quest.captureLoot
  log(state, 'CaptureLootClaimed', `从当地卫兵处领回了${collected.join('、')}。`, [quest.id])
}
