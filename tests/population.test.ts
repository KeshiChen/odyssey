import { describe, expect, it } from 'vitest'
import { BALANCE, NPC_TEMPLATES } from '../src/content/catalog'
import { advanceTime, newGame } from '../src/core/game'
import { derived, maxStamina } from '../src/core/shared'
import type { GameState, ID } from '../src/core/types'
import { CONTENT_VERSION, SCHEMA_VERSION, decodeSave } from '../src/persistence/save'
import { actorAge } from '../src/systems/life'
import { replenishPopulation } from '../src/systems/population'
import { offeredQuests } from '../src/systems/quests'

const year = BALANCE.time.hoursPerDay * BALANCE.time.daysPerYear

function start() {
  return newGame({ name: '川荷', origin: 'ranger', seed: 384 })
}

function vacate(state: GameState, id: ID) {
  const npc = state.npcs[id]
  npc.alive = false
  npc.status = 'dead'
  npc.hp = 0
  return npc
}

describe('经典世界跨世代居民', () => {
  it('新年补齐空缺的住民名额，不消耗游戏随机数或覆盖逝者', () => {
    const state = start()
    state.worldHour = year
    const original = vacate(state, 'iron_soren')
    original.memory.push('event-1')
    const archive = structuredClone(original)
    const rerun = structuredClone(state)
    rerun.rngState = 112
    const rulesRng = state.rngState

    expect(replenishPopulation(state)).toBe(1)
    expect(replenishPopulation(rerun)).toBe(1)
    expect(state.rngState).toBe(rulesRng)
    expect(rerun.rngState).toBe(112)
    const resident = state.npcs['settler/2/iron_soren']
    expect(resident).toEqual(rerun.npcs[resident.id])
    expect(state.npcs.iron_soren).toEqual(archive)
    expect(resident.name).not.toBe(archive.name)
    expect(resident.role).toBe(NPC_TEMPLATES.iron_soren.role)
    expect(resident.nodeId).toBe('iron')
    expect(resident.recruitable).toBe(false)
    expect(actorAge(state, resident)).toBeGreaterThanOrEqual(18)
    expect(resident.lifespanHour).toBeGreaterThan(year)
    expect(resident.hp).toBe(derived(resident).maxHP)
    expect(resident.mp).toBe(derived(resident).maxMP)
    expect(resident.sp).toBe(maxStamina(resident))
    expect(resident.memory).toEqual([])
    expect(state.history.filter(event => event.type === 'PopulationSettled')).toHaveLength(1)
    expect(replenishPopulation(state)).toBe(0)
  })

  it('下一代居民占用原名额，离世后才在下一年生成另一名居民', () => {
    const state = start()
    state.worldHour = year
    vacate(state, 'dawn_hera')
    expect(replenishPopulation(state)).toBe(1)
    const firstId = 'settler/2/dawn_hera'
    state.worldHour += year
    expect(replenishPopulation(state)).toBe(0)
    const previous = structuredClone(vacate(state, firstId))
    expect(replenishPopulation(state)).toBe(0)
    state.worldHour += year
    expect(replenishPopulation(state)).toBe(1)
    const next = state.npcs['settler/4/dawn_hera']
    expect(state.npcs[firstId]).toEqual(previous)
    expect(next.name).not.toBe(previous.name)
    expect(next.homeNodeId).toBe('dawn')
  })

  it('时钟在衰老死亡结算之后补员、刷新委托，并可完整保存读取', () => {
    const state = start()
    state.worldHour = year - 1
    state.npcs.dawn_hera.lifespanHour = year
    advanceTime(state, 1)

    const id = 'settler/2/dawn_hera'
    expect(state.npcs.dawn_hera.status).toBe('dead')
    expect(state.npcs[id].status).toBe('alive')
    expect(offeredQuests(state, 'dawn')).toHaveLength(BALANCE.quests.publicCount)
    expect(offeredQuests(state, 'dawn').every(quest => quest.issuerId === id)).toBe(true)
    const encoded = JSON.stringify({ schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION,
      savedAt: '2026-12-10T00:00:00Z', state })
    const loaded = decodeSave(encoded)
    if (!loaded.ok) throw new Error(loaded.error)
    expect(loaded.value.state.npcs[id]).toEqual(state.npcs[id])
    expect(replenishPopulation(loaded.value.state)).toBe(0)
  })
})
