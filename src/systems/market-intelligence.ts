import { ITEMS } from '../content/catalog'
import { marketReportLimit } from '../content/npc-intelligence.json'
import { equilibriumStock, isCommodity, localQuote, supplyStatus } from '../core/economy'
import { itemStock, log } from '../core/shared'
import type { GameState, ID, MarketReport } from '../core/types'
import { worldNodes } from '../world/access'
import { agencyUnavailable, INTEL_FEE } from './npc-intelligence'

export function purchaseMarketIntel(state: GameState, itemId: ID) {
  const error = agencyUnavailable(state)
  if (error) return error
  if (!isCommodity(state, itemId)) return '请选择可查询的商货。'
  if (!Number.isSafeInteger(state.gold) || state.gold < INTEL_FEE) return `查询市场行情需要 ${INTEL_FEE} G。`
  const towns: MarketReport['towns'] = []
  for (const node of Object.values(worldNodes(state))) {
    if (!node.facilities.includes('shop')) continue
    const stock = itemStock(state, itemId, node.id)
    const baseline = equilibriumStock(state, node, itemId)
    const { buy, sell } = localQuote(state, itemId, node.id)
    if (![stock, buy, sell].every(Number.isSafeInteger) || stock < 0 || sell <= 0 || buy <= sell) return '行情数据不完整，请稍后再试。'
    towns.push({ nodeId: node.id, stock, baseline, status: supplyStatus(stock, baseline), buy, sell })
  }
  if (!towns.length) return '暂时没有可查询的市场。'
  const prior = (state.marketIntel ?? []).filter(report => report.itemId !== itemId)
  state.marketIntel = [{ hour: state.worldHour, itemId, towns }, ...prior].slice(0, marketReportLimit)
  state.gold -= INTEL_FEE
  log(state, 'MarketIntelQueried', `支付 ${INTEL_FEE} G，取得了${ITEMS[itemId].name}的各地行情。`)
}
