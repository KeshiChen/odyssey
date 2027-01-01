import { BALANCE } from '../content/catalog'
import rules from '../content/learning-rules.json'
import { traitEffect, traitScale } from '../systems/traits'
import type { Actor, SkillDef } from './types'

type Learner = Pick<Actor, 'origin' | 'traits'>

// Faction charters override tuition only. Legacy external abilities default to universal.
export function learningCosts(actor: Learner, skill: SkillDef, factionFee?: number) {
  const nativeOrigins = skill.nativeOrigins ?? []
  const universal = skill.universalLearning === true || (!skill.nativeOrigins && skill.universalLearning === undefined)
  const isCrossClass = !universal && !nativeOrigins.includes(actor.origin)
  const learningMultiplier = isCrossClass ? rules.crossClassMultiplier : 1
  const baseGoldCost = factionFee ?? skill.goldCost ?? skill.learnCost
  const price = skill.potentialCost ?? skill.learnCost
  const basePotentialCost = factionFee !== undefined && !(Number.isSafeInteger(price) && price > 0)
    ? rules.factionPotentialFallback : price
  const key = skill.kind === 'spell' ? 'spellLearning' : 'physicalLearning'
  const traitModifier = traitEffect(actor, key)
  const potentialCost = basePotentialCost > 0 ? traitScale(actor, key, basePotentialCost * learningMultiplier, 1) : 0
  const hours = BALANCE.time.hoursPerDay * rules.nativeDays * learningMultiplier
  return {
    nativeOrigins, universal, isCrossClass, learningMultiplier, hours,
    baseGoldCost, basePotentialCost, goldCost: baseGoldCost, potentialCost, traitModifier,
  }
}

export function skillPotential(actor: Learner, skill: SkillDef) {
  return learningCosts(actor, skill).potentialCost
}
