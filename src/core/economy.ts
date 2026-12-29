import { BALANCE, BLACK_MARKET, ITEMS, NODES } from '../content/catalog'
import rules from '../content/commodity-market.json'
import { traitEffect } from '../systems/traits'
import { tradeTaxAt } from '../systems/politics'
import { townMarketFactors } from '../systems/world-events'
import { worldNode } from '../world/access'
import { clamp, itemStock, party } from './shared'
import type { GameState, ID, Item, Region, TraitBearer, WorldNode } from './types'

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

export const commodityIds = Object.values(ITEMS).filter(item => item.price > 0 && item.sellable !== false &&
  (item.type === 'trade' || rules.materials.includes(item.id) || rules.foods.includes(item.id))).map(item => item.id)
const commercial = new Set(commodityIds)

export function dynamicMarkets(state: GameState) {
  return !!state.worldSimulation && !!state.politics && state.settings.dynamicWorld !== false
}

export function isCommodity(state: GameState, itemId: ID) {
  return commercial.has(itemId) && !(state.settings.expandedArsenal === false && ITEMS[itemId].rarity)
}

export function equilibriumStock(state: GameState, node: WorldNode, itemId: ID) {
  return marketAssortment(state, node)[itemId] || rules.importBaseline[node.housingTier ?? 'town']
}

export function supplyStatus(stock: number, baseline: number) {
  const index = rules.bands.findIndex(limit => stock < limit * baseline)
  return ['严重短缺', '短缺', '正常', '充足', '过剩'][index < 0 ? 4 : index]
}

export function regionalPriceIndex(state: GameState, node: WorldNode, item: Item) {
  const commodity = item.type === 'trade' || item.type === 'material'
  const local = commodity ? (locallyDistributed(state, item, node) ? .75 : 1.45) : 1
  return TRADE_INDEX[item.id]?.[node.region] ?? local
}

export function demandIndex(state: GameState, node: WorldNode) {
  const town = state.politics?.towns[node.id]
  if (!town) return 1
  const size = node.housingTier === 'city' ? .07 : node.housingTier === 'village' ? -.05 : 0
  return clamp(.79 + Math.min(300, town.population) / 1000 + town.prosperity / 500 + size, .8, 1.3)
}

function supplyPrice(ratio: number) {
  return ratio < 1 ? 1 + (1 - ratio) * rules.scarcity : Math.max(rules.surplusFloor, 1 - (ratio - 1) * rules.surplus)
}

// The player's side supplies one trader. Private bargaining is only for named
// residents, never a shop, passing caravan or reference-price calculation.
export function tradingModifiers(actor: TraitBearer, resident = false) {
  const { shopDiscountLimit, privateDiscountLimit, tradeModifierLimit } = BALANCE.economy
  const buy = traitEffect(actor, 'buy') + (resident ? traitEffect(actor, 'privateBuy') : 0)
  const sell = traitEffect(actor, 'sell') + (resident ? traitEffect(actor, 'privateSell') : 0)
  return {
    buy: clamp(buy, -(resident ? privateDiscountLimit : shopDiscountLimit), tradeModifierLimit),
    sell: clamp(sell, -tradeModifierLimit, tradeModifierLimit),
  }
}

function preTaxQuote(state: GameState, itemId: ID, inTown: ID, market?: 'blackmarket', trader?: TraitBearer) {
  const item = ITEMS[itemId]
  const node = worldNode(state, inTown)
  if (!item || !node || item.type === 'quest' || !item.price) return { buy: 0, sell: 0 }
  const { minPriceFactor, maxPriceFactor, tradeSellRate, reputationDiscount } = BALANCE.economy
  const day = Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
  let code = 0
  for (const char of item.id) code = (Math.imul(code, 31) + char.charCodeAt(0)) >>> 0
  const trend = [0, -.07, .05, .11, -.03, .08, -.08][((state.seed >>> 0) + Math.floor(day / 3) + code + node.x) % 7]
  const commodity = item.type === 'trade' || item.type === 'material'
  const regional = regionalPriceIndex(state, node, item)
  const stockKey = market ?? inTown
  const modifier = market ? 1 : townMarketFactors(state, inTown, itemId).price
  const baseStock = market ? BLACK_MARKET[itemId] : (state.world?.marketStock[inTown]?.[itemId] ?? item.stock)
  const bonus = trader ? tradingModifiers(trader) : { buy: 0, sell: 0 }
  const discount = trader ? Math.max(0, state.regionalReputation[node.region]) / 100 * reputationDiscount : 0
  const ask = (price: number, adjustment = bonus.buy) =>
    Math.max(2, Math.round(price * (1 - discount) * (1 + adjustment / 100)))
  // Leave a spread even if another party member buys the same unit back.
  const bid = (price: number, reverse: number) => Math.max(1, Math.min(
    ask(reverse, -BALANCE.economy.shopDiscountLimit) - 1,
    Math.floor(price * (commodity ? tradeSellRate : .5) * (1 + bonus.sell / 100)),
  ))
  const baseFactor = (market ? 1.12 : regional) + trend
  if (!market && dynamicMarkets(state) && isCommodity(state, itemId)) {
    const baseline = equilibriumStock(state, node, itemId)
    const current = !trader && !node.facilities.includes('shop') ? baseline : itemStock(state, itemId, inTown)
    const index = baseFactor * modifier * demandIndex(state, node)
    const price = (units: number) => item.price * clamp(index * supplyPrice(units / baseline), rules.minFactor, rules.maxFactor)
    // A sale undoes the last purchase at that stock level.
    const marginal = price(current + 1)
    return { buy: ask(price(current)), sell: bid(marginal, marginal) }
  }
  const current = itemStock(state, itemId, stockKey)
  const price = (units: number) => {
    const deviation = baseStock ? clamp(1 - units / baseStock, -.5, 1) * .12 : 0
    return item.price * clamp(baseFactor + deviation, minPriceFactor, maxPriceFactor) * modifier
  }
  const undisc = item.price * clamp(baseFactor, minPriceFactor, maxPriceFactor) * modifier
  return { buy: ask(price(current)), sell: bid(undisc, price(current + 1)) }
}

// Private transactions use local conditions, without shop loyalty or public tax.
export function marketReferencePrice(state: GameState, itemId: ID, nodeId: ID) {
  return preTaxQuote(state, itemId, nodeId).buy
}

function transactionTax(state: GameState, value: number, side: 'buy' | 'sell', nodeId: ID, market?: 'blackmarket') {
  if (market || value <= 0) return 0
  const amount = Math.round(value * tradeTaxAt(state, nodeId))
  return side === 'sell' ? Math.min(value - 1, amount) : amount
}

export function marketTransactionTax(state: GameState, itemId: ID, side: 'buy' | 'sell', nodeId = state.location.nodeId, market?: 'blackmarket', trader: TraitBearer = state.player) {
  return transactionTax(state, preTaxQuote(state, itemId, nodeId, market, trader)[side], side, nodeId, market)
}

export function localQuote(state: GameState, itemId: ID, inTown = state.location.nodeId, market?: 'blackmarket', trader: TraitBearer = state.player) {
  const { buy, sell } = preTaxQuote(state, itemId, inTown, market, trader)
  return { buy: buy + transactionTax(state, buy, 'buy', inTown, market), sell: sell - transactionTax(state, sell, 'sell', inTown, market) }
}

export function itemPrice(state: GameState, itemId: ID, side: 'buy' | 'sell', nodeId = state.location.nodeId, market?: 'blackmarket', trader: TraitBearer = state.player) {
  return localQuote(state, itemId, nodeId, market, trader)[side]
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
