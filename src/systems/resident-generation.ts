import { BALANCE, ITEMS, ORIGINS, SKILLS } from '../content/catalog'
import rules from '../content/resident-generation.json'
import { clamp, derived, STATS } from '../core/shared'
import type { GameState, ID, NPC, NpcTemplate } from '../core/types'
import { integerRoll, randomStream, streamSeed, type Roll } from '../world/generation-rng'
import { generateTraits } from './trait-generation'
import { generateLoadout } from './resident-loadout'
import { generateResidentSkills } from './resident-skills'

const yearHours = BALANCE.time.hoursPerDay * BALANCE.time.daysPerYear
type SeedContext = Pick<GameState, 'seed' | 'world'>
type Profile = keyof typeof rules.goldBase

export function residentProfession(template: Pick<NpcTemplate, 'origin' | 'role'>): Profile {
  if (rules.merchantRoles.some(word => template.role.includes(word))) return 'merchant'
  return Object.hasOwn(rules.goldBase, template.origin) ? template.origin as Profile : 'scholar'
}

function stream(state: SeedContext, id: ID, category: string) {
  return randomStream(streamSeed(state.world?.streamSeeds.residents ?? state.seed, `resident/${id}/${category}`))
}

function factor(roll: Roll, bands: typeof rules.aptitude) {
  let ticket = integerRoll(roll, 1, bands.reduce((sum, band) => sum + band.weight, 0))
  for (const { tier, weight, min, max } of bands) {
    ticket -= weight
    if (ticket <= 0) return { tier, multiplier: integerRoll(roll, min, max) / 100 }
  }
  throw new Error('居民生成权重无效。')
}

// The balance audit uses the same draws. Neither label nor factor belongs in a save.
export function residentFactors(state: SeedContext, id: ID) {
  return {
    aptitude: factor(stream(state, id, 'aptitude'), rules.aptitude),
    wealth: factor(stream(state, id, 'wealth'), rules.wealth),
  }
}

// Call only for a new identity. A replacement inherits the local occupation,
// not the former resident's personal overrides or belongings.
export function generateResident(state: GameState, template: NpcTemplate,
  replacement?: Pick<NPC, 'id' | 'name' | 'birthHour' | 'dialogue'>): NPC {
  const id = replacement?.id ?? template.id
  const origin = ORIGINS[template.origin]
  const profile = residentProfession(template)
  const { aptitude, wealth } = residentFactors(state, id)
  const birthHour = replacement?.birthHour ?? state.worldHour - yearHours *
    integerRoll(randomStream(streamSeed(state.world?.streamSeeds.residents ?? state.seed, id)), 20, 51)
  const age = Math.floor((state.worldHour - birthHour) / yearHours)
  const band = rules.ageBands.find(entry => age >= entry.minAge)!
  const spells = [...new Set([...origin.spells, ...(template.spells ?? [])])]
  const equipment = replacement ? {} : { ...template.equipment }
  const stats = { ...origin.stats }
  for (const stat of STATS) {
    const fixed = replacement ? undefined : template.stats?.[stat]
    const minimum = Math.max(1, ...spells.map(key => SKILLS[key].requiredStats?.[stat] ?? 0),
      ...Object.values(equipment).map(key => ITEMS[key].requirements?.[stat] ?? 0))
    const ageFactor = stat === 'STR' || stat === 'AGI' ? band.physical : band.mental
    const modifier = integerRoll(stream(state, id, `stat/${stat}`), rules.statRoll.min, rules.statRoll.max) / 100
    stats[stat] = fixed ?? clamp(Math.round(stats[stat] * aptitude.multiplier * ageFactor * modifier),
      minimum, BALANCE.training.specialistCap)
  }
  const { innateTraits, ...identity } = template
  const npc: NPC = {
    ...identity, ...replacement, appearance: '旅人', birthHour, stats, spells, equipment,
    personality: [...template.personality], status: 'alive', affinity: 0, nodeId: template.homeNodeId,
    hp: 0, mp: 0, fatigue: 0, lifetimeXP: 0, potential: 0, alive: true, memory: [], relationships: {},
    gold: clamp(Math.round(rules.goldBase[profile] * wealth.multiplier), 1, rules.goldCap),
  }
  generateLoadout(state, npc, profile, wealth.multiplier, stream(state, id, 'equipment'), stream(state, id, 'backpack'))
  generateResidentSkills(state, npc, profile, aptitude.multiplier, stream(state, id, 'skills'))
  // Skills keep their original draws and requirements, then traits adjust starting resources.
  npc.traits = generateTraits(state, id, profile, replacement ? undefined : innateTraits, npc)
  const { maxHP, maxMP, maxSP } = derived(npc)
  npc.hp = maxHP
  npc.mp = maxMP
  npc.sp = maxSP
  return npc
}
