import rules from '../content/initial-chaos.json'
import { clamp } from '../core/shared'
import type { ID } from '../core/types'
import { integerRoll, randomStream, streamSeed } from './generation-rng'
import type { DiplomaticRelation, TownState } from './politics-types'

export const DEFAULT_INITIAL_CHAOS = rules.default

export function validInitialChaos(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
}

export function chaosBand(value: number) {
  return rules.bands.find(band => value <= band.max)!
}

// Keep the original local variation and town tiers. No extra draws from the town,
// resident, military or event streams are needed for these starting conditions.
export function initialConditions(chaos: number) {
  const { baseline, peace, chaos: turmoil, starterMinSecurity, starterMaxUnrest } = rules.towns
  const mild = chaos <= baseline
  const delta = mild ? peace : turmoil
  const weight = mild ? (baseline - chaos) / baseline : (chaos - baseline) / (100 - baseline)
  return {
    stock: 1 + (delta.stock - 1) * weight,
    apply(town: TownState, starter: boolean) {
      for (const key of ['security', 'unrest', 'prosperity'] as const) {
        town[key] = clamp(Math.round(town[key] + delta[key] * weight), 0, 100)
      }
      if (starter) {
        town.security = Math.max(starterMinSecurity, town.security)
        town.unrest = Math.min(starterMaxUnrest, town.unrest)
      }
    },
  }
}

interface Pair extends DiplomaticRelation {
  left: ID
  right: ID
  front: boolean
}

function disjoint(a: Pair, b: Pair) {
  return a.left !== b.left && a.left !== b.right && a.right !== b.left && a.right !== b.right
}

export function initialRelations(
  chaos: number, politicalSeed: number, countryIds: ID[], fronts: { attackerId: ID; defenderId: ID }[], maxWars: number,
) {
  const seed = streamSeed(politicalSeed, 'initial-chaos')
  const { peaceAttitude, chaosAttitude, variation, friendlyAt, hostileAt, warAttitude, warChances } = rules.diplomacy
  const base = Math.round(peaceAttitude + (chaosAttitude - peaceAttitude) * chaos / 100)
  const pairs: Pair[] = []
  const ids = [...countryIds].sort()
  for (const [index, left] of ids.entries()) {
    for (const right of ids.slice(index + 1)) {
      const roll = randomStream(streamSeed(seed, left + ':' + right))
      const attitude = clamp(base + integerRoll(roll, -variation, variation), -100, 100)
      const status = attitude >= friendlyAt ? 'friendly' : attitude <= hostileAt ? 'hostile' : 'neutral'
      const front = fronts.some(({ attackerId, defenderId }) =>
        (attackerId === left && defenderId === right) || (attackerId === right && defenderId === left))
      pairs.push({ left, right, status, attitude, front })
    }
  }

  // A fixed order and the same rolls across slider values keep existing conflicts
  // as chaos rises. Prefer two independent fronts over a single central border.
  pairs.sort((a, b) => Number(b.front) - Number(a.front) || a.attitude - b.attitude)
  const wars: Pair[] = []
  const roll = randomStream(streamSeed(seed, 'wars'))
  for (const { from, chance, certainAt } of warChances.slice(0, maxWars)) {
    if (chaos < from || roll() >= chance + (1 - chance) * (chaos - from) / (certainAt - from)) break
    const available = pairs.filter(pair => wars.every(war => disjoint(war, pair)))
    const next = available.find(a => a.front && available.some(b => b.front && disjoint(a, b))) ?? available[0]
    if (!next) break
    next.status = 'war'
    next.attitude = Math.min(warAttitude, next.attitude)
    wars.push(next)
  }
  return pairs
}
