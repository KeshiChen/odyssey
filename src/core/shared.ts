import { BALANCE, ITEMS, ORIGINS, REGIONS } from '../content/catalog'
import { traitEffect, traitScale } from '../systems/traits'
import { worldNode } from '../world/access'
import type { Actor, Element, GameState, ID, NPC, Quest, Region, Stat } from './types'

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const STATS: Stat[] = ['STR', 'AGI', 'INT', 'SPI']
export const STAT_NAME: Record<Stat, string> = { STR: '力量', AGI: '敏捷', INT: '智力', SPI: '精神' }
export const REGION_NAME = Object.fromEntries(Object.values(REGIONS).map(region => [region.id, region.name])) as Record<Region, string>
export const activeQuest = (quest: Quest) => quest.status === 'accepted' || quest.status === 'objectiveComplete'

export function random(state: GameState) {
  let value = state.rngState >>> 0 || 0x91e10da5
  value ^= value << 13
  value ^= value >>> 17
  value ^= value << 5
  state.rngState = value >>> 0
  return state.rngState / 4294967296
}

export function calendar(hour: number) {
  const day = Math.floor(hour / 24)
  return { year: 1 + Math.floor(day / 360), month: 1 + Math.floor(day / 30) % 12, day: day % 30 + 1, hour: hour % 24 }
}

export function dateText(hour: number, showHour = false) {
  const date = calendar(hour)
  return `旅历 ${date.year}年${date.month}月${date.day}日${showHour ? ` ${String(date.hour).padStart(2, '0')}:00` : ''}`
}

export function durationText(hours: number) {
  const days = Math.floor(hours / 24)
  const remainder = hours % 24
  return days ? `${days} 天${remainder ? ` ${remainder} 小时` : ''}` : `${remainder} 小时`
}

export const age = (state: GameState) => Math.floor((state.worldHour - state.player.birthHour) / 8640)
export const town = (state: GameState) => worldNode(state, state.location.nodeId)
export const party = (state: GameState): Actor[] => [state.player, ...state.partyIds.map(id => state.npcs[id])]
export const actorById = (state: GameState, id = state.player.id) => party(state).find(actor => actor.id === id)
export const countItem = (state: GameState, id: ID) => state.inventory[id] ?? 0
export const itemStock = (state: GameState, id: ID, nodeId = state.location.nodeId) => state.marketState[nodeId]?.[id] ?? 0
export const restCost = (state: GameState) => party(state).length * (state.location.nodeId === 'home' ? BALANCE.rest.homeGoldPerPerson : BALANCE.rest.goldPerPerson)

// A town stop still carries the itinerary. edgeIndex points at the leg just completed.
export function isSafeLocation(state: GameState) {
  const { combat, guard, location, travel } = state
  if (combat || guard || (location.kind !== 'town' && location.kind !== 'dungeon')) return false
  if (!travel) return true
  if (travel.paused !== 'town' || location.kind !== 'town') return false
  const arrived = travel.segments?.[travel.edgeIndex]
  return arrived?.to === location.nodeId && arrived.elapsed === arrived.hours &&
    travel.segments[travel.edgeIndex + 1]?.from === location.nodeId
}

export function isNpcDetained(state: GameState, id: ID) {
  return Boolean(state.eventFlags[`custody:${id}`]) || Object.values(state.quests).some(quest =>
    quest.templateId === 'kidnapping' && quest.status === 'accepted' && quest.targetNpcId === id && quest.escorting)
}

// Batch queries during a single schedule/board refresh. Custody flags remain independent.
export function npcQuestLocks(state: GameState) {
  const reserved = new Set<ID>()
  const detained = new Set<ID>()
  for (const quest of Object.values(state.quests)) {
    if (quest.status !== 'accepted' || !quest.targetNpcId) continue
    reserved.add(quest.targetNpcId)
    if (quest.templateId === 'kidnapping' && quest.escorting) detained.add(quest.targetNpcId)
  }
  return { reserved, detained }
}

