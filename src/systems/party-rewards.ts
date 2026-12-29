import { BALANCE, ITEMS } from '../content/catalog'
import { itemSlot } from '../core/equipment'
import { addPersonalItem, personalBagLoad, personalGold, personalInventory, setPersonalGold } from '../core/party-property'
import { clamp, party, random } from '../core/shared'
import { partyTraitEffect } from './traits'
import type { GameState, ID, Item } from '../core/types'

export interface GoldShare { actorId: ID; name: string; amount: number }
export interface LootAward { actorId: ID; name: string; quantity: number; roll?: number }
export interface LootDistribution { awards: LootAward[]; unclaimed: number }

export function goldShareText(shares: readonly GoldShare[]) {
  return shares.map(share => `${share.name} ${share.amount} G`).join('、')
}

export function lootAwardText(itemId: ID, awards: readonly LootAward[]) {
  return awards.map(award => `${award.name}领到${ITEMS[itemId].name}${award.quantity > 1 ? ` ×${award.quantity}` : ''}${award.roll ? `（掷出 ${award.roll}）` : ''}`).join('、')
}

export function rewardParticipants(state: GameState, eligibleIds?: readonly ID[]) {
  const allowed = eligibleIds && new Set(eligibleIds)
  return party(state).filter(actor => actor?.alive && actor.hp > 0 && (!allowed || allowed.has(actor.id)))
}

export function bonusLootChance(state: GameState, chance: number, eligibleIds: readonly ID[]) {
  if (chance === 1) return 1 // Guaranteed items, including boss relics, never depend on luck.
  const modifier = partyTraitEffect(rewardParticipants(state, eligibleIds), 'loot')
  if (!modifier) return chance
  return clamp(chance * (100 + modifier) / 100, 0, BALANCE.combat.bonusDropCap)
}

function goldShares(state: GameState, total: number, eligibleIds?: readonly ID[]): GoldShare[] {
  const members = rewardParticipants(state, eligibleIds)
  if (!Number.isSafeInteger(total) || total < 0 || !members.length) return []
  const base = Math.floor(total / members.length)
  return members.map((actor, index) => ({
    actorId: actor.id,
    name: actor.name,
    amount: base + Number(index < total % members.length),
  }))
}

export function shareGold(state: GameState, total: number, eligibleIds?: readonly ID[]) {
  const shares = goldShares(state, total, eligibleIds).filter(share => share.amount > 0)
  if (shares.some(({ actorId, amount }) => !Number.isSafeInteger(personalGold(state, actorId) + amount))) return []
  for (const { actorId, amount } of shares) {
    setPersonalGold(state, actorId, personalGold(state, actorId) + amount)
  }
  return shares
}

export function canPayShared(state: GameState, total: number, eligibleIds?: readonly ID[]) {
  if (total === 0) return true
  const shares = goldShares(state, total, eligibleIds)
  return shares.length > 0 && shares.every(({ actorId, amount }) => personalGold(state, actorId) >= amount)
}

export function payShared(state: GameState, total: number, eligibleIds?: readonly ID[]) {
  if (!canPayShared(state, total, eligibleIds)) return false
  for (const { actorId, amount } of goldShares(state, total, eligibleIds)) {
    if (amount > 0) setPersonalGold(state, actorId, personalGold(state, actorId) - amount)
  }
  return true
}

function availableSpace(state: GameState, actorId: ID, item: Item) {
  const limit = item.unique ? 1 : item.stackLimit ?? Infinity
  return Math.max(0, Math.min(
    BALANCE.economy.capacity - personalBagLoad(state, actorId),
    limit - (personalInventory(state, actorId)[item.id] ?? 0),
  ))
}

export function awardLoot(state: GameState, itemId: ID, quantity = 1, eligibleIds?: readonly ID[], transfer = false): LootDistribution {
  const awards: LootAward[] = []
  const item = ITEMS[itemId]
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || !item || item.type === 'quest') return { awards, unclaimed: 0 }
  if (item.unique && state.relics?.[item.id] && !transfer) return { awards, unclaimed: 0 }
  let unclaimed = item.unique ? 1 : quantity
  const members = rewardParticipants(state, eligibleIds)
  if (!itemSlot(item)) {
    for (const actor of members) {
      const count = Math.min(unclaimed, availableSpace(state, actor.id, item))
      if (count > 0 && addPersonalItem(state, actor.id, item.id, count, transfer)) {
        awards.push({ actorId: actor.id, name: actor.name, quantity: count })
        unclaimed -= count
      }
      if (!unclaimed) break
    }
    return { awards, unclaimed }
  }

  // Until a copy can be carried, it remains in custody with no dice result to repeat.
  while (unclaimed > 0 && members.some(actor => availableSpace(state, actor.id, item) > 0)) {
    const ranked = members.map(actor => ({
      actor,
      roll: members.length > 1 ? 1 + Math.floor(random(state) * 100) : undefined,
    })).sort((a, b) => (b.roll ?? 0) - (a.roll ?? 0))
    const winner = ranked.find(({ actor }) => addPersonalItem(state, actor.id, item.id, 1, transfer))
    if (!winner) break
    awards.push({ actorId: winner.actor.id, name: winner.actor.name, quantity: 1, roll: winner.roll })
    unclaimed--
  }
  return { awards, unclaimed }
}
