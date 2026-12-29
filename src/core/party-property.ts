import { recordTraitEvent } from '../systems/trait-events'
import { BALANCE, ITEMS } from '../content/catalog'
import { addItem, changeAffinity, clamp, derived, log, random, registerRelic, removeItem } from './shared'
import type { Actor, GameState, ID, NPC, PropertyAsset } from './types'

const EMPTY_BAG: Readonly<Record<ID, number>> = Object.freeze({})
type TransferDirection = 'gift' | 'request'

function findNpc(state: GameState, actorId: ID) {
  return Object.hasOwn(state.npcs, actorId) ? state.npcs[actorId] : undefined
}

export function personalGold(state: GameState, actorId = state.player.id): number {
  return actorId === state.player.id ? state.gold : findNpc(state, actorId)?.gold ?? 0
}

export function setPersonalGold(state: GameState, actorId: ID, value: number): boolean {
  if (!Number.isSafeInteger(value) || value < 0) return false
  if (actorId === state.player.id) {
    state.gold = value
    return true
  }
  const npc = findNpc(state, actorId)
  if (!npc) return false
  npc.gold = value
  return true
}

export function personalInventory(state: GameState, actorId = state.player.id): Readonly<Record<ID, number>> {
  return actorId === state.player.id ? state.inventory : findNpc(state, actorId)?.inventory ?? EMPTY_BAG
}

export function personalBagLoad(state: GameState, actorId = state.player.id): number {
  return Object.values(personalInventory(state, actorId)).reduce((total, quantity) => total + quantity, 0)
}

export function personalItemError(state: GameState, actorId: ID, itemId: ID, quantity: number, transfer: boolean) {
  const item = ITEMS[itemId]
  if (!item || item.type === 'quest' || !Number.isSafeInteger(quantity) || quantity <= 0) return '请选择可交接的物品与数量。'
  if (actorId !== state.player.id && !findNpc(state, actorId)) return '找不到物品的接收者。'
  if (personalBagLoad(state, actorId) + quantity > BALANCE.economy.capacity) return '接收者的背包空间不足。'
  const count = personalInventory(state, actorId)[itemId] ?? 0
  const limit = item.unique ? 1 : item.stackLimit
  if (limit !== undefined && count + quantity > limit) return `接收者已达到${item.name}的携带上限。`
  if (item.unique && state.relics?.[itemId] && !transfer) return `${item.name}已被取得。`
}

export function addPersonalItem(state: GameState, actorId: ID, itemId: ID, quantity = 1, transfer = false): boolean {
  if (actorId === state.player.id) return addItem(state, itemId, quantity, transfer)
  const npc = findNpc(state, actorId)
  if (!npc || personalItemError(state, actorId, itemId, quantity, transfer)) return false
  registerRelic(state, itemId)
  const bag = npc.inventory ??= {}
  bag[itemId] = (bag[itemId] ?? 0) + quantity
  return true
}

export function removePersonalItem(state: GameState, actorId: ID, itemId: ID, quantity = 1): boolean {
  if (actorId === state.player.id) return removeItem(state, itemId, quantity)
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return false
  const bag = findNpc(state, actorId)?.inventory
  if (!bag) return false
  const left = (bag[itemId] ?? 0) - quantity
  if (left < 0) return false
  if (left) bag[itemId] = left
  else delete bag[itemId]
  return true
}

export function clampEquipmentResources(actor: Actor) {
  const { maxHP, maxMP, maxSP } = derived(actor)
  actor.hp = Math.min(actor.hp, maxHP)
  actor.mp = Math.min(actor.mp, maxMP)
  actor.sp = Math.min(actor.sp ?? maxSP, maxSP)
}

function willingness(npc: NPC, asset: PropertyAsset) {
  const item = asset.kind === 'item' ? ITEMS[asset.itemId] : undefined
  const value = (item?.price ?? 1) * asset.quantity
  const personality = (npc.personality.includes('重情') ? 0.12 : 0) -
    (npc.personality.includes('逐利') ? 0.13 : 0) -
    (npc.personality.includes('谨慎') ? 0.06 : 0)
  const priority = asset.kind === 'item' && asset.slot ? 0.12 : 0
  return clamp(0.42 + npc.affinity * 0.005 + personality - Math.min(0.4, value / 400) - priority, 0.05, 0.95)
}

