import config from '../content/trait-events.json'
import { derived, log, maxStamina } from '../core/shared'
import type { Actor, GameState, ID, TraitSource, TraitTrigger } from '../core/types'
import { streamSeed } from '../world/generation-rng'
import { canGainTrait, TRAITS, traitText } from './traits'

interface Rule {
  id: ID; trigger: TraitTrigger; gain?: ID; lose?: ID; source?: TraitSource
  threshold: number; interval: number; chances: number[]; title: string; story: string
}
export const traitRules = config.rules as Rule[]
export const dailyTriggers = new Set(config.daily)
const byTrigger = new Map<TraitTrigger, Rule[]>()
export const traitLimit = (rule: Rule) => rule.threshold + (rule.chances.length - 1) * rule.interval
export const counterLimits = new Map<string, number>()
for (const rule of traitRules) {
  const { id, trigger, gain, lose, threshold, interval, chances } = rule
  if (traitRules.filter(r => r.id === id).length !== 1 || (!gain && !lose) ||
      (gain && !TRAITS[gain]?.sources.includes(rule.source ?? 'experience')) ||
      (lose && (!TRAITS[lose]?.removable || lose === gain)) ||
      ![threshold, interval].every(n => Number.isSafeInteger(n) && n > 0) ||
      !chances.length || !chances.every(n => Number.isInteger(n) && n > 0 && n <= 100)) {
    throw Error(`特质事件配置错误：${id}`)
  }
  byTrigger.set(trigger, [...byTrigger.get(trigger) ?? [], rule])
  counterLimits.set(trigger, Math.max(counterLimits.get(trigger) ?? 0, traitLimit(rule)))
}

function applyRule(state: GameState, actor: Actor, rule: Rule, identity: ID) {
  const { gain, lose, title, story, source = 'experience' } = rule
  const before = actor.traits ?? []
  if (lose && !before.some(t => t.id === lose)) return
  const next = before.filter(t => t.id !== lose)
  if (gain && !canGainTrait({ origin: actor.origin, traits: next }, gain, source)) return
  const type = lose ? gain ? 'TraitTransformed' : 'TraitRemoved' : 'TraitGained'
  const effect = (id: ID) => `「${TRAITS[id].name}」（${traitText(TRAITS[id])}）`
  const change = (lose ? '失去特质' + effect(lose) + '。' : '') + (gain ? '获得特质' + effect(gain) + '。' : '')
  const event = log(state, type, `${title} · ${actor.name}　${story}${change}`, [identity, rule.id, ...gain ? [gain] : [], ...lose ? [lose] : []])
  if (gain) next.push({ id: gain, source, hour: state.worldHour, eventId: event.id })
  actor.sp ??= maxStamina(actor)
  actor.traits = next
  const { maxHP, maxMP, maxSP } = derived(actor)
  actor.hp = Math.min(actor.hp, maxHP)
  actor.mp = Math.min(actor.mp, maxMP)
  actor.sp = Math.min(actor.sp, maxSP)
  if (state.npcs[actor.id] === actor) state.npcs[actor.id].memory.push(event.id)
}

// Only committed actions reach this hook. Use the stable family ID across protagonist/NPC transitions.
export function recordTraitEvent(state: GameState, actor: Actor, trigger: TraitTrigger, amount = 1) {
  const rules = byTrigger.get(trigger)
  if (!actor.alive || !rules || !Number.isSafeInteger(amount) || amount <= 0) return
  if (rules.every(r => r.lose && !actor.traits?.some(t => t.id === r.lose))) return
  const p = actor.traitProgress ??= { counters: {}, lastHours: {}, milestones: {} }
  const last = p.lastHours[trigger]
  if (dailyTriggers.has(trigger)) {
    if (last !== undefined && Math.floor(last / 24) === Math.floor(state.worldHour / 24)) return
    amount = 1
  }
  const old = p.counters[trigger] ?? 0
  const count = Math.min(counterLimits.get(trigger)!, old + amount)
  if (count === old) return
  p.counters[trigger] = count
  if (dailyTriggers.has(trigger)) p.lastHours[trigger] = state.worldHour
  const identity = actor.id === state.player.id ? state.dynasty.lineageId : actor.id
  for (const rule of rules) {
    const attempts = Math.min(rule.chances.length, Math.floor((count - rule.threshold) / rule.interval) + 1)
    for (let i = p.milestones[rule.id] ?? 0; i < attempts; i++) {
      p.milestones[rule.id] = i + 1
      const roll = streamSeed(state.seed, `trait/${identity}/${rule.id}/${i}`) % 100
      if (roll < rule.chances[i]) {
        applyRule(state, actor, rule, identity)
        // A successful roll is final even if a conflict prevented the change, or a trait heals later.
        p.milestones[rule.id] = rule.chances.length
        break
      }
    }
  }
}
