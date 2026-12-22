import { ITEMS } from '../content/catalog'
import { itemReportLimit } from '../content/npc-intelligence.json'
import { questGuests } from '../core/quest-guests'
import { log } from '../core/shared'
import type { GameState, ID, Item, ItemHolder } from '../core/types'
import { agencyUnavailable, INTEL_FEE, snapshot } from './npc-intelligence'

export const ITEM_CATEGORIES = {
  weapon: '武器', armor: '防具', accessory: '饰品', consumable: '消耗品', material: '材料', trade: '贸易品',
} as const

export type ItemCategory = keyof typeof ITEM_CATEGORIES

export function isSearchableItem(itemId: ID) {
  if (typeof itemId !== 'string' || !Object.hasOwn(ITEMS, itemId)) return false
  const item = ITEMS[itemId]
  return Object.hasOwn(ITEM_CATEGORIES, item.type) && item.sellable !== false && !item.tags?.includes('bound')
}

export function itemIntelAvailable(state: GameState, itemId: ID) {
  return isSearchableItem(itemId) && (state.settings.expandedArsenal !== false || !ITEMS[itemId].rarity)
}

export function itemOptions(state: GameState, category: ItemCategory): Item[] {
  return Object.values(ITEMS).filter(item => item.type === category && itemIntelAvailable(state, item.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id))
}

// Do not call observeNpc or store a full character dossier. A holder search buys
// only evidence about this particular item and the last public place seen.
function findHolders(state: GameState, itemId: ID) {
  const excluded = new Set([state.player.id, ...state.partyIds, ...questGuests(state).map(npc => npc.id)])
  const holders: ItemHolder[] = []
  for (const npc of Object.values(state.npcs)) {
    if (!npc.alive || excluded.has(npc.id) || (npc.status !== 'alive' && npc.status !== 'travel')) continue
    const carried = npc.inventory?.[itemId] ?? 0
    const equipped = Object.values(npc.equipment).filter(id => id === itemId).length
    if (!carried && !equipped) continue
    const { npcId, name, role, status, nodeId, nextNodeId, hour, wanted } = snapshot(state, npc, 'agency')
    if (!nodeId) continue
    holders.push({ npcId, name, role, status, nodeId, nextNodeId, hour, wanted: !!wanted, carried, equipped })
  }
  return holders.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN') || a.npcId.localeCompare(b.npcId))
}

export function purchaseItemIntel(state: GameState, itemId: ID): string | undefined {
  const closed = agencyUnavailable(state)
  if (closed) return closed
  if (!itemIntelAvailable(state, itemId)) return '请选择可查询的物品。'
  if (state.gold < INTEL_FEE) return `查询持有人需要 ${INTEL_FEE} G。`
  const holders = findHolders(state, itemId)
  const kept = state.itemIntel?.filter(entry => entry.itemId !== itemId) ?? []
  state.itemIntel = [{ itemId, hour: state.worldHour, holders }, ...kept].slice(0, itemReportLimit)
  state.gold -= INTEL_FEE
  const result = holders.length ? `查到 ${holders.length} 位持有人` : '未查到持有人'
  log(state, 'ItemIntelQueried', `支付 ${INTEL_FEE} G，向情报所打听${ITEMS[itemId].name}，${result}。`)
}
