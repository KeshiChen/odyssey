// Run with npm run audit:residents. Measure actual new games before the first player action.
import { BALANCE, ITEMS, SKILLS } from '../src/content/catalog'
import { newGame } from '../src/core/game'
import { itemSlot, statRequirementError } from '../src/core/equipment'
import { derived, STATS } from '../src/core/shared'
import { recruitmentCost } from '../src/systems/recruitment'
import { residentFactors, residentProfession } from '../src/systems/resident-generation'
import { TRAITS } from '../src/systems/traits'
import { validateGameState } from '../src/persistence/validate'

function histogram(entries: (string | number)[]) {
  const result: Record<string, number> = {}
  for (const key of entries) result[key] = (result[key] ?? 0) + 1
  return result
}

const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length
const round = (x: number) => +x.toFixed(3)

function distribution(xs: number[]) {
  xs.sort((a, b) => a - b)
  const p = (q: number) => xs[Math.ceil(xs.length * q) - 1]
  return { min: xs[0], mean: round(mean(xs)), p05: p(.05), p50: p(.5), p90: p(.9), p99: p(.99), max: xs.at(-1) }
}

function correlation(xs: number[], ys: number[]) {
  const mx = mean(xs), my = mean(ys)
  const covariance = xs.reduce((sum, x, i) => sum + (x - mx) * (ys[i] - my), 0)
  const variance = (values: number[], avg: number) => values.reduce((sum, x) => sum + (x - avg) ** 2, 0)
  return +(covariance / Math.sqrt(variance(xs, mx) * variance(ys, my))).toFixed(5)
}

const rare = (id: string) => ['rare', 'epic'].includes(ITEMS[id].rarity ?? '')
let affordable = 0, worlds = 0
function sample(size: 'classic' | 'small' | 'standard' | 'large', seed: number) {
  const state = newGame({ seed, name: '旅人', origin: 'warrior',
    ...(size === 'classic' ? { worldMode: 'classic' as const } : { worldMode: 'random' as const, worldSize: size }) })
  if (!validateGameState(state) || state.settings.worldFallback) throw Error(`${size}/${seed} 存档或世界生成异常`)
  const npcs = Object.values(state.npcs)
  worlds++
  if (npcs.some(n => n.nodeId === state.location.nodeId && n.recruitable && recruitmentCost(n) <= state.gold)) affordable++
  return npcs.map(npc => {
    const gear = Object.values(npc.equipment), bag = Object.keys(npc.inventory!)
    const stats = derived(npc)
    if (npc.hp !== stats.maxHP || npc.mp !== stats.maxMP || npc.sp !== stats.maxSP ||
        Object.entries(npc.equipment).some(([slot, id]) => itemSlot(ITEMS[id]) !== slot || statRequirementError(npc, ITEMS[id].requirements)) ||
        bag.some(id => gear.includes(id) || npc.inventory![id] > (ITEMS[id].stackLimit ?? Infinity)) ||
        Object.values(npc.inventory!).reduce((sum, n) => sum + n, 0) > BALANCE.economy.capacity ||
        [...gear, ...bag].some(id => ITEMS[id].unique || !ITEMS[id].stock || ITEMS[id].type === 'quest') ||
        [...npc.skills!, ...npc.spells].some(id => {
          const skill = SKILLS[id]
          return statRequirementError(npc, skill.requiredStats) || skill.requiredTags?.some(tag => !stats.equipmentTags.includes(tag)) ||
            skill.resourceCost > (skill.resourceType === 'sp' ? stats.maxSP : stats.maxMP)
        })) throw Error(`${size}/${seed}/${npc.id} 初始能力或财物异常`)
    const traits = npc.traits ?? []
    const ids = traits.map(t => t.id)
    if (traits.some(t => t.source !== 'innate' || t.hour !== 0 || !TRAITS[t.id]?.sources.includes('innate')) ||
        new Set(ids).size !== ids.length) throw Error(`${size}/${seed}/${npc.id} 初始特质异常`)
    const combat = stats.attack + stats.magicAttack + stats.defense + stats.magicDefense
    return { traits: ids, combat, hp: stats.maxHP, mp: stats.maxMP, sp: stats.maxSP, ...residentFactors(state, npc.id), size, profile: residentProfession(npc), stats: npc.stats,
      learned: npc.spells.length + npc.skills!.length, stealth: !!npc.stealthLevel, traps: !!npc.trapTraining,
      gold: npc.gold, fee: npc.recruitable ? recruitmentCost(npc) : undefined,
      equipped: gear.reduce((value, id) => value + ITEMS[id].price, 0),
      carried: bag.reduce((value, id) => value + ITEMS[id].price * npc.inventory![id], 0),
      rareGear: gear.some(rare), rareBag: bag.some(rare), epic: [...gear, ...bag].some(id => ITEMS[id].rarity === 'epic') }
  })
}

