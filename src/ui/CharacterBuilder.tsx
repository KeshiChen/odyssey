import { useId, useRef, useState } from 'react'
import { ArrowRight, Check, Compass, Dices, Minus, Plus, RotateCcw } from 'lucide-react'
import { BALANCE, ITEMS, ORIGINS, SKILLS } from '../content/catalog'
import type { CreateOptions } from '../core/game'
import { derived, STAT_NAME, STATS } from '../core/shared'
import type { Actor, CharacterCreationBuild, ID } from '../core/types'
import {
  attributeAdjustment, type BuildQuote, CREATION, creationEligible, emptyBuild, evaluateBuild, randomBuild, startingActor, toggleTrait,
} from '../systems/character-creation'
import { TRAITS, traitText } from '../systems/traits'
import { WORLD_SIZES } from '../world/generation-config'
import { chaosBand, DEFAULT_INITIAL_CHAOS } from '../world/initial-chaos'
import type { WorldSize } from '../world/world-types'
import { isFactionSkill } from '../world/politics-content'
import { art } from './Atlas'
import { WORLD_SIZE_NAME } from './WorldAffairs'
import './CharacterBuilder.css'

export const APPEARANCES = ['旅人', '斗篷', '轻甲']
const GENDERS = ['未说明', '女性', '男性', '非二元']
const stages = ['世界设定', '基本信息', '角色构筑', '确认角色']
const categories = { all: '全部', combat: '战斗', learning: '成长', travel: '旅行', social: '社交', special: '特殊' }
const kinds = { positive: '正面', negative: '负面', mixed: '混合' }
const capabilities = [
  ['maxHP', '最大生命'], ['maxMP', '最大魔力'], ['maxSP', '最大体力'],
  ['attack', '物理攻击'], ['defense', '物理防御'], ['magicAttack', '魔法攻击'], ['magicDefense', '魔法防御'],
  ['critChance', '暴击率'], ['atbPerSecond', '行动值/秒'], ['block', '格挡率'],
] as const

function InitialChaos({ value, enabled, onChange }: { value: number; enabled: boolean; onChange: (value: number) => void }) {
  const id = useId()
  const band = chaosBand(value)
  return <div className="world-chaos">
    <div className="world-panel-head">
      <label htmlFor={id}>世界初始混乱度</label>
      <b>{enabled ? `${value} · ${band.label}` : '未启用'}</b>
    </div>
    <div className="world-chaos-scale">
      <span aria-hidden="true">0</span>
      <input id={id} type="range" min={0} max={100} step={1} value={value} disabled={!enabled}
        aria-valuetext={`${value}，${band.label}`} aria-describedby={`${id}-hint`}
        onChange={event => onChange(event.currentTarget.valueAsNumber)} />
      <span aria-hidden="true">100</span>
    </div>
    <p id={`${id}-hint`}>{enabled ? <>{band.description} <span>只影响开局，此后局势自行演变。</span></> :
      '世界模拟已关闭，初始混乱度不生效。'}</p>
  </div>
}

function Abilities({ actor }: { actor: Actor }) {
  const names = (ids: ID[] = []) => ids.map(id => SKILLS[id].name).join('、') || '无'
  const lessons = Object.values(SKILLS).filter(s => s.nativeOrigins?.includes(actor.origin) &&
    !isFactionSkill(s.id) && !actor.spells.includes(s.id) && !actor.skills?.includes(s.id)).slice(0, 3)
  return <div className="builder-abilities">
    <p>初始装备　{Object.values(actor.equipment).map(id => ITEMS[id].name).join('、')}</p>
    <p>武技　{names(actor.skills)}　·　法术　{names(actor.spells)}</p>
    {lessons.length > 0 && <p>擅长研习　{lessons.map(s => s.name).join('、')}</p>}
  </div>
}

export function CharacterPreview({ actor }: { actor: Actor }) {
  const base = startingActor({ name: actor.name, origin: actor.origin })
  const before = derived(base), after = derived(actor)
  return <section className="builder-panel">
    <h3>能力预览 <small>{ORIGINS[actor.origin].name} · 含初始装备</small></h3>
    <dl className="builder-stats">
      {capabilities.map(([key, label]) => {
        const format = (n: number) => key === 'critChance' || key === 'block' ? +(n * 100).toFixed(1) + '%' :
          key === 'atbPerSecond' ? n.toFixed(2) : n
        return <div key={key}><dt>{label}</dt><dd>
          {before[key] === after[key] ? format(after[key]) : <>
            <s>{format(before[key])}</s> → <b className={before[key] < after[key] ? 'safe' : 'danger'}>{format(after[key])}</b>
          </>}
        </dd></div>
      })}
    </dl>
    <Abilities actor={actor} />
  </section>
}

