import { BALANCE, ITEMS } from '../content/catalog'
import rules from '../content/commodity-market.json'
import {
  commodityIds, demandIndex, dynamicMarkets, equilibriumStock, isCommodity, regionalPriceIndex,
} from '../core/economy'
import { clamp } from '../core/shared'
import type { GameState, ID } from '../core/types'
import { worldEdges, worldNodes } from '../world/access'
import { countryAt, diplomacyBetween } from './politics'
import { involves } from './warfare-rules'
import { townMarketFactors, worldRoadRisk } from './world-events'

// Only the fractional remainder needs separate storage. Whole units always live
// in marketState so public sales, purchases and the daily update agree.
export const MARKET_SCALE = 1000

function tradeAccess(state: GameState) {
  const { towns, countries } = state.politics!
  const access: Record<ID, number> = {}
  for (const { a, b, risk } of worldEdges(state)) {
    // Some generated towns connect only through wilderness junctions.
    if (!towns[a] && !towns[b]) continue
    const left = countryAt(state, a)?.id
    const right = countryAt(state, b)?.id
    if (!left || !right) continue
    let openness = 1
    if (left !== right) {
      const relation = diplomacyBetween(state, left, right)?.status
      if (relation === 'war') continue
      openness = relation === 'hostile' ? .25 : relation === 'friendly' ? 1 : .8
      for (const owner of [left, right]) {
        const policy = countries[owner].lawProfile.entryPolicy
        if (policy === 'closed') openness = 0
        if (policy === 'screened') openness *= .8
      }
    }
    const link = towns[a] && towns[b] ? 1 : rules.junctionAccess
    const capacity = link * openness * (1 - clamp(worldRoadRisk(state, a, b, risk), 0, 1))
    access[a] = (access[a] ?? 0) + capacity
    access[b] = (access[b] ?? 0) + capacity
  }
  return access
}

export function advanceCommodityMarkets(state: GameState) {
  if (!dynamicMarkets(state)) return
  const day = Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
  if (day <= (state.commodityMarket?.lastDay ?? 0)) return
  const access = tradeAccess(state)
  const fractions = state.commodityMarket?.fractions ?? {}
  const wars = state.warfare?.wars ?? []
  const goods = commodityIds.filter(id => isCommodity(state, id))
  const markets = Object.values(worldNodes(state)).filter(node => node.facilities.includes('shop'))
  // Snapshot regional supply before changing anything. Imports/exports are
  // aggregate sources and sinks, never transfers between individual actors.
  const regionSupply = new Map<string, { units: number; baseline: number }>()
  for (const node of markets) {
    const stock = state.marketState[node.id]
    for (const item of goods) {
      if (stock[item] === undefined && !rules.staples.includes(item)) continue
      const key = node.region + '/' + item
      const group = regionSupply.get(key) ?? { units: 0, baseline: 0 }
      group.units += Math.min(rules.maxStock, stock[item] ?? 0)
      group.baseline += equilibriumStock(state, node, item)
      regionSupply.set(key, group)
    }
  }
  for (const node of markets) {
    const id = node.id
    const town = state.politics!.towns[id]
    if (!town) continue
    const stock = state.marketState[id]
    const carry = fractions[id] ??= {}
    const conflict = wars.some(w => w.phase !== 'ended' && involves(w, town.ownerCountryId))
    const recovering = !conflict && wars.some(w => w.endedDay !== undefined &&
      day - w.endedDay < rules.postwarDays && involves(w, town.ownerCountryId))
    const connectivity = Math.min(1.35, Math.sqrt(access[id] ?? 0)) * (recovering ? rules.postwarTrade : 1)
    const output = .66 + town.prosperity * .004 + town.security * .0025
    const demand = demandIndex(state, node)
    for (const item of goods) {
      if (stock[item] === undefined && !rules.staples.includes(item)) continue
      const units = stock[item] ?? 0
      const baseline = equilibriumStock(state, node, item)
      const group = regionSupply.get(node.region + '/' + item)!
      const regional = clamp(group.units / group.baseline, 0, 2)
      const price = regionalPriceIndex(state, node, ITEMS[item])
      const food = item === 'grain' || rules.foods.includes(item)
      const military = conflict && (food || item === 'salt' || rules.minerals.includes(item))
      const rate = price < 1 ? rules.specialistOutput : price > 1 ? rules.importOutput : rules.ordinaryOutput
      const production = rate * output
      const consumption = (food ? rules.foodDemand : rules.demand) * demand * (military ? rules.warDemand : 1)
      const gap = 1 - units / baseline
      const imports = Math.max(0, gap) * rules.importRate * connectivity * (.55 + .45 * regional) * price
      const exports = Math.max(0, -gap) * rules.exportRate * connectivity / price
      // Apply the existing event/war factor once to incoming supply. A small
      // local correction keeps even isolated low-volume markets recoverable.
      const supply = townMarketFactors(state, id, item).stock
      const reserves = Math.max(0, rules.reserveThreshold - units / baseline) * rules.reserveRate
      const net = (production + imports + reserves) * supply - consumption - exports + gap * rules.localRecovery
      const scaled = Math.round(baseline * MARKET_SCALE * net) + (carry[item] ?? 0)
      const change = Math.trunc(scaled / MARKET_SCALE)
      // Never truncate a valid, unusually large legacy surplus on import.
      const next = clamp(units + change, 0, Math.max(units, rules.maxStock))
      stock[item] = next
      const remainder = scaled - change * MARKET_SCALE
      if (remainder && !(next === 0 && remainder < 0) && !(next >= rules.maxStock && remainder > 0)) carry[item] = remainder
      else delete carry[item]
    }
  }
  state.commodityMarket = { lastDay: day, fractions }
}
