import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import effects from '../src/content/warfare-effects.json'
import worldEvents from '../src/content/world-events.json'
import { itemPrice } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { advanceTime, refillMarkets } from '../src/core/time'
import { borderQuote, borderRestriction, settleBorder } from '../src/systems/law'
import { actorIdentity, countryAt, tradeTaxAt } from '../src/systems/politics'
import { travelQuote } from '../src/systems/travel'
import { declareWar } from '../src/systems/warfare'
import { warPressure } from '../src/systems/warfare-effects'
import { currentWar, WARFARE } from '../src/systems/warfare-rules'
import { townMarketFactors, worldRoadRisk } from '../src/systems/world-events'
import { worldEdge } from '../src/world/access'

const river = 'oak_charter'
const coast = 'tidal_league'
const day = BALANCE.time.hoursPerDay
const classic = () => newGame({ name: '渡口商旅', origin: 'warrior', worldMode: 'classic', seed: 62 })

function besieged() {
  const state = classic()
  // Isolate the war from unrelated harvests, outbreaks and border events.
  for (const id of Object.keys(state.politics!.towns)) {
    state.worldSimulation!.cooldowns[id] = Object.fromEntries(worldEvents.map(event => [event.id, 100]))
  }
  expect(declareWar(state, coast, river)).toBe(true)
  const war = currentWar(state, river, coast)!
  for (let i = 0; i < WARFARE.maxWarDays && !war.siege; i++) advanceTime(state, day)
  if (!war.siege) throw new Error('两国接壤但未出现围城')
  return { state, war, ...war.siege }
}

