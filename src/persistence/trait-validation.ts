import type { Actor, GameState, HistoryEvent, ID, TraitBearer, TraitTrigger } from '../core/types'
import { STATS } from '../core/shared'
import { evaluateBuild } from '../systems/character-creation'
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
  const founder = 'family-founder'
  const losses: { index: number; ruleId: ID; id: ID; hour: number; milestones: number }[] = []
  for (const [index, event] of state.history.entries()) {
    if (!event.type.startsWith('Trait')) continue
    const [actorId, ruleId, ...changes] = event.subjectIds
    const rule = traitRules.find(r => r.id === ruleId)
    if (!rule || (actorId !== state.dynasty.lineageId && !Object.hasOwn(state.npcs, actorId)) ||
        events.has(event.id) || event.hour > state.worldHour ||
        event.type !== (rule.lose ? rule.gain ? 'TraitTransformed' : 'TraitRemoved' : 'TraitGained')) return false
    const expected = [rule.gain, rule.lose].filter(Boolean)
    if (expected.length !== changes.length || changes.some((id, i) => id !== expected[i])) return false
    if (actorId === founder && rule.lose) {
      losses.push({ index, ruleId, id: rule.lose, hour: event.hour, milestones: rule.chances.length })
    }
    events.set(event.id, event)
  }

  const archive = state.dynasty.archives[0]
  const original = archive ? archive.actor : state.player
  const retired = state.npcs[founder]
  const build = original.startingBuild
  // Check the original purchases, never the mutable stats of a trained or aging character.
  if (build !== undefined) {
    if (!record(build) || (archive ? archive.lineageId : state.dynasty.lineageId) !== founder ||
        build.origin !== original.origin || original.id !== 'player' || (archive && !retired)) return false
    const { origin, ...proposal } = build
    if (!evaluateBuild(origin, proposal).valid) return false
  }

  function validOwner(owner: TraitBearer & Pick<Actor, 'startingBuild' | 'traitProgress'>, origin: ID, identity: ID, birth: number, hour: number, minor = false) {
    const initial = owner.startingBuild
    const expected = new Set<ID>()
    if (initial !== undefined || (build && owner === retired)) {
      if (!build || identity !== founder || minor || (owner !== original && owner !== retired) ||
          !record(initial) || initial.origin !== origin || initial.origin !== build.origin) return false
      if (owner !== original) {
        const { origin: id, ...proposal } = initial
        if (!evaluateBuild(id, proposal).valid ||
            STATS.some(stat => initial.attributeBonuses[stat] !== build.attributeBonuses[stat]) ||
            initial.traitIds.length !== build.traitIds.length || initial.traitIds.some((t, i) => t !== build.traitIds[i])) return false
      }
      for (const id of build.traitIds) expected.add(id)
      // Retired actors can still recover. Their archived copy stops at retirement.
      const end = owner === archive?.actor ? archive.historyEnd : state.history.length
      for (const loss of losses) {
        if (loss.index >= end || !build.traitIds.includes(loss.id)) continue
        if (!expected.delete(loss.id) || loss.hour > hour ||
            owner.traitProgress?.milestones?.[loss.ruleId] !== loss.milestones) return false
      }
    }
    const list = owner.traits
    if (list === undefined) return !expected.size
    if (!Array.isArray(list) || list.length > maxTraits) return false
    const seen: NonNullable<TraitBearer['traits']> = []
    for (const entry of list) {
      if (!record(entry) || Object.keys(entry).some(k => !['id', 'source', 'hour', 'eventId'].includes(k)) ||
          typeof entry.id !== 'string' || !between(entry.hour, Math.max(0, birth), hour) ||
          (entry.source === 'character_creation' && (entry.hour !== 0 || entry.eventId !== undefined || !expected.delete(entry.id))) ||
          (minor && entry.source !== 'innate') || !canGainTrait({ traits: seen, origin }, entry.id, entry.source)) return false
      if (entry.eventId !== undefined) {
        const event = events.get(entry.eventId)
        const rule = event && traitRules.find(r => r.id === event.subjectIds[1])
        if (!event || !rule || event.hour !== entry.hour || identity !== event.subjectIds[0] ||
            rule.gain !== entry.id || (rule.source ?? 'experience') !== entry.source) return false
      }
      seen.push(entry)
    }
    return !expected.size
  }

  const validActor = (a: Actor, identity: ID, hour: number) =>
    validOwner(a, a.origin, identity, a.birthHour, hour) && validProgress(a, hour)
  return validActor(state.player, state.dynasty.lineageId, state.worldHour) &&
    Object.values(state.npcs).every(n => validActor(n, n.id, state.worldHour)) &&
    state.dynasty.archives.every(a => validActor(a.actor, a.lineageId, a.ending.hour)) &&
    state.dynasty.children.every(c => !c.upbringing || validOwner(c.upbringing, c.origin, c.id, c.birthHour, c.birthHour, true))
}
