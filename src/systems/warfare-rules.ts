import { BALANCE } from '../content/catalog'
import type { GameState, ID } from '../core/types'
import { worldEdges } from '../world/access'
import { streamSeed } from '../world/generation-rng'
import type { War } from '../world/warfare-types'

export { default as WARFARE } from '../content/warfare.json'

export const warDay = (state: GameState) => Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
export const warSeed = (state: GameState) => streamSeed(state.world?.worldSeed ?? state.seed, 'warfare')
export const warId = (day: number, left: ID, right: ID) => `war-${day}-${left}-${right}`

export function warFronts(state: GameState) {
  const { towns, countries } = state.politics!
  const fronts = []
  for (const { a, b } of worldEdges(state)) {
    const left = towns[a]?.ownerCountryId
    const right = towns[b]?.ownerCountryId
    if (!left || !right || left === right) continue
    if (countries[right].capitalNodeId !== b) fronts.push({ attackerId: left, defenderId: right, fromId: a, townId: b })
    if (countries[left].capitalNodeId !== a) fronts.push({ attackerId: right, defenderId: left, fromId: b, townId: a })
  }
  return fronts
}

export function samePair(a: ID, b: ID, left: ID, right: ID) {
  return (a === left && b === right) || (a === right && b === left)
}

export function involves(war: War, id: ID) {
  return war.attackerId === id || war.defenderId === id
}

export function currentWar(state: GameState, left: ID, right: ID) {
  return state.warfare?.wars.find(war => war.phase !== 'ended' && samePair(war.attackerId, war.defenderId, left, right))
}
