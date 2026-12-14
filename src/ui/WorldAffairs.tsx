import { useState } from 'react'
import { ArrowRight, BookOpen, Flag, HeartHandshake, Landmark, MapPin, Shield, Users } from 'lucide-react'
import { ITEMS, SKILLS } from '../content/catalog'
import { dateText, deadlineConflicts, durationText } from '../core/shared'
import type { Dispatch, GameState, ID } from '../core/types'
import { wantedAt } from '../systems/law'
import { actorIdentity, countryAt, diplomacyBetween, factionActions } from '../systems/politics'
import { reliefQuote, townConditions, worldNews } from '../systems/world-events'
import { worldNode } from '../world/access'
import { FACTION_CHARTERS } from '../world/politics-content'
import type { DiplomaticStatus, LawProfile } from '../world/politics-types'
import type { WorldSize } from '../world/world-types'
import { ConfirmDialog, type Confirmation } from './Facilities'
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
  { id: 'countries', label: '国家与文化', Icon: Landmark },
  { id: 'factions', label: '组织', Icon: Users },
] as const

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

function News({ state, locate }: { state: GameState; locate: (id: ID) => void }) {
  const [activeOnly, setActiveOnly] = useState(true)
  const news = worldNews(state).filter(record => !activeOnly || record.status === 'active')
  return <section className="journal-card world-panel" aria-label="各地公告">
    <div className="world-panel-head">
      <h2><BookOpen size={19} /> 各地公告</h2>
      <label className="world-checkbox"><input type="checkbox" checked={activeOnly} onChange={event => setActiveOnly(event.target.checked)} /> 只看进行中</label>
    </div>
    {news.length > 0 ? <ul className="world-news-list">
      {news.map(record => <li key={record.id}>
        <div className="world-panel-head">
          <h3>{record.title}</h3>
          <span className="facility-badge">{record.status === 'active' ? '进行中' : record.status === 'resolved' ? '已处理' : '已结束'}</span>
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
      const charter = FACTION_CHARTERS[faction.id]
      const work = charter?.work
      const supplies = charter?.supplies
      const workNote = work ? `完成差事需 ${durationText(work.hours)}，报酬 ${work.gold} G。${supplies ? `需交付 ${supplies.count} 件${ITEMS[supplies.itemId].name}。` : ''}` : faction.service
      const inTown = state.location.kind === 'town' && faction.territoryIds.includes(state.location.nodeId)
      const actions = membership ? [
        { action: 'work' as const, label: work?.title ?? '接取组织差事', text: workNote, hours: work?.hours ?? 0 },
        { action: 'learn' as const, label: skill ? `学习${skill.name}` : '学习组织技能', text: `支付 ${faction.reputationRules.learnFee} G。`, hours: 0 },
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
      </dl>
    </div>}
    <div className="world-tabs" role="group" aria-label="世界时局分类">
      {AF_TAB.filter(item => politics || item.id === 'news').map(({ id, label, Icon }) => <button className="secondary"
        key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={17} /> {label}</button>)}
    </div>
    {tab === 'countries' ? <Countries state={state} locate={locate} /> : tab === 'factions' ?
      <Factions state={state} send={send} locate={locate} /> : <News state={state} locate={locate} />}
  </div>
}
