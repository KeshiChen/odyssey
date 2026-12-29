import type { Actor, GameState, HistoryEvent, ID, TraitBearer, TraitTrigger } from '../core/types'
import { counterLimits, dailyTriggers, traitRules } from '../systems/trait-events'
import { canGainTrait, TRAITS } from '../systems/traits'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function between(value: unknown, min: number, max: number): value is number {
  return Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max
}

function validProgress(actor: Actor, hour: number) {
  const p = actor.traitProgress
  if (p === undefined) return true
  if (!record(p) || !record(p.counters) || !record(p.lastHours) || !record(p.milestones) ||
      Object.keys(p).length !== 3) return false
  for (const [key, n] of Object.entries(p.counters)) {
    if (!between(n, 1, counterLimits.get(key) ?? 0)) return false
    if (dailyTriggers.has(key) && !Object.hasOwn(p.lastHours, key)) return false
  }
  for (const [key, n] of Object.entries(p.lastHours)) {
    const count = p.counters[key as TraitTrigger]
    if (!dailyTriggers.has(key) || !count || !between(n, Math.max(0, actor.birthHour), hour) ||
        count > Math.floor(n / 24) + 1) return false
  }
  if (Object.keys(p.milestones).some(id => !traitRules.some(r => r.id === id))) return false
  for (const rule of traitRules) {
    const n = p.counters[rule.trigger] ?? 0
    const attempts = p.milestones[rule.id]
    if (n < rule.threshold) {
      if (attempts !== undefined) return false
    } else {
      const due = Math.floor((n - rule.threshold) / rule.interval) + 1
      if (!between(attempts, 1, rule.chances.length) || (attempts !== due && attempts !== rule.chances.length)) return false
    }
  }
  return true
}

const maxTraits = Object.keys(TRAITS).length
export function validateTraits(state: GameState) {
  const events = new Map<ID, HistoryEvent>()
  for (const event of state.history) {
    if (!event.type.startsWith('Trait')) continue
    const [actorId, ruleId, ...changes] = event.subjectIds
    const rule = traitRules.find(r => r.id === ruleId)
    if (!rule || (actorId !== state.dynasty.lineageId && !Object.hasOwn(state.npcs, actorId)) ||
        events.has(event.id) || event.hour > state.worldHour ||
        event.type !== (rule.lose ? rule.gain ? 'TraitTransformed' : 'TraitRemoved' : 'TraitGained')) return false
    const expected = [rule.gain, rule.lose].filter(Boolean)
    if (expected.length !== changes.length || changes.some((id, i) => id !== expected[i])) return false
    events.set(event.id, event)
  }

  function validOwner(owner: TraitBearer, origin: ID, identity: ID, birth: number, hour: number, minor = false) {
    const list = owner.traits
    if (list === undefined) return true
    if (!Array.isArray(list) || list.length > maxTraits) return false
    const seen: NonNullable<TraitBearer['traits']> = []
    for (const entry of list) {
      if (!record(entry) || Object.keys(entry).some(k => !['id', 'source', 'hour', 'eventId'].includes(k)) ||
          typeof entry.id !== 'string' || !between(entry.hour, Math.max(0, birth), hour) ||
          entry.source === 'character_creation' || (minor && entry.source !== 'innate') || !canGainTrait({ traits: seen, origin }, entry.id, entry.source)) return false
      if (entry.eventId !== undefined) {
        const event = events.get(entry.eventId)
        const rule = event && traitRules.find(r => r.id === event.subjectIds[1])
        if (!event || !rule || event.hour !== entry.hour || identity !== event.subjectIds[0] ||
            rule.gain !== entry.id || (rule.source ?? 'experience') !== entry.source) return false
      }
      seen.push(entry)
    }
    return true
  }

  const validActor = (a: Actor, identity: ID, hour: number) =>
    validOwner(a, a.origin, identity, a.birthHour, hour) && validProgress(a, hour)
  return validActor(state.player, state.dynasty.lineageId, state.worldHour) &&
    Object.values(state.npcs).every(n => validActor(n, n.id, state.worldHour)) &&
    state.dynasty.archives.every(a => validActor(a.actor, a.lineageId, a.ending.hour)) &&
    state.dynasty.children.every(c => !c.upbringing || validOwner(c.upbringing, c.origin, c.id, c.birthHour, c.birthHour, true))
}