interface BuildProps { origin: ID; build: CharacterCreationBuild; change: (build: CharacterCreationBuild) => void }

export function Attributes({ origin, build, change }: BuildProps) {
  return <section className="builder-panel">
    <h3>属性分配 <small>每项最多 +{CREATION.maxAttributeBonus}</small></h3>
    {STATS.map(stat => {
      const label = STAT_NAME[stat]
      const level = build.attributeBonuses[stat]
      const base = ORIGINS[origin].stats[stat]
      const add = attributeAdjustment(origin, build, stat, 1)
      const remove = attributeAdjustment(origin, build, stat, -1)
      return <div className="builder-adjust" key={stat}>
        <div><b>{label}</b> <span>{base} + {level}</span>
          <small>{add.price ? `加点消耗 ${add.price}` : '已达上限'}{remove.price && ` · 撤销返还 ${remove.price}`}</small>
        </div>
        <button className="secondary" type="button" aria-label={'撤销' + label} disabled={!!remove.reason} onClick={() => change(remove.build)}><Minus size={16}/></button>
        <strong aria-label={label + '合计'}>{base + level}</strong>
        <button className="secondary" type="button" aria-label={'增加' + label} disabled={!!add.reason} title={add.reason} onClick={() => change(add.build)}><Plus size={16}/></button>
      </div>
    })}
  </section>
}

