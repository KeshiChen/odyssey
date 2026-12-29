import { BALANCE, ENEMIES, ITEMS, SKILLS } from '../content/catalog'
import { creatureProfile } from '../content/ecology'
import { personalInventory, removePersonalItem } from '../core/party-property'
import { questGuests } from '../core/quest-guests'
import { clamp, derived, party, random } from '../core/shared'
import type { Actor, BattleSource, Combat, CombatAction, EffectDef, GameState, ID, Item, MerchantRaid, SkillDef, Unit } from '../core/types'
import { dungeonEnemyProfile } from './dungeon-depth'
import { traitEffect } from './traits'
import { recordTraitEvent } from './trait-events'
import { guardResponseSize } from './law'
import { isRoadContact } from './road-encounters'
import { applyEffects, battleSides, combatNote, finishStatusTurn, getStatus, hasApplicableEffects, living } from './effects'

const STEP_SECONDS = BALANCE.combat.tickMs / 1000
const READY = 100
const BASIC_ATTACK: EffectDef[] = [{ kind: 'damage', power: 1, element: 'physical' }]
const LEGACY_SKILLS = new Set(['spark', 'ice', 'heal', 'ward'])

type TargetMode = SkillDef['targetMode']
type WeightedMove = { weight: number; run: () => SkillDef | void }
type AbilityChoice = { skill: SkillDef; targets: Unit[] }

const expanded = (state: GameState) => state.settings.expandedArsenal !== false

function creatureUnit(enemyId: string, id: string, suffix = '', useExpansion = true, depth?: number): Unit {
  const template = (useExpansion ? creatureProfile(enemyId) : undefined) ?? ENEMIES[enemyId]
  const enemy = dungeonEnemyProfile(template, depth)
  const mp = useExpansion ? enemy.mp ?? 0 : 0
  const sp = useExpansion ? enemy.sp ?? 0 : 0
  return {
    id, enemyId, name: enemy.name + suffix,
    hp: enemy.hp, maxHP: enemy.hp, mp, maxMP: mp, sp, maxSP: sp,
    attack: enemy.attack, defense: enemy.defense,
    magicAttack: useExpansion ? enemy.magicAttack ?? 0 : 0, magicDefense: enemy.magicDefense,
    critChance: 0.05, atbPerSecond: 14 + 0.65 * enemy.agi, agi: enemy.agi, atb: 0, guarding: false,
    spells: [], skills: useExpansion ? [...enemy.skills ?? []] : [], statuses: [], cooldowns: {},
    resistances: useExpansion ? { ...enemy.resistances } : {}, immunities: useExpansion ? [...enemy.immunities ?? []] : [],
  }
}

function actorUnit(actor: Actor, useExpansion: boolean): Unit {
  const stats = derived(actor)
  return {
    id: actor.id, name: actor.name, hp: actor.hp, mp: actor.mp,
    ...stats, sp: clamp(actor.sp ?? stats.maxSP, 0, stats.maxSP), agi: actor.stats.AGI, guarding: false,
    atb: traitEffect(actor, 'initialAtb'), survivalChance: traitEffect(actor, 'survival') / 100,
    ...(useExpansion ? {} : { resistances: {}, block: 0 }),
    spells: [...actor.spells], skills: [...actor.skills ?? []], statuses: [], cooldowns: {},
  }
}

function deployCombat(state: GameState, enemies: Unit[], source: BattleSource) {
  const useExpansion = expanded(state)
  const allies = party(state).map(actor => actorUnit(actor, useExpansion))
  for (const guest of questGuests(state)) {
    if (guest.alive && guest.hp > 0 && !allies.some(unit => unit.id === guest.id)) {
      allies.push({ ...actorUnit(guest, useExpansion), npcId: guest.id, questGuest: true })
    }
  }
  state.combat = { allies, enemies, source, readyQueue: [], log: [], settled: false }
  combatNote(state.combat, `遭遇${enemies.map(enemy => enemy.name).join('、')}。`)
}

