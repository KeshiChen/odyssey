import { BALANCE, ITEMS, ORIGINS } from '../content/catalog'
import settings from '../content/character-creation.json'
import { statRequirementError } from '../core/equipment'
import { derived, initializeActorArsenal, STATS, STAT_NAME } from '../core/shared'
import type { Actor, CharacterCreationBuild, ID, OwnedTrait, Stat, Stats } from '../core/types'
import { integerRoll, pick, randomStream, streamSeed } from '../world/generation-rng'
import { canGainTrait, TRAITS, type TraitDefinition } from './traits'

export const CREATION = settings
if (settings.maxAttributeBonus !== settings.attributePrices.length ||
    settings.attributePrices.some(n => !Number.isSafeInteger(n) || n < 1)) throw Error('创建属性费用配置有误。')

export function emptyBuild(): CharacterCreationBuild {
  return { attributeBonuses: { STR: 0, AGI: 0, INT: 0, SPI: 0 }, traitIds: [] }
}

export function attributeCost(levels: number) {
  if (!Number.isSafeInteger(levels) || levels < 0 || levels > settings.maxAttributeBonus) {
    throw RangeError(`属性加点须为 0 至 ${settings.maxAttributeBonus} 的整数。`)
  }
  return settings.attributePrices.slice(0, levels).reduce((sum, price) => sum + price, 0)
}

