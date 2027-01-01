import { useState } from 'react'
import { ArrowRight, BookOpen, Flag, HeartHandshake, Landmark, MapPin, ScrollText, Shield, Swords, Users } from 'lucide-react'
import { BALANCE, ITEMS, SKILLS } from '../content/catalog'
import { dateText, deadlineConflicts, durationText } from '../core/shared'
import type { Dispatch, GameState, ID } from '../core/types'
import { wantedAt } from '../systems/law'
import { actorIdentity, countryAt, diplomacyBetween, factionActions, factionLearningQuote } from '../systems/politics'
import { warNews } from '../systems/warfare-news'
import { reliefQuote, townConditions, worldNews } from '../systems/world-events'
import { worldNode } from '../world/access'
import { chaosBand } from '../world/initial-chaos'
import { FACTION_CHARTERS } from '../world/politics-content'
import type { DiplomaticStatus, LawProfile } from '../world/politics-types'
import type { MilitaryState, WarPhase } from '../world/warfare-types'
import type { WorldSize } from '../world/world-types'
import { ConfirmDialog, SkillLesson, type Confirmation } from './Facilities'
import './WorldAffairs.css'

export const WORLD_SIZE_NAME: Record<WorldSize, string> = { small: '小型', standard: '标准', large: '大型' }

const DIPLOMACY: Record<DiplomaticStatus, string> = { friendly: '友好', neutral: '中立', hostile: '敌对', war: '战争', truce: '停战' }
const ENTRY: Record<LawProfile['entryPolicy'], string> = { open: '开放', screened: '检查', closed: '限制入境' }
const CONTRABAND: Record<string, string> = { illegal: '非法货品', restricted: '管制货品' }

const RELIEF = [
  { mode: 'gold', label: '捐助金币' },
  { mode: 'grain', label: '运粮赈济' },
  { mode: 'patrol', label: '协助巡守' },
  { mode: 'agitation', label: '鼓动抗议' },
] as const

const AF_TAB = [
  { id: 'news', label: '各地公告', Icon: BookOpen },
  { id: 'wars', label: '战争', Icon: Swords },
  { id: 'countries', label: '国家与文化', Icon: Landmark },
  { id: 'factions', label: '组织', Icon: Users },
] as const

const PHASE: Record<WarPhase, string> = { mobilizing: '动员中', active: '交战中', negotiating: '议和中', ended: '已停战' }
const MILITARY_STATS: { key: keyof MilitaryState; label: string }[] = [
  { key: 'strength', label: '军力' }, { key: 'manpower', label: '兵源' }, { key: 'supplies', label: '补给' },
  { key: 'mobilization', label: '动员度' }, { key: 'exhaustion', label: '厌战度' },
]

function stance(value: number) {
  if (value === 0) return '中立 0'
  return value > 0 ? `秩序 +${value}` : `混沌 ${value}`
}

function deadlines(state: GameState, hours: number) {
  const conflicts = hours > 0 ? deadlineConflicts(state, hours) : []
  return conflicts.length > 0 ? `可能错过「${conflicts.map(quest => quest.title).join('」、「')}」的截止时间。` : undefined
}

function PlaceLink({ state, id, locate }: { state: GameState; id: ID; locate: (id: ID) => void }) {
  const node = worldNode(state, id)
  if (!node) return null
  return <button className="text-button world-place-link" onClick={() => locate(id)}><MapPin size={15} /> {node.name}</button>
}