function combatOpeningError(state: GameState) {
  if (state.combat || state.ending) return '现在无法开始战斗。'
  if (!state.player.alive || state.player.hp <= 0) return '主角已经倒下。'
}

export function startCombat(state: GameState, enemyIds: ID[], source: BattleSource): string | undefined {
  const error = combatOpeningError(state)
  if (error) return error
  if (enemyIds.length < 1 || enemyIds.length > 4 || enemyIds.some(id => !ENEMIES[id])) return '敌人数据无效。'
  if (source.type === 'roadRescue') {
    const incident = state.npcs[source.npcId]?.activity?.road?.incident
    if (!incident || incident.until <= state.worldHour || !isRoadContact(state, source.npcId, 'incident') ||
        incident.enemies.length !== enemyIds.length || incident.enemies.some((enemy, index) => enemy !== enemyIds[index])) {
      return '现在无法介入这场袭击。'
    }
  }
  const depth = (source.type === 'dungeon' || source.type === 'quest') && state.location.kind === 'dungeon' ? state.location.floor : undefined
  const useExpansion = expanded(state)
  const enemies = enemyIds.map((id, index) => creatureUnit(
    id, `enemy:${index}`, enemyIds.indexOf(id) === enemyIds.lastIndexOf(id) ? '' : ` ${index + 1}`, useExpansion, depth,
  ))
  deployCombat(state, enemies, source)
  if (source.type === 'roadRescue') {
    const guest = state.npcs[source.npcId]
    state.combat!.allies.push({ ...actorUnit(guest, useExpansion), npcId: guest.id, questGuest: true, autoBattle: true })
  }
}

// Guard deployments can exceed the regular four-creature encounter limit.
function guardUnits(state: GameState, count: number) {
  return Array.from({ length: count }, (_, index) =>
    creatureUnit('guard', `enemy:guard:${index}`, ` ${index + 1}`, expanded(state)))
}

export function fightMerchant(state: GameState, source: MerchantRaid, escortCount: number) {
  const error = combatOpeningError(state)
  if (error) return error
  const merchant = state.travel?.merchant
  if (!merchant || merchant.id !== source.merchantId || merchant.summary) return '商人已离开。'
  const trader = creatureUnit('bandit', 'enemy:merchant', '', expanded(state))
  trader.name = merchant.name
  const escorts = guardUnits(state, escortCount)
  escorts.forEach((unit, index) => { unit.name = escortCount === 1 ? '商队护卫' : `商队护卫 ${index + 1}` })
  deployCombat(state, [trader, ...escorts], source)
}

export function fightGuards(state: GameState) {
  if (!state.guard) return '当前没有卫兵拦截。'
  const error = combatOpeningError(state)
  if (error) return error
  deployCombat(state, guardUnits(state, state.guard.count), { type: 'guard' })
}

export function startNpcCombat(state: GameState, npcId: ID, source: BattleSource): string | undefined {
  const error = combatOpeningError(state)
  if (error) return error
  const npc = state.npcs[npcId]
  if (!npc?.alive || npc.hp <= 0 || npc.status === 'dead') return '这位居民已经无法交战。'
  if (state.partyIds.includes(npcId) || questGuests(state).some(guest => guest.id === npcId)) return '无法与同行的队员交战。'
  if (source.type === 'assault' && (source.road || state.location.kind === 'travel')) {
    const contact = state.travel?.meeting
    if (!contact || !isRoadContact(state, npcId) || source.npcId !== npcId || source.road?.from !== contact.from ||
        source.road.to !== contact.to || source.road.jurisdictionId !== contact.jurisdictionId) return '当前无法与这位旅人交战。'
  }
  const enemy = { ...actorUnit(npc, expanded(state)), id: `enemy:npc:${npcId}`, npcId }
  // Live capture ends in custody, never in a lethal hit.
  const quest = source.type === 'quest' ? state.quests[source.questId] : undefined
  if (quest?.templateId === 'capture' && quest.targetNpcId === npcId) enemy.survivalChance = 0
  const enemies: Unit[] = [enemy]
  if (source.type === 'assault' && !source.wanted && !source.road) {
    enemies.push(...guardUnits(state, guardResponseSize(state, state.location.nodeId)))
  }
  deployCombat(state, enemies, source)
}

