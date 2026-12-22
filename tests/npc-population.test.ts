import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, newGame } from '../src/core/game'
import type { GameState } from '../src/core/types'
import { actorIdentity } from '../src/systems/politics'
import { replenishPopulation, replaceVacancies } from '../src/systems/population'
import { offeredQuests } from '../src/systems/quests'

const DAY = BALANCE.time.hoursPerDay
const YEAR = DAY * BALANCE.time.daysPerYear

function start(worldMode: 'classic' | 'random' = 'classic', dynamicWorld = true) {
  return newGame({ name: '南舟', origin: 'ranger', seed: 9, worldMode, worldSize: 'small', dynamicWorld })
}

function settlers(state: GameState) {
  return Object.values(state.npcs).filter(npc => npc.id.startsWith('settler/'))
}

describe('动态城镇的临时补员', () => {
  it.each(['classic', 'random'] as const)('%s 唯一发布人离世后，当日补员具备身份并可发布委托，新年不再重复补员', mode => {
    const state = start(mode)
    if (mode === 'random') expect(state.world).toBeDefined()
    const town = state.world?.startNodeId ?? 'reed'
    const issuers = Object.values(state.npcs).filter(npc => !npc.recruitable && npc.nodeId === town)
    expect(issuers).toHaveLength(1)
    const original = issuers[0]
    original.lifespanHour = DAY
    advanceTime(state, DAY)
    expect(original.status).toBe('dead')
    const id = `settler/1/${original.id}`
    expect(state.npcs[id]).toMatchObject({
      role: original.role, status: 'alive', recruitable: false, nodeId: town, homeNodeId: town,
    })
    expect(actorIdentity(state, id)?.citizenshipId).toBeTruthy()
    const offers = offeredQuests(state, town)
    expect(offers.length).toBeGreaterThan(0)
    expect(offers.every(quest => quest.issuerId === id)).toBe(true)
    expect(replaceVacancies(state, [original.id])).toBe(0)
    advanceTime(state, YEAR - DAY)
    expect(state.eventFlags['populationYear/2']).toBe(true)
    expect(replenishPopulation(state)).toBe(0)
    const arrivals = settlers(state)
    const announcements = state.history.filter(event => event.type === 'PopulationSettled')
    // An unrelated traveller can die before New Year's Day. Each vacancy
    // still gets exactly one replacement and each arrival is announced once.
    const slots = arrivals.map(npc => npc.id.split('/')[2])
    expect(slots.filter(slot => slot === original.id)).toEqual([original.id])
    expect(slots.sort()).toEqual(Object.values(state.npcs).filter(npc => !npc.alive).map(npc => npc.id).sort())
    expect(announcements.flatMap(event => event.subjectIds).sort()).toEqual(arrivals.map(npc => npc.id).sort())
    for (const slot of slots) {
      if (slot !== original.id) expect(state.npcs[slot].travelHistory).toContainEqual(
        expect.objectContaining({ kind: 'incident', outcome: 'killed' }))
    }
  })

  it('随机世界的必要文书留在当地，其他不可招募的居民仍可出行', () => {
    const state = start('random')
    const residents = Object.values(state.npcs).filter(npc => !npc.recruitable)
    const clerks = residents.filter(npc => npc.role === '镇务文书')
    expect(clerks.length).toBeGreaterThan(0)
    advanceTime(state, 56 * DAY, true)
    expect(clerks.every(npc => !npc.travelHistory && npc.nodeId === npc.homeNodeId)).toBe(true)
    expect(residents.some(npc => npc.travelHistory?.some(event => event.kind === 'departure'))).toBe(true)
  })

  it('同一城镇多名招募对象离世时先补一人，其余名额在新年补齐', () => {
    const state = start()
    state.npcs.reed_makor.lifespanHour = DAY
    state.npcs.reed_nurie.lifespanHour = DAY
    advanceTime(state, DAY)
    expect(settlers(state)).toHaveLength(1)
    const first = settlers(state)[0]
    expect(first).toMatchObject({ nodeId: 'reed', recruitable: true, status: 'alive' })
    state.worldHour = YEAR
    expect(replenishPopulation(state)).toBe(1)
    const slots = settlers(state).map(npc => npc.id.split('/')[2])
    expect(slots.sort()).toEqual(['reed_makor', 'reed_nurie'])
    expect(state.npcs[first.id]).toBe(first)
  })

  it.each([14, 19])('旅客短暂到访时，仍保留本地最后一名发布人与招募对象（种子 %i）', seed => {
    const state = newGame({ name: '南舟', origin: 'ranger', worldMode: 'classic', seed })
    state.npcs.reed_nurie.nodeId = 'home'
    for (const visitor of [state.npcs.home_olia, state.npcs.home_aran]) {
      visitor.nodeId = 'reed'
      visitor.travelCooldownUntil = 3 * DAY
    }
    advanceTime(state, 2 * DAY, true)
    for (const local of [state.npcs.reed_semos, state.npcs.reed_makor]) {
      expect(local).toMatchObject({ status: 'alive', nodeId: 'reed' })
      expect(local.travelHistory).toBeUndefined()
    }
  })

  it('即使有外地人暂住，最后一名本地发布人离世仍会补员', () => {
    const state = start()
    const visitor = state.npcs.home_olia
    visitor.nodeId = 'reed'
    visitor.travelCooldownUntil = 3 * DAY
    state.npcs.reed_semos.lifespanHour = DAY
    advanceTime(state, DAY)
    expect(visitor).toMatchObject({ homeNodeId: 'home', nodeId: 'reed', status: 'alive' })
    expect(state.npcs['settler/1/reed_semos']).toMatchObject({
      homeNodeId: 'reed', nodeId: 'reed', status: 'alive', recruitable: false,
    })
  })

  it('旅人在异乡离世时不会复制正在外出的本地居民，也不填补其他城镇的无关名额', () => {
    const state = start()
    const visitor = state.npcs.home_olia
    visitor.nodeId = 'reed'
    const local = state.npcs.reed_semos
    local.nodeId = 'home'
    const unrelated = state.npcs.home_aran
    state.worldHour = DAY
    for (const npc of [visitor, unrelated]) {
      npc.status = 'dead'
      npc.alive = false
      npc.hp = 0
    }
    expect(replaceVacancies(state, [visitor.id])).toBe(0)
    expect(local).toMatchObject({ nodeId: 'home', alive: true })
    expect(settlers(state)).toHaveLength(0)
  })

  it('关闭动态世界时沿用新年补员，不会在年中提前替换居民', () => {
    const state = start('classic', false)
    state.npcs.reed_semos.lifespanHour = DAY
    advanceTime(state, DAY)
    expect(settlers(state)).toHaveLength(0)
    state.worldHour = YEAR
    expect(replenishPopulation(state)).toBe(1)
    expect(state.npcs['settler/2/reed_semos']).toBeDefined()
  })
})