export function TownAffairs({ state, send, open }: { state: GameState; send: Dispatch; open: () => void }) {
  const [pending, setPending] = useState<Confirmation>()
  const place = state.location.nodeId
  const info = townConditions(state, place)
  const politics = state.politics
  const government = countryAt(state, place)
  const town = politics?.towns[place]
  if (!info && !government) return null
  const siege = info?.siege
  const notices = worldNews(state, place).filter(record => record.status === 'active')
  const stats = info ? [
    { title: '治安', value: info.security, tier: info.securityTier },
    { title: '混乱度', value: info.unrest, tier: info.unrestTier },
    { title: '繁荣度', value: info.prosperity },
    { title: '驻军', value: info.garrisonStrength },
  ] : []
  return <section className="journal-card world-panel world-town" aria-label="当地时局">
    <div className="world-panel-head">
      <div><h2><Shield size={19} /> 当地时局</h2>
        {government && <p>{government.name}{town && ` · 居民 ${town.population.toLocaleString('zh-CN')} 人`}</p>}
      </div>
      <button className="text-button" onClick={open}>查看世界时局 <ArrowRight size={16} /></button>
    </div>
    {siege && <p className="danger">{politics?.countries[siege.attackerId].name}正在围攻本地，围城进度 {Math.floor(siege.progress)}%。</p>}
    {stats.length > 0 && <dl className="world-meters">
      {stats.map(metric => <div key={metric.title}>
        <dt>{metric.title}</dt><dd><b>{Math.round(metric.value)}</b>{metric.tier && <span>{metric.tier}</span>}</dd>
        <span className="world-meter" aria-hidden="true"><span style={{ width: `${metric.value}%` }} /></span>
      </div>)}
    </dl>}
    {notices.length > 0 && <ul className="town-notices">{notices.map(notice => <li key={notice.id}>
      <strong>{notice.title}</strong><p>{notice.text}</p>
      {notice.requiredProgress > 0 && <p className="facility-meta">处理进度 {notice.progress} / {notice.requiredProgress}</p>}
    </li>)}</ul>}
    {info && <details className="world-details">
      <summary><HeartHandshake size={17} /> 参与城镇事务</summary>
      <div className="world-relief-grid">
        {RELIEF.map(({ mode, label }) => {
          const quote = reliefQuote(state, place, mode)
          const costs = [quote.gold > 0 && `${quote.gold} G`, quote.grain > 0 && `谷物 ×${quote.grain}`, quote.hours > 0 && durationText(quote.hours)].filter(Boolean)
          const event = notices.find(notice => notice.id === quote.eventId)
          const details = [...costs.map(String), ...(event ? [`将参与处理「${event.title}」。`] : [])]
          return <div className="world-relief" key={mode}>
            <div><h3>{label}</h3><p>{quote.detail}</p>{costs.length > 0 && <small>{costs.join(' · ')}</small>}</div>
            <button className="secondary" disabled={Boolean(quote.reason)} title={quote.reason} onClick={() => setPending({
              title: label, text: quote.detail, details, warning: deadlines(state, quote.hours), label: '确认行动',
              run: () => send({ type: 'TOWN_RELIEF', mode }),
            })}>{label}</button>
            {quote.reason && <small>{quote.reason}</small>}
          </div>
        })}
      </div>
    </details>}
    {pending && <ConfirmDialog prompt={pending} close={() => setPending(undefined)} />}
  </section>
}

function News({ state, locate, openWars }: { state: GameState; locate: (id: ID) => void; openWars: () => void }) {
  const [activeOnly, setActiveOnly] = useState(true)
  const news = worldNews(state).filter(record => !activeOnly || record.status === 'active')
  const latest = activeOnly && warNews(state)[0]
  return <section className="journal-card world-panel" aria-label="各地公告">
    <div className="world-panel-head">
      <h2><BookOpen size={19} /> 各地公告</h2>
      <label className="world-checkbox"><input type="checkbox" checked={activeOnly} onChange={event => setActiveOnly(event.target.checked)} /> 只看进行中</label>
    </div>
    {latest && <aside className="war-brief" aria-label="最新战报">
      <div className="world-panel-head">
        <h3><Swords size={16} /> 最新战报 · {latest.title}</h3>
        <button className="text-button" onClick={openWars}>查看战局 <ArrowRight size={16} /></button>
      </div>
      <p>{dateText(latest.startedHour)} · {latest.text}</p>
    </aside>}
    {news.length > 0 ? <ul className="world-news-list">
      {news.map(record => <li key={record.id}>
        <div className="world-panel-head">
          <h3>{record.title}</h3>
          {record.templateId === 'warfare' ? <button className="text-button" onClick={openWars}>查看战局 <ArrowRight size={16} /></button> :
            <span className="facility-badge">{record.status === 'active' ? '进行中' : record.status === 'resolved' ? '已处理' : '已结束'}</span>}
        </div>
        <p>{record.text}</p>
        {record.resolution && <p>{record.resolution}</p>}
        {record.status === 'active' && record.requiredProgress > 0 && <p className="facility-meta">
          处理进度 {record.progress} / {record.requiredProgress}{record.remedies.length > 0 && ` · 可参与：${record.remedies.join('、')}`}
        </p>}
        <div className="world-news-meta">
          <time>{dateText(record.startedHour)}</time>
          <PlaceLink state={state} id={record.nodeId} locate={locate} />
          {record.relatedNodeId && record.relatedNodeId !== record.nodeId && <PlaceLink state={state} id={record.relatedNodeId} locate={locate} />}
        </div>
      </li>)}
    </ul> : <p className="world-empty">暂无{activeOnly ? '进行中的' : ''}世界事件。</p>}
  </section>
}