function checkOutcome(state: GameState, combat: Combat) {
  const protagonist = combat.allies.find(unit => unit.id === state.player.id)
  if (!protagonist?.hp) combat.outcome = 'defeat'
  else if (!living(combat.enemies).some(unit => !unit.summoned)) combat.outcome ??= 'victory'
  if (combat.outcome) combat.readyQueue = []
}

// Called once at settlement, after character HP and permanent deaths have been synchronized.
export function recordBattleExperience(state: GameState, combat: Combat) {
  const won = combat.outcome === 'victory' && combat.enemies.some(foe => !foe.summoned && !foe.fled && !foe.hp)
  for (const unit of [...combat.allies, ...combat.enemies]) {
    if (unit.enemyId || unit.summoned || unit.fled || !(unit.acted || unit.tookDamage)) continue
    const actor = unit.id === state.player.id ? state.player : state.npcs[unit.npcId ?? unit.id]
    if (!actor?.alive || !actor.hp) continue
    const foughtToWin = unit.hp > 0 && (combat.allies.includes(unit) ? won : combat.outcome === 'defeat')
    if (foughtToWin) recordTraitEvent(state, actor, 'victory')
    if (unit.tookDamage && unit.hp * 100 <= unit.maxHP * BALANCE.combat.criticalHpPercent) {
      recordTraitEvent(state, actor, 'severe')
      if (foughtToWin) recordTraitEvent(state, actor, 'criticalVictory')
    }
  }
}

export function combatUnitAutomatic(state: GameState, unit: Unit) {
  return Boolean(unit.summoned || (unit.questGuest ? unit.autoBattle : state.settings.autoBattleIds.includes(unit.id)))
}

export function setCombatAutoBattle(state: GameState, actorId: ID, enabled: boolean): string | undefined {
  const combat = state.combat
  const unit = combat?.allies.find(candidate => candidate.id === actorId && !candidate.summoned)
  if (combat ? combat.outcome || !unit : actorId !== state.player.id && !state.partyIds.includes(actorId)) {
    return '只能为主角或可控制的同行成员设置自动行动。'
  }

  if (unit?.questGuest) {
    unit.autoBattle = enabled
  } else {
    const choices = state.settings.autoBattleIds
    state.settings.autoBattleIds = enabled ? [...new Set([...choices, actorId])] : choices.filter(id => id !== actorId)
  }

  if (combat && unit) {
    const ready = combat.readyQueue.filter(id => id !== actorId)
    if (!enabled && unit.hp > 0 && !unit.fled && unit.atb >= READY && !getStatus(unit, 'freeze')) {
      ready.push(unit.id)
    }
    combat.readyQueue = ready.sort((a, b) => a.localeCompare(b, 'en'))
  }
}

function triggerPhases(combat: Combat) {
  for (const enemy of living(combat.enemies)) {
    if (!enemy.enemyId || enemy.phaseTriggered || enemy.summoned) continue
    const phase = creatureProfile(enemy.enemyId)?.phase
    if (!phase || enemy.hp > enemy.maxHP * phase.threshold) continue
    enemy.phaseTriggered = true
    enemy.attack = Math.floor(enemy.attack * (phase.attackMultiplier ?? 1))
    enemy.skills = [...new Set([...(enemy.skills ?? []), ...(phase.skillIds ?? [])])]
    combatNote(combat, `${enemy.name}改变了战斗姿态，进入下一阶段。`)
  }
}

