import { Fragment, useEffect, useRef, useState } from 'react'
import { BALANCE, ENEMIES, ITEMS, SKILLS } from '../content/catalog'
import { EQUIPMENT_SLOTS } from '../core/equipment'
import { personalInventory } from '../core/party-property'
import type { Actor, CombatAction, Dispatch, Element, GameState, Item, SkillDef, Slot, StatusId, Unit } from '../core/types'
import {
  canSurrender, combatAbilityError, combatActionError, combatItemTargetMode, combatUnitAutomatic, escapeChance, negotiationChance,
} from '../systems/combat'
import { STATUS_NAMES } from '../systems/effects'
import { activeBounty } from '../systems/bounties'
import { NpcName, npcNameText } from './NpcName'
import { BattleSprite } from './BattleSprite'
import './BattleScreen.css'

interface Props { state: GameState; send: Dispatch }
type Pending = Pick<CombatAction, 'actorId' | 'spellId' | 'skillId' | 'itemId'> & { action: 'attack' | 'spell' | 'skill' | 'item' }
type TargetMode = SkillDef['targetMode']
type ActionGroup = 'physical' | 'spell' | 'item'

const ELEMENT_TEXT: Record<Element, string> = {
  physical: '物理', fire: '火', ice: '冰', lightning: '雷', nature: '自然', holy: '神圣', shadow: '暗影',
}

const TARGET_TEXT: Record<TargetMode, string> = {
  enemy: '单个敌人', ally: '单个队员', self: '自身', allEnemies: '全体敌人', allAllies: '全体队员',
}

function UnitMeter({ value, max, type }: { value: number; max: number; type: 'HP' | 'MP' | 'SP' | 'ATB' }) {
  return (
    <div className={`battle-meter battle-meter--${type.toLowerCase()}`}>
      <span>{type}</span>
      <div className="battle-meter-track" role="progressbar" aria-valuenow={Math.floor(value)} aria-valuemax={max} aria-label={type}>
        <i style={{ width: `${max ? 100 * value / max : 0}%` }} />
      </div>
      {type !== 'ATB' && <strong>{value}/{max}</strong>}
    </div>
  )
}

function UnitStatuses({ unit }: { unit: Unit }) {
  const statuses = (unit.statuses ?? []).filter(status => status.remaining > 0)
  const resistances = (Object.entries(unit.resistances ?? {}) as [Element, number][])
    .filter(([, value]) => value !== 0)
    .map(([element, value]) => `${ELEMENT_TEXT[element]}${value > 0 ? '+' : ''}${Math.round(value * 100)}%`)
  const immunities = (unit.immunities ?? []).map(effect => STATUS_NAMES[effect as StatusId] ?? ELEMENT_TEXT[effect as Element])
  return <>
    {statuses.length > 0 && <div className="battle-statuses" aria-label="当前状态">
      {statuses.map(status => <span key={status.id} data-buff={['shield', 'regeneration', 'counter'].includes(status.id)}
        title={`${STATUS_NAMES[status.id]} · ${status.stacks} 层 · 剩余 ${status.remaining} 次行动`}>
        {STATUS_NAMES[status.id]} {status.remaining}{status.stacks > 1 ? `×${status.stacks}` : ''}
      </span>)}
    </div>}
    {resistances.length > 0 && <small>抗性 {resistances.join(' · ')}</small>}
    {immunities.length > 0 && <small>免疫 {immunities.join('、')}</small>}
  </>
}

