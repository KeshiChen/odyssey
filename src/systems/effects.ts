import { BALANCE } from '../content/catalog'
import { clamp, random } from '../core/shared'
import type { ActiveStatus, Combat, EffectDef, Element, GameState, StatusId, Unit } from '../core/types'

export const STATUS_NAMES: Record<StatusId, string> = {
  poison: '中毒', burn: '灼烧', freeze: '冻结', silence: '沉默', bleed: '流血', sunder: '破甲',
  shield: '护盾', regeneration: '再生', taunt: '嘲讽', disarm: '缴械', counter: '反击',
}
const HARMFUL: StatusId[] = ['poison', 'burn', 'freeze', 'silence', 'bleed', 'sunder', 'taunt', 'disarm']
const DAMAGE_OVER_TIME: Partial<Record<StatusId, Element>> = { poison: 'nature', burn: 'fire', bleed: 'physical' }
const ELEMENT_NAMES: Record<Element, string> = {
  physical: '物理', fire: '火焰', ice: '冰霜', lightning: '雷电', nature: '自然', holy: '神圣', shadow: '暗影',
}
const tuning = BALANCE.combat

export function combatNote(combat: Combat, message: string) {
  combat.log.push(message)
  if (combat.log.length > 8) combat.log.shift()
}

export const living = (units: Unit[]) => units.filter(unit => unit.hp > 0 && !unit.fled)
export const getStatus = (unit: Unit, id: StatusId) => unit.statuses?.find(status => status.id === id && status.remaining > 0)
const statusPower = (status: ActiveStatus | undefined) => status ? status.power * status.stacks : 0

export function battleSides(combat: Combat, actor: Unit) {
  return combat.allies.includes(actor)
    ? { friends: combat.allies, opponents: combat.enemies }
    : { friends: combat.enemies, opponents: combat.allies }
}

function takeDamage(state: GameState, combat: Combat, target: Unit, amount: number, element: Element, hit: boolean) {
  if (amount <= 0 || target.immunities?.includes(element)) return 0
  const resistance = clamp(target.resistances?.[element] ?? 0, -0.5, 0.75)
  const adjusted = Math.floor(amount * (1 - resistance))
  if (adjusted === 0) return 0
  const warded = hit && (target.wardHits ?? 0) > 0
  let damage = Math.max(1, Math.floor(adjusted * (hit && target.guarding ? 0.5 : 1) * (warded ? tuning.wardMultiplier : 1)))
  if (warded) target.wardHits = target.wardHits! - 1
  const shield = getStatus(target, 'shield')
  if (shield) {
    const pool = shield.shieldHP ?? statusPower(shield)
    const absorbed = Math.min(pool, damage)
    damage -= absorbed
    shield.shieldHP = pool - absorbed
    if (!shield.shieldHP) target.statuses = target.statuses?.filter(status => status !== shield)
  }
  if (damage > 0) target.tookDamage = true
  // Consume the opportunity after all mitigation, even if the roll fails.
  if (target.survivalChance && target.hp > 0 && damage >= target.hp) {
    const chance = target.survivalChance
    target.survivalChance = 0
    if (random(state) < chance) {
      damage = target.hp - 1
      combatNote(combat, `${target.name}九死一生，以 1 点生命撑过致命一击。`)
    }
  }
  target.hp = Math.max(0, target.hp - damage)
  return damage
}

function statusImmune(target: Unit, id: StatusId) {
  const element = DAMAGE_OVER_TIME[id]
  return target.immunities?.some(immunity => immunity === id || immunity === element) ?? false
}

function addStatus(combat: Combat, actor: Unit, target: Unit, effect: EffectDef) {
  const id = effect.status
  if (!id || !effect.duration) return
  const label = STATUS_NAMES[id]
  if (statusImmune(target, id)) {
    combatNote(combat, `${target.name}免疫${label}。`)
    return
  }
  const previous = getStatus(target, id)
  const rule = effect.stackRule ?? 'refresh'
  const maximum = effect.maxStacks ?? 1
  const stacks = rule === 'replace' ? 1 :
    Math.min(maximum, (previous?.stacks ?? 0) + (rule === 'stack' || !previous ? 1 : 0))
  const power = previous && rule !== 'replace' ? Math.max(previous.power, effect.power) : effect.power
  const status: ActiveStatus = {
    id, power, stacks, sourceId: actor.id,
    remaining: rule === 'replace' ? effect.duration : Math.max(previous?.remaining ?? 0, effect.duration),
  }
  if (id === 'shield') {
    const remainder = previous?.shieldHP ?? statusPower(previous)
    status.shieldHP = rule === 'stack'
      ? Math.min(power * stacks, remainder + (stacks > (previous?.stacks ?? 0) ? effect.power : 0))
      : power * stacks
  }
  target.statuses = [...(target.statuses ?? []).filter(entry => entry.id !== id), status]
  combatNote(combat, `${target.name}获得${label}${stacks > 1 ? `（${stacks} 层）` : ''}。`)
}