function resolveTurn(state: GameState, combat: Combat, actor: Unit, move: () => SkillDef | void) {
  const statusesAtStart = [...(actor.statuses ?? [])]
  actor.atb = 0
  actor.guarding = false
  const frozen = getStatus(actor, 'freeze')
  if (!frozen) actor.acted = true
  const used = frozen ? undefined : move()
  if (frozen) combatNote(combat, `${actor.name}被冻住，失去本次行动。`)
  finishStatusTurn(state, combat, actor, statusesAtStart)
  if (actor.cooldowns) {
    for (const [id, remaining] of Object.entries(actor.cooldowns)) {
      if (remaining > 1) actor.cooldowns[id] = remaining - 1
      else delete actor.cooldowns[id]
    }
  }
  if (used?.cooldown) (actor.cooldowns ??= {})[used.id] = used.cooldown
  if (actor.summonTurns !== undefined && actor.hp > 0) {
    actor.summonTurns--
    if (actor.summonTurns <= 0) {
      actor.hp = 0
      combatNote(combat, `${actor.name}的召唤时限结束，已离场。`)
    }
  }
  if (expanded(state)) triggerPhases(combat)
  checkOutcome(state, combat)
}

function reclaimStamina(actor: Unit) {
  actor.sp = Math.min(actor.maxSP ?? 0, (actor.sp ?? 0) + BALANCE.combat.attackSpRecovery)
}

function attack(state: GameState, combat: Combat, actor: Unit, target: Unit) {
  applyEffects({ state, combat, actor, selected: [target], kind: 'attack', name: '普通攻击' }, BASIC_ATTACK)
  if (expanded(state)) reclaimStamina(actor)
}

function guard(combat: Combat, actor: Unit) {
  actor.guarding = true
  combatNote(combat, `${actor.name}摆出防御姿态。`)
}

function summonRoom(combat: Combat, actor: Unit) {
  return living(battleSides(combat, actor).friends).filter(unit => unit.summoned).length < BALANCE.combat.summonLimit
}

function summon(combat: Combat, actor: Unit, effect: EffectDef) {
  const enemyId = effect.summonId
  if (!enemyId || !ENEMIES[enemyId] || !summonRoom(combat, actor)) return
  const { friends } = battleSides(combat, actor)
  const slot = friends.findIndex(unit => unit.summoned && !unit.hp)
  const side = combat.allies.includes(actor) ? 'ally' : 'enemy'
  const slotIndex = slot >= 0 ? slot : friends.length
  const revision = slot >= 0 ? Number(friends[slot].id.split(':').at(-1)) + 1 : 1
  const id = `summon:${side}:${slotIndex}:${revision}`
  const unit = creatureUnit(enemyId, id)
  unit.summoned = true
  unit.summonTurns = effect.duration
  if (slot >= 0) friends[slot] = unit
  else friends.push(unit)
  combatNote(combat, `${actor.name}召唤了${unit.name}。`)
}

function abilities(actor: Unit) {
  return [...new Set([...actor.spells, ...actor.skills ?? []])].flatMap(id => SKILLS[id] ? [SKILLS[id]] : [])
}

export function combatAbilityError(state: GameState, actor: Unit, skill: SkillDef): string | undefined {
  const combat = state.combat
  if (!combat || combat.outcome) return '当前没有进行中的战斗。'
  if (!expanded(state) && !LEGACY_SKILLS.has(skill.id)) return '请先启用扩展装备与技能。'
  if (getStatus(actor, 'freeze')) return '被冻结，无法行动。'
  if (skill.kind === 'spell' && getStatus(actor, 'silence')) return '受到沉默，无法施法。'
  if ((actor[skill.resourceType] ?? 0) < skill.resourceCost) return skill.resourceType === 'mp' ? '灵力不足。' : '体力不足。'
  const cooldown = actor.cooldowns?.[skill.id] ?? 0
  if (cooldown) return `还需 ${cooldown} 次行动冷却。`
  if (!actor.enemyId && skill.requiredTags?.some(tag => !actor.equipmentTags?.includes(tag))) return '当前装备不满足该技能要求。'
  if (skill.effects.some(effect => effect.kind === 'summon') && !summonRoom(combat, actor)) return '召唤位置已满。'
}