describe('战争对城镇、商路和入境的影响', () => {
  it('低繁荣城镇在没有冲突和事件时缓慢恢复，达到目标即停止', () => {
    const state = classic()
    const towns = state.politics!.towns
    const target = effects.recoveryTarget
    const initial = target - effects.dailyRecovery / 2
    towns.home.prosperity = towns.iron.prosperity = initial
    state.worldSimulation!.rngState = 10000
    advanceTime(state, day)
    expect(towns.home.prosperity).toBe(target)
    expect(towns.iron.prosperity).toBe(initial)
    const nextDay = structuredClone(state)
    nextDay.worldSimulation!.rngState = 10000
    advanceTime(nextDay, day)
    expect(nextDay.politics!.towns.home.prosperity).toBe(target)
  })

  it.each(['classic', 'random'] as const)('%s 初始战争仅影响参战国的价格和库存', worldMode => {
    const state = newGame({ name: '渡口商旅', origin: 'warrior', worldMode, seed: 62, worldSize: 'small', worldSeed: 72 })
    const participants = new Set(state.warfare!.wars.flatMap(war => [war.attackerId, war.defenderId]))
    expect(participants.size).toBe(2)
    const control = structuredClone(state)
    delete control.warfare
    refillMarkets(control)
    for (const [id, town] of Object.entries(state.politics!.towns)) {
      if (!state.marketState[id]) continue
      if (participants.has(town.ownerCountryId)) {
        expect(state.marketState[id]).not.toEqual(control.marketState[id])
        continue
      }
      expect(state.marketState[id]).toEqual(control.marketState[id])
      for (const item of Object.keys(state.marketState[id])) {
        expect(itemPrice(state, item, 'buy', id)).toBe(itemPrice(control, item, 'buy', id))
        expect(itemPrice(state, item, 'sell', id)).toBe(itemPrice(control, item, 'sell', id))
      }
    }
  })

  it('动员挤占交战双方的补给，商铺按战时价格收款，不影响中立城镇或黑市', () => {
    const state = classic()
    const ordinary = itemPrice(state, 'sword', 'buy', 'port')
    const illicit = itemPrice(state, 'potion', 'buy', 'port', 'blackmarket')
    const normalStock = structuredClone(state.marketState)
    const safe = worldRoadRisk(state, 'home', 'oak')
    const crossing = worldRoadRisk(state, 'oak', 'port')
    expect(declareWar(state, river, coast)).toBe(true)
    refillMarkets(state)
    expect(worldRoadRisk(state, 'oak', 'port')).toBeGreaterThan(crossing)
    expect(worldRoadRisk(state, 'home', 'oak')).toBe(safe)
    expect(state.marketState.port.potion).toBeLessThan(normalStock.port.potion)
    expect(state.marketState.oak.potion).toBeLessThan(normalStock.oak.potion)
    expect(state.marketState.willow).toEqual(normalStock.willow)
    expect(itemPrice(state, 'potion', 'buy', 'port', 'blackmarket')).toBe(illicit)

    state.location = { kind: 'town', nodeId: 'port' }
    const price = itemPrice(state, 'sword', 'buy')
    expect(price).toBeGreaterThan(ordinary)
    const purchase = dispatch(state, { type: 'BUY_ITEM', itemId: 'sword' })
    if (!purchase.ok) throw new Error(purchase.error)
    expect(purchase.state.gold).toBe(state.gold - price)
    expect(purchase.state.marketState.port.sword).toBe(state.marketState.port.sword - 1)
  })

  it('围城封锁开放国境的敌方入口，规划和实付一致，返籍仍可通行', () => {
    const { state, fromId, townId } = besieged()
    const defender = countryAt(state, townId)!
    defender.lawProfile.entryPolicy = 'open'
    actorIdentity(state)!.citizenshipId = 'cedar_concord'
    state.location = { kind: 'town', nodeId: fromId }
    const blocked = borderRestriction(state, fromId, townId)
    expect(blocked).toContain('被围')
    expect(borderQuote(state, fromId, townId).blocked).toBe(blocked)
    const funds = state.gold
    expect(settleBorder(state, fromId, townId)).toBe(blocked)
    expect(state.gold).toBe(funds)
    const route = travelQuote(state, townId)!
    if (route.blocked) expect(route.blocked).toBe(blocked)
    else expect(route.path).not.toEqual([fromId, townId])

    actorIdentity(state)!.citizenshipId = defender.id
    expect(borderQuote(state, fromId, townId)).toMatchObject({ blocked: undefined, duty: 0 })
    expect(settleBorder(state, fromId, townId)).toBeUndefined()
    expect(worldRoadRisk(state, fromId, townId)).toBeGreaterThan(worldEdge(state, fromId, townId)!.risk)
  })

  it('城镇易主后原先封锁的国境成为内陆道路，税率随归属变更', () => {
    const { state, war, fromId, townId, attackerId } = besieged()
    actorIdentity(state)!.citizenshipId = 'cedar_concord'
    const previous = countryAt(state, townId)!
    expect(borderRestriction(state, fromId, townId)).toContain('被围')
    Object.assign(state.warfare!.forces[attackerId], { strength: 100, supplies: 100, manpower: 100 })
    Object.assign(state.warfare!.forces[previous.id], { strength: 15, manpower: 15 })
    for (let i = 0; i < WARFARE.siegeDays && !war.captures.length; i++) advanceTime(state, day)
    expect(war.captures[0]).toMatchObject({ attackerId, fromId, townId })
    expect(borderRestriction(state, fromId, townId)).toBeUndefined()
    expect(borderQuote(state, fromId, townId).country).toBeUndefined()
    expect(tradeTaxAt(state, townId)).not.toBe(previous.lawProfile.tradeTax)
    expect(tradeTaxAt(state, townId)).toBe(tradeTaxAt(state, fromId))
  })

  it('围城压力在高危城镇封顶，和谈后解除物资管制', () => {
    const { state, war, fromId, townId } = besieged()
    const town = state.politics!.towns[townId]
    expect(warPressure(state, townId, { ...town, security: 5, unrest: 95 })).toEqual({ raid: 0, war: 0 })
    Object.assign(town, { security: 60, garrisonStrength: 60, unrest: 25, prosperity: 50 })
    advanceTime(state, day)
    expect(town.security).toBeLessThan(60)
    expect(town.unrest).toBeGreaterThan(25)
    const siegeStock = state.marketState[townId].potion
    const siegePrice = townMarketFactors(state, townId, 'potion').price
    expect(siegeStock).toBeGreaterThan(0)
    expect(siegeStock).toBeLessThan(state.marketState[fromId].potion)
    refillMarkets(state)
    expect(state.marketState[townId].potion).toBe(siegeStock)
    for (let i = 0; i <= WARFARE.maxWarDays + WARFARE.talksDays && war.phase !== 'ended'; i++) advanceTime(state, day)
    expect(war.phase).toBe('ended')
    expect(borderRestriction(state, fromId, townId)).toBeUndefined()
    expect(townMarketFactors(state, townId, 'potion').price).toBeLessThan(siegePrice)
    expect(state.marketState[townId].potion).toBeGreaterThan(siegeStock)
  })
})