function canCleanse(unit: Unit, status?: StatusId) {
  return unit.statuses?.some(entry => entry.remaining > 0 && (status ? entry.id === status : HARMFUL.includes(entry.id))) ?? false
}

interface EffectContext {
  state: GameState
  combat: Combat
  actor: Unit
  selected: Unit[]
  kind: 'attack' | 'physical' | 'spell' | 'item'
  name: string
  summon?: (effect: EffectDef) => void
}

type EffectSelection = Pick<EffectContext, 'combat' | 'actor' | 'selected' | 'kind'>

function effectTargets(context: EffectSelection, effect: EffectDef) {
  const { combat, actor, selected } = context
  if (effect.target === 'self') return [actor]
  if (effect.target === 'selected' || effect.target === undefined) return selected
  const { friends, opponents } = battleSides(combat, actor)
  if (effect.target === 'allAllies') return living(friends)
  if (effect.target === 'allEnemies') return living(opponents)
  return []
}

function naturalElement(kind: EffectContext['kind'], effect: EffectDef) {
  return effect.element ?? (kind === 'attack' || kind === 'physical' ? 'physical' : 'holy')
}

function restorativePower(actor: Unit, kind: EffectContext['kind'], effect: EffectDef) {
  return Math.floor((kind === 'spell' && effect.kind === 'heal' ? actor.magicAttack : 1) * effect.power + (effect.flat ?? 0))
}

export function hasApplicableEffects(context: EffectSelection, effects: EffectDef[]) {
  return effects.some(effect => {
    if ((effect.chance ?? 1) <= 0) return false
    if (effect.kind === 'summon') return Boolean(effect.summonId)
    const { actor, kind } = context
    return effectTargets(context, effect).some(target => {
      if (target.hp <= 0 || target.fled) return false
      switch (effect.kind) {
        case 'damage': return !target.immunities?.includes(naturalElement(kind, effect))
        case 'heal': return target.hp < target.maxHP && restorativePower(actor, kind, effect) > 0
        case 'restoreMP': return target.mp < target.maxMP && restorativePower(actor, kind, effect) > 0
        case 'restoreSP': return (target.sp ?? 0) < (target.maxSP ?? 0) && restorativePower(actor, kind, effect) > 0
        case 'status': return Boolean(effect.status && effect.duration && !statusImmune(target, effect.status))
        case 'ward': return Math.floor(effect.power) > (target.wardHits ?? 0)
        case 'cleanse': return canCleanse(target, effect.status)
      }
    })
  })
}

function damageEffect(context: EffectContext, target: Unit, effect: EffectDef) {
  const { state, combat, actor, kind, name } = context
  const physical = kind === 'attack' || kind === 'physical'
  const element = naturalElement(kind, effect)
  if (target.immunities?.includes(element)) {
    combatNote(combat, `${target.name}免疫${ELEMENT_NAMES[element]}伤害。`)
    return
  }
  for (let hit = 0; hit < (effect.hits ?? 1) && target.hp > 0 && actor.hp > 0; hit++) {
    const variance = 1 + tuning.damageVariance * (2 * random(state) - 1)
    const strength = Math.max(0, actor.attack - statusPower(getStatus(actor, 'disarm')))
    const attack = kind === 'item' ? effect.power : (physical ? strength : actor.magicAttack) * effect.power
    const defense = physical
      ? tuning.physicalDefenseFactor * Math.max(0, target.defense - statusPower(getStatus(target, 'sunder')))
      : tuning.magicalDefenseFactor * target.magicDefense
    const amount = Math.max(1, Math.floor((attack + (effect.flat ?? 0)) * variance - defense))
    const critical = physical && random(state) < actor.critChance
    const outgoing = critical ? Math.floor(amount * tuning.criticalMultiplier) : amount
    const block = physical && (target.block ?? 0) > 0 && random(state) < target.block!
    const damage = takeDamage(state, combat, target, block ? Math.max(1, Math.floor(outgoing * tuning.blockMultiplier)) : outgoing, element, true)
    const subject = kind === 'attack' ? `${actor.name}攻击${target.name}` : `${actor.name}以${name}击中${target.name}`
    combatNote(combat, `${subject}，造成 ${damage} 点${critical ? '暴击' : ''}伤害${block ? '（格挡）' : ''}。`)
    if (!target.hp) {
      combatNote(combat, `${target.name}倒下了。`)
      continue
    }

    const counter = damage > 0 && physical && actor !== target && getStatus(target, 'counter')
    if (counter) {
      target.statuses = target.statuses?.filter(status => status !== counter)
      const returned = takeDamage(state, combat, actor, statusPower(counter), 'physical', true)
      combatNote(combat, `${target.name}反击${actor.name}，造成 ${returned} 点伤害。`)
      if (!actor.hp) combatNote(combat, `${actor.name}倒下了。`)
    }
  }
}

