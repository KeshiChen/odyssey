import { Traits } from './Traits'
import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, BookOpen, House, Users } from 'lucide-react'
import { worldNode } from '../world/access'
import { BALANCE, ORIGINS, SKILLS } from '../content/catalog'
import { dateText, STATS, STAT_NAME } from '../core/shared'
import type { Descendant, Dispatch, DynastyArchive, GameState, Stat } from '../core/types'
import { childGender, childName, MONTH } from '../systems/childhood'
import { adulthoodHour, currentChildren, DYNASTY_RULES, heirOptions } from '../systems/dynasty'
import { familyWhereabouts } from './Intelligence'
import './facilities.css'
import './Dynasty.css'

interface Props { state: GameState; send: Dispatch }
interface Decision { title: string; description: string; accept: string; run: () => void }

const DAY = BALANCE.time.hoursPerDay
const YEAR_DAYS = BALANCE.time.daysPerYear
const YEAR = DAY * YEAR_DAYS

function ReadDecision({ decision, close }: { decision: Decision; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="facility-confirm dynasty-dialog" aria-labelledby={id}
    onCancel={event => { event.preventDefault(); close() }}>
    <h3 id={id}>{decision.title}</h3>
    <p>{decision.description}</p>
    <div className="facility-actions">
      <button type="button" className="facility-button" data-tone="quiet" autoFocus onClick={close}>取消</button>
      <button type="button" className="facility-button" data-tone="primary" onClick={() => { close(); decision.run() }}>{decision.accept}</button>
    </div>
  </dialog>
}

function ArchiveEntry({ archived, state }: { archived: DynastyArchive; state: GameState }) {
  const [open, setOpen] = useState(false)
  const [visible, setVisible] = useState(8)
  const age = Math.floor((archived.ending.hour - archived.actor.birthHour) / YEAR)
  const eventCount = archived.historyEnd - archived.historyStart
  const start = Math.max(archived.historyStart, archived.historyEnd - visible)
  const events = open ? state.history.slice(start, archived.historyEnd).reverse() : []
  return <details className="facility-card dynasty-archive" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span>第 {archived.generation} 代 · {archived.actor.name}</span><span>{archived.ending.title}</span></summary>
    {open && <div className="facility-stack">
      <Traits actor={archived.actor} />
      <p className="facility-copy">性别 {archived.actor.gender} · {ORIGINS[archived.actor.origin].name}出身，{age} 岁时{archived.ending.reason}</p>
      <p className="facility-meta">完成 {archived.reported} 项委托 · 失败 {archived.failed} 项 · 到访 {archived.discovered.length} 处 · 留下 {archived.inheritedGold} G</p>
      {events.length > 0 && <ul className="chronicle-list dynasty-records">
        {events.map(event => <li key={event.id}><time>{dateText(event.hour)}</time><span>{event.text}</span></li>)}
      </ul>}
      {eventCount > visible && <div className="facility-actions">
        <button className="facility-button" data-tone="quiet" type="button" onClick={() => setVisible(count => count + 16)}>查看更早的记录</button>
      </div>}
    </div>}
  </details>
}

function DynastyArchiveList({ state }: { state: GameState }) {
  if (!state.dynasty.archives.length) return null
  return <div className="facility-stack">
    <h3 className="facility-section-title dynasty-heading"><BookOpen size={17} aria-hidden="true" /> 家族传记</h3>
    {state.dynasty.archives.slice().reverse().map(archived =>
      <ArchiveEntry key={archived.lineageId} archived={archived} state={state} />)}
  </div>
}

const guidance = {
  STR: '着重锻炼臂力与体魄，有机会学会固守、拆甲等武技。',
  AGI: '练习步法和手上功夫，有机会学会潜行、机关拆解和快斩连式。',
  INT: '研读术法与机关图纸，有机会学会元素法术和机关拆解。',
  SPI: '学习冥想与救护，有机会学会治疗、防护法术和战场包扎。',
}

function Guidance({ child, state, send }: Props & { child: Descendant }) {
  const profile = child.upbringing!
  const [name, setName] = useState(child.name)
  const [variation, setVariation] = useState(0)
  const [focus, setFocus] = useState(profile.focus)
  const age = Math.floor((state.worldHour - child.birthHour) / YEAR)
  const birth = profile.needsName
  const locked = profile.lastGuidedAge === age
  const atHome = state.location.kind === 'town' && Boolean(state.houses[state.location.nodeId])
  const next = child.birthHour + (age + 1) * YEAR
  const reason = !atHome ? '请回到自己的住宅调整成长方向。' : locked ?
    next === adulthoodHour(child) ? '已完成成年前最后一次指导。' : `下次可调整 · ${dateText(next, true)}` : ''
  if (!birth && reason) return <div className="facility-stack">
    <p className="facility-copy">成长方向 · {profile.focus ? '侧重' + STAT_NAME[profile.focus] : '均衡成长'}</p>
    <p className="facility-meta">{reason}</p>
  </div>
  return <form className="dynasty-child-form" onSubmit={event => {
    event.preventDefault()
    if (birth) send({ type: 'NAME_CHILD', childId: child.id, name, focus })
    else send({ type: 'GUIDE_CHILD', childId: child.id, focus })
  }}>
    {birth && <div className="dynasty-naming">
      <label className="field">孩子姓名<input placeholder="1–20 字" value={name} onChange={event => setName(event.target.value)} maxLength={20} required /></label>
      <button className="facility-button" type="button" data-tone="quiet" onClick={() => {
        setVariation(variation + 1)
        setName(childName(state, child.id, variation + 1))
      }}>随机姓名</button>
    </div>}
    <label className="field">成长方向<select aria-label={child.name + '的成长方向'} value={focus ?? ''}
      onChange={event => setFocus((event.target.value || undefined) as Stat | undefined)}>
      <option value="">均衡成长</option>
      {STATS.map(key => <option key={key} value={key}>侧重{STAT_NAME[key]}</option>)}
    </select></label>
    <p className="facility-meta">{focus ? guidance[focus] : '四项属性均衡发展，有机会领悟各类技能。'}每年生日后可在住宅调整一次。</p>
    <button className="facility-button" data-tone="primary" type="submit" disabled={birth ? !name.trim() : focus === profile.focus}>
      {birth ? '确认姓名和成长方向' : '确认本年指导'}
    </button>
  </form>
}

function ChildDetails({ child, state }: { child: Descendant; state: GameState }) {
  const person = state.npcs[child.id] ?? child.upbringing
  const skillNames = (ids: string[] = []) => ids.map(id => SKILLS[id]?.name).filter(Boolean).join('、') || '无'
  const stats = person?.stats ?? ORIGINS[child.origin].stats
  return <>
    <p className="facility-meta">性别 {person?.gender ?? childGender(state, child.id)} · 职业 {ORIGINS[child.origin].name}</p>
    {person && <Traits actor={person} />}
    <dl className="dynasty-attributes">{STATS.map(stat => <div key={stat}><dt>{STAT_NAME[stat]}</dt><dd>{stats[stat]}</dd></div>)}</dl>
    <div className="dynasty-skills">
      <p>武技 · {skillNames(person?.skills)}</p>
      <p>法术 · {skillNames(person?.spells)}</p>
      <p>冒险 · 潜行 {person?.stealthLevel ?? 0} 级{person?.trapTraining ? '、机关拆解' : ''}</p>
    </div>
  </>
}

export function DescendantCard({ child, state, send }: Props & { child: Descendant }) {
  const npc = state.npcs[child.id]
  const adult = state.worldHour >= adulthoodHour(child)
  const age = Math.floor((state.worldHour - child.birthHour) / YEAR)
  const residence = npc ? familyWhereabouts(state, npc.id) : worldNode(state, child.homeNodeId).name
  return <article className="facility-card">
    <div className="facility-card-head"><h3>{child.name}</h3><span className="facility-badge">{npc?.status === 'dead' ? '已离世' : age ? `${age} 岁` : `${child.upbringing?.months ?? 0} 个月`}</span></div>
    <ChildDetails child={child} state={state} />
    <p className="facility-meta">{residence}{!adult && ' · ' + dateText(adulthoodHour(child)) + '成年'}</p>
    {!adult && child.upbringing && child.parentId === state.dynasty.lineageId &&
      <Guidance key={String(child.upbringing.needsName)} child={child} state={state} send={send} />}
  </article>
}

export function FamilyLine({ state, send }: Props) {
  const children = currentChildren(state)
  const pregnancy = state.dynasty.pregnancy
  const activeLine = state.dynasty.children.find(child => child.id === state.dynasty.lineageId)
  const siblings = state.dynasty.children.filter(child => activeLine && child.parentId === activeLine.parentId && child.id !== activeLine.id)
  if (!state.partner && !pregnancy && !children.length && !state.dynasty.archives.length) return null
  return <section aria-label="家族" className="facility-stack dynasty-family">
    <h3 className="facility-section-title dynasty-heading"><Users size={17} aria-hidden="true" /> 第 {state.dynasty.generation} 代家族</h3>
    {pregnancy ? <article className="facility-card">
      <div className="facility-card-head"><h3>怀孕喜讯</h3><span className="facility-badge">已满 {Math.floor((state.worldHour - pregnancy.conceivedHour) / MONTH)} 个月</span></div>
      <p className="facility-copy">预产期 · {dateText(pregnancy.dueHour, true)}</p>
      <p className="facility-meta">孩子将在{worldNode(state, pregnancy.homeNodeId).name}出生。届时可以取名，选择成长方向。</p>
    </article> : state.partner && <p className="facility-copy">
      {children.length >= DYNASTY_RULES.childrenPerHousehold ? '本代已有三位或更多子女，不会再怀孕。' :
        '与伴侣交谈 1 至 10 次后会收到怀孕喜讯。怀孕满 10 个月，家中将迎来一位孩子或一对双胞胎。'}
    </p>}
    {children.length > 0 && <>
      <h3 className="facility-section-title">子女 · {children.length} 人</h3>
      <p className="facility-meta">每月都有机会提升四项属性，6 岁起有机会领悟技能。每次生日后可调整一次成长方向，直到 18 岁成年。</p>
      <div className="facility-grid">{children.map(child => <DescendantCard key={child.id} child={child} state={state} send={send} />)}</div>
    </>}
    {siblings.length > 0 && <>
      <h3 className="facility-section-title">兄弟姐妹</h3>
      <div className="facility-grid">{siblings.map(child => <DescendantCard key={child.id} child={child} state={state} send={send} />)}</div>
    </>}
    <DynastyArchiveList state={state} />
  </section>
}

function yearsAndDays(hours: number) {
  const days = Math.floor(hours / DAY)
  const years = Math.floor(days / YEAR_DAYS)
  const extra = days % YEAR_DAYS
  return [years ? `${years} 年` : '', extra ? `${extra} 天` : ''].filter(Boolean).join(' ') || '不到一天'
}

export function Succession({ state, send }: Props) {
  const [decision, setDecision] = useState<Decision | null>(null)
  const options = heirOptions(state)
  if (!state.ending || (!options.length && !state.dynasty.archives.length)) return null
  const goldShare = Math.round(DYNASTY_RULES.goldShare * 100)
  return <section className="journal-card facility-panel dynasty-succession" aria-label="家族继承">
    {options.length > 0 && <>
      <div className="facility-stack">
        <h2 className="dynasty-heading"><House size={19} aria-hidden="true" /> 选择继承人</h2>
        <p className="facility-copy">继承 {goldShare}% 金币、全部住宅及其储藏。继承人保留自己的属性、技能和财物。退隐的长辈带着原有装备、背包及剩余金币回家，可在当地酒馆邀请同行。</p>
        <p className="facility-meta">新一代会替换当前自动存档。可用手动存档保留这段结局，家族传记也会记录本代经历。</p>
      </div>
      <div className="facility-grid">
        {options.map(({ child, age, startHour, waitingHours, gold, reason }) => <article className="facility-card" key={child.id}>
          <div className="facility-card-head"><h3>{child.name}</h3><span className="facility-badge">{reason ?? `${age} 岁`}</span></div>
          <ChildDetails child={child} state={state} />
          <p className="facility-meta">{worldNode(state, child.homeNodeId).name} · 继承 {gold} G</p>
          {waitingHours > 0 && <p className="facility-copy">从 {dateText(startHour, true)} 开始，届时年满 18 岁。</p>}
          <div className="facility-actions">
            {!reason && <button className="facility-button" data-tone="primary" type="button" onClick={() => setDecision({
              title: `由${child.name}接任`,
              description: `在${worldNode(state, child.homeNodeId).name}开始新旅途，继承 ${gold} G 和家产。${waitingHours > 0 ? `日历将推进${yearsAndDays(waitingHours)}，期间人物照常生活。` : ''} 确认后，新一代会替换当前自动存档，本代经历会写入家族传记。`,
              accept: '确认接任',
              run: () => send({ type: 'SUCCEED', childId: child.id }),
            })}>选择{child.name} <ArrowRight size={14} aria-hidden="true" /></button>}
          </div>
        </article>)}
      </div>
    </>}
    <DynastyArchiveList state={state} />
    {decision && <ReadDecision decision={decision} close={() => setDecision(null)} />}
  </section>
}
