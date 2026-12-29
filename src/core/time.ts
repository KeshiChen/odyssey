import { BALANCE, BLACK_MARKET, ITEMS } from '../content/catalog'
import { expireQuests, nextQuestBoundary, onNpcDeath, refreshOffers } from '../systems/quests'
import { nextLawBoundary, updateLaw } from '../systems/law'
import { holdCrossing } from '../systems/road-encounters'
import { nextFamilyBoundary } from '../systems/childhood'
import { advanceDescendants } from '../systems/dynasty'
import { advanceAging, advanceNpcSchedules, nextDeclineHour, nextNpcBoundary } from '../systems/life'
import { ensurePoliticalIdentities, updatePoliticalResidence } from '../systems/politics'
import { replenishPopulation, replaceVacancies } from '../systems/population'
import { advanceWorldSimulation, townMarketFactors } from '../systems/world-events'
import { worldNodes } from '../world/access'
import { advanceCommodityMarkets } from '../systems/commodity-market'
import { dynamicMarkets, isCommodity, marketAssortment } from './economy'
import { endLife } from './ending'
import { log } from './shared'
import type { GameState } from './types'

export function refillMarkets(state: GameState, replenish = true) {
  const dynamic = dynamicMarkets(state)
  for (const node of Object.values(worldNodes(state))) {
    if (!node.facilities.includes('shop')) continue
    const shop = state.marketState[node.id] ??= {}
    for (const [itemId, stock] of Object.entries(marketAssortment(state, node))) {
      const item = ITEMS[itemId]
      if (state.settings.expandedArsenal === false && item.rarity) continue
      if (shop[item.id] !== undefined && (!replenish || (dynamic && isCommodity(state, item.id)))) continue
      const multiplier = townMarketFactors(state, node.id, item.id).stock
      const target = Math.max(1, Math.floor(stock * multiplier))
      shop[item.id] = multiplier < 1 ? target : Math.max(shop[item.id] ?? 0, target)
    }
  }
  const blackMarket = state.marketState.blackmarket ??= {}
  for (const [id, quantity] of Object.entries(BLACK_MARKET)) {
    if (replenish || blackMarket[id] === undefined) blackMarket[id] = Math.max(blackMarket[id] ?? 0, quantity)
  }
}

// Travel must predict a crossing again after any scheduled event, including
// a quest deadline that releases a resident to start the journey home.
export function nextTimeBoundary(state: GameState) {
  const day = BALANCE.time.hoursPerDay
  let next = Math.min((Math.floor(state.worldHour / day) + 1) * day, nextDeclineHour(state, state.player))
  for (const hour of [nextQuestBoundary(state), nextLawBoundary(state), nextNpcBoundary(state), nextFamilyBoundary(state)]) {
    if (hour !== undefined && hour > state.worldHour) next = Math.min(next, hour)
  }
  return next
}

export function advanceTime(state: GameState, hours: number, skipOfferRefresh = false) {
  if (!Number.isSafeInteger(hours) || hours <= 0 || state.ending) return
  const target = state.worldHour + hours
  const { hoursPerDay, daysPerYear } = BALANCE.time
  while (state.worldHour < target && !state.ending) {
    const midnight = (Math.floor(state.worldHour / hoursPerDay) + 1) * hoursPerDay
    const next = Math.min(target, nextTimeBoundary(state))
    holdCrossing(state, next - state.worldHour)
    state.worldHour = next
    expireQuests(state)
    if (state.worldHour === midnight) advanceWorldSimulation(state)
    advanceNpcSchedules(state)
    if (state.worldHour === midnight) {
      refillMarkets(state)
      advanceCommodityMarkets(state)
      if (!skipOfferRefresh) refreshOffers(state)
      if (midnight % (hoursPerDay * daysPerYear) === 0) {
        log(state, 'YearPassed', '新的一年开始了。')
      }
    }
    updateLaw(state)
    if (state.dynasty.pregnancy || state.dynasty.children.length) advanceDescendants(state)
    const deaths: string[] = []
    advanceAging(state, id => {
      deaths.push(id)
      onNpcDeath(state, id)
    }, () => endLife(state, 'old_age'))
    if (state.worldHour === midnight && !state.ending) {
      if (replenishPopulation(state) || (deaths.length && replaceVacancies(state, deaths))) {
        ensurePoliticalIdentities(state)
        if (!skipOfferRefresh) refreshOffers(state)
      }
      updatePoliticalResidence(state)
    }
  }
}
