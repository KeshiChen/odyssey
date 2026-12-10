import { BALANCE, BLACK_MARKET, ITEMS, NODES } from '../content/catalog'
import { expireQuests, nextQuestBoundary, onNpcDeath, refreshOffers } from '../systems/quests'
import { nextLawBoundary, updateLaw } from '../systems/law'
import { advanceDescendants } from '../systems/dynasty'
import { advanceAging, advanceNpcSchedules, nextNpcBoundary } from '../systems/life'
import { replenishPopulation } from '../systems/population'
import { endLife } from './ending'
import { log } from './shared'
import type { GameState } from './types'

const marketProfiles = Object.fromEntries(Object.values(NODES).filter(node => node.facilities.includes('shop')).map(node =>
  [node.id, Object.values(ITEMS).filter(item => item.stock && (!item.towns || item.towns.includes(node.id)))],
))

export function refillMarkets(state: GameState, replenish = true) {
  for (const [id, items] of Object.entries(marketProfiles)) {
    const shop = state.marketState[id] ??= {}
    for (const item of items) {
      if (state.settings.expandedArsenal === false && item.rarity) continue
      if (replenish || shop[item.id] === undefined) shop[item.id] = Math.max(shop[item.id] ?? 0, item.stock!)
    }
  }
  const blackMarket = state.marketState.blackmarket ??= {}
  for (const [id, quantity] of Object.entries(BLACK_MARKET)) {
    if (replenish || blackMarket[id] === undefined) blackMarket[id] = Math.max(blackMarket[id] ?? 0, quantity)
  }
}

export function advanceTime(state: GameState, hours: number, skipOfferRefresh = false) {
  if (!Number.isSafeInteger(hours) || hours <= 0 || state.ending) return
  const target = state.worldHour + hours
  const { hoursPerDay, daysPerYear } = BALANCE.time
  while (state.worldHour < target && !state.ending) {
    const midnight = (Math.floor(state.worldHour / hoursPerDay) + 1) * hoursPerDay
    const boundaries = [nextQuestBoundary(state), nextLawBoundary(state), nextNpcBoundary(state)].filter(
      (hour): hour is number => hour !== undefined && hour > state.worldHour,
    )
    state.worldHour = Math.min(target, midnight, ...boundaries)
    expireQuests(state)
    advanceNpcSchedules(state)
    if (state.worldHour === midnight) {
      refillMarkets(state)
      if (!skipOfferRefresh) refreshOffers(state)
      if (midnight % (hoursPerDay * daysPerYear) === 0) {
        log(state, 'YearPassed', '新的一年开始了。')
      }
    }
    updateLaw(state)
    if (state.worldHour === midnight) {
      advanceAging(state, id => onNpcDeath(state, id), () => endLife(state, 'old_age'))
      if (!state.ending) {
        if (replenishPopulation(state) && !skipOfferRefresh) refreshOffers(state)
        advanceDescendants(state)
      }
    }
  }
}