function ForceCell({ value }: { value: number }) {
  return <td><div>
    <span className="world-meter" aria-hidden="true"><span style={{ width: `${value}%` }} /></span>
    <b>{Math.round(value)}</b>
  </div></td>
}

function Wars({ state, locate }: { state: GameState; locate: (id: ID) => void }) {
  const [expanded, setExpanded] = useState(false)
  const { warfare, politics } = state
  if (!warfare || !politics) return null
  const { countries } = politics
  const { forces, lastDay, truces } = warfare
  const active = warfare.wars.filter(war => war.phase !== 'ended')
  const reports = warNews(state).slice(0, 12)
  return <div className="war-layout">
    <section aria-label="进行中的战争" className="world-affairs-stack">
      {!active.length && <div className="journal-card world-panel"><h2><Shield size={19} /> 各国目前未交战</h2></div>}
      {active.map(war => {
        const { attackerId, defenderId, siege } = war
        return <article className="journal-card world-panel" key={war.id} aria-label={`${countries[attackerId].name}与${countries[defenderId].name}`}>
          <div className="world-panel-head">
            <h2><Swords size={19} /> {PHASE[war.phase]} · 第 {lastDay - war.startedDay + 1} 天</h2>
            <p>{dateText(war.startedDay * BALANCE.time.hoursPerDay)} 开战</p>
          </div>
          <table className="war-forces" aria-label="交战双方军情">
            <thead><tr>
              <th scope="col"><small>宣战国</small>{countries[attackerId].name}</th>
              <th scope="col"><small>满值 100</small></th>
              <th scope="col"><small>应战国</small>{countries[defenderId].name}</th>
            </tr></thead>
            <tbody>{MILITARY_STATS.map(({ key, label }) => <tr key={key} data-stat={key}>
              <ForceCell value={forces[attackerId][key]} />
              <th scope="row">{label}</th>
              <ForceCell value={forces[defenderId][key]} />
            </tr>)}</tbody>
          </table>
          {siege ? <div className="war-brief">
            <div className="world-panel-head">
              <h3>{countries[siege.attackerId].name}围城</h3>
              <strong>围城进度 {Math.floor(siege.progress)}%</strong>
            </div>
            <span className="world-meter" aria-hidden="true"><span style={{ width: `${siege.progress}%` }} /></span>
            <div className="world-inline">
              <PlaceLink state={state} id={siege.fromId} locate={locate} />
              <ArrowRight size={16} aria-label="进攻" />
              <PlaceLink state={state} id={siege.townId} locate={locate} />
            </div>
          </div> : <p>{war.phase === 'negotiating' ? '双方正在商议停战条件。' :
            war.phase === 'mobilizing' ? '双方正在集结兵力、调运补给。' : '双方目前均未围城。'}</p>}
        </article>
      })}
      {truces.length > 0 && <section className="journal-card world-panel" aria-label="停战协定">
        <h2><HeartHandshake size={19} /> 停战协定</h2>
        <ul className="world-news-list">{truces.map(({ leftId, rightId, untilDay }) =>
          <li key={`${leftId}-${rightId}`}><div className="world-panel-head">
            <span>{countries[leftId].name}与{countries[rightId].name}</span>
            <span className="safe">剩余 {untilDay - lastDay} 天</span>
          </div></li>)}</ul>
      </section>}
    </section>
    <section className="journal-card world-panel" aria-label="近期战报">
      <h2><ScrollText size={19} /> 近期战报</h2>
      {reports.length ? <ol className="world-news-list">
        {(expanded ? reports : reports.slice(0, 4)).map(report => <li key={report.id}>
          <h3>{report.title}</h3>
          <p>{report.text}</p>
          <div className="world-news-meta">
            <time>{dateText(report.startedHour)}</time>
            <PlaceLink state={state} id={report.nodeId} locate={locate} />
          </div>
        </li>)}
      </ol> : <p className="world-empty">暂无战报。</p>}
      {reports.length > 4 && <button className="secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起早期战报' : `再看 ${reports.length - 4} 条战报`}
      </button>}
    </section>
  </div>
}