const sizes = ['classic', 'small', 'standard', 'large'] as const
const rows = sizes.flatMap((size, i) => Array.from({ length: 30 }, (_, j) => sample(size, 1000 * (i + 1) + j)).flat())
const hired = rows.flatMap(row => row.fee === undefined ? [] : [row.fee])
const a = rows.map(row => row.aptitude.multiplier), w = rows.map(row => row.wealth.multiplier)
const g = rows.map(row => row.gold)
const report = {
  total: rows.length, worlds, affordable, sizes: histogram(rows.map(r => r.size)), profiles: histogram(rows.map(r => r.profile)),
  aptitude: histogram(rows.map(r => r.aptitude.tier)), wealth: histogram(rows.map(r => r.wealth.tier)),
  stats: Object.fromEntries(STATS.map(key => [key, distribution(rows.map(r => r.stats[key]))])),
  learned: histogram(rows.map(r => r.learned)), stealth: rows.filter(r => r.stealth).length, traps: rows.filter(r => r.traps).length,
  skillsByTier: Object.fromEntries([...new Set(rows.map(r => r.aptitude.tier))].map(tier =>
    [tier, round(mean(rows.filter(r => r.aptitude.tier === tier).map(r => r.learned)))])),
  gold: distribution(g), equipment: distribution(rows.map(r => r.equipped)), backpack: distribution(rows.map(r => r.carried)),
  empty: rows.filter(r => !r.carried).length, rareGear: rows.filter(r => r.rareGear).length, rareBag: rows.filter(r => r.rareBag).length,
  rare: rows.filter(r => r.rareGear || r.rareBag).length, epic: rows.filter(r => r.epic).length,
  recruitable: hired.length, fees: distribution(hired), above120: hired.filter(fee => fee > 120).length,
  aptitudeWealth: correlation(a, w), aptitudeGold: correlation(a, g),
  poorGeniuses: rows.filter(r => r.aptitude.multiplier >= 1.6 && r.wealth.tier === 'poor').length,
  averageRich: rows.filter(r => r.aptitude.tier === 'average' && ['rich', 'extreme'].includes(r.wealth.tier)).length,
}
if (process.argv.includes('--traits')) {
  function frequencies(group: typeof rows) {
    const ids = group.flatMap(r => r.traits)
    const kinds = ['positive', 'negative', 'mixed']
    return {
      residents: group.length, assignments: ids.length, counts: histogram(group.map(r => r.traits.length)),
      kinds: histogram(ids.map(id => TRAITS[id].kind)),
      holders: Object.fromEntries(kinds.map(kind => [kind, group.filter(r => r.traits.some(id => TRAITS[id].kind === kind)).length])),
      individual: histogram(ids),
    }
  }
  const conflicts = rows.filter(row => row.traits.some(id => TRAITS[id].conflicts.some(other => row.traits.includes(other)))).length
  const byProfession = Object.fromEntries(Object.keys(report.profiles).map(key =>
    [key, frequencies(rows.filter(row => row.profile === key))]))
  console.log(JSON.stringify({
    worlds, sizes: report.sizes, conflicts, ...frequencies(rows), byProfession, combat: distribution(rows.map(r => r.combat)),
    hp: distribution(rows.map(r => r.hp)), mp: distribution(rows.map(r => r.mp)), sp: distribution(rows.map(r => r.sp)),
    recruitable: hired.length, fees: report.fees, affordable,
  }, null, 2))
  if (conflicts) throw Error('居民初始特质冲突。')
} else console.log(JSON.stringify(report, null, 2))
if (rows.length < 10000 || !report.aptitude.legendary || !report.poorGeniuses || !report.averageRich ||
    Math.abs(report.aptitudeWealth) > .05 || report.rare / rows.length > .1 || !report.rareBag || !report.rareGear) {
  throw Error('居民样本未通过分布检查。')
}