export function TraitChoices({ origin, build, change }: BuildProps) {
  const [category, setCategory] = useState('all')
  const [kind, setKind] = useState('all')
  const rows = Object.values(TRAITS).filter(def => (category === 'all' || def.category === category) &&
    (kind === 'all' || (kind === 'chosen' ? build.traitIds.includes(def.id) : kind === def.kind)))
  return <section className="builder-traits" aria-label="特质选择">
    <div className="builder-filters">
      <div role="group" aria-label="特质类别">{Object.entries(categories).map(([id, label]) =>
        <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>{label}</button>)}</div>
      <label className="field"><select aria-label="特质分类" value={kind} onChange={e => setKind(e.target.value)}>
        <option value="all">全部类型</option>
        {Object.entries(kinds).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        <option value="chosen">已选择</option>
      </select></label>
    </div>
    {!rows.length && <p className="builder-note">当前筛选条件下没有特质。</p>}
    <div className="builder-options">
      {rows.map(def => {
        const active = build.traitIds.includes(def.id)
        const { reason, build: next } = toggleTrait(origin, build, def.id)
        const cost = def.creationCost
        const price = !creationEligible(def) || cost === null ? '后天获得' : cost > 0 ? `消耗 ${cost} 点` : `返还 ${-cost} 点`
        return <button key={def.id} type="button" data-kind={def.kind} aria-pressed={active}
          disabled={!!reason} onClick={() => change(next)}>
          <span className="builder-trait-name"><b>{def.name}</b><span>{price}</span></span>
          <span className="builder-mark">{active && <Check size={14}/>}{active ? '已选择 · ' : ''}{kinds[def.kind]}</span>
          <span>{def.description}</span><strong>{traitText(def)}</strong>
          {def.conflicts.length > 0 && <small>互斥 · {def.conflicts.map(id => TRAITS[id].name).join('、')}</small>}
          {reason && <small className="danger">{reason}</small>}
        </button>
      })}
    </div>
  </section>
}

export function BudgetSummary({ quote, confirm = false }: { quote: BuildQuote; confirm?: boolean }) {
  if (confirm) return quote.remainingPoints > 0
    ? <p className="builder-warning" role="alert">尚有 {quote.remainingPoints} 点创建潜力点未分配。确认后余点将清零，无法转为潜能。</p>
    : null
  return <div>
    <strong aria-live="polite">剩余 <b>{quote.remainingPoints}</b> 创建潜力点</strong>
    <small>初始 {CREATION.initialPoints}　返还 {quote.negativeRefund}/{CREATION.maxRefund}　属性 −{quote.attributeCost}　特质 −{quote.traitCost}</small>
  </div>
}

export function CharacterBuilder({ create, replacingAuto }: { replacingAuto: boolean; create: (options: CreateOptions) => void }) {
  const [step, setStep] = useState(0)
  const [name, setName] = useState('洛岚')
  const [originId, setOrigin] = useState('warrior')
  const [gender, setGender] = useState(GENDERS[0])
  const [appearance, setAppearance] = useState(APPEARANCES[0])
  const [seed, setSeed] = useState('')
  const [worldMode, setWorldMode] = useState<'classic' | 'random'>('classic')
  const [worldSize, setWorldSize] = useState<WorldSize>('standard')
  const [dynamicWorld, setDynamicWorld] = useState(true)
  const [permadeath, setPermadeath] = useState(false)
  const [initialChaos, setInitialChaos] = useState<number>(DEFAULT_INITIAL_CHAOS)
  const [build, setBuild] = useState(emptyBuild)
  const [warning, setWarning] = useState('')
  const draw = useRef(0)
  const body = useRef<HTMLDivElement>(null)
  const origin = ORIGINS[originId]
  const validSeed = seed === '' || /^\d{1,10}$/.test(seed) && Number(seed) <= 4294967295
  const validName = name.trim().length > 0 && [...name.trim()].length <= 20
  const worldSeed = seed === '' ? undefined : Number(seed)
  const worldName = worldMode === 'classic' ? '经典世界' : WORLD_SIZE_NAME[worldSize] + '随机世界'
  const options = { name: name.trim(), origin: originId, gender, appearance, worldSeed, seed: worldSeed,
    worldMode, worldSize, dynamicWorld, permadeath, ...(worldMode === 'random' && dynamicWorld ? { initialChaos } : {}) }
  const result = evaluateBuild(originId, build)
  if (!result.valid) return <p role="alert">{result.reason}</p>
  const quote = result.quote
  const actor = startingActor({ ...options, build })
  const custom = !!(quote.attributeCost || build.traitIds.length)
  const go = (index: number) => {
    setWarning('')
    setStep(index)
    if (body.current) body.current.scrollTop = 0
  }
  const chooseOrigin = (id: ID) => {
    const check = evaluateBuild(id, build)
    setWarning(check.valid ? '' : check.reason + ' 请先回到角色构筑调整分配。')
    if (check.valid) setOrigin(id)
  }
  const props = { origin: originId, build, change: setBuild }
  const quick = step <= 1 && !custom
  return <form className="builder" onSubmit={event => {
    event.preventDefault()
    if (!validSeed || (step > 0 && !validName)) return
    if (step < 3) go(step + 1)
    else create({ ...options, build })
  }}>
    <nav aria-label="角色创建步骤" className="builder-steps">
      {stages.map((label, i) => <button key={label} type="button" aria-current={step === i ? 'step' : undefined}
        disabled={i > step} onClick={() => go(i)}><span>{i + 1}</span>{label}</button>)}
    </nav>
    {step === 2 && <div className="builder-budget">
      <BudgetSummary quote={quote}/>
      <div className="builder-tools">
        <button type="button" className="secondary" onClick={() => setBuild(emptyBuild())}><RotateCcw size={15}/>重置</button>
        <button type="button" className="secondary" onClick={() => {
          setBuild(randomBuild(originId, worldSeed ?? crypto.getRandomValues(new Uint32Array(1))[0], draw.current++))
        }}><Dices size={16}/>随机分配</button>
      </div>
    </div>}
    <div className="builder-body" ref={body}>
      {replacingAuto && (quick || step === 3) && <p className="warm">开始新旅程会替换自动存档。</p>}
      {step === 0 && <div className="builder-intro">
        <div className="creation-cover" style={{ backgroundImage: `url("${worldMode === 'random' ? art.continent : art.home}")` }}>
          <span><Compass size={16}/>{worldMode === 'random' ? '随机起点' : '溪桥村'}</span>
        </div>
        <div className="builder-form">
          <fieldset className="world-choice">
            <legend>世界地图</legend>
            <div className="field-pair">
              <label className="world-option"><input type="radio" name="world-mode" value="classic" checked={worldMode === 'classic'} onChange={() => setWorldMode('classic')} /><span><b>经典世界</b><small>从溪桥村出发，探索固定地图</small></span></label>
              <label className="world-option"><input type="radio" name="world-mode" value="random" checked={worldMode === 'random'} onChange={() => setWorldMode('random')} /><span><b>随机世界</b><small>以种子生成地形、城镇与迷宫</small></span></label>
            </div>
            {worldMode === 'random' ? <div className="field-pair world-seed">
              <label className="field">世界规模<select value={worldSize} onChange={event => setWorldSize(event.target.value as WorldSize)}>
                {(Object.keys(WORLD_SIZE_NAME) as WorldSize[]).map(id => <option key={id} value={id}>
                  {WORLD_SIZE_NAME[id]}（{WORLD_SIZES[id].minimum}–{WORLD_SIZES[id].maximum} 城镇）
                </option>)}
              </select></label>
              <label className="field">世界种子（留空随机）<input placeholder="0–4294967295" inputMode="numeric" value={seed} onChange={event => setSeed(event.target.value)} /></label>
            </div> :
              <div className="seed-field"><label className="field">种子（留空随机）<input placeholder="0–4294967295" inputMode="numeric" value={seed} onChange={event => setSeed(event.target.value)} /></label></div>}
            <label className="world-checkbox"><input type="checkbox" checked={dynamicWorld} onChange={event => setDynamicWorld(event.target.checked)} />启用世界模拟（国家、组织、战争与地方事件）</label>
            {worldMode === 'random' && <InitialChaos value={initialChaos} enabled={dynamicWorld} onChange={setInitialChaos} />}
          </fieldset>
          <label className="world-checkbox"><input type="checkbox" checked={permadeath} onChange={e => setPermadeath(e.target.checked)} />允许旅伴在战斗中永久阵亡</label>
          {!validSeed && <p className="danger">种子须为 0–4294967295 的整数。</p>}
        </div>
      </div>}
      {step === 1 && <div className="builder-form">
        <label className="field">角色姓名<input maxLength={20} required value={name} onChange={event => setName(event.target.value)} /></label>
        <div className="field-pair">
          <label className="field">性别<select value={gender} onChange={event => setGender(event.target.value)}>{GENDERS.map(item => <option key={item}>{item}</option>)}</select></label>
          <label className="field">外观<select value={appearance} onChange={event => setAppearance(event.target.value)}>{APPEARANCES.map(item => <option key={item}>{item}</option>)}</select></label>
        </div>
        <fieldset><legend>选择出身</legend><div className="origin-grid">{Object.values(ORIGINS).map(option => <button className={origin.id === option.id ? 'origin active' : 'origin'} type="button" aria-pressed={origin.id === option.id} onClick={() => chooseOrigin(option.id)} key={option.id}>{option.name}</button>)}</div></fieldset>
        <p className="origin-description">{origin.description}</p>
        <div className="origin-stats">{Object.entries(origin.stats).map(([stat, value]) => <span key={stat}>{STAT_NAME[stat as keyof typeof STAT_NAME]} <b>{value}</b></span>)}</div>
        <Abilities actor={actor}/>
        {!validName && <p className="danger">请输入 1–20 字的姓名。</p>}
        {warning && <p role="alert" className="danger">{warning}</p>}
      </div>}
      {step === 2 && <>
        <div className="builder-columns">
          <Attributes {...props}/><CharacterPreview actor={actor}/>
        </div>
        <h3>特质选择 <small>正面与混合 {quote.positiveAndMixed}/{CREATION.maxPositiveAndMixed} · 负面 {quote.negative}/{CREATION.maxNegative}</small></h3>
        <p className="builder-note">已选择　{build.traitIds.map(id => TRAITS[id].name).join('、') || '暂无'}</p>
        <TraitChoices {...props}/>
      </>}
      {step === 3 && <>
        <div className="builder-columns">
          <section className="builder-panel builder-final">
            <h3>{actor.name} <small>{gender} · {appearance} · {origin.name}</small></h3>
            <p>{worldName} · 种子 {seed || '随机'}</p>
            <p>世界模拟{dynamicWorld ? '开启' : '关闭'}{worldMode === 'random' && dynamicWorld && ` · 混乱度 ${initialChaos}（${chaosBand(initialChaos).label}）`}</p>
            <p>旅伴永久阵亡{permadeath ? '开启' : '关闭'}</p>
            <div className="origin-stats">{STATS.map(stat => <span key={stat}>{STAT_NAME[stat]} <b>{quote.stats[stat]}</b></span>)}</div>
            <p>个人金币 {BALANCE.start.gold} G · 当前潜能 {actor.potential}</p>
            <p>特质　{build.traitIds.map(id => TRAITS[id].name).join('、') || '暂无'}</p>
          </section>
          <CharacterPreview actor={actor}/>
        </div>
      </>}
    </div>
    {step === 3 && <BudgetSummary quote={quote} confirm/>}
    <div className="builder-actions">
      {step > 0 && <button className="secondary" type="button" onClick={() => go(step - 1)}>上一步</button>}
      {quick && <button className="secondary" type="button" disabled={!validSeed || !validName} onClick={() => create(options)}>
        快速开始 · {origin.name}</button>}
      <button className="primary" type="submit" disabled={!validSeed || step > 0 && !validName}>
        {step === 3 ? '踏上旅途' : stages[step + 1]}<ArrowRight size={16}/>
      </button>
    </div>
  </form>
}
