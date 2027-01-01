// npm run --silent audit:builds
import { ORIGINS } from '../src/content/catalog'
import { derived, STATS } from '../src/core/shared'
import type { CharacterCreationBuild, Stats } from '../src/core/types'
import { CREATION, creationEligible, emptyBuild, evaluateBuild, randomBuild, startingActor } from '../src/systems/character-creation'
import { TRAITS } from '../src/systems/traits'

function measure(origin: string, build: CharacterCreationBuild) {
  const result = evaluateBuild(origin, build)
  if (!result.valid) throw Error(result.reason)
  const { attributeCost, traitCost, negativeRefund, remainingPoints } = result.quote
  const actor = startingActor({ name: '构筑核查', origin, build })
  const { attack, magicAttack, defense, magicDefense, maxHP, maxMP, maxSP, atbPerSecond } = derived(actor)
  const spent = attributeCost + traitCost
  if (actor.hp !== maxHP || actor.mp !== maxMP || actor.sp !== maxSP || actor.potential !== 0 ||
      spent + remainingPoints !== CREATION.initialPoints + negativeRefund) throw Error('初始资源不一致。')
  const kinds = build.traitIds.map(id => TRAITS[id].kind)
  return {
    origin, ...build, stats: actor.stats, spent, unused: remainingPoints, refund: negativeRefund,
    positive: kinds.filter(k => k === 'positive').length, negative: kinds.filter(k => k === 'negative').length,
    mixed: kinds.filter(k => k === 'mixed').length,
    attack, magicAttack, defense, magicDefense, maxHP, maxMP, maxSP, atbPerSecond: +atbPerSecond.toFixed(3),
  }
}

const origins = Object.keys(ORIGINS)
const baselines = Object.fromEntries(origins.map(id => [id, measure(id, emptyBuild())]))
function example(origin: string, bonuses: Partial<Stats>, ...traitIds: string[]) {
  return measure(origin, { attributeBonuses: { ...emptyBuild().attributeBonuses, ...bonuses }, traitIds })
}
const examples = {
  physical: example('warrior', { STR: 7 }, 'strong_arm', 'glass_cannon'),
  defensive: example('warrior', { STR: 5, AGI: 3 }, 'robust', 'energetic'),
  offensive: example('mage', { INT: 7, SPI: 1 }, 'mana_rich', 'glass_cannon'),
  support: example('priest', { SPI: 6, INT: 1 }, 'magic_talent', 'mana_rich'),
  stealth: example('ranger', { AGI: 6 }, 'pickpocket', 'silent_killer'),
  merchant: example('scholar', { SPI: 3 }, 'business', 'generous', 'friendly', 'eloquent'),
  balanced: example('ranger', { STR: 4, AGI: 4, INT: 4, SPI: 3 }),
  hybrid: example('mage', { STR: 3, AGI: 4 }, 'martial_genius', 'magic_talent'),
  maxRefund: example('warrior', { STR: 10, AGI: 6, INT: 1 }, 'slow_learner', 'frail', 'clumsy'),
}

const sampleSize = 1000
const samples: ReturnType<typeof measure>[] = []
const invalid: { origin: string; seed: number; reason: string }[] = []
for (let i = 0; i < sampleSize; i++) {
  const origin = origins[i % origins.length], seed = 12000 + i
  try {
    samples.push(measure(origin, randomBuild(origin, seed)))
  } catch (error) {
    invalid.push({ origin, seed, reason: String(error) })
  }
}

function mean(values: number[]) {
  return +(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(3)
}

function histogram(values: number[]) {
  const counts: Record<number, number> = {}
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1
  return counts
}

function summarize(rows: typeof samples) {
  const attributes = Object.fromEntries(STATS.map(stat => {
    const values = rows.map(row => row.stats[stat])
    return [stat, { min: Math.min(...values), mean: mean(values), max: Math.max(...values), counts: histogram(values) }]
  }))
  return {
    count: rows.length, spent: mean(rows.map(r => r.spent)), unused: mean(rows.map(r => r.unused)),
    refund: mean(rows.map(r => r.refund)), attributes,
  }
}

const selections = Object.fromEntries(Object.values(TRAITS).filter(creationEligible).map(t =>
  [t.id, samples.filter(r => r.traitIds.includes(t.id)).length]))
const metrics = ['attack', 'magicAttack', 'maxHP', 'maxMP', 'atbPerSecond'] as const
console.log(JSON.stringify({
  sampleSize, invalidCount: invalid.length, invalid, overall: summarize(samples),
  byOrigin: Object.fromEntries(origins.map(id => [id, summarize(samples.filter(r => r.origin === id))])),
  maximum: Object.fromEntries(metrics.map(key => [key, Math.max(...samples.map(r => r[key]))])),
  positive: histogram(samples.map(r => r.positive)), negative: histogram(samples.map(r => r.negative)),
  mixed: histogram(samples.map(r => r.mixed)), selections, baselines, examples,
}, null, 2))
if (invalid.length) throw Error('存在无效构筑。')
