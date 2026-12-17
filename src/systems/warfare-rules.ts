import { BALANCE } from '../content/catalog'
import type { GameState, ID } from '../core/types'
import { streamSeed } from '../world/generation-rng'
import type { War } from '../world/warfare-types'

export { default as WARFARE } from '../content/warfare.json'

export const warDay = (state: GameState) => Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
export const warSeed = (state: GameState) => streamSeed(state.world?.worldSeed ?? state.seed, 'warfare')
export const warId = (day: number, left: ID, right: ID) => `war-${day}-${left}-${right}`

export function samePair(a: ID, b: ID, left: ID, right: ID) {
  return (a === left && b === right) || (a === right && b === left)
}

export function involves(war: War, id: ID) {
  return war.attackerId === id || war.defenderId === id
}

export function currentWar(state: GameState, left: ID, right: ID) {
  return state.warfare?.wars.find(war => war.phase !== 'ended' && samePair(war.attackerId, war.defenderId, left, right))
}