function allowedTargets(combat: Combat, actor: Unit, mode: TargetMode) {
  if (mode === 'self') return [actor]
  const { friends, opponents } = battleSides(combat, actor)
  if (mode === 'ally' || mode === 'allAllies') return living(friends)
  const targets = living(opponents)
  const taunter = mode === 'enemy' ? getStatus(actor, 'taunt')?.sourceId : undefined
  const forced = taunter && targets.find(target => target.id === taunter)
  return forced ? [forced] : targets
}

function selectTargets(combat: Combat, actor: Unit, mode: TargetMode, targetId?: string) {
  const targets = allowedTargets(combat, actor, mode)
  if (mode === 'self') return !targetId || targetId === actor.id ? targets : []
  if (mode === 'allEnemies' || mode === 'allAllies') return targets
  return targets.filter(unit => unit.id === targetId)
}

export function combatItemEffects(item: Item): EffectDef[] {
  if (item.effects) return item.effects
  const effects: EffectDef[] = []
  if (item.hp) effects.push({ kind: 'heal', power: item.hp })
  if (item.mp) effects.push({ kind: 'restoreMP', power: item.mp })
  return effects
}

export function combatItemTargetMode(item: Item): TargetMode {
  const effects = combatItemEffects(item)
  if (effects.some(effect => effect.target === 'allEnemies')) return 'allEnemies'
  if (effects.some(effect => effect.target === 'allAllies')) return 'allAllies'
  if (effects.some(effect => effect.kind === 'damage' && effect.target !== 'self')) return 'enemy'
  if (effects.length && effects.every(effect => effect.target === 'self' || effect.kind === 'summon')) return 'self'
  return 'ally'
}

function useAbility(state: GameState, combat: Combat, actor: Unit, skill: SkillDef, selected: Unit[]) {
  if (skill.resourceType === 'mp') actor.mp -= skill.resourceCost
  else actor.sp = (actor.sp ?? 0) - skill.resourceCost
  combatNote(combat, `${actor.name}${skill.kind === 'spell' ? '施放' : '施展'}${skill.name}。`)
  applyEffects({
    state, combat, actor, selected, kind: skill.kind, name: skill.name,
    summon: effect => summon(combat, actor, effect),
  }, skill.effects)
  return skill
}

function weakest(units: Unit[]) {
  return units.reduce((lowest, unit) => unit.hp * lowest.maxHP < lowest.hp * unit.maxHP ? unit : lowest)
}

function chooseTarget(state: GameState, units: Unit[], preferWeakest = false) {
  if (!preferWeakest && random(state) >= 0.7) return units[Math.floor(random(state) * units.length)]
  return weakest(units)
}

function healingSkill(skill: SkillDef) {
  return !skill.effects.some(effect => effect.kind === 'damage') &&
    skill.effects.some(effect => effect.kind === 'heal' || effect.status === 'regeneration')
}

function singleTarget(mode: TargetMode) {
  return mode === 'ally' || mode === 'enemy'
}

function eligibleSkills(state: GameState, combat: Combat, actor: Unit) {
  const choices: AbilityChoice[] = []
  for (const skill of abilities(actor)) {
    if (combatAbilityError(state, actor, skill)) continue
    const targets = allowedTargets(combat, actor, skill.targetMode)
    if (!targets.length) continue
    const support = healingSkill(skill)
    const otherEffects = support ? skill.effects.filter(effect => effect.kind !== 'heal' && effect.status !== 'regeneration') : skill.effects
    const useful = (selected: Unit[]) => {
      const effects = support && selected.some(unit => unit.hp * 3 <= unit.maxHP) ? skill.effects : otherEffects
      return hasApplicableEffects({ combat, actor, selected, kind: skill.kind }, effects)
    }
    const applicable = singleTarget(skill.targetMode) ? targets.filter(unit => useful([unit])) : useful(targets) ? targets : []
    if (applicable.length) choices.push({ skill, targets: applicable })
  }
  return choices
}