function Countries({ state, locate }: { state: GameState; locate: (id: ID) => void }) {
  const politics = state.politics
  if (!politics) return null
  const countries = Object.values(politics.countries)
  const local = countryAt(state, state.location.nodeId)
  const town = politics.towns[state.location.nodeId]
  const cultureMix = Object.entries(town?.cultureMix ?? {})
  const townCultureTotal = cultureMix.reduce((sum, [, value]) => sum + value, 0)
  return <div className="world-affairs-stack">
    <div className="world-cards">
      {countries.map(country => {
        const law = country.lawProfile
        const military = state.warfare?.forces[country.id]
        const targetCountry = country.id === local?.id
        return <article className="journal-card world-panel" key={country.id}>
          <div className="world-panel-head"><h2><Flag size={19} /> {country.name}</h2>{targetCountry && <span className="facility-badge">当前辖区</span>}</div>
          <p>{country.government} · 辖 {country.memberTownIds.length} 座城镇</p>
          <div className="world-inline"><span>首府</span><PlaceLink state={state} id={country.capitalNodeId} locate={locate} /></div>
          <dl className="world-facts">
            <div><dt>国家声望</dt><dd>{politics.countryReputation[country.id] ?? 0}</dd></div>
            <div><dt>辖区通缉</dt><dd>{wantedAt(state, country.capitalNodeId)}</dd></div>
            <div><dt>贸易税</dt><dd>{Math.round(law.tradeTax * 100)}%</dd></div>
            <div><dt>入境税</dt><dd>每人 {law.borderDuty} G</dd></div>
            <div><dt>入境政策</dt><dd>{ENTRY[law.entryPolicy]}</dd></div>
            <div><dt>禁物</dt><dd>{law.contrabandTags.map(tag => CONTRABAND[tag] ?? tag).join('、') || '无'}</dd></div>
          </dl>
          {military && <details className="world-details"><summary>军备状况</summary>
            <dl className="world-facts">{MILITARY_STATS.map(({ key, label }) =>
              <div key={key}><dt>{label}</dt><dd>{Math.round(military[key])} / 100</dd></div>)}</dl>
          </details>}
          <details className="world-details"><summary>外交关系</summary>
            <dl className="world-facts">{countries.filter(other => other.id !== country.id).map(other => {
              const relation = diplomacyBetween(state, country.id, other.id)
              return relation && <div key={other.id}><dt>{other.name}</dt><dd>{DIPLOMACY[relation.status]} {relation.attitude}</dd></div>
            })}</dl>
          </details>
        </article>
      })}
    </div>
    <section className="journal-card world-panel" aria-label="民族与文化">
      <h2><Users size={19} /> 民族与文化</h2>
      {townCultureTotal > 0 && <p>当地文化构成 {cultureMix.map(([id, weight]) =>
        `${politics.cultures[id]?.name ?? id} ${Math.round(weight / townCultureTotal * 100)}%`).join(' · ')}</p>}
      <div className="world-cultures">{Object.values(politics.cultures).map(culture => <details className="world-details" key={culture.id}>
        <summary>{culture.name}</summary>
        <dl className="world-facts">
          <div><dt>语言</dt><dd>{culture.languages.join('、')}</dd></div>
          <div><dt>衣着</dt><dd>{culture.clothing}</dd></div>
          <div><dt>习俗</dt><dd>{culture.customs.join('、')}</dd></div>
        </dl>
      </details>)}</div>
    </section>
  </div>
}

