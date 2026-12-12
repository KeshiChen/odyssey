import { BALANCE, ORIGINS } from '../content/catalog'
import { personalGold } from './party-property'
import { STATS, party, trainQuote } from './shared'
import type { Actor, GameState, ID, NPC, Stat } from './types'

export function preferredTrainingStat(actor: Actor): Stat {
  const preference = (actor as Actor & Pick<NPC, 'trainingPreference'>).trainingPreference
  if (preference) return preference
  const strengths = ORIGINS[actor.origin].efficiency
  return STATS.reduce((best, stat) => (strengths[stat] ?? 1) < (strengths[best] ?? 1) ? stat : best)
}

function trainingEntry(state: GameState, actor: Actor, stat: Stat, specialist: boolean) {
  const quote = trainQuote(actor, stat, specialist)
  const reason = quote.reason ?? (actor.potential < quote.potential ? '潜能不足' :
    personalGold(state, actor.id) < quote.gold ? '个人金币不足' : undefined)
  return { ...quote, actor, stat, specialist, reason }
}

export function trainingPlan(state: GameState, actorId: ID, stat: Stat, specialist = false) {
  const primary = trainingEntry(state, party(state).find(actor => actor.id === actorId) ?? state.player, stat, specialist)
  const companions = primary.actor.id === state.player.id ? party(state).slice(1).map(actor => {
    const preference = preferredTrainingStat(actor)
    const advanced = specialist && actor.stats[preference] >= BALANCE.training.cap
    return trainingEntry(state, actor, preference, advanced)
  }) : []
  return { primary, companions }
}