function skillMove(state: GameState, combat: Combat, actor: Unit, { skill, targets }: AbilityChoice) {
  const { targetMode } = skill
  if (targetMode === 'ally') return useAbility(state, combat, actor, skill, [weakest(targets)])
  if (targetMode === 'enemy') {
    const pack = actor.enemyId && creatureProfile(actor.enemyId)?.movementProfile === 'pack'
    return useAbility(state, combat, actor, skill, [chooseTarget(state, targets, Boolean(pack))])
  }
  return useAbility(state, combat, actor, skill, targets)
}

function weightedMove(state: GameState, moves: WeightedMove[]) {
  const eligible = moves.filter(move => move.weight > 0)
  if (!eligible.length) return
  let pick = random(state) * eligible.reduce((total, move) => total + move.weight, 0)
  for (const move of eligible) {
    pick -= move.weight
    if (pick < 0) return move
  }
  return eligible.at(-1)
}

function enemyLosesNerve(state: GameState, combat: Combat, actor: Unit) {
  if (!actor.enemyId || actor.summoned || actor.hp * 4 > actor.maxHP) return false
  if (combat.source.type !== 'travel' && combat.source.type !== 'dungeon') return false
  if (combat.source.type === 'dungeon' && combat.source.questId) return false
  const profile = creatureProfile(actor.enemyId)
  if (profile?.morale === undefined || profile.phase || profile.movementProfile === 'sentinel') return false
  if (random(state) >= (100 - profile.morale) / 200) return false
  actor.fled = true
  actor.hp = 0
  const yields = profile.family === 'human' || profile.family === 'adventurer'
  combatNote(combat, yields ? `${actor.name}放下了武器。` : `${actor.name}失去斗志，逃离了战斗。`)
  return true
}

function enemyAction(state: GameState, combat: Combat, actor: Unit) {
  const useExpansion = expanded(state)
  if (useExpansion && enemyLosesNerve(state, combat, actor)) return
  const profile = useExpansion && actor.enemyId ? creatureProfile(actor.enemyId) : undefined
  const fallback = () => {
    const targets = attackTargets(combat, actor)
    if (targets.length) attack(state, combat, actor, chooseTarget(state, targets, profile?.movementProfile === 'pack'))
    else guard(combat, actor)
  }
  const skills = eligibleSkills(state, combat, actor)
  const behavior = profile?.behaviorProfile
  if (!behavior && !skills.length) {
    fallback()
    return
  }

  const moves: WeightedMove[] = [
    { weight: behavior?.attack ?? 55, run: fallback },
    { weight: behavior?.guard ?? 0, run: () => guard(combat, actor) },
  ]
  for (const choice of skills) {
    const { skill } = choice
    const weight = (healingSkill(skill) ? behavior?.heal ?? 45 : behavior?.skill ?? 35) * (skill.aiWeight ?? 1)
    moves.push({ weight, run: () => skillMove(state, combat, actor, choice) })
  }
  const move = weightedMove(state, moves)
  if (move) return move.run()
  fallback()
}

function automaticAction(state: GameState, combat: Combat, actor: Unit) {
  const choices = eligibleSkills(state, combat, actor)
  const choice = choices.find(({ skill }) => healingSkill(skill)) ??
    choices.find(({ skill }) => skill.effects.some(effect => effect.kind === 'summon')) ??
    choices.find(({ skill }) => skill.effects.some(effect => effect.kind === 'damage')) ??
    (expanded(state) ? choices[0] : undefined)
  if (choice) return skillMove(state, combat, actor, choice)
  const targets = attackTargets(combat, actor)
  if (targets.length) attack(state, combat, actor, weakest(targets))
  else guard(combat, actor)
}

function attackTargets(combat: Combat, actor: Unit) {
  return allowedTargets(combat, actor, 'enemy')
    .filter(target => hasApplicableEffects({ combat, actor, selected: [target], kind: 'attack' }, BASIC_ATTACK))
}

