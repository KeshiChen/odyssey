import { recordTraitEvent } from '../systems/trait-events'
import type { Faction } from '../world/politics-types'
import { statRequirementError } from './equipment'
import { learningCosts } from './learning-costs'
import { personalGold, setPersonalGold } from './party-property'
import { actorById, durationText, log } from './shared'
import type { Actor, GameState, SkillDef } from './types'

export type AdvanceCourseTime = (state: GameState, hours: number) => void
interface Teaching {
  reason?: string
  faction?: Faction
}

// Local schools and faction charters check access separately. Everything about the
// learner, their resources and time is shared, without importing the world clock.
export function courseQuote(state: GameState, actor: Actor, skill: SkillDef, teaching: Teaching) {
  const costs = learningCosts(actor, skill, teaching.faction?.reputationRules.learnFee)
  const { goldCost, potentialCost, basePotentialCost, hours } = costs
  const gold = personalGold(state, actor.id)
  const known = (skill.kind === 'spell' ? actor.spells : actor.skills)?.includes(skill.id) ?? false
  const requirement = statRequirementError(actor, skill.requiredStats)
  const free = !teaching.faction && skill.learnCost === 0 && goldCost === 0 && basePotentialCost === 0
  let reason = teaching.reason
  if (!reason) {
    if (actorById(state, actor.id) !== actor || !actor.alive || actor.hp <= 0 ||
        (actor !== state.player && state.npcs[actor.id]?.status !== 'party')) reason = '当前无法进行学习。'
    else if (known) reason = '已经习得。'
    else if (requirement) reason = '属性未达到要求。' + requirement
    else if (!Number.isSafeInteger(state.worldHour + hours) || hours <= 0 ||
        (!free && ![goldCost, basePotentialCost, potentialCost].every(n => Number.isSafeInteger(n) && n > 0)) ||
        !Number.isSafeInteger(gold) || !Number.isSafeInteger(actor.potential)) reason = '当前无法进行学习。'
    else if (gold < goldCost && actor.potential < potentialCost) reason = '金币与潜能不足。'
    else if (gold < goldCost) reason = '金币不足。'
    else if (actor.potential < potentialCost) reason = '潜能不足。'
  }
  return {
    ...costs, learnerId: actor.id, skillId: skill.id, known,
    availableGold: gold, availablePotential: actor.potential, eligible: !reason, reason,
  }
}

export type SkillLearningQuote = ReturnType<typeof courseQuote>

export function attendCourse(state: GameState, actor: Actor, skill: SkillDef, teaching: Teaching, advanceTime: AdvanceCourseTime) {
  const quote = courseQuote(state, actor, skill, teaching)
  if (quote.reason) return quote.reason
  const completion = state.worldHour + quote.hours
  if (!setPersonalGold(state, actor.id, quote.availableGold - quote.goldCost)) return '当前无法进行学习。'
  actor.potential -= quote.potentialCost
  advanceTime(state, quote.hours)
  // Once started, fees are committed. Only the original attendee may finish.
  if (state.ending || state.worldHour !== completion || !actor.alive ||
      (state.player !== actor && state.npcs[actor.id] !== actor)) return
  const learned = skill.kind === 'spell' ? actor.spells : (actor.skills ??= [])
  learned.push(skill.id)
  recordTraitEvent(state, actor, 'training')
  const { faction } = teaching
  const type = faction ? 'FactionLesson' : skill.kind === 'spell' ? 'SpellLearned' : 'SkillLearned'
  const text = `${actor.name}${faction ? '在' + faction.name : ''}学习了 ${durationText(quote.hours)}，学会了「${skill.name}」。花费 ${quote.goldCost} G，消耗 ${quote.potentialCost} 潜能。`
  log(state, type, text, faction ? [faction.id, skill.id] : [skill.id, actor.id])
}