export function creationEligible(def: TraitDefinition) {
  return def.sources.includes('character_creation') && Number.isSafeInteger(def.creationCost) && def.creationCost !== 0
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function isBuild(value: unknown): value is CharacterCreationBuild {
  if (!object(value) || Object.keys(value).length !== 2 || !object(value.attributeBonuses) || !Array.isArray(value.traitIds)) return false
  if (!Object.hasOwn(value, 'attributeBonuses') || !Object.hasOwn(value, 'traitIds')) return false
  const bonuses = value.attributeBonuses
  return Object.keys(bonuses).length === STATS.length && STATS.every(stat => Object.hasOwn(bonuses, stat)) &&
    value.traitIds.length <= settings.maxPositiveAndMixed + settings.maxNegative && value.traitIds.every(id => typeof id === 'string')
}

export interface BuildQuote {
  attributeCost: number; traitCost: number; negativeRefund: number; remainingPoints: number
  positiveAndMixed: number; negative: number; stats: Stats; traits: OwnedTrait[]
}

// The UI may ask for an invalid proposal. Only valid quotes contain a spendable balance.
const insufficient = '创建潜力点不足。'
export function evaluateBuild(originId: ID, build: unknown): { valid: true; quote: BuildQuote } | { valid: false; reason: string } {
  const origin = ORIGINS[originId]
  if (typeof originId !== 'string' || !origin) return { valid: false, reason: '请选择有效出身。' }
  if (!isBuild(build)) return { valid: false, reason: '角色构筑格式或特质数量不正确。' }
  const stats = { ...origin.stats }
  let attributes = 0
  for (const stat of STATS) {
    const bonus = build.attributeBonuses[stat]
    if (!Number.isSafeInteger(bonus) || bonus < 0 || bonus > settings.maxAttributeBonus ||
        stats[stat] + bonus > BALANCE.training.specialistCap) {
      return { valid: false, reason: `${STAT_NAME[stat]}加点须为 0 至 ${settings.maxAttributeBonus} 的整数，且不得超过属性上限。` }
    }
    attributes += attributeCost(bonus)
    stats[stat] += bonus
  }
  const traits: OwnedTrait[] = []
  let negative = 0, positiveAndMixed = 0, negativeRefund = 0, traitCost = 0
  for (const id of build.traitIds) {
    const def = TRAITS[id]
    if (!def) return { valid: false, reason: '特质不存在。' }
    if (!creationEligible(def)) return { valid: false, reason: '此特质只能在冒险中获得。' }
    if (!canGainTrait({ origin: originId, traits }, id, 'character_creation')) {
      if (traits.some(t => t.id === id)) return { valid: false, reason: '不能重复选择同一特质。' }
      const conflict = traits.find(t => def.conflicts.includes(t.id))
      if (conflict) return { valid: false, reason: `与已选择特质互斥（${TRAITS[conflict.id].name}）。` }
      return { valid: false, reason: `「${def.name}」不符合当前出身或前置特质要求。` }
    }
    if (def.kind === 'negative') negative++
    else positiveAndMixed++
    if (negative > settings.maxNegative) return { valid: false, reason: '已达到负面特质数量上限。' }
    if (positiveAndMixed > settings.maxPositiveAndMixed) return { valid: false, reason: '已达到正面和混合特质数量上限。' }
    const cost = def.creationCost!
    if (cost < 0) negativeRefund -= cost
    else traitCost += cost
    if (negativeRefund > settings.maxRefund || settings.initialPoints + negativeRefund > settings.maxPoints) {
      return { valid: false, reason: '已达到潜力点返还上限。' }
    }
    traits.push({ id, source: 'character_creation', hour: 0 })
  }
  const remainingPoints = settings.initialPoints + negativeRefund - attributes - traitCost
  if (remainingPoints < 0) return { valid: false, reason: insufficient }
  return { valid: true, quote: { stats, traits, attributeCost: attributes, traitCost, negativeRefund, remainingPoints, negative, positiveAndMixed } }
}

export function changeAttribute(build: CharacterCreationBuild, stat: Stat, delta: 1 | -1): CharacterCreationBuild {
  return { ...build, attributeBonuses: { ...build.attributeBonuses, [stat]: build.attributeBonuses[stat] + delta } }
}

export function toggleTrait(origin: ID, build: CharacterCreationBuild, id: ID) {
  const remove = build.traitIds.includes(id)
  const next = { ...build, traitIds: remove ? build.traitIds.filter(key => key !== id) : [...build.traitIds, id] }
  const result = evaluateBuild(origin, next)
  if (result.valid) return { build: next, reason: undefined }
  const refund = (TRAITS[id]?.creationCost ?? 0) < 0
  return { build, reason: remove && refund && result.reason === insufficient
    ? '请先撤销部分属性或正面特质分配。' : result.reason }
}

interface StartingOptions {
  name: string; origin: ID; gender?: string; appearance?: string; build?: CharacterCreationBuild
}

// This is also the preview factory. No world, save slot or random stream is involved.
export function startingActor({ name, origin, gender = '未说明', appearance = '旅人', build = emptyBuild() }: StartingOptions): Actor {
  const result = evaluateBuild(origin, build)
  if (!result.valid) throw Error(result.reason)
  const { stats, traits, attributeCost } = result.quote
  const { age, armor } = BALANCE.start
  const custom = attributeCost > 0 || traits.length > 0
  const actor: Actor = {
    id: 'player', name, origin, gender, appearance, stats, traits,
    ...(custom ? { startingBuild: { origin, attributeBonuses: { ...build.attributeBonuses }, traitIds: [...build.traitIds] } } : {}),
    birthHour: -age * BALANCE.time.daysPerYear * BALANCE.time.hoursPerDay,
    hp: 0, mp: 0, fatigue: 0, potential: 0, alive: true,
    equipment: { mainHand: ORIGINS[origin].weapon, body: armor }, spells: [...ORIGINS[origin].spells],
  }
  for (const id of Object.values(actor.equipment)) {
    const error = statRequirementError(actor, ITEMS[id].requirements)
    if (error) throw Error(`初始装备「${ITEMS[id].name}」${error}`)
  }
  initializeActorArsenal(actor)
  const max = derived(actor)
  actor.hp = max.maxHP
  actor.mp = max.maxMP
  actor.sp = max.maxSP
  return actor
}

// A bounded draw without replacement, followed by an origin-weighted allocation.
export function randomBuild(origin: ID, seed: number, draw = 0): CharacterCreationBuild {
  const roll = randomStream(streamSeed(seed, `creation/${origin}/${draw}`))
  let build = emptyBuild()
  const pool = Object.values(TRAITS).filter(creationEligible)
  const desired = [pick([0, 0, 1, 1, 2, 3], roll), integerRoll(roll, 0, settings.maxPositiveAndMixed)]
  for (const [i, count] of desired.entries()) {
    const options = pool.filter(t => (t.kind === 'negative') === (i === 0))
    let taken = 0
    while (options.length && taken < count) {
      const [def] = options.splice(integerRoll(roll, 0, options.length - 1), 1)
      const next = toggleTrait(origin, build, def.id)
      if (!next.reason) { build = next.build; taken++ }
    }
  }
  for (let step = 0; step < settings.maxPoints; step++) {
    const choices = STATS.filter(stat => evaluateBuild(origin, changeAttribute(build, stat, 1)).valid)
    if (!choices.length) break
    const weighted = choices.flatMap(stat => ORIGINS[origin].efficiency[stat] ? [stat, stat] : [stat])
    build = changeAttribute(build, pick(weighted, roll), 1)
  }
  return evaluateBuild(origin, build).valid ? build : emptyBuild()
}

export function attributeAdjustment(origin: ID, build: CharacterCreationBuild, stat: Stat, delta: 1 | -1) {
  const next = changeAttribute(build, stat, delta)
  const result = evaluateBuild(origin, next)
  const level = build.attributeBonuses[stat]
  const target = next.attributeBonuses[stat]
  const price = target < 0 || target > settings.maxAttributeBonus ? undefined : Math.abs(attributeCost(level) - attributeCost(target))
  return { build: result.valid ? next : build, price, reason: result.valid ? undefined : result.reason }
}