function applyEffect(context: EffectContext, target: Unit, effect: EffectDef) {
  const { combat, actor, kind, name } = context
  const amount = restorativePower(actor, kind, effect)
  switch (effect.kind) {
    case 'damage': damageEffect(context, target, effect); return
    case 'heal': {
      const before = target.hp
      target.hp = Math.min(target.maxHP, target.hp + amount)
      combatNote(combat, `${actor.name}使用${name}，${target.name}恢复 ${target.hp - before} 点生命。`)
      return
    }
    case 'restoreMP': {
      const before = target.mp
      target.mp = Math.min(target.maxMP, target.mp + amount)
      combatNote(combat, `${target.name}恢复 ${target.mp - before} 点灵力。`)
      return
    }
    case 'restoreSP': {
      const before = target.sp ?? 0
      target.sp = Math.min(target.maxSP ?? 0, before + amount)
      combatNote(combat, `${target.name}恢复 ${target.sp - before} 点体力。`)
      return
    }
    case 'status': addStatus(combat, actor, target, effect); return
    case 'ward': {
      target.wardHits = Math.floor(effect.power)
      combatNote(combat, `${actor.name}为${target.name}施放守护，可减轻接下来的 ${target.wardHits} 次伤害。`)
      return
    }
    case 'cleanse': {
      const clean = (status: ActiveStatus) => effect.status ? status.id === effect.status : HARMFUL.includes(status.id)
      const cleaned = target.statuses?.filter(clean) ?? []
      target.statuses = target.statuses?.filter(status => !clean(status))
      if (cleaned.length) combatNote(combat, `${target.name}解除${cleaned.map(status => STATUS_NAMES[status.id]).join('、')}。`)
      return
    }
  }
}

export function applyEffects(context: EffectContext, effects: EffectDef[]) {
  const { state, actor } = context
  for (const effect of effects) {
    if (actor.hp <= 0) return
    const chance = effect.chance ?? 1
    const triggers = () => chance >= 1 || (chance > 0 && random(state) < chance)
    if (effect.kind === 'summon') {
      if (triggers()) context.summon?.(effect)
      continue
    }
    for (const target of effectTargets(context, effect)) {
      if (target.hp > 0 && actor.hp > 0 && triggers()) applyEffect(context, target, effect)
    }
  }
}

export function finishStatusTurn(state: GameState, combat: Combat, unit: Unit, atStart: ActiveStatus[]) {
  const active = unit.statuses
  if (!active?.length) return
  for (const status of atStart) {
    if (!active.includes(status) || unit.hp <= 0) continue
    const element = DAMAGE_OVER_TIME[status.id]
    if (element) {
      const damage = takeDamage(state, combat, unit, statusPower(status), element, false)
      combatNote(combat, `${unit.name}受到${STATUS_NAMES[status.id]}影响，失去 ${damage} 点生命。`)
      if (!unit.hp) combatNote(combat, `${unit.name}倒下了。`)
    } else if (status.id === 'regeneration') {
      const before = unit.hp
      unit.hp = Math.min(unit.maxHP, unit.hp + statusPower(status))
      if (unit.hp > before) combatNote(combat, `${unit.name}再生恢复 ${unit.hp - before} 点生命。`)
    }
    status.remaining--
  }
  unit.statuses = unit.statuses?.filter(status => status.remaining > 0)
}
