import { traitEffect, traitScale } from './traits'
import { BALANCE } from '../content/catalog'
import { addPersonalItem, personalGold, personalItemError, removePersonalItem } from '../core/party-property'
import { questGuests } from '../core/quest-guests'
import { clamp, isNpcDetained, npcIsLocal, party } from '../core/shared'
import type { Actor, GameState, ID } from '../core/types'
import { itemIntelAvailable } from './item-intelligence'
import { isRoadContact } from './road-encounters'

const rules = BALANCE.stealth

function availableMember(state: GameState, actor: Actor) {
  return actor.alive && actor.hp > 0 && actor.fatigue < 100 &&
    (actor.id === state.player.id || (state.partyIds.includes(actor.id) &&
      state.npcs[actor.id]?.status === 'party' && !isNpcDetained(state, actor.id)))
}

export function stealthTrainingQuote(state: GameState, actor: Actor) {
  const course = rules.training
  const level = actor.stealthLevel ?? 0
  const gold = course.gold + level * course.goldStep
  const potential = traitScale(actor, 'training', course.potential + level * course.potentialStep, 1)
  let reason: string | undefined
  if (level >= course.maxLevel) reason = '潜行已达到最高等级。'
  else if (!availableMember(state, actor)) reason = '请选择能行动的正式队员。'
  else if (personalGold(state, actor.id) < gold) reason = '个人金币不足。'
  else if (actor.potential < potential) reason = '潜能不足。'
  return { level, maxLevel: course.maxLevel, gold, potential, hours: course.hours, reason }
}

// Use the same fatigue threshold and speed penalty as combat for both sides.
function effectiveAgility(actor: Actor) {
  const { fatigueThreshold, fatigueSpeedFactor } = BALANCE.combat
  return Math.floor(actor.stats.AGI * (actor.fatigue > fatigueThreshold ? fatigueSpeedFactor : 1))
}

export function stealthPreview(state: GameState, npcId: ID, action: keyof typeof rules.base) {
  const target = state.npcs[npcId]
  if (!target?.alive) return
  return bestStealthCheck(state, action, effectiveAgility(target), traitEffect(target, 'awareness'))
}

export function bestStealthCheck(state: GameState, action: keyof typeof rules.base, targetAgility: number, extraAwareness = 0) {
  const awareness = targetAgility * rules.agilityFactor + extraAwareness
  let best: { actorId: ID; chance: number } | undefined
  for (const actor of party(state)) {
    if (!availableMember(state, actor)) continue
    const power = effectiveAgility(actor) * rules.agilityFactor + (actor.stealthLevel ?? 0) * rules.levelBonus
    const bonus = traitEffect(actor, action === 'assassinate' ? 'assassination' : 'theft')
    const chance = clamp(rules.base[action] + power + bonus - awareness, rules.minChance, rules.maxChance)
    // Compare the actual capped chances. The protagonist wins ties, then the lowest stable ID.
    if (!best || chance > best.chance ||
        (chance === best.chance && best.actorId !== state.player.id && actor.id < best.actorId)) {
      best = { actorId: actor.id, chance }
    }
  }
  return best
}

export function theftItems(state: GameState, npcId: ID): [ID, number][] {
  const npc = state.npcs[npcId]
  if (!npc || npc.id !== npcId || npcId === state.player.id || npc.hp <= 0 ||
      state.partyIds.includes(npcId) || questGuests(state).includes(npc)) return []
  if (!(npc.status === 'alive' && npcIsLocal(state, npc)) && !isRoadContact(state, npcId)) return []
  return Object.entries(npc.inventory ?? {}).filter(([id, quantity]) =>
    Number.isSafeInteger(quantity) && quantity > 0 && itemIntelAvailable(state, id))
}

export function theftError(state: GameState, npcId: ID, itemId: ID) {
  if (!theftItems(state, npcId).some(([id]) => id === itemId)) return '对方的背包里没有可拿取的这件物品。'
  return personalItemError(state, state.player.id, itemId, 1, true)
}

// Only the committed action rolls. No equipment, quest parcels or shop stock
// participate in this transfer. An item can have separate carried and worn copies.
export function transferTheft(state: GameState, npcId: ID, itemId: ID) {
  const error = theftError(state, npcId, itemId)
  if (error) return error
  const bag = state.npcs[npcId].inventory!
  const before = bag[itemId]
  if (!removePersonalItem(state, npcId, itemId)) return '对方已不再携带这件物品。'
  if (!addPersonalItem(state, state.player.id, itemId, 1, true)) {
    bag[itemId] = before
    return '背包无法收下这件物品。'
  }
}