function UnitCard({ unit, wanted, active, target, automatic, showStamina, equipment, onChoose }: {
  unit: Unit; wanted: boolean; active: boolean; target: boolean; automatic: boolean; showStamina: boolean
  equipment?: Actor['equipment']; onChoose?: () => void
}) {
  const gear = equipment && (Object.keys(EQUIPMENT_SLOTS) as Slot[]).flatMap(slot => {
    const item = ITEMS[equipment[slot] ?? '']
    return item ? [`${EQUIPMENT_SLOTS[slot]} ${item.name}`] : []
  })
  const body = (
    <>
      <BattleSprite unit={unit} />
      <span className="battle-unit-name" title={npcNameText(unit.name, wanted)}><NpcName name={unit.name} wanted={wanted} /></span>
      {unit.questGuest && <small className="battle-guest-tag">临时同行</small>}
      {gear && gear.length > 0 && <small className="battle-gear">{gear.join(' · ')}</small>}
      {unit.hp > 0 && (unit.guarding || Boolean(unit.wardHits) || automatic || unit.summoned) &&
        <small>{[unit.summoned && '召唤', unit.guarding && '防御中', unit.wardHits && `守护 ${unit.wardHits} 次`, automatic && '自动行动'].filter(Boolean).join(' · ')}</small>}
      {!unit.hp && <small>{unit.fled ? '已撤离' : '倒地'}</small>}
      <UnitMeter type="HP" value={unit.hp} max={unit.maxHP} />
      {unit.maxMP > 0 && <UnitMeter type="MP" value={unit.mp} max={unit.maxMP} />}
      {showStamina && Boolean(unit.maxSP) && <UnitMeter type="SP" value={unit.sp ?? 0} max={unit.maxSP!} />}
      <UnitMeter type="ATB" value={Math.max(0, unit.atb)} max={100} />
      {unit.hp > 0 && unit.atb < 0 && <small>行动迟滞 · 还需积累 {Math.ceil(-unit.atb)} 点行动值</small>}
      {unit.hp > 0 && <UnitStatuses unit={unit} />}
    </>
  )
  const className = [
    'battle-unit', active && 'is-active', target && 'is-target', !unit.hp && 'is-down',
    unit.summoned && 'is-summon', unit.questGuest && 'is-guest',
  ].filter(Boolean).join(' ')
  if (onChoose) return (
    <button type="button" className={className} onClick={onChoose} aria-label={`${target ? '目标' : '指挥'} ${npcNameText(unit.name, wanted)}`}>
      {body}
    </button>
  )
  return <div className={className}>{body}</div>
}

