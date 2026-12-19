import { describe, expect, it, vi } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { newGame } from '../src/core/game'
import type { GameState, ID, NPC, TravelPurpose } from '../src/core/types'
import { decideNpcAction } from '../src/systems/npc-decisions'
import { setDiplomacy } from '../src/systems/politics'
import { declareWar } from '../src/systems/warfare'
import { worldRoutesFrom } from '../src/world/access'

const classic = () => newGame({ name: '望溪', origin: 'ranger', seed: 1284, worldMode: 'classic' })
const DAY = BALANCE.time.hoursPerDay

// Compare choices across the same deterministic set of days, keeping all
// non-tested conditions fixed. Execution and daily simulation are tested separately.
function sample(state: GameState, changes: Partial<NPC> = {}, candidates?: ID[]) {
  const npc = { ...state.npcs.home_yin, personality: [], ...changes }
  const available = worldRoutesFrom(state, npc.nodeId)
  const routes = candidates ? new Map(candidates.map(id => [id, available.get(id)!])) : available
  const decisions = Array.from({ length: 400 }, (_, day) =>
    decideNpcAction({ ...state, worldHour: (day + 1) * DAY }, npc, () => routes))
  const journeys = decisions.filter(choice => choice.kind === 'travel')
  const count = (purpose?: TravelPurpose, destination?: ID) =>
    journeys.filter(choice => (!purpose || choice.purpose === purpose) && (!destination || choice.destinationId === destination)).length
  return { decisions, journeys, count }
}

