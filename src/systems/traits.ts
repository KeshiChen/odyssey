import definitions from '../content/traits.json'
import type { ID, TraitBearer, TraitSource } from '../core/types'

const labels = {
  attack: '物理攻击', magicAttack: '魔法攻击', defense: '物理防御', magicDefense: '魔法防御',
  maxHP: '生命上限', maxMP: '魔力上限', maxSP: '体力上限', atbSpeed: '行动条积累速度', crit: '暴击率',
  initialAtb: '开战行动值', negotiation: '战斗交涉成功率', survival: '以 1 点生命幸存的概率',
  potentialGain: '潜能获取', training: '属性与冒险技能训练潜能', physicalLearning: '学习武技所需潜能',
  spellLearning: '学习法术所需潜能', travelCost: '个人路费', travelFatigue: '个人旅途疲劳',
  roadRisk: '队伍遇袭风险', awareness: '抵抗偷窃与暗杀的概率', buy: '买入价格', sell: '卖出价格',
  privateBuy: '与居民交易时买价', privateSell: '与居民交易时卖价', affinity: '正向好感变化',
  gift: '赠礼好感增益', theft: '偷窃成功率', assassination: '暗杀成功率', loot: '队伍额外战利品掉落率',
}
export type TraitEffect = keyof typeof labels
export interface TraitDefinition {
  id: ID; name: string; description: string
  category: 'combat' | 'learning' | 'travel' | 'social' | 'special'
  kind: 'positive' | 'negative' | 'mixed'
  sources: TraitSource[]; creationCost: number | null; weight: number
  conflicts: ID[]; effects: Partial<Record<TraitEffect, number>>; removable: boolean
  origins?: ID[]; prerequisites?: ID[]
}

const sources: TraitSource[] = ['innate', 'experience', 'event', 'special', 'character_creation', 'inheritance']
const unique = <T,>(values: T[]) => new Set(values).size === values.length

export function validateTraitDefinitions(rows: TraitDefinition[]) {
  const index: Record<ID, TraitDefinition> = Object.create(null)
  for (const def of rows) {
    const { id, kind, category, creationCost: cost, effects, weight } = def
    if (typeof id !== 'string' || !/^[a-z][a-z_]*$/.test(id) || index[id] || !def.name.trim() || !def.description.trim() ||
        !['combat', 'learning', 'travel', 'social', 'special'].includes(category) ||
        !['positive', 'negative', 'mixed'].includes(kind) || typeof def.removable !== 'boolean' ||
        !def.sources.length || !unique(def.sources) || def.sources.some(key => !sources.includes(key)) ||
        !unique(def.conflicts) || !Number.isSafeInteger(weight) || weight < 0 ||
        (cost === null && weight > 0) || (weight > 0) !== def.sources.includes('innate') ||
        (cost !== null) !== def.sources.includes('character_creation') ||
        (cost !== null && (!Number.isSafeInteger(cost) || cost === 0 || (kind !== 'mixed' && (cost < 0) !== (kind === 'negative')))) ||
        !Object.keys(effects).length || Object.entries(effects).some(([key, n]) =>
          !Object.hasOwn(labels, key) || !Number.isSafeInteger(n) || !n || Math.abs(n) > 100)) {
      throw Error(`特质定义无效：${id}`)
    }
    index[id] = def
  }
  for (const def of rows) {
    if (def.conflicts.some(id => id === def.id || !index[id]?.conflicts.includes(def.id)) ||
        def.prerequisites?.some(id => !index[id] || id === def.id || def.conflicts.includes(id))) {
      throw Error(`特质关联无效：${def.id}`)
    }
  }
  return index
}

export const TRAITS = validateTraitDefinitions(definitions as TraitDefinition[])

export function canGainTrait(actor: TraitBearer & { origin?: ID }, id: ID, source: TraitSource) {
  const def = TRAITS[id]
  if (!def?.sources.includes(source) || actor.traits?.some(t => t.id === id || def.conflicts.includes(t.id))) return false
  if (def.origins && (!actor.origin || !def.origins.includes(actor.origin))) return false
  return !def.prerequisites?.some(required => !actor.traits?.some(t => t.id === required))
}

// Values are signed percentages, probability points or flat units as specified by the effect key.
export function traitEffect(actor: TraitBearer, key: TraitEffect) {
  let total = 0
  if (actor.traits) for (const owned of actor.traits) total += TRAITS[owned.id]?.effects[key] ?? 0
  return total
}

export function traitScale(actor: TraitBearer, key: TraitEffect, base: number, min = 0) {
  return Math.max(min, Math.round(base * (100 + traitEffect(actor, key)) / 100))
}

// Party effects use the strongest bonus and penalty once each, irrespective of party order.
export function partyTraitEffect(actors: readonly TraitBearer[], key: TraitEffect) {
  let bonus = 0
  let penalty = 0
  for (const actor of actors) {
    const modifier = traitEffect(actor, key)
    bonus = Math.max(bonus, modifier)
    penalty = Math.min(penalty, modifier)
  }
  return bonus + penalty
}

const points: TraitEffect[] = ['negotiation', 'crit', 'awareness', 'theft', 'assassination']
export function traitText(def: TraitDefinition) {
  return (Object.entries(def.effects) as [TraitEffect, number][]).map(([key, n]) => {
    const unit = points.includes(key) ? ' 个百分点' : key === 'initialAtb' ? ' 点' : '%'
    return labels[key] + ' ' + (n > 0 && key !== 'survival' ? '+' : '') + n + unit
  }).join('，')
}