export function npcIsLocal(state: GameState, npc: NPC) {
  return state.location.kind === 'town' && npc.alive && !isNpcDetained(state, npc.id) &&
    (npc.status === 'party' || npc.status === 'alive' && npc.nodeId === state.location.nodeId)
}

export function log(state: GameState, type: string, text: string, subjectIds: ID[] = []) {
  const event = {
    id: `event-${state.history.length + 1}`, hour: state.worldHour, type, subjectIds,
    locationId: state.location.nodeId, text, reputation: Object.values(state.regionalReputation),
  }
  state.history.push(event)
  return event
}

export function experienceReward(actor: Actor, amount: number) {
  return traitScale(actor, 'xp', amount, amount > 0 ? 1 : 0)
}

export function grantXP(state: GameState, amount: number, actor: Actor = state.player) {
  const reward = experienceReward(actor, amount)
  actor.lifetimeXP += reward
  actor.potential += reward
  return reward
}

export function bagLoad(state: GameState) {
  return Object.values(state.inventory).reduce((total, quantity) => total + quantity, 0)
}

export function hasBagSpace(state: GameState, quantity = 1) {
  return quantity <= BALANCE.economy.capacity - bagLoad(state)
}

export function registerRelic(state: GameState, id: ID) {
  if (ITEMS[id].unique && !state.relics?.[id]) {
    (state.relics ??= {})[id] = { instanceId: `relic-${id}`, itemId: id, sourceNodeId: state.location.nodeId }
  }
}

export function addItem(state: GameState, id: ID, quantity = 1, transfer = false) {
  const item = ITEMS[id]
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || !item || item.type === 'quest' || !hasBagSpace(state, quantity)) return false
  if (item.stackLimit && countItem(state, id) + quantity > item.stackLimit) return false
  if (item.unique) {
    if (quantity !== 1 || countItem(state, id) || (state.relics?.[id] && !transfer)) return false
    registerRelic(state, id)
  }
  state.inventory[id] = countItem(state, id) + quantity
  return true
}

export function removeItem(state: GameState, id: ID, quantity = 1) {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) return false
  const left = countItem(state, id) - quantity
  if (left < 0) return false
  if (left === 0) delete state.inventory[id]
  else state.inventory[id] = left
  return true
}

export function changeAffinity(state: GameState, id: ID, delta: number, reason: string, gift = false) {
  const npc = state.npcs[id]
  if (!npc) return
  const before = npc.affinity
  if (delta > 0) {
    const bonus = traitEffect(state.player, 'affinity') + (gift ? traitEffect(state.player, 'gift') : 0)
    // A small conversation gain should still reflect a non-zero modifier.
    if (bonus) delta = Math.max(1, delta + Math.sign(bonus) * Math.max(1, Math.round(delta * Math.abs(bonus) / 100)))
  }
  npc.affinity = clamp(before + delta, -100, 100)
  const change = npc.affinity - before
  if (change) npc.memory.push(log(state, 'RelationshipChanged', `${npc.name}的好感 ${change > 0 ? '+' : '−'}${Math.abs(change)}（${reason}）。`, [id]).id)
  if (npc.status === 'party' && npc.affinity <= BALANCE.party.leaveAffinity) {
    state.partyIds = state.partyIds.filter(member => member !== id)
    state.settings.autoBattleIds = state.settings.autoBattleIds.filter(member => member !== id)
    npc.status = 'alive'
    npc.nodeId = state.recentTown
    log(state, 'CompanionLeft', `${npc.name}离开队伍，前往${worldNode(state, npc.nodeId).name}。`, [id])
  }
}

export function initializeActorArsenal(actor: Actor) {
  actor.traits ??= []
  actor.skills ??= []
  actor.stealthLevel ??= 0
  actor.sp ??= maxStamina(actor)
}

export function maxStamina(actor: Actor) {
  const { baseSP, strengthSP, agilitySP } = BALANCE.combat
  return traitScale(actor, 'maxSP', baseSP + strengthSP * actor.stats.STR + agilitySP * actor.stats.AGI, 1)
}

