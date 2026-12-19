import { useEffect, useState } from 'react'
import { MapPin, Search } from 'lucide-react'
import { dateText, durationText } from '../core/shared'
import type { Dispatch, GameState, ID, IntelCategory, NpcIntel } from '../core/types'
import {
  INTEL_FEE, INTEL_STATUS_LABELS, TRAVEL_PURPOSE_LABELS, intelMapNode, intelOptions, isNpcVisible, latestIntel,
} from '../systems/npc-intelligence'
import { worldNode } from '../world/access'

export type Locate = (nodeId: ID, intel?: NpcIntel) => void

const UNKNOWN = '暂无行踪情报，请前往情报所查询。'

export function intelLocation(state: GameState, intel: NpcIntel) {
  if (!intel.nodeId) return intel.status === 'party' ? '与你同行' : '不详'
  const place = worldNode(state, intel.nodeId).name
  return intel.nextNodeId ? `${place} → ${worldNode(state, intel.nextNodeId).name} 途中` : place
}

function observed(state: GameState, intel: NpcIntel) {
  return intel.source === 'encounter' && intel.hour === state.worldHour && isNpcVisible(state, intel.npcId)
}

export function familyWhereabouts(state: GameState, npcId: ID) {
  const intel = latestIntel(state, npcId)
  if (!intel) return UNKNOWN
  const place = intelLocation(state, intel)
  return observed(state, intel) ? `亲眼所见 · ${place}` : `最后已知位置 ${place}（${dateText(intel.hour, true)}）`
}

function Report({ state, intel, onLocate }: { state: GameState; intel: NpcIntel; onLocate: Locate }) {
  const place = intelMapNode(state, intel)
  const current = observed(state, intel)
  const elapsed = state.worldHour - intel.hour
  const country = intel.citizenshipId && state.politics?.countries[intel.citizenshipId]?.name
  return <article className="facility-card intel-report">
    <div className="facility-card-head">
      <h3 className="facility-section-title">情报结果</h3>
      <span className="facility-badge">{current ? '亲眼所见' : intel.source === 'agency' ? '情报所记录' : '相遇记录'}</span>
    </div>
    <dl className="intel-facts">
      <div><dt>姓名</dt><dd>{intel.name}</dd></div>
      <div><dt>职业</dt><dd>{intel.role}</dd></div>
      <div><dt>国籍</dt><dd>{country || '不详'}</dd></div>
      <div><dt>故乡</dt><dd>{worldNode(state, intel.homeNodeId).name}</dd></div>
      <div><dt>{current ? '当前状态' : '最后已知状态'}</dt><dd>{INTEL_STATUS_LABELS[intel.status]}</dd></div>
      <div><dt>最后已知位置</dt><dd>{intelLocation(state, intel)}</dd></div>
      {intel.purpose && <div><dt>旅行目的</dt><dd>{TRAVEL_PURPOSE_LABELS[intel.purpose]}</dd></div>}
      {intel.originId && <div><dt>出发地</dt><dd>{worldNode(state, intel.originId).name}</dd></div>}
      {intel.destinationId && <div><dt>目的地</dt><dd>{worldNode(state, intel.destinationId).name}</dd></div>}
      {intel.estimatedArrivalHour !== undefined && <div><dt>预计抵达时间</dt><dd>{dateText(intel.estimatedArrivalHour, true)}</dd></div>}
      {intel.deathHour !== undefined && <div><dt>离世时间</dt><dd>{dateText(intel.deathHour, true)}</dd></div>}
      <div><dt>情报获取日期</dt><dd>{dateText(intel.hour, true)}</dd></div>
      <div><dt>距今时间</dt><dd>{elapsed ? durationText(elapsed) : '刚刚'}</dd></div>
    </dl>
    {!current && intel.status !== 'dead' && <p className="facility-meta">
      {intel.status === 'travel' ? '这是当时的行程。若途中改道，抵达时间也会改变。' : '记录只反映当时的情况，再次相遇或查询可更新行踪。'}
    </p>}
    {place && <div className="facility-actions">
      <button type="button" className="facility-button" onClick={() => onLocate(place, intel)}>
        <MapPin size={15} aria-hidden="true" /> 地图定位
      </button>
    </div>}
  </article>
}

interface Props {
  state: GameState
  onLocate: Locate
  agency?: { send: Dispatch; leave: () => void }
}

export function Intelligence({ state, onLocate, agency }: Props) {
  const [category, setCategory] = useState<IntelCategory>('known')
  const options = intelOptions(state, category)
  const [choice, setChoice] = useState(agency ? '' : options[0]?.npcId ?? '')
  // Always resolve the selection against the current roster, including after a quest expires.
  const selected = options.find(option => option.npcId === choice)
  useEffect(() => {
    if (choice && !selected) setChoice('')
  }, [choice, selected?.npcId])
  const intel = selected && (agency ? state.npcIntel?.[selected.npcId] : latestIntel(state, selected.npcId))
  const affordable = state.gold >= INTEL_FEE
  const empty = category === 'known' ? '尚未认识任何人，可以先去广场与居民交谈。' : '当前委托中没有可查询的角色。'
  return <section className="facility-stack intel-panel" aria-label={agency ? '查询行踪' : '人物档案'}>
    <div className="facility-card">
      <h3 className="facility-section-title">{agency ? '打听行踪' : '人物档案'}</h3>
      <div className="intel-fields">
        {agency && <label>查询对象
          <select className="facility-select" value={category} onChange={event => {
            setCategory(event.target.value as IntelCategory)
            setChoice('')
          }}>
            <option value="known">已认识的角色</option>
            <option value="quest">任务相关角色</option>
          </select>
        </label>}
        <label>选择角色
          <select className="facility-select" value={selected?.npcId ?? ''} disabled={!options.length}
            onChange={event => setChoice(event.target.value)}>
            <option value="" disabled>{options.length ? '请选择角色' : '暂无可选角色'}</option>
            {options.map(option => <option key={option.npcId} value={option.npcId}>{option.label}</option>)}
          </select>
        </label>
      </div>
      {selected && category === 'quest' && <p className="facility-meta">{selected.label}</p>}
      {!options.length && <p className="facility-meta" role="status">{empty}</p>}
      {agency && <>
        <div className="facility-meta">
          <span>查询费用 <strong>{INTEL_FEE} G</strong></span>
          <span>持有金币 <strong>{state.gold} G</strong></span>
          {!affordable && <span className="facility-danger">金币不足</span>}
        </div>
        <div className="facility-actions">
          <button type="button" className="facility-button" data-tone="primary" disabled={!selected || !affordable}
            onClick={() => selected && agency.send({ type: 'QUERY_NPC_INTEL', category, npcId: selected.npcId })}>
            <Search size={15} aria-hidden="true" /> 查询行踪
          </button>
          <button type="button" className="facility-button" data-tone="quiet" onClick={agency.leave}>离开</button>
        </div>
      </>}
    </div>
    <div aria-live="polite">
      {intel ? <Report state={state} intel={intel} onLocate={onLocate} /> :
        !agency && selected && <p className="facility-empty">{UNKNOWN}</p>}
    </div>
  </section>
}