function runReadyEnemies(state: GameState, combat: Combat) {
  for (const unit of living(combat.enemies).filter(unit => unit.atb >= READY)) {
    if (!unit.hp) continue
    resolveTurn(state, combat, unit, () => enemyAction(state, combat, unit))
    if (combat.outcome) return
  }
}

export function tickCombat(state: GameState) {
  const combat = state.combat
  if (!combat || combat.outcome || combat.readyQueue.length) return
  runReadyEnemies(state, combat)
  if (combat.outcome) return
  for (const unit of living([...combat.allies, ...combat.enemies])) {
    unit.atb = Math.min(READY, unit.atb + unit.atbPerSecond * STEP_SECONDS)
  }
  const ready = living(combat.allies)
    .filter(unit => unit.atb >= READY)
    .sort((a, b) => a.id.localeCompare(b.id, 'en'))
  for (const unit of ready) {
    if (getStatus(unit, 'freeze') || combatUnitAutomatic(state, unit)) {
      resolveTurn(state, combat, unit, () => automaticAction(state, combat, unit))
      if (combat.outcome) return
    } else {
      combat.readyQueue.push(unit.id)
    }
  }
  if (!combat.readyQueue.length) runReadyEnemies(state, combat)
}

function actionSkill(actor: Unit, action: CombatAction) {
  const id = action.action === 'spell' ? action.spellId : action.skillId
  const skill = id && (actor.spells.includes(id) || actor.skills?.includes(id)) ? SKILLS[id] : undefined
  if (skill && (skill.kind === 'spell') === (action.action === 'spell')) return skill
}

function targetError(mode: TargetMode) {
  if (mode === 'self') return '这条指令只能对自己使用。'
  return mode === 'ally' || mode === 'allAllies' ? '请选择一名存活队员。' : '请选择一名可攻击的存活敌人。'
}

export function combatActionError(state: GameState, action: CombatAction): string | undefined {
  const combat = state.combat
  if (!combat || combat.outcome) return '当前没有进行中的战斗。'
  if (!['attack', 'guard', 'spell', 'skill', 'item', 'escape', 'negotiate', 'surrender'].includes(action.action)) return '未知的战斗指令。'
  const actor = combat.allies.find(unit => unit.id === action.actorId)
  if (actor && combatUnitAutomatic(state, actor)) return '请先关闭该角色的自动行动。'
  if (!actor?.hp || !combat.readyQueue.includes(actor.id)) return '该角色尚未就绪。'
  if (getStatus(actor, 'freeze')) return '被冻结，无法行动。'
  if (action.action === 'guard' || action.action === 'escape') return
  if (action.action === 'negotiate') return negotiationChance(state, actor.id) === undefined ? '面前的敌人无法交涉。' : undefined
  if (action.action === 'surrender') return canSurrender(combat) ? undefined : '面前的敌人不会接受投降。'

  let mode: TargetMode = 'enemy'
  let itemEffects: EffectDef[] | undefined
  let skill: SkillDef | undefined
  if (action.action === 'item') {
    const item = action.itemId ? ITEMS[action.itemId] : undefined
    if (!item || item.type !== 'consumable' || !personalInventory(state, actor.id)[item.id]) {
      return `${actor.name}的随身物品中没有这种消耗品。`
    }
    itemEffects = combatItemEffects(item)
    if (!itemEffects.length) return '此消耗品无法在战斗中使用。'
    if (!expanded(state) && item.effects) return '请先启用扩展装备与技能。'
    if (itemEffects.some(effect => effect.kind === 'summon') && !summonRoom(combat, actor)) return '召唤位置已满。'
    mode = combatItemTargetMode(item)
  } else if (action.action === 'spell' || action.action === 'skill') {
    skill = actionSkill(actor, action)
    if (!skill) return action.action === 'spell' ? '该角色没有习得此法术。' : '该角色没有习得此技能。'
    const error = combatAbilityError(state, actor, skill)
    if (error) return error
    mode = skill.targetMode
  }

  const selected = selectTargets(combat, actor, mode, action.targetId)
  if (!selected.length) {
    const taunter = mode === 'enemy' && getStatus(actor, 'taunt')?.sourceId
    const forced = taunter && allowedTargets(combat, actor, 'enemy').find(unit => unit.id === taunter)
    return forced ? `受到嘲讽，只能以${forced.name}为敌方目标。` : targetError(mode)
  }
  if (!expanded(state)) return
  if (itemEffects && !hasApplicableEffects({ combat, actor, selected, kind: 'item' }, itemEffects)) {
    return '此物品对所选目标不起作用。'
  }
  if (skill && (mode === 'ally' || mode === 'allAllies' || mode === 'self') &&
      !hasApplicableEffects({ combat, actor, selected, kind: skill.kind }, skill.effects)) {
    return '此技能对所选目标不起作用。'
  }
}