export function derived(actor: Actor) {
  const { STR, AGI, INT, SPI } = actor.stats
  const gear = Object.values(actor.equipment).map(id => ITEMS[id]).filter(Boolean)
  const sum = (stat: 'power' | 'defense' | 'magicPower' | 'magicDefense' | 'block') => gear.reduce((total, item) => total + (item[stat] ?? 0), 0)
  const resistances: Partial<Record<Element, number>> = {}
  for (const item of gear) for (const [element, value] of Object.entries(item.resistances ?? {}) as [Element, number][]) {
    resistances[element] = (resistances[element] ?? 0) + value
  }
  for (const [element, value] of Object.entries(resistances) as [Element, number][]) {
    resistances[element] = clamp(value, -.5, .75)
  }
  return {
    maxHP: traitScale(actor, 'maxHP', 35 + 4 * STR + 2 * AGI, 1),
    maxMP: traitScale(actor, 'maxMP', 10 + 3 * INT + 2 * SPI, 1),
    maxSP: maxStamina(actor),
    attack: traitScale(actor, 'attack', 2 * STR + sum('power'), 1),
    defense: traitScale(actor, 'defense', STR + sum('defense'), 1),
    magicAttack: traitScale(actor, 'magicAttack', 2 * INT + SPI + sum('magicPower'), 1),
    magicDefense: traitScale(actor, 'magicDefense', SPI + Math.floor(INT / 2) + sum('magicDefense'), 1),
    block: clamp(sum('block'), 0, .65),
    equipmentTags: [...new Set(gear.flatMap(item => item.tags ?? []))],
    resistances,
    critChance: clamp(0.03 + SPI * 0.002 + traitEffect(actor, 'crit') / 100, 0.03, 0.35),
    atbPerSecond: (14 + 0.65 * AGI) * (1 + traitEffect(actor, 'atbSpeed') / 100) *
      (actor.fatigue > BALANCE.combat.fatigueThreshold ? BALANCE.combat.fatigueSpeedFactor : 1),
  }
}

export function trainQuote(actor: Actor, stat: Stat, specialist = false) {
  const training = BALANCE.training
  const value = actor.stats[stat]
  const base = training.baseCost + value
  const multiplier = specialist ? training.specialistMultiplier : 1
  let reason: string | undefined
  if (value >= training.specialistCap) reason = `已达到属性上限 ${training.specialistCap}。`
  else if (specialist && value < training.cap) reason = `请先用普通训练将这项属性提升到 ${training.cap}。`
  else if (!specialist && value >= training.cap) reason = `已达到普通训练上限 ${training.cap}，可在专业训练所继续提升。`
  else if (!actor.alive || actor.hp <= 0) reason = '队员需要休养。'
  else if (actor.fatigue >= 100) reason = '疲劳已满，请先休息。'
  return {
    reason,
    gold: Math.ceil(base * training.goldMultiplier) * multiplier,
    potential: traitScale(actor, 'training', Math.ceil(base * (ORIGINS[actor.origin].efficiency[stat] ?? 1)) * multiplier, 1),
    hours: specialist ? BALANCE.time.specialistTrain : BALANCE.time.train,
  }
}

export function trapTrainingQuote(state: GameState, actor: Actor) {
  const course = BALANCE.dungeon.trapTraining
  const potential = traitScale(actor, 'training', course.potential, 1)
  const gold = actor.id === state.player.id ? state.gold : state.npcs[actor.id]?.gold ?? 0
  let reason: string | undefined
  if (actor.trapTraining) reason = '已习得机关拆解。'
  else if (!actor.alive || actor.hp <= 0 || actor.fatigue >= 100) reason = '队员需要休养。'
  else if (gold < course.gold || actor.potential < potential) reason = '个人金币或潜能不足。'
  return { ...course, potential, reason }
}

export function deadlineConflicts(state: GameState, hours: number) {
  return Object.values(state.quests).filter(quest => activeQuest(quest) && quest.deadlineHour! < state.worldHour + hours)
}