export function propertyTransferQuote(
  state: GameState, npcId: ID, asset: PropertyAsset, direction: TransferDirection,
): { reason?: string; chance?: number } {
  if (state.combat || state.ending || state.guard || state.location.kind === 'travel') return { reason: '需要在安全地点交接财物。' }
  if (direction !== 'gift' && direction !== 'request') return { reason: '请选择赠送或请求。' }
  const npc = findNpc(state, npcId)
  if (npcId === state.player.id || !npc?.alive || npc.hp <= 0 || npc.status !== 'party' || !state.partyIds.includes(npc.id)) {
    return { reason: '需要与仍可行动的正式队友交接。' }
  }
  const day = Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
  if (direction === 'request' && npc.lastPropertyRequestDay === day) return { reason: '今天已经向这位队友提出过请求。' }
  if (!asset || !Number.isSafeInteger(asset.quantity) || asset.quantity <= 0) return { reason: '请输入有效的数量。' }
  const giver = direction === 'gift' ? state.player : npc
  const receiver = direction === 'gift' ? npc : state.player
  if (asset.kind === 'gold') {
    if (personalGold(state, giver.id) < asset.quantity) return { reason: '提供方的金币不足。' }
    if (!Number.isSafeInteger(personalGold(state, receiver.id) + asset.quantity)) return { reason: '接收者的金币超出上限。' }
  } else if (asset.kind === 'item') {
    const item = ITEMS[asset.itemId]
    if (!item || item.type === 'quest') return { reason: '请选择可交接的物品。' }
    if (asset.slot !== undefined) {
      if (asset.quantity !== 1 || giver.equipment[asset.slot] !== item.id) return { reason: '指定槽位没有这件装备。' }
    } else if ((personalInventory(state, giver.id)[asset.itemId] ?? 0) < asset.quantity) {
      return { reason: '提供方的背包里没有足够数量。' }
    }
    const error = personalItemError(state, receiver.id, item.id, asset.quantity, true)
    if (error) return { reason: error }
  } else {
    return { reason: '请选择金币或物品。' }
  }
  return direction === 'request' ? { chance: willingness(npc, asset) } : {}
}

export function transferPartyProperty(state: GameState, npcId: ID, asset: PropertyAsset, direction: TransferDirection) {
  const quote = propertyTransferQuote(state, npcId, asset, direction)
  if (quote.reason) return quote.reason

  const npc = state.npcs[npcId]
  const giver = direction === 'gift' ? state.player : npc
  const receiver = direction === 'gift' ? npc : state.player
  const day = Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
  const description = asset.kind === 'gold' ? `${asset.quantity} G` : `${asset.quantity} 件${ITEMS[asset.itemId].name}`
  if (direction === 'request') {
    npc.lastPropertyRequestDay = day
    if (random(state) >= quote.chance!) {
      log(state, 'PropertyRefused', `${npc.name}决定保留${description}。`, [npcId])
      return
    }
  }

  if (asset.kind === 'gold') {
    setPersonalGold(state, giver.id, personalGold(state, giver.id) - asset.quantity)
    setPersonalGold(state, receiver.id, personalGold(state, receiver.id) + asset.quantity)
  } else {
    // The quote checked both owners. Transfer into the other bag before clearing the source.
    if (!addPersonalItem(state, receiver.id, asset.itemId, asset.quantity, true)) return '接收者无法收下物品。'
    if (asset.slot !== undefined) {
      delete giver.equipment[asset.slot]
      clampEquipmentResources(giver)
    } else {
      removePersonalItem(state, giver.id, asset.itemId, asset.quantity)
    }
  }

  if (direction === 'gift') {
    log(state, 'Gifted', `向${npc.name}赠送${description}。`, [npcId])
    if (npc.lastGiftDay !== day) {
      npc.lastGiftDay = day
      const favorite = asset.kind === 'item' && npc.preferredItem === asset.itemId
      const before = npc.affinity
      changeAffinity(state, npcId, favorite ? 8 : 3, '收下礼物', true)
      if (npc.affinity > before) recordTraitEvent(state, state.player, 'social')
    }
  } else {
    log(state, 'PropertyReceived', `${npc.name}同意交给你${description}。`, [npcId])
  }
}