function Factions({ state, send, locate }: { state: GameState; send: Dispatch; locate: (id: ID) => void }) {
  const [pending, setPending] = useState<Confirmation>()
  if (!state.politics) return null
  const politics = state.politics
  const identity = actorIdentity(state, state.player.id)
  return <section className="world-cards" aria-label="各地组织">
    {Object.values(politics.factions).map(faction => {
      const membership = identity?.memberships[faction.id]
      const reasons = factionActions(state, faction.id)
      const skill = SKILLS[faction.skillId]
      const lesson = membership && factionLearningQuote(state, faction.id)
      const charter = FACTION_CHARTERS[faction.id]
      const work = charter?.work
      const supplies = charter?.supplies
      const workNote = work ? `完成差事需 ${durationText(work.hours)}，报酬 ${work.gold} G。${supplies ? `需交付 ${supplies.count} 件${ITEMS[supplies.itemId].name}。` : ''}` : faction.service
      const inTown = state.location.kind === 'town' && faction.territoryIds.includes(state.location.nodeId)
      const actions = membership ? [
        { action: 'work' as const, label: work?.title ?? '接取组织差事', text: workNote, hours: work?.hours ?? 0 },
        { action: 'leave' as const, label: '退出组织', text: `结束在${faction.name}的成员身份。`, hours: 0 },
      ] : [{ action: 'join' as const, label: '加入组织', text: `加入${faction.name}，可在其据点接取差事并学习专属能力。`, hours: 0 }]
      return <article className="journal-card world-panel" key={faction.id}>
        <div className="world-panel-head"><h2><Flag size={19} /> {faction.name}</h2>{membership && <span className="facility-badge">{membership.rank === 'trusted' ? '受信成员' : '成员'}</span>}</div>
        <p>{faction.description}</p>
        <dl className="world-facts">
          <div><dt>类型</dt><dd>{faction.type}</dd></div>
          <div><dt>阵营倾向</dt><dd>{stance(faction.orderChaos)}</dd></div>
          <div><dt>组织声望</dt><dd>{politics.factionReputation[faction.id] ?? 0}</dd></div>
          <div><dt>服务</dt><dd>{faction.service}</dd></div>
          {skill && <div><dt>专属技能</dt><dd>{skill.name}</dd></div>}
        </dl>
        <details className="world-details"><summary>组织据点{inTown && ' · 当地有据点'}</summary>
          <div className="world-places">{faction.territoryIds.map(id => <PlaceLink key={id} state={state} id={id} locate={locate} />)}</div>
        </details>
        {lesson && <div className="facility-panel faction-lesson">
          <SkillLesson state={state} actor={state.player} skill={skill} quote={lesson} confirm={setPending}
            run={() => send({ type: 'FACTION_ACTION', factionId: faction.id, action: 'learn' })} />
        </div>}
        <div className="world-action-list">{actions.map(({ action, label, text, hours }) => <div key={action}>
          <button className="secondary" disabled={Boolean(reasons[action])} title={reasons[action]} onClick={() => setPending({
            title: label, text, warning: deadlines(state, hours), label: '确认行动',
            run: () => send({ type: 'FACTION_ACTION', factionId: faction.id, action }),
          })}>{label}</button>
          {reasons[action] && <small>{reasons[action]}</small>}
        </div>)}</div>
      </article>
    })}
    {pending && <ConfirmDialog prompt={pending} close={() => setPending(undefined)} />}
  </section>
}

export function WorldAffairs({ state, send, locate }: {
  state: GameState; send: Dispatch; locate: (id: ID) => void
}) {
  const [tab, setTab] = useState<(typeof AF_TAB)[number]['id']>('news')
  const identity = actorIdentity(state, state.player.id)
  const politics = state.politics
  const culture = identity && politics?.cultures[identity.cultureId]
  const citizenship = identity && politics?.countries[identity.citizenshipId]
  return <div className="world-affairs-stack">
    {politics && <div className="journal-card world-panel world-profile">
      <h2><Flag size={19} /> {state.player.name}</h2>
      <dl className="world-facts">
        {culture && <div><dt>文化</dt><dd>{culture.name}</dd></div>}
        {citizenship && <div><dt>国籍</dt><dd>{citizenship.name}</dd></div>}
        <div><dt>秩序与混沌</dt><dd>{stance(politics.orderChaos)}</dd></div>
        <div><dt>善恶</dt><dd>{state.alignment}</dd></div>
        {state.world?.initialChaos !== undefined && <>
          <div><dt>世界种子</dt><dd>{state.world.worldSeed}</dd></div>
          <div><dt>世界初始混乱度</dt><dd>{state.world.initialChaos} · {chaosBand(state.world.initialChaos).label}</dd></div>
        </>}
      </dl>
    </div>}
    <div className="world-tabs" role="group" aria-label="世界时局分类">
      {AF_TAB.filter(item => item.id === 'wars' ? state.warfare : politics || item.id === 'news').map(({ id, label, Icon }) => <button className="secondary"
        key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={17} /> {label}</button>)}
    </div>
    {tab === 'news' && <News state={state} locate={locate} openWars={() => setTab('wars')} />}
    {tab === 'wars' && <Wars state={state} locate={locate} />}
    {tab === 'countries' && <Countries state={state} locate={locate} />}
    {tab === 'factions' && <Factions state={state} send={send} locate={locate} />}
  </div>
}
