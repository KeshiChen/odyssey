import effects from '../content/warfare-effects.json'
import type { GameState, ID } from '../core/types'
import type { TownState } from '../world/politics-types'
import { countryAt } from './politics'
import { involves, samePair } from './warfare-rules'

const peace = { price: 1, stock: 1, securityLoss: 0, unrest: 0 }

// Called for every item at restock. Read the bounded ledger without allocating
// or storing another modifier that can outlive a siege or ownership change.
export function townWarEffects(state: GameState, nodeId: ID, owner: ID) {
  const wars = state.warfare?.wars
  if (!wars) return peace
  let impact = peace
  for (const war of wars) {
    if (war.phase === 'ended' || !involves(war, owner)) continue
    if (war.siege?.townId === nodeId) return effects.siege
    const local = war.siege?.fromId === nodeId ? effects.staging : effects[war.phase]
    if (local.stock < impact.stock) impact = local
  }
  return impact
}

// Repeated local crises can otherwise push a settlement below the prosperity
// threshold for self-help indefinitely. Recovery pauses during events and fighting.
export function recoverTown(state: GameState, id: ID, town: TownState) {
  if (!state.warfare || town.prosperity >= effects.recoveryTarget) return
  const impact = townWarEffects(state, id, town.ownerCountryId)
  if (impact === peace || impact === effects.negotiating) {
    town.prosperity = Math.min(effects.recoveryTarget, town.prosperity + effects.dailyRecovery)
  }
}

export function warPressure(state: GameState, nodeId: ID, town: TownState) {
  const impact = townWarEffects(state, nodeId, town.ownerCountryId)
  return {
    raid: Math.min(impact.securityLoss, Math.max(0, town.security - effects.securityFloor)),
    war: Math.min(impact.unrest, Math.max(0, effects.unrestCeiling - town.unrest)),
  }
}

export function warRoadRisk(state: GameState, from: ID, to: ID) {
  if (!state.warfare || !state.politics) return 0
  const left = countryAt(state, from)?.id
  const right = countryAt(state, to)?.id
  let risk = 0
  for (const war of state.warfare.wars) {
    if (war.phase === 'ended') continue
    if (war.siege?.townId === from || war.siege?.townId === to) return effects.siegeRisk
    if (left && right && samePair(war.attackerId, war.defenderId, left, right)) risk = effects.borderRisk
  }
  return risk
}
