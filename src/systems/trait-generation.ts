import rules from '../content/trait-generation.json'
import type { GameState, ID, NPC, OwnedTrait } from '../core/types'
import { randomStream, streamSeed } from '../world/generation-rng'
import { canGainTrait, TRAITS } from './traits'

type Preferences = Record<string, Record<ID, number>>
const professionWeights: Preferences = rules.profession
const personalityWeights: Preferences = rules.personality
const pool = Object.values(TRAITS).filter(def => def.sources.includes('innate'))
const countTotal = rules.countWeights.reduce((sum, n) => sum + n, 0)
if (!countTotal || rules.countWeights.some(n => !Number.isSafeInteger(n) || n < 0) ||
    rules.countWeights.length > pool.length + 1) throw Error('初始特质数量权重无效。')
for (const table of [professionWeights, personalityWeights]) {
  for (const row of Object.values(table)) {
    for (const [id, multiplier] of Object.entries(row)) {
      if (!TRAITS[id]?.weight || !(multiplier > 0 && Number.isFinite(multiplier))) throw Error(`初始特质偏好无效：${id}`)
    }
  }
}

// A template's explicit list replaces the whole draw, even when empty.
export function authoredTraits(value: unknown, origin: ID, hour = 0) {
  if (!Array.isArray(value) || value.length > pool.length) return
  const traits: OwnedTrait[] = []
  for (const id of value) {
    if (typeof id !== 'string' || !canGainTrait({ traits, origin }, id, 'innate')) return
    traits.push({ id, source: 'innate', hour })
  }
  return traits
}

// Only called when creating an identity. The same actor keeps this list across all role changes.
export function generateTraits(state: Pick<GameState, 'seed' | 'world' | 'worldHour'>, id: ID,
  profession: string, authored?: readonly ID[], context?: Pick<NPC, 'origin' | 'personality'>) {
  const traits: OwnedTrait[] = []
  const actor = { traits, origin: context?.origin ?? profession }
  if (authored !== undefined) {
    const fixed = authoredTraits(authored, actor.origin, state.worldHour)
    if (!fixed) throw Error(`角色初始特质无效：${id}`)
    return fixed
  }

  const roll = randomStream(streamSeed(state.world?.streamSeeds.residents ?? state.seed, `resident/${id}/traits`))
  let ticket = roll() * countTotal
  const count = rules.countWeights.findIndex(weight => (ticket -= weight) < 0)
  if (!count) return traits
  const preferred = professionWeights[profession]
  const candidates = pool.map(def => {
    let weight = def.weight * (preferred?.[def.id] ?? 1)
    for (const value of context?.personality ?? []) weight *= personalityWeights[value]?.[def.id] ?? 1
    return { key: def.id, weight }
  })
  // Check the accumulated set before each draw. No retry loop for duplicate or incompatible results.
  for (let slot = 0; slot < count; slot++) {
    const eligible = candidates.filter(row => canGainTrait(actor, row.key, 'innate'))
    if (!eligible.length) break
    let draw = roll() * eligible.reduce((sum, row) => sum + row.weight, 0)
    const choice = eligible.find(row => (draw -= row.weight) < 0)!
    traits.push({ id: choice.key, source: 'innate', hour: state.worldHour })
  }
  return traits
}
