import { BALANCE, ITEMS } from '../content/catalog'
import { addPersonalItem, clampEquipmentResources, personalBagLoad, personalInventory, removePersonalItem } from './party-property'
import { derived, log, registerRelic, STAT_NAME } from './shared'
import type { Actor, GameState, Item, Slot, Stats } from './types'

export const EQUIPMENT_SLOTS: Record<Slot, string> = {
  mainHand: '主手', offHand: '副手', head: '头部', body: '身体', hands: '手部', feet: '脚部', accessory: '饰品',
}

export function itemSlot(item: Item): Slot | undefined {
  return item.slot ?? ({ weapon: 'mainHand', armor: 'body', accessory: 'accessory' } as const)[item.type as 'weapon' | 'armor' | 'accessory']
}

export function statRequirementError(actor: Actor, requirements?: Partial<Stats>) {
  for (const [stat, value] of Object.entries(requirements ?? {}) as [keyof Stats, number][]) {
    if (actor.stats[stat] < value) return `需要${STAT_NAME[stat]}达到 ${value}。`
  }
}

function returningGear(actor: Actor, slot: Slot, item?: Item) {
  const slots = item?.twoHanded ? [slot, 'offHand' as const] : [slot]
  return slots.flatMap(entry => actor.equipment[entry] ? [{ slot: entry, id: actor.equipment[entry]! }] : [])
}

function returnError(state: GameState, actor: Actor, toReturn: { id: string }[], taking?: Item) {
  if (personalBagLoad(state, actor.id) + toReturn.length - Number(Boolean(taking)) > BALANCE.economy.capacity) {
    return '背包空间不足，请先腾出位置。'
  }
  const bag = personalInventory(state, actor.id)
  const counts: Record<string, number> = {}
  for (const { id } of toReturn) {
    const next = (counts[id] ?? (bag[id] ?? 0) - Number(taking?.id === id)) + 1
    const limit = ITEMS[id].unique ? 1 : ITEMS[id].stackLimit
    if (limit && next > limit) return `背包已达到${ITEMS[id].name}的数量上限。`
    counts[id] = next
  }
}

type EquipmentSource = 'bag' | 'shop'

export function equipmentError(state: GameState, actor: Actor, item: Item, source: EquipmentSource = 'bag') {
  const slot = itemSlot(item)
  if (!slot) return '这件物品无法装备。'
  if (!actor.alive || actor.hp <= 0) return '队员需要休养。'
  if (source === 'bag' && !personalInventory(state, actor.id)[item.id]) return '此队员的背包中没有这件装备。'
  if (source === 'shop' && item.unique && state.relics?.[item.id]) return '此遗物已有归属。'
  if (state.settings.expandedArsenal === false && item.rarity) return '请先在设置中启用扩展战斗。'
  const requirement = statRequirementError(actor, item.requirements)
  if (requirement) return requirement
  if (slot === 'offHand' && ITEMS[actor.equipment.mainHand ?? '']?.twoHanded) return '双手武器正在占用副手，请先卸下主手武器。'
  // A direct purchase goes straight to the slot. Only a bag equip frees a bag space.
  return returnError(state, actor, returningGear(actor, slot, item), source === 'bag' ? item : undefined)
}

export function equipmentPreview(actor: Actor, slot: Slot, item: Item) {
  const equipment = { ...actor.equipment }
  const removed = returningGear(actor, slot, item)
  for (const entry of removed) delete equipment[entry.slot]
  equipment[slot] = item.id
  return { before: derived(actor), after: derived({ ...actor, equipment }), removed }
}

export function unequipError(state: GameState, actor: Actor, slot: Slot) {
  if (!actor.alive || actor.hp <= 0) return '队员需要休养。'
  const previous = actor.equipment[slot]
  if (!previous) return '这个部位没有已装备的物品。'
  return returnError(state, actor, [{ id: previous }])
}

export function changeEquipment(state: GameState, actor: Actor, slot: Slot, item?: Item, source: EquipmentSource = 'bag') {
  const error = item ? equipmentError(state, actor, item, source) : unequipError(state, actor, slot)
  if (error) return error
  const old = returningGear(actor, slot, item)
  if (item && source === 'bag') removePersonalItem(state, actor.id, item.id)
  for (const entry of old) {
    delete actor.equipment[entry.slot]
    if (!addPersonalItem(state, actor.id, entry.id, 1, true)) return '背包无法收纳卸下的装备。'
  }
  if (item) {
    if (source === 'shop') registerRelic(state, item.id)
    actor.equipment[slot] = item.id
  }
  clampEquipmentResources(actor)
  const removed = old.map(entry => ITEMS[entry.id].name).join('、')
  const text = item ? `装备了${item.name}${removed ? `，卸下${removed}` : ''}` : `卸下了${removed}`
  log(state, 'EquipmentChanged', `${actor.name}${text}。`, [actor.id])
}

export function fieldItemGains(item: Item) {
  let hp = item.hp ?? 0
  let mp = item.mp ?? 0
  let sp = 0
  for (const effect of item.effects ?? []) {
    const amount = Math.floor(effect.power + (effect.flat ?? 0))
    if (effect.kind === 'heal') hp += amount
    if (effect.kind === 'restoreMP') mp += amount
    if (effect.kind === 'restoreSP') sp += amount
  }
  return { hp, mp, sp }
}

export function fieldItemError(actor: Actor, item: Item) {
  if (item.type !== 'consumable' || !actor.alive || actor.hp <= 0) return '当前无法使用该物品。'
  const gain = fieldItemGains(item)
  if (!gain.hp && !gain.mp && !gain.sp) return '请在战斗中使用此物品。'
  const max = derived(actor)
  if ((!gain.hp || actor.hp >= max.maxHP) && (!gain.mp || actor.mp >= max.maxMP) && (!gain.sp || (actor.sp ?? max.maxSP) >= max.maxSP)) {
    return '对应状态已经回满。'
  }
}
