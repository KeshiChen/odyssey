import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, BookOpen, House, Users } from 'lucide-react'
import { worldNode } from '../world/access'
import { BALANCE, ORIGINS } from '../content/catalog'
import { dateText } from '../core/shared'
import type { Descendant, Dispatch, DynastyArchive, GameState } from '../core/types'
import { adulthoodHour, birthBlocker, currentChildren, DYNASTY_RULES, heirOptions } from '../systems/dynasty'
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

function DescendantCard({ child, state }: { child: Descendant; state: GameState }) {
  const npc = state.npcs[child.id]
  const adult = state.worldHour >= adulthoodHour(child)
  const age = Math.floor((state.worldHour - child.birthHour) / YEAR)
  const residence = npc ? familyWhereabouts(state, npc.id) : worldNode(state, child.homeNodeId).name
  return <article className="facility-card">
    <div className="facility-card-head"><h3>{child.name}</h3><span className="facility-badge">{npc?.status === 'dead' ? '已离世' : `${age} 岁`}</span></div>
    <p className="facility-meta">性别 {npc?.gender ?? '未说明'} · {ORIGINS[child.origin].name} · {residence}</p>
    {!adult && <p className="facility-meta">成年日期 {dateText(adulthoodHour(child))}</p>}
  </article>
}

export function FamilyLine({ state, send }: Props) {
  const [name, setName] = useState('')
  const [origin, setOrigin] = useState(state.player.origin)
  const [decision, setDecision] = useState<Decision | null>(null)
  const children = currentChildren(state)
  const activeLine = state.dynasty.children.find(child => child.id === state.dynasty.lineageId)
  const siblings = state.dynasty.children.filter(child => activeLine && child.parentId === activeLine.parentId && child.id !== activeLine.id)
  const blocker = birthBlocker(state)
  const valid = name.trim().length > 0 && [...name.trim()].length <= 20

  if (!state.partner && !children.length && !state.dynasty.archives.length) return null
  return <section aria-label="家族" className="facility-stack dynasty-family">
    <h3 className="facility-section-title dynasty-heading"><Users size={17} aria-hidden="true" /> 第 {state.dynasty.generation} 代家族</h3>
    {children.length > 0 && <div className="facility-grid">
      {children.map(child => <DescendantCard key={child.id} child={child} state={state} />)}
    </div>}
    {state.partner && <article className="facility-card">
      <div className="facility-card-head"><h3>迎接子女</h3><span className="facility-badge">{children.length} / {DYNASTY_RULES.childrenPerHousehold}</span></div>
      <p className="facility-copy">孩子会在家庭住处长大。旅途结束后，你可以选择其中一人继承家业。</p>
      {blocker ? <p className="facility-meta">{blocker}</p> :
        <form className="dynasty-child-form" onSubmit={event => {
          event.preventDefault()
          if (!valid) return
          const next = name.trim()
          setDecision({
            title: `迎接${next}`,
            description: `你们将共同迎接一位孩子。${next}会住在${worldNode(state, state.partner!.nodeId).name}，年满 18 岁后展开自己的生活。`,
            accept: '确认迎接',
            run: () => { if (send({ type: 'ADD_CHILD', name: next, origin }).ok) setName('') },
          })
        }}>
          <label className="field">孩子姓名<input placeholder="1–20 字" value={name} onChange={event => setName(event.target.value)} maxLength={20} required /></label>
          <label className="field">出身<select value={origin} onChange={event => setOrigin(event.target.value)}>
            {Object.values(ORIGINS).map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select></label>
          <button className="facility-button" data-tone="primary" type="submit" disabled={!valid}>迎接子女</button>
        </form>}
    </article>}
    {siblings.length > 0 && <>
      <h3 className="facility-section-title">兄弟姐妹</h3>
      <div className="facility-grid">{siblings.map(child => <DescendantCard key={child.id} child={child} state={state} />)}</div>
    </>}
    <DynastyArchiveList state={state} />
    {decision && <ReadDecision decision={decision} close={() => setDecision(null)} />}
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
        <p className="facility-copy">继承 {goldShare}% 金币、全部住宅及其储藏。新一代使用出身的初始装备与药品，独立积累名声与委托经历。</p>
        <p className="facility-meta">新一代会替换当前自动存档。可用手动存档保留这段结局，家族传记也会记录本代经历。</p>
      </div>
      <div className="facility-grid">
        {options.map(({ child, age, startHour, waitingHours, gold, reason }) => <article className="facility-card" key={child.id}>
          <div className="facility-card-head"><h3>{child.name}</h3><span className="facility-badge">{reason ?? `${age} 岁`}</span></div>
          <p className="facility-meta">性别 {state.npcs[child.id]?.gender ?? '未说明'} · {ORIGINS[child.origin].name} · {worldNode(state, child.homeNodeId).name} · 继承 {gold} G</p>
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
