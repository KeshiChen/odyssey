import { describe, expect, it } from 'vitest'
import { withLegacyChild } from './legacy-child'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { decodeSave, importSave, loadGame, saveGame } from '../src/persistence/save'
import { adulthoodHour } from '../src/systems/dynasty'
import { initializeWarfare } from '../src/systems/warfare'
import { legacyRandomGame } from './legacy-random'

const DAY = BALANCE.time.hoursPerDay
const options = { name: '洛禾', origin: 'warrior', worldMode: 'random', worldSize: 'small', worldSeed: 93085 } as const

function storage() {
  let raw: string | null = null
  return { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value } }
}

function roundTrip(state: GameState) {
  const store = storage()
  const saved = saveGame('1', state, false, store)
  if (!saved.ok) throw new Error(saved.error)
  const loaded = loadGame('1', store)
  if (!loaded.ok) throw new Error(loaded.error)
  return loaded.value.state
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

describe('P4.1.1 初始混乱度的存档和继承', () => {
  it('v0.5.1 随机世界沿用原外交和已推进的战况，读写不补填或重算混乱度', () => {
    const state = legacyRandomGame(options)
    advanceTime(state, 3 * DAY)
    expect(state.world).not.toHaveProperty('initialChaos')
    expect(state.warfare!.wars[0]).toMatchObject({ attackerId: 'iron_crown', defenderId: 'oasis_compact', startedDay: 0 })
    const file = { schemaVersion: 5, contentVersion: '1.4.0', savedAt: '2026-12-16T00:00:00Z', state }
    const loaded = decodeSave(JSON.stringify(file))
    if (!loaded.ok) throw new Error(loaded.error)
    expect(roundTrip(loaded.value.state)).toEqual(state)
  })

  it.each([0, 100])('混乱度 %i 读档后保持原状，后续演化只取决于实时局势', initialChaos => {
    const state = newGame({ ...options, initialChaos })
    advanceTime(state, 6 * DAY + 1)
    const copy = roundTrip(state)
    expect(copy.world?.initialChaos).toBe(initialChaos)
    expect(copy).toEqual(state)
    copy.world = { ...copy.world!, initialChaos: 100 - initialChaos }
    advanceTime(state, 12 * DAY)
    advanceTime(copy, 12 * DAY)
    expect(copy.world.initialChaos).toBe(100 - initialChaos)
    copy.world = { ...copy.world, initialChaos }
    expect(roundTrip(copy)).toEqual(state)
  })

  it('拒绝非法混乱度，不覆盖已有存档', () => {
    const store = storage()
    const state = newGame(options)
    expect(saveGame('1', state, false, store).ok).toBe(true)
    const raw = store.getItem()!
    const file = JSON.parse(raw)
    expect(file.state.world.initialChaos).toBe(50)
    for (const value of [-1, 101, 0.5, '50', false, null, {}, []]) {
      file.state.world.initialChaos = value
      expect(importSave('1', JSON.stringify(file), true, store).ok).toBe(false)
      expect(store.getItem()).toBe(raw)
    }
    for (const initialChaos of [NaN, Infinity]) {
      state.world = { ...state.world!, initialChaos }
      expect(saveGame('1', state, true, store).ok).toBe(false)
      expect(store.getItem()).toBe(raw)
    }
  })

  it.each([['classic', true], ['classic', false], ['random', false]] as const)('%s 地图在模拟为 %s 时忽略混乱度参数', (worldMode, dynamicWorld) => {
    const setup = { ...options, worldMode, dynamicWorld }
    const state = newGame({ ...setup, initialChaos: 100 })
    expect(state.world?.initialChaos).toBeUndefined()
    expect(roundTrip(state)).toEqual(newGame(setup))
    if (state.world) {
      state.world = { ...state.world, initialChaos: 50 }
      expect(saveGame('1', state, false, storage()).ok).toBe(false)
    }
  })

  it('子女接任时继承初始设定和现状，城镇、外交、战况和物资均不重置', () => {
    const state = newGame({ ...options, initialChaos: 100 })
    const nodeId = state.location.nodeId
    const mate = Object.values(state.npcs).find(npc => npc.nodeId === nodeId && npc.status === 'alive')!
    mate.affinity = 90
    state.alignment = mate.alignment
    state.houses[nodeId] = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: mate.id, nodeId, sinceHour: 0, lastContactDay: 0 }
    const family = withLegacyChild(state, '新禾', 'ranger')
    const child = family.dynasty.children[0]
    // Jump to adulthood, then run several actual days before handing over the world.
    family.worldHour = adulthoodHour(child) - 3 * DAY
    family.worldSimulation!.lastDay = family.worldHour / DAY
    delete family.warfare
    initializeWarfare(family)
    advanceTime(family, 3 * DAY)
    const retired = roundTrip(play(family, { type: 'RETIRE' }))
    const heir = roundTrip(play(retired, { type: 'SUCCEED', childId: child.id }))
    expect(heir.dynasty.generation).toBe(2)
    expect(heir.world?.initialChaos).toBe(100)
    expect(heir.politics!.countries).toEqual(retired.politics!.countries)
    expect(heir.politics!.towns).toEqual(retired.politics!.towns)
    for (const key of ['world', 'warfare', 'worldSimulation', 'marketState'] as const) {
      expect(heir[key]).toEqual(retired[key])
    }
  })
})