function avgAgility(units: Unit[]) {
  const active = living(units)
  return active.reduce((sum, unit) => sum + unit.agi, 0) / Math.max(1, active.length)
}

export function escapeChance(combat: Combat) {
  return clamp(0.5 + 0.015 * (avgAgility(combat.allies) - avgAgility(combat.enemies)), 0.15, 0.9)
}

export function negotiationChance(state: GameState, actorId = state.player.id) {
  const combat = state.combat
  if (!combat || (combat.source.type !== 'travel' && combat.source.type !== 'dungeon') ||
      !living(combat.enemies).every(unit => unit.enemyId === 'bandit')) return
  const speaker = actorId === state.player.id ? state.player : state.npcs[actorId]
  if (!speaker || !combat.allies.some(unit => unit.id === speaker.id && unit.hp > 0 && !unit.fled)) return
  const base = 0.35 + state.player.stats.SPI * 0.012 + state.alignment * 0.002
  return clamp(base + traitEffect(speaker, 'negotiation') / 100, 0.2, 0.8)
}

export function canSurrender(combat: Combat) {
  return combat.source.type === 'guard' || combat.source.type === 'merchantRaid' || (combat.source.type === 'assault' && !combat.source.wanted) ||
    (combat.source.type === 'travel' || combat.source.type === 'dungeon') &&
    living(combat.enemies).every(unit => unit.enemyId === 'bandit')
}

export function actCombat(state: GameState, action: CombatAction): string | undefined {
  const error = combatActionError(state, action)
  if (error) return error
  const combat = state.combat!
  const actor = combat.allies.find(unit => unit.id === action.actorId)!
  combat.readyQueue = combat.readyQueue.filter(id => id !== actor.id)

  resolveTurn(state, combat, actor, () => {
    switch (action.action) {
      case 'guard': guard(combat, actor); return
      case 'escape': {
        const escaped = random(state) < escapeChance(combat)
        if (escaped) combat.outcome = 'escape'
        combatNote(combat, escaped ? '队伍成功脱离战斗。' : `${actor.name}未能找到撤离的空隙。`)
        return
      }
      case 'negotiate': {
        const agreed = random(state) < negotiationChance(state, actor.id)!
        if (agreed) combat.outcome = 'negotiated'
        combatNote(combat, agreed ? '双方同意停战。' : `${actor.name}提出停战，敌人拒绝了。`)
        return
      }
      case 'surrender':
        combat.outcome = 'surrender'
        combatNote(combat, '队伍放下武器，结束交战。')
        return
      case 'attack':
        attack(state, combat, actor, selectTargets(combat, actor, 'enemy', action.targetId)[0])
        return
      case 'spell':
      case 'skill': {
        const skill = actionSkill(actor, action)!
        return useAbility(state, combat, actor, skill, selectTargets(combat, actor, skill.targetMode, action.targetId))
      }
      case 'item': {
        const item = ITEMS[action.itemId!]
        const selected = selectTargets(combat, actor, combatItemTargetMode(item), action.targetId)
        removePersonalItem(state, actor.id, item.id)
        applyEffects({
          state, combat, actor, selected, kind: 'item', name: item.name,
          summon: effect => summon(combat, actor, effect),
        }, combatItemEffects(item))
        return
      }
    }
  })
}