describe('居民动机与目的地权重', () => {
  it('独立日程随机流不改变世界，条目顺序、主角身份和钱袋不会左右他人决定', () => {
    const state = classic()
    const before = structuredClone(state)
    const original = sample(state)
    expect(state).toEqual(before)
    expect(original.journeys.length).toBeGreaterThan(0)
    state.npcs = Object.fromEntries(Object.entries(state.npcs).reverse())
    state.rngState = 1
    state.gold = 0
    state.politics!.identities.player.citizenshipId = 'tidal_league'
    state.politics!.wanted.tidal_league = 100
    expect(sample(state, {}, [...worldRoutesFrom(state, 'home').keys()].reverse()).decisions).toEqual(original.decisions)
    expect(sample(state, { id: 'home_tovin' }).decisions).not.toEqual(original.decisions)
  })

  it('重伤、疲惫或留守家中时无需寻路，伴侣优先回共同住宅并尊重路线限制', () => {
    const state = classic()
    const npc = state.npcs.home_yin
    const routes = vi.fn(() => worldRoutesFrom(state, npc.nodeId))
    expect(decideNpcAction(state, { ...npc, hp: 1 }, routes)).toEqual({ kind: 'rest' })
    expect(decideNpcAction(state, { ...npc, fatigue: 90 }, routes)).toEqual({ kind: 'rest' })
    state.partner = { npcId: npc.id, nodeId: npc.nodeId, lastContactDay: 0, sinceHour: 0 }
    expect(decideNpcAction(state, npc, routes).kind).not.toBe('travel')
    expect(routes).not.toHaveBeenCalled()
    state.partner.nodeId = 'oak'
    expect(decideNpcAction(state, npc, routes)).toEqual({ kind: 'travel', purpose: 'return_home', destinationId: 'oak' })
    expect(decideNpcAction(state, npc, () => new Map()).kind).not.toBe('travel')
  })

  it('职业决定远近偏好，普通居民倾向留在本地，旅人愿意远行，冒险者偏好游历', () => {
    const state = classic()
    const local = sample(state, { role: '织工' }, ['oak', 'thorn'])
    const traveller = sample(state, { role: '寻路旅人' }, ['oak', 'thorn'])
    const adventurer = sample(state, { role: '冒险者' })
    expect(local.count()).toBeLessThan(traveller.count() / 2)
    expect(local.count(undefined, 'oak')).toBeGreaterThan(local.count(undefined, 'thorn') * 2)
    expect(traveller.count(undefined, 'thorn') / traveller.count()).toBeGreaterThan(local.count(undefined, 'thorn') / local.count() * 2)
    expect(adventurer.count('explore')).toBeGreaterThan(local.count('explore') * 2)
    expect(adventurer.count('quest')).toBeGreaterThan(0)
  })

  it('学者看重设施，军人偏向本国，商人偏向供应充足的繁华集市', () => {
    const state = classic()
    const towns = state.politics!.towns
    state.politics!.identities.home_yin.citizenshipId = towns.oak.ownerCountryId
    const scholar = sample(state, { role: '学者' }, ['reed', 'oak'])
    expect(scholar.count(undefined, 'oak')).toBeGreaterThan(scholar.count(undefined, 'reed') * 2)
    const soldier = sample(state, { role: '士兵' }, ['oak', 'willow'])
    expect(soldier.count(undefined, 'oak')).toBeGreaterThan(soldier.count(undefined, 'willow') * 2)
    towns.reed.prosperity = 100
    towns.oak.prosperity = 10
    towns.oak.marketModifiers.worldStock = .4
    const merchant = sample(state, { role: '行商' }, ['reed', 'oak'])
    expect(merchant.count('trade', 'reed')).toBeGreaterThan(merchant.count('trade', 'oak') * 4)
  })

  it('性格、家人、关系、财富和旅历分别影响决策', () => {
    const state = classic()
    const role = '巡林人'
    const brave = sample(state, { role, personality: ['勇敢'] })
    const cautious = sample(state, { role, personality: ['谨慎'] })
    expect(brave.count('explore')).toBeGreaterThan(cautious.count('explore') * 1.5)
    const poor = sample(state, { gold: 1 })
    expect(poor.count('seek_work')).toBeGreaterThan(sample(state, { gold: 80 }).count('seek_work') * 2)
    const away = { homeNodeId: 'reed', role }
    expect(sample(state, { ...away, personality: ['重情'] }).count('return_home')).toBeGreaterThan(sample(state, away).count('return_home'))
    const history = sample(state, { role, travelHistory: [
      { kind: 'departure', hour: 0, departureHour: 0, nodeId: 'oak', destinationId: 'home', purpose: 'visit' },
    ] }, ['oak', 'reed'])
    expect(history.count('explore', 'reed')).toBeGreaterThan(history.count('explore', 'oak') * 4)
    const friend = sample(state, { relationships: { oak_loran: 30 }, personality: ['重情'] }, ['oak', 'reed'])
    expect(friend.count('visit', 'oak')).toBeGreaterThan(friend.count('visit', 'reed') * 3)
    state.dynasty.children.push({ id: 'child', birthHour: 0, coParentId: 'home_yin', parentId: 'player',
      homeNodeId: 'reed', origin: 'warrior', name: '初雪' })
    const family = sample(state, { role: '旅人', personality: ['重情'] }, ['oak', 'reed'])
    expect(family.count('visit', 'reed')).toBeGreaterThan(family.count('visit', 'oak') * 3)
  })

  it('外交恶化降低赴外意愿，故乡被围后暂停返乡，解围后恢复', () => {
    const state = classic()
    const river = 'oak_charter'
    const coast = 'tidal_league'
    state.politics!.identities.home_yin.citizenshipId = river
    const options = ['willow', 'port']
    const trader = { role: '行商' }
    expect(setDiplomacy(state, river, coast, 'friendly')).toBe(true)
    const friendly = sample(state, trader, options).count(undefined, 'port')
    expect(setDiplomacy(state, river, coast, 'hostile')).toBe(true)
    expect(sample(state, trader, options).count(undefined, 'port')).toBeLessThan(friendly)
    expect(declareWar(state, river, coast)).toBe(true)
    const war = state.warfare!.wars.find(w => w.attackerId === river)!
    war.siege = { attackerId: river, townId: 'port', fromId: 'oak', startedDay: 1, progress: 25 }
    const abroad = { homeNodeId: 'port' }
    expect(sample(state, abroad).count('return_home')).toBe(0)
    delete war.siege
    expect(sample(state, abroad).count('return_home')).toBeGreaterThan(0)
  })

  it('道路事件改变目的地，危险城镇的居民只向更安全的地方避难', () => {
    const state = classic()
    const npc: Partial<NPC> = { role: '冒险者', personality: ['谨慎'] }
    const nearby = ['oak', 'reed']
    const calm = sample(state, npc, nearby)
    expect(calm.count('avoid_danger')).toBe(0)
    state.worldSimulation!.events.push({
      id: 'ambush', templateId: 'bandit_rise', nodeId: 'oak', status: 'active',
      startedHour: 0, expiresHour: 500 * DAY, progress: 0,
    })
    expect(sample(state, npc, nearby).count(undefined, 'oak')).toBeLessThan(calm.count(undefined, 'oak'))
    const towns = state.politics!.towns
    Object.assign(towns.home, { security: 5, unrest: 95 })
    Object.assign(towns.oak, { security: 0, unrest: 100 })
    const danger = sample(state, npc, nearby)
    expect(danger.count('avoid_danger', 'reed')).toBeGreaterThan(50)
    expect(danger.count('avoid_danger', 'oak')).toBe(0)
    expect(sample(state, npc, ['home', 'cave']).journeys).toEqual([])
  })
})
