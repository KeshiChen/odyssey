// npm run --silent audit:skills
import { BALANCE, NODES, ORIGINS, SKILLS } from '../src/content/catalog'
import rules from '../src/content/learning-rules.json'
import { advanceTime, newGame } from '../src/core/game'
import { learningCosts, skillLearningQuote, teachableSkills } from '../src/core/skill-learning'
import { adjustFactionReputation, factionLearningQuote, runFactionAction } from '../src/systems/politics'
import { FACTION_CHARTERS } from '../src/world/politics-content'

// Test whether an eligible learner can obtain a quote at any Classic World venue.
// The probe only checks access and prerequisites, never enrols or advances time.
const state = newGame({ name: '课程核查', origin: 'warrior', worldMode: 'classic', dynamicWorld: true, seed: 7 })
const cap = BALANCE.training.specialistCap
state.gold = 10000
state.player.potential = 10000
state.player.stats = { STR: cap, AGI: cap, INT: cap, SPI: cap }
state.player.skills = []
state.player.spells = []
const reachable = new Set<string>()
for (const place of Object.values(NODES)) {
  if (place.kind !== 'town') continue
  state.location = { kind: 'town', nodeId: place.id }
  for (const skill of teachableSkills(state)) {
    if (skillLearningQuote(state, state.player, skill).eligible) reachable.add(skill.id)
  }
}
const charters = Object.values(FACTION_CHARTERS)
for (const faction of Object.values(state.politics!.factions)) {
  state.location = { kind: 'town', nodeId: faction.territoryIds[0] }
  runFactionAction(state, faction.id, 'join', advanceTime)
  adjustFactionReputation(state, faction.id, faction.reputationRules.rankAt)
  if (factionLearningQuote(state, faction.id)?.eligible) reachable.add(faction.skillId)
}

const origins = Object.keys(ORIGINS)
const coverage = Object.fromEntries(origins.map(origin => [origin, { physical: 0, spell: 0 }]))
const missing: string[] = []
const invalid = charters.filter(c => !SKILLS[c.skillId]).map(c => c.skillId)
const catalogue = Object.values(SKILLS).map(skill => {
  const { id, kind, name, requiredStats, nativeOrigins, universalLearning } = skill
  const charter = charters.find(c => c.skillId === id)
  if (!nativeOrigins?.length && !universalLearning) missing.push(id)
  const gold = charter?.reputationRules.learnFee ?? skill.goldCost ?? skill.learnCost
  const price = skill.potentialCost ?? skill.learnCost
  const basePotential = charter && price === 0 ? rules.factionPotentialFallback : price
  const free = !charter && gold === 0 && basePotential === 0
  const quotes = origins.map(origin => {
    const cost = learningCosts({ origin }, skill, charter?.reputationRules.learnFee)
    const native = !!(universalLearning || nativeOrigins?.includes(origin))
    if (native) coverage[origin][kind]++
    const multiplier = native ? 1 : rules.crossClassMultiplier
    if (cost.isCrossClass === native || cost.hours !== BALANCE.time.hoursPerDay * rules.nativeDays * multiplier ||
        !Number.isSafeInteger(cost.hours) || cost.hours <= 0 ||
        cost.goldCost !== gold || cost.potentialCost !== basePotential * multiplier ||
        (!free && ![cost.goldCost, cost.potentialCost].every(n => Number.isSafeInteger(n) && n > 0))) {
      invalid.push(id + '/' + origin)
    }
    return cost
  })
  const native = quotes.find(q => !q.isCrossClass)
  const cross = quotes.find(q => q.isCrossClass)
  return {
    id, kind, name, requiredStats, nativeOrigins, universalLearning, faction: charter?.name,
    tuition: native?.goldCost, potential: native?.potentialCost, crossPotential: cross?.potentialCost,
  }
})

function mean(values: (number | undefined)[]) {
  const numbers = values.filter(value => value !== undefined)
  return numbers.length ? Number((numbers.reduce((sum, n) => sum + n, 0) / numbers.length).toFixed(2)) : null
}

const unreachable = catalogue.filter(c => !reachable.has(c.id)).map(c => c.id)
console.log(JSON.stringify({
  courses: catalogue.length, physical: catalogue.filter(c => c.kind === 'physical').length,
  spells: catalogue.filter(c => c.kind === 'spell').length, faction: charters.length,
  universal: catalogue.filter(c => c.universalLearning).length, coverage,
  meanNativeTuition: mean(catalogue.map(c => c.tuition)),
  meanCrossPotential: mean(catalogue.map(c => c.crossPotential)),
  missing, invalid, unreachable, catalogue,
}, null, 2))
if (missing.length || invalid.length || unreachable.length) throw new Error('授课目录未通过核查。')
