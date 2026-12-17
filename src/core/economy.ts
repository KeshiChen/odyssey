import { BALANCE, BLACK_MARKET, ITEMS, NODES } from '../content/catalog'
import { tradeTaxAt } from '../systems/politics'
import { townMarketFactors } from '../systems/world-events'
import { worldNode } from '../world/access'
import { clamp, itemStock, party } from './shared'
import type { GameState, ID, Item, Region, WorldNode } from './types'

export function marketTraders(state: GameState) {
  return party(state).filter(actor => actor?.alive && actor.hp > 0 &&
    (actor.id === state.player.id || state.npcs[actor.id]?.status === 'party'))
}

const TRADE_INDEX: Record<string, Partial<Record<Region, number>>> = {
  salt: { coast: .73, river: .92, west: 1.5, north: 1.47, south: 1.48 },
  grain: { river: .72, west: .88, north: 1.4, coast: 1.48, south: 1.5 },
}

const stock = Object.values(ITEMS).filter(item => item.stock)
const classicAssortments = new Map(Object.values(NODES).filter(node => node.facilities.includes('shop')).map(node =>
  [node.id, Object.fromEntries(stock.filter(item => !item.towns || item.towns.includes(node.id)).map(item => [item.id, item.stock!]))],
))
const suppliedRegions = new Map(Object.values(ITEMS).map(item => [
  item.id, new Set((item.towns ?? []).flatMap(id => NODES[id] ? [NODES[id].region] : [])),
]))

function locallyDistributed(state: GameState, item: Item, node: WorldNode) {
  return state.world || item.type === 'material'
    ? suppliedRegions.get(item.id)?.has(node.region)
    : item.towns?.includes(node.id)
}

export function marketAssortment(state: GameState, node: WorldNode) {
  return (state.world ? state.world.marketStock[node.id] : classicAssortments.get(node.id)) ?? {}
}

function preTaxQuote(state: GameState, itemId: ID, inTown: ID, market?: 'blackmarket') {
  const item = ITEMS[itemId]
  const node = worldNode(state, inTown)
  if (!item || !node || item.type === 'quest' || !item.price) return { buy: 0, sell: 0 }
  const { minPriceFactor, maxPriceFactor, tradeSellRate, reputationDiscount } = BALANCE.economy
  const day = Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
  let code = 0
  for (const char of item.id) code = (Math.imul(code, 31) + char.charCodeAt(0)) >>> 0
  const trend = [0, -.07, .05, .11, -.03, .08, -.08][((state.seed >>> 0) + Math.floor(day / 3) + code + node.x) % 7]
  const commodity = item.type === 'trade' || item.type === 'material'
  const distributed = locallyDistributed(state, item, node)
  const localIndex = commodity ? (distributed ? .75 : 1.45) : 1
  const regional = TRADE_INDEX[itemId]?.[node.region] ?? localIndex
  const stockKey = market ?? inTown
  const modifier = market ? 1 : townMarketFactors(state, inTown, itemId).price
  const baseStock = market ? BLACK_MARKET[itemId] : (state.world?.marketStock[inTown]?.[itemId] ?? item.stock)
  const deviation = baseStock ? clamp(1 - itemStock(state, itemId, stockKey) / baseStock, -.5, 1) * .12 : 0
  const discount = Math.max(0, state.regionalReputation[node.region]) / 100 * reputationDiscount
  const baseFactor = (market ? 1.12 : regional) + trend
  const ask = Math.max(2, Math.round(item.price * clamp(baseFactor + deviation, minPriceFactor, maxPriceFactor) * modifier * (1 - discount)))
  const undisc = item.price * clamp(baseFactor, minPriceFactor, maxPriceFactor) * modifier
  const sell = Math.max(1, Math.min(ask - 1, Math.floor(undisc * (commodity ? tradeSellRate : .5))))
  return { buy: ask, sell }
}

function transactionTax(state: GameState, value: number, side: 'buy' | 'sell', nodeId: ID, market?: 'blackmarket') {
  if (market || value <= 0) return 0
  const amount = Math.round(value * tradeTaxAt(state, nodeId))
  return side === 'sell' ? Math.min(value - 1, amount) : amount
}

export function marketTransactionTax(state: GameState, itemId: ID, side: 'buy' | 'sell', nodeId = state.location.nodeId, market?: 'blackmarket') {
  return transactionTax(state, preTaxQuote(state, itemId, nodeId, market)[side], side, nodeId, market)
}

export function localQuote(state: GameState, itemId: ID, inTown = state.location.nodeId, market?: 'blackmarket') {
  const { buy, sell } = preTaxQuote(state, itemId, inTown, market)
  return { buy: buy + transactionTax(state, buy, 'buy', inTown, market), sell: sell - transactionTax(state, sell, 'sell', inTown, market) }
}

export function itemPrice(state: GameState, itemId: ID, side: 'buy' | 'sell', nodeId = state.location.nodeId, market?: 'blackmarket') {
  return localQuote(state, itemId, nodeId, market)[side]
}

const WEATHER: Record<Region, { summer: string[]; winter: string[] }> = {
  river: { summer: ['薄云', '暖风', '阵雨'], winter: ['晴冷', '河雾', '小雪'] },
  north: { summer: ['晴朗', '谷地雨', '山风'], winter: ['飞雪', '凛风', '积霜'] },
  west: { summer: ['树荫晴朗', '林间细雨', '暮雾'], winter: ['林雾', '冷雨', '枝头薄霜'] },
  coast: { summer: ['海风', '阵雨', '晴朗'], winter: ['海雾', '冷风', '阴云'] },
  south: { summer: ['干热风', '远处扬沙', '晴热'], winter: ['凉风', '晴冷', '沙地薄霜'] },
}

export function weatherAt(state: GameState, region: Region) {
  const day = Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
  const season = day % BALANCE.time.daysPerYear
  const choices = season >= 270 || season < 60 ? WEATHER[region].winter : WEATHER[region].summer
  return choices[((state.seed >>> 0) + day + region.length) % choices.length]
}
