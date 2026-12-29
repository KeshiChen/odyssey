import { useEffect, useState } from 'react'
import { MapPin, Search } from 'lucide-react'
import { ITEMS } from '../content/catalog'
import { MarketIntel } from './MarketIntel'
import { commodityIds, isCommodity } from '../core/economy'
import { itemReportLimit, marketReportLimit } from '../content/npc-intelligence.json'
import { dateText, durationText } from '../core/shared'
import type { Dispatch, GameState, ID, IntelCategory, IntelPin, ItemIntel, NpcIntel } from '../core/types'
import {
  INTEL_FEE, INTEL_STATUS_LABELS, TRAVEL_PURPOSE_LABELS, intelMapNode, intelOptions, isNpcVisible, latestIntel,
} from '../systems/npc-intelligence'
import { ITEM_CATEGORIES, itemOptions, type ItemCategory } from '../systems/item-intelligence'
import { NpcName, npcNameText } from './NpcName'
import { worldNode } from '../world/access'

export type Locate = (nodeId: ID, intel?: IntelPin) => void

const UNKNOWN = '暂无行踪情报，请前往情报所查询。'

export function intelLocation(state: GameState, intel: IntelPin) {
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
      <div><dt>姓名</dt><dd><NpcName name={intel.name} wanted={intel.wanted} /></dd></div>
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

const PAGE_SIZE = 6

function ItemReport({ state, report, onLocate }: Props & { report: ItemIntel }) {
  const [page, setPage] = useState(0)
  const pages = Math.ceil(report.holders.length / PAGE_SIZE)
  const start = page * PAGE_SIZE
  return <section className="facility-stack">
    <div className="facility-card-head">
      <h3 className="facility-section-title">{ITEMS[report.itemId].name} · 持有人 {report.holders.length} 位</h3>
      <span className="facility-meta">情报获取日期 {dateText(report.hour, true)}</span>
    </div>
    {!report.holders.length
      ? <p className="facility-empty">查询时没有查到持有此物的居民。</p>
      : <>
        <p className="facility-meta">这些记录不会自动更新。只有背包中的物品可以尝试偷窃，穿戴中的装备无法偷取。</p>
        {pages > 1 && <nav aria-label="持有人翻页" className="facility-actions">
          <button className="facility-button" disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
          <span className="facility-meta">第 {page + 1} / {pages} 页</span>
          <button className="facility-button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>下一页</button>
        </nav>}
        <div className="facility-grid">{report.holders.slice(start, start + PAGE_SIZE).map(holder =>
          <article key={holder.npcId} className="facility-card intel-report">
            <div className="facility-card-head">
              <h4><NpcName name={holder.name} wanted={holder.wanted} /> · {holder.role}</h4>
              <span className="facility-badge">{INTEL_STATUS_LABELS[holder.status]}</span>
            </div>
            <p className="facility-meta"><strong>持有 {holder.carried + holder.equipped} 件</strong>
              <span>背包 ×{holder.carried}</span><span>已装备 ×{holder.equipped}</span>
            </p>
            <p className="facility-copy">最后已知位置 · {intelLocation(state, holder)}</p>
            <p className="facility-meta">情报获取日期 {dateText(holder.hour, true)}</p>
            <div className="facility-actions">
              <button type="button" className="facility-button" onClick={() => onLocate(holder.nodeId, holder)}>
                <MapPin size={15} aria-hidden="true" /> 地图定位
              </button>
            </div>
          </article>,
        )}</div>
      </>}
  </section>
}

type Category = IntelCategory | 'item' | 'market'
const goodsTypes = { trade: '贸易品', material: '材料', consumable: '食品与饮品' }

export function Intelligence({ state, onLocate, agency }: Props) {
  const [category, setCategory] = useState<Category>('known')
  const [name, setName] = useState('')
  const options = category === 'item' || category === 'market' ? [] : intelOptions(state, category, name)
  const [choice, setChoice] = useState(agency ? '' : options[0]?.npcId ?? '')
  // Always resolve the selection against the current roster, including after a quest expires.
  const selected = category === 'name' && options.length === 1 ? options[0] : options.find(option => option.npcId === choice)
  useEffect(() => {
    if (choice && !selected) setChoice('')
  }, [choice, selected?.npcId])
  const intel = selected && (agency ? state.npcIntel?.[selected.npcId] : latestIntel(state, selected.npcId))
  const affordable = state.gold >= INTEL_FEE
  const empty = category === 'name'
    ? name.trim() ? '未查到这个姓名，请核对全名。' : '输入完整姓名，可以打听尚未结识的人。'
    : category === 'known' ? '尚未认识任何人，可以先去广场与居民交谈。' : '当前委托中没有可查询的角色。'
  const [itemId, setItemId] = useState(state.itemIntel?.[0]?.itemId ?? '')
  const [group, setGroup] = useState<ItemCategory>((ITEMS[itemId]?.type as ItemCategory) ?? 'weapon')
  const items = category === 'item' ? itemOptions(state, group) : []
  const item = items.find(entry => entry.id === itemId)
  const report = item && state.itemIntel?.find(entry => entry.itemId === item.id)
  const [revision, setRevision] = useState(0)

  const [goodsId, setGoodsId] = useState(state.marketIntel?.[0]?.itemId ?? 'grain')
  const commodities = category === 'market' ? commodityIds.filter(id => isCommodity(state, id)) : []
  const goods = commodities.includes(goodsId) ? ITEMS[goodsId] : undefined
  const goodsType = goods?.type ?? 'trade'
  const prices = goods && state.marketIntel?.find(entry => entry.itemId === goods.id)

  function query() {
    if (!agency) return
    if (category === 'market') {
      if (goods) agency.send({ type: 'QUERY_MARKET_INTEL', itemId: goods.id })
    } else if (category === 'item') {
      if (item && agency.send({ type: 'QUERY_ITEM_INTEL', itemId: item.id }).ok) setRevision(revision + 1)
    } else if (selected) agency.send({ type: 'QUERY_NPC_INTEL', category, npcId: selected.npcId,
      name: category === 'name' ? name : undefined })
  }

  return <section className="facility-stack intel-panel" aria-label={agency ? '情报所' : '人物档案'}>
    <div className="facility-card">
      <h3 className="facility-section-title">{!agency ? '人物档案' : category === 'market' ? '商品市场行情' : category === 'item' ? '查询物品持有人' : '打听行踪'}</h3>
      <div className="intel-fields">
        {agency && <label>查询对象
          <select className="facility-select" value={category} onChange={event => {
            setCategory(event.target.value as Category)
            setChoice('')
            setName('')
          }}>
            <option value="known">已认识的角色</option>
            <option value="quest">任务相关角色</option>
            <option value="name">手动输入姓名</option>
            <option value="item">物品持有人</option>
            <option value="market">商品市场行情</option>
          </select>
        </label>}
        {category === 'market' ? <>
          <label>商品类别
            <select className="facility-select" value={goodsType} onChange={event =>
              setGoodsId(commodities.find(id => ITEMS[id].type === event.target.value) ?? '')}>
              {Object.entries(goodsTypes).map(([type, title]) => commodities.some(id => ITEMS[id].type === type) &&
                <option key={type} value={type}>{title}</option>)}
            </select>
          </label>
          <label>选择商品
            <select className="facility-select" value={goods?.id ?? ''} onChange={event => setGoodsId(event.target.value)}>
              {commodities.filter(id => ITEMS[id].type === goodsType).map(id => <option key={id} value={id}>{ITEMS[id].name}</option>)}
            </select>
          </label>
          {!!state.marketIntel?.length && <label>近期行情
            <select className="facility-select" value={prices?.itemId ?? ''} onChange={event => setGoodsId(event.target.value)}>
              <option value="" disabled>查看过往行情</option>
              {state.marketIntel.map(entry => <option key={entry.itemId} value={entry.itemId}>
                {ITEMS[entry.itemId].name} · {dateText(entry.hour, true)}
              </option>)}
            </select>
          </label>}
        </> : category === 'item' ? <>
          <label>物品类别
            <select className="facility-select" value={group} onChange={event => {
              setGroup(event.target.value as ItemCategory)
              setItemId('')
            }}>
              {Object.entries(ITEM_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <label>选择物品
            <select className="facility-select" value={item?.id ?? ''} disabled={!items.length} onChange={event => setItemId(event.target.value)}>
              <option value="" disabled>{items.length ? '请选择物品' : '暂无可查物品'}</option>
              {items.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          {!!state.itemIntel?.length && <label>近期记录
            <select className="facility-select" value={report?.itemId ?? ''} onChange={event => {
              setGroup(ITEMS[event.target.value].type as ItemCategory)
              setItemId(event.target.value)
            }}>
              <option value="" disabled>查看过往查询</option>
              {state.itemIntel.map(entry => <option key={entry.itemId} value={entry.itemId}>{ITEMS[entry.itemId].name} · {dateText(entry.hour, true)}</option>)}
            </select>
          </label>}
        </> : <>
          {category === 'name' && <label>角色姓名
            <input className="facility-select" type="search" autoComplete="off" placeholder="请输入完整姓名"
              value={name} onChange={event => { setName(event.target.value); setChoice('') }} />
          </label>}
          {(category !== 'name' || options.length > 1) && <label>{category === 'name' ? '选择同名角色' : '选择角色'}
            <select className="facility-select" value={selected?.npcId ?? ''} disabled={!options.length}
              onChange={event => setChoice(event.target.value)}>
              <option value="" disabled>{options.length ? '请选择角色' : '暂无可选角色'}</option>
              {options.map(option => {
                const wanted = !agency && isNpcVisible(state, option.npcId)
                  ? latestIntel(state, option.npcId)?.wanted
                  : state.npcIntel?.[option.npcId]?.wanted
                return <option key={option.npcId} value={option.npcId} className={wanted ? 'npc-wanted' : undefined}>
                  {npcNameText(option.label, wanted)}
                </option>
              })}
            </select>
          </label>}
        </>}
      </div>
      {category === 'name' && options.length === 1 && <p className="facility-meta" role="status">
        已找到<NpcName name={name.trim()} wanted={intel?.wanted} />，可查询行踪。
      </p>}
      {selected && category === 'quest' && <p className="facility-meta"><NpcName name={selected.label} wanted={intel?.wanted} /></p>}
      {category === 'market'
        ? <p className="facility-meta">比较各地商铺的库存与含税报价。保留最近 {marketReportLimit} 种商货的记录，查看旧记录免费。</p>
        : category === 'item'
        ? <p className="facility-meta">查询各地居民的背包与装备，不含同行者和商店。无结果也收取查询费，保留最近 {itemReportLimit} 种物品的记录。</p>
        : !options.length && <p className="facility-meta" role="status">{empty}</p>}
      {agency && <>
        <div className="facility-meta">
          <span>查询费用 <strong>{INTEL_FEE} G</strong></span>
          <span>持有金币 <strong>{state.gold} G</strong></span>
          {!affordable && <span className="facility-danger">金币不足</span>}
        </div>
        <div className="facility-actions">
          <button type="button" className="facility-button" data-tone="primary" disabled={(!selected && !item && !goods) || !affordable}
            onClick={query}>
            <Search size={15} aria-hidden="true" /> {category === 'market' ? '查询行情' : category === 'item' ? '查询持有人' : '查询行踪'}
          </button>
          <button type="button" className="facility-button" data-tone="quiet" onClick={agency.leave}>离开</button>
        </div>
      </>}
    </div>
    <div aria-live="polite">
      {prices && <MarketIntel key={prices.itemId + prices.hour} state={state} report={prices} onLocate={onLocate} />}
      {report && <ItemReport key={`${report.itemId}-${revision}`} state={state} report={report} onLocate={onLocate} />}
      {intel ? <Report state={state} intel={intel} onLocate={onLocate} /> :
        !agency && selected && <p className="facility-empty">{UNKNOWN}</p>}
    </div>
  </section>
}
