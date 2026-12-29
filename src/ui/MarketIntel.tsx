import { useState } from 'react'
import { MapPin } from 'lucide-react'
import { ITEMS } from '../content/catalog'
import { dateText } from '../core/shared'
import type { GameState, MarketReport } from '../core/types'
import { worldNode } from '../world/access'
import type { Locate } from './Intelligence'
import './MarketIntel.css'

const PAGE_SIZE = 8
const orders = {
  buy: '买入价从低到高',
  sell: '卖出价从高到低',
  supply: '供应从短缺到过剩',
  name: '城镇名称',
}
type Order = keyof typeof orders
type Offer = MarketReport['towns'][number]

export function MarketIntel({ state, report, onLocate }: {
  state: GameState; report: MarketReport; onLocate: Locate
}) {
  const [order, setOrder] = useState<Order>('buy')
  const [page, setPage] = useState(0)
  const name = (row: Offer) => worldNode(state, row.nodeId).name
  // Only the report and static town names inform rankings, never today's prices.
  const compare = (a: Offer, b: Offer) => {
    switch (order) {
      case 'buy': return Number(!a.stock) - Number(!b.stock) || a.buy - b.buy
      case 'sell': return b.sell - a.sell
      case 'supply': return a.stock * b.baseline - b.stock * a.baseline
      case 'name': return name(a).localeCompare(name(b), 'zh-Hans-CN')
    }
  }
  const offers = [...report.towns].sort(compare)
  const pages = Math.ceil(offers.length / PAGE_SIZE)
  const source = report.towns.filter(row => row.stock).sort((a, b) => a.buy - b.buy)[0]
  const destination = report.towns.filter(row => row !== source).sort((a, b) => b.sell - a.sell)[0]
  return <section className="facility-stack market-report">
    <div className="facility-card-head">
      <h3 className="facility-section-title">{ITEMS[report.itemId].name} · 各地行情</h3>
      <span className="facility-meta">采集于 {dateText(report.hour, true)}</span>
    </div>
    <div className="facility-card intel-report">
      <strong>{!source ? '当时各地均无现货' : destination && destination.sell > source.buy
        ? `${name(source)} → ${name(destination)} · 每件价差 ${destination.sell - source.buy} G`
        : '当时没有明显的跨城价差'}</strong>
      <p className="facility-meta">买入价是你支付的金额，卖出价是你收到的金额。单价已含当地税费和当时主角的交易修正，价差未扣路费。再次查询才能更新行情，抵达时以商铺报价为准。</p>
    </div>
    <div className="facility-card-head">
      <label className="facility-meta">排序方式
        <select className="facility-select" value={order} onChange={event => {
          setOrder(event.target.value as Order)
          setPage(0)
        }}>
          {Object.entries(orders).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {pages > 1 && <nav aria-label="行情翻页" className="facility-actions">
        <button className="facility-button" disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
        <span className="facility-meta">第 {page + 1} / {pages} 页</span>
        <button className="facility-button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>下一页</button>
      </nav>}
    </div>
    <table aria-label={ITEMS[report.itemId].name + '历史行情'}>
      <thead>
        <tr>
          <th scope="col">城镇</th>
          <th scope="col">买入价</th>
          <th scope="col">卖出价</th>
          <th scope="col">库存 / 常备</th>
          <th scope="col">供应状况</th>
          <th scope="col">地图</th>
        </tr>
      </thead>
      <tbody>{offers.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(row =>
        <tr key={row.nodeId}>
          <th scope="row">{name(row)}{row.nodeId === state.location.nodeId && <small> · 本地</small>}</th>
          <td data-title="买入价">{row.buy} G{!row.stock && <small className="facility-danger"> 无货</small>}</td>
          <td data-title="卖出价">{row.sell} G</td>
          <td data-title="库存 / 常备">{row.stock} / {row.baseline}</td>
          <td><span className="facility-badge" data-danger={row.status.includes('短缺')}>{row.status}</span></td>
          <td>
            <button className="facility-button" aria-label={`地图定位 · ${name(row)}`} onClick={() => onLocate(row.nodeId)}>
              <MapPin size={15} aria-hidden="true" /> 地图定位
            </button>
          </td>
        </tr>,
      )}</tbody>
    </table>
  </section>
}