export function BattleScreen({ state, send }: Props) {
  const [preferred, setPreferred] = useState<string>()
  const [pending, setPending] = useState<Pending>()
  const [group, setGroup] = useState<ActionGroup>('physical')
  const combat = state.combat
  const notes = useRef<HTMLOListElement>(null)
  const latestNote = combat?.log.at(-1)
  useEffect(() => {
    if (notes.current) notes.current.scrollTop = notes.current.scrollHeight
  }, [latestNote])
  if (!combat) return null

  const arsenal = state.settings.expandedArsenal !== false
  const controllable = combat.allies.filter(unit => !unit.summoned)
  const allAutomatic = controllable.filter(unit => unit.hp > 0).every(unit => combatUnitAutomatic(state, unit))
  const ready = combat.allies.filter(unit => combat.readyQueue.includes(unit.id))
  const actor = ready.find(unit => unit.id === preferred) ?? combat.allies.find(unit => unit.id === combat.readyQueue[0])
  const selection = pending?.actorId === actor?.id ? pending : undefined
  const physical = (actor?.skills ?? []).flatMap(id => SKILLS[id]?.kind === 'physical' ? [SKILLS[id]] : [])
  const spells = (actor?.spells ?? []).flatMap(id => SKILLS[id]?.kind === 'spell' ? [SKILLS[id]] : [])
  const inventory = actor ? personalInventory(state, actor.id) : undefined
  const items = Object.keys(inventory ?? {}).flatMap(id => {
    const item = ITEMS[id]
    return item?.type === 'consumable' ? [item] : []
  })
  const selectedAbility = selection ? SKILLS[selection.spellId ?? selection.skillId ?? ''] : undefined
  const selectedItem = selection?.itemId ? ITEMS[selection.itemId] : undefined
  const selectedMode = selectedAbility?.targetMode ?? (selectedItem ? combatItemTargetMode(selectedItem) : 'enemy')
  const groups: { id: ActionGroup; label: string; count: number }[] = [
    { id: 'physical', label: '武技', count: physical.length },
    { id: 'spell', label: '法术', count: spells.length },
    { id: 'item', label: '物品', count: items.length },
  ]
  const availableGroups = groups.filter(option => option.id === 'item' || option.count > 0)
  const selectedGroup = availableGroups.find(option => option.id === group)?.id ?? availableGroups[0]?.id
  const chance = Math.round(escapeChance(combat) * 100)
  const negotiate = negotiationChance(state, actor?.id)
  const source = {
    escort: '护卫战', travel: '道路遭遇', dungeon: '地下城遭遇',
    quest: '委托交战', guard: '卫兵拦截', story: '人生事件',
    roadRescue: '路边救援',
    merchantRaid: combat.source.type === 'merchantRaid' && combat.source.trigger === 'theft' ? '偷窃败露' : '打劫行商',
    assault: combat.source.type === 'assault' && combat.source.wanted ? '追讨悬赏'
      : combat.source.type === 'assault' && combat.source.road ? '路上袭击' : '城镇袭击',
  }[combat.source.type]

  const surrenderEffect = combat.source.type === 'guard' ? '拘押'
    : combat.source.type === 'merchantRaid' ? '通缉保留'
    : combat.source.type === 'assault' ? (combat.source.road ? '通缉保留' : '罚款保留')
    : '最多 10 G'
  const guards = combat.source.type === 'guard' || combat.source.type === 'assault'
    ? combat.enemies.filter(unit => unit.enemyId === 'guard').length : 0
  const headline = guards ? combat.enemies.filter(unit => unit.enemyId !== 'guard') : combat.enemies
  const wanted = (unit: Unit) => Boolean(activeBounty(state, unit.npcId ?? unit.id))
  const nameOf = (unit: Unit) => <NpcName name={unit.name} wanted={wanted(unit)} />

  function chooseUnit(unit: Unit, ally: boolean) {
    const action = selection ? { ...selection, targetId: unit.id } : undefined
    const target = action !== undefined && unit.hp > 0 && !unit.fled && !combatActionError(state, action)
    const canSelectActor = !selection && ready.some(member => member.id === unit.id)
    const onChoose = target && action
      ? () => {
          const result = send({ type: 'COMBAT_ACTION', ...action })
          if (result.ok) setPending(undefined)
        }
      : canSelectActor ? () => setPreferred(unit.id) : undefined
    return <UnitCard key={unit.id} unit={unit} wanted={wanted(unit)} active={actor?.id === unit.id} target={target} onChoose={onChoose}
      equipment={!ally && unit.npcId ? state.npcs[unit.npcId]?.equipment : undefined}
      showStamina={arsenal} automatic={ally && combatUnitAutomatic(state, unit)} />
  }

  function toggleAutomatic(unit: Unit, enabled: boolean) {
    if (send({ type: 'SET_AUTO_BATTLE', npcId: unit.id, enabled }).ok) setPending(undefined)
  }

  function issue(action: 'guard' | 'escape' | 'negotiate' | 'surrender') {
    if (actor && send({ type: 'COMBAT_ACTION', action, actorId: actor.id }).ok) setPending(undefined)
  }

  function prepare(action: Pending['action'], mode: TargetMode, detail?: Pick<Pending, 'itemId' | 'skillId' | 'spellId'>) {
    if (!actor) return
    const command = { actorId: actor.id, action, ...detail }
    if (mode === 'ally' || mode === 'enemy') {
      setPending(command)
    } else if (send({ type: 'COMBAT_ACTION', ...command }).ok) {
      setPending(undefined)
    }
  }

  function actionBlocker(action: Pending, mode: TargetMode) {
    if (mode !== 'ally' && mode !== 'enemy') return combatActionError(state, action)
    const candidates = (mode === 'ally' ? combat!.allies : combat!.enemies).filter(unit => unit.hp > 0 && !unit.fled)
    const errors = candidates.map(unit => combatActionError(state, { ...action, targetId: unit.id }))
    if (errors.every(Boolean)) return errors[0] ?? '没有可作用的目标。'
  }

  function abilityButton(ability: SkillDef) {
    if (!actor) return null
    const spell = ability.kind === 'spell'
    const detail = spell ? { spellId: ability.id } : { skillId: ability.id }
    const action = spell ? 'spell' : 'skill'
    const reason = combatAbilityError(state, actor, ability) ??
      actionBlocker({ actorId: actor.id, action, ...detail }, ability.targetMode)
    const cost = [`${ability.resourceCost} ${ability.resourceType.toUpperCase()}`, TARGET_TEXT[ability.targetMode],
      ability.cooldown ? `冷却 ${ability.cooldown} 次行动` : undefined].filter(Boolean).join(' · ')
    return <button type="button" key={ability.id} disabled={Boolean(reason)}
      onClick={() => prepare(action, ability.targetMode, detail)}>
      <strong>{ability.name}</strong>
      <small>{cost}</small>
      <small>{ability.description}</small>
      {reason && <small className="battle-blocker">{reason}</small>}
    </button>
  }

  function itemButton(item: Item) {
    if (!actor) return null
    const mode = combatItemTargetMode(item)
    const blocker = actionBlocker({ actorId: actor.id, action: 'item', itemId: item.id }, mode)
    return <button type="button" key={item.id} disabled={Boolean(blocker)} onClick={() => prepare('item', mode, { itemId: item.id })}>
      <strong>{item.name} ×{inventory?.[item.id]}</strong>
      <small>{TARGET_TEXT[mode]} · {item.description}</small>
      {blocker && <small className="battle-blocker">{blocker}</small>}
    </button>
  }

  return (
    <section className="battle-screen" aria-label="战斗">
      <header className="battle-header">
        <div>
          <span className="battle-kicker">{source}</span>
          <h2>
            {headline.map((unit, index) =>
              <Fragment key={unit.id}>{index > 0 && ' · '}{nameOf(unit)}</Fragment>)}
            {guards > 0 && <>{headline.length > 0 && ' · '}{ENEMIES.guard.name} × {guards}</>}
          </h2>
        </div>
        <span className={`battle-mode ${actor ? 'is-paused' : ''}`}>
          {actor ? '已暂停 · 等候指令' : allAutomatic ? '自动行动中' : '行动条蓄力中'}
        </span>
      </header>
      <fieldset className="battle-automation">
        <legend>自动行动</legend>
        {controllable.map(unit => (
          <label key={unit.id} className="battle-automation-control">
            <input type="checkbox" aria-label={`自动行动 ${npcNameText(unit.name, wanted(unit))}`} checked={combatUnitAutomatic(state, unit)}
              onChange={event => toggleAutomatic(unit, event.target.checked)} />
            <span>{nameOf(unit)}</span>
            {unit.questGuest && <small>本场</small>}
          </label>
        ))}
      </fieldset>
      <div className={`battle-field battle-field--${combat.source.type}${guards ? ' has-patrol' : ''}`}>
        <section className="battle-side" aria-label="我方队伍">
          <span className="battle-side-label">我方队伍</span>
          <div className="battle-units">{combat.allies.map(unit => chooseUnit(unit, true))}</div>
        </section>
        <section className="battle-side" aria-label="敌方单位">
          <span className="battle-side-label">敌方单位</span>
          <div className="battle-units">{combat.enemies.map(unit => chooseUnit(unit, false))}</div>
        </section>
      </div>
      <div className="battle-lower">
        <section className="battle-actions" aria-label="战斗指令">
          <div className="battle-actor-line">
            <h3>{actor ? <>{nameOf(actor)}的行动</> : '等待行动'}</h3>
            {actor && <span>{arsenal && actor.maxSP ? `SP ${actor.sp ?? 0}/${actor.maxSP} · ` : ''}MP {actor.mp}/{actor.maxMP}</span>}
          </div>
          {actor && selection && (
            <div className="battle-target-prompt">
              <p aria-live="polite"><strong>{selectedAbility?.name ?? selectedItem?.name ?? '攻击'}</strong> · 选择{TARGET_TEXT[selectedMode]}作为目标。</p>
              <button type="button" onClick={() => setPending(undefined)}>取消选取</button>
            </div>
          )}
          {actor && !selection && (
            <>
              <div className="battle-action-row">
                <button type="button" aria-label="攻击" onClick={() => prepare('attack', 'enemy')}>攻击
                  {arsenal && <small>回复 {BALANCE.combat.attackSpRecovery} SP</small>}
                </button>
                <button type="button" onClick={() => issue('guard')}>防御</button>
                <button type="button" onClick={() => issue('escape')}>撤退 <small>{chance}%</small></button>
                {negotiate !== undefined && <button type="button" onClick={() => issue('negotiate')}>交涉 <small>{Math.round(negotiate * 100)}%</small></button>}
                {canSurrender(combat) && <button type="button" onClick={() => issue('surrender')}>
                  投降 <small>{surrenderEffect}</small>
                </button>}
              </div>
              {!!availableGroups.length && <>
                <div className="battle-action-tabs" role="group" aria-label="战斗行动类别">
                  {availableGroups.map(option => <button type="button" key={option.id} aria-pressed={option.id === selectedGroup}
                    onClick={() => setGroup(option.id)}>{option.label}</button>)}
                </div>
                <div className="battle-action-row battle-action-row--choices">
                  {selectedGroup === 'physical' && physical.map(abilityButton)}
                  {selectedGroup === 'spell' && spells.map(abilityButton)}
                  {selectedGroup === 'item' && (items.length
                    ? items.map(itemButton)
                    : <p className="battle-waiting">{nameOf(actor)}随身没有战斗消耗品。</p>)}
                </div>
              </>}
            </>
          )}
          {!actor && <p className="battle-waiting">{allAutomatic ? '取消勾选队员即可接管。' : '行动条充满后，队员即可行动。'}</p>}
        </section>
        <section className="battle-notes" aria-label="战斗记录">
          <h3>战斗记录</h3>
          <ol ref={notes} role="log" aria-live="polite" aria-relevant="additions text">
            {combat.log.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
          </ol>
        </section>
      </div>
    </section>
  )
}
