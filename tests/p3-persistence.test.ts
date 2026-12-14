import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import { CONTENT_VERSION, decodeSave, importSave, saveGame, SCHEMA_VERSION } from '../src/persistence/save'
import { worldNode, worldRoutePlanner, worldShortestPath } from '../src/world/access'

const savedAt = '2026-12-13T00:00:00Z'
const randomGame = (seed: number) => newGame({
  name: '钟桐', origin: 'warrior', worldMode: 'random', worldSize: 'small', worldSeed: seed,
})

function memoryStorage() {
  const slots = new Map<string, string>()
  return { getItem: (key: string) => slots.get(key) ?? null, setItem: (key: string, value: string) => { slots.set(key, value) } }
}

describe('P3 世界快照与存档隔离', () => {
  it.each(['random', 'classic'] as const)('%s 地图可独立关闭世界模拟，保存、等待和读档均保留设置', worldMode => {
    const initial = newGame({ name: '舟舟', origin: 'warrior', worldMode, worldSeed: 0, dynamicWorld: false })
    const result = dispatch(initial, { type: 'WAIT', days: 3 })
    if (!result.ok) throw new Error(result.error)
    expect(result.autosave).toBe(true)
    expect(initial.worldHour).toBe(0)
    expect(result.state.worldHour).toBe(72)
    expect(result.state.world?.worldSeed).toBe(worldMode === 'random' ? 0 : undefined)
    const storage = memoryStorage()
    expect(saveGame('auto', result.state, false, storage).ok).toBe(true)
    const loaded = decodeSave(storage.getItem('endless-odyssey.save.auto')!)
    if (!loaded.ok) throw new Error(loaded.error)
    const { state } = loaded.value
    expect(state.settings.dynamicWorld).toBe(false)
    expect(state.world).toEqual(initial.world)
    expect(state.worldSimulation).toBeUndefined()
    expect(state.politics).toBeUndefined()
    expect(dispatch(state, { type: 'TOWN_RELIEF', mode: 'gold' }).ok).toBe(false)
    state.settings.dynamicWorld = true
    expect(saveGame('1', state, false, storage).ok).toBe(false)
  })

  it('始终按最新的单向边境管制选择路线，并隔离不同地图的缓存', () => {
    const game = randomGame(172)
    const { startNodeId: a, starterDelivery: { targetNodeId: b } } = game.world!
    const open = worldRoutePlanner(game, () => true)
    expect(open(a).get(b)?.path).toEqual([a, b])
    const shut = worldRoutePlanner(game, (_, to) => to !== b)
    expect(shut(a).has(b)).toBe(false)
    expect(shut(b).get(a)?.path).toEqual([b, a])
    expect(worldRoutePlanner(game, () => true)(a).get(b)?.path).toEqual([a, b])
    expect(open(a).get(b)?.path).toEqual([a, b])
    expect(() => randomGame(0x100000000)).toThrow('世界种子')
  })

  it('旧版 P2 档保留原有地图、地区执法和状态，读取时不覆盖原档', () => {
    const classic = newGame({ name: '旧旅者', origin: 'warrior', seed: 659 })
    classic.wanted.river = 35
    classic.regionalReputation.river = 12
    const raw = JSON.stringify({ schemaVersion: 3, contentVersion: '1.2.0', savedAt, state: { ...classic, schemaVersion: 3 } })
    const storage = memoryStorage()
    storage.setItem('endless-odyssey.save.1', raw)
    const loaded = decodeSave(storage.getItem('endless-odyssey.save.1')!)
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) throw new Error(loaded.error)
    const { state, schemaVersion } = loaded.value
    expect(schemaVersion).toBe(SCHEMA_VERSION)
    expect(state.location.nodeId).toBe('home')
    expect(state.world).toBeUndefined()
    expect(state.politics).toBeUndefined()
    expect(state.worldSimulation).toBeUndefined()
    expect(state.wanted.river).toBe(35)
    expect(state.regionalReputation.river).toBe(12)
    expect(storage.getItem('endless-odyssey.save.1')).toBe(raw)
  })

  it('保留完整地图、国家与每日事件状态，同时让不同世界查询各自的道路', () => {
    const first = randomGame(93085)
    const second = randomGame(89272)
    const separatelyPlayed = newGame({ name: '钟桐', origin: 'warrior', seed: 12, worldMode: 'random', worldSize: 'small', worldSeed: 93085 })
    expect(first.world).toBeDefined()
    expect(second.world).toBeDefined()
    expect(separatelyPlayed.world).toEqual(first.world)
    expect(separatelyPlayed.npcs).toEqual(first.npcs)
    const { startNodeId, starterDelivery } = first.world!
    const road = worldShortestPath(first, startNodeId, starterDelivery.targetNodeId)
    expect(road?.hours).toBeGreaterThan(0)
    expect(worldNode(first, startNodeId)).not.toEqual(worldNode(second, second.world!.startNodeId))
    const storage = memoryStorage()
    const save = saveGame('1', first, false, storage)
    expect(save.ok).toBe(true)
    if (!save.ok) throw new Error(save.error)
    const loaded = decodeSave(storage.getItem('endless-odyssey.save.1')!)
    if (!loaded.ok) throw new Error(loaded.error)
    expect(loaded.value.state.world).toEqual(first.world)
    expect(loaded.value.state.politics).toEqual(first.politics)
    expect(loaded.value.state.worldSimulation).toEqual(first.worldSimulation)
    expect(worldShortestPath(loaded.value.state, startNodeId, starterDelivery.targetNodeId)).toEqual(road)
  })

  it('拒绝包含悬空道路的导入，并保留已存在的存档', () => {
    const first = randomGame(37)
    const storage = memoryStorage()
    expect(saveGame('1', first, false, storage).ok).toBe(true)
    const original = storage.getItem('endless-odyssey.save.1')
    const broken = structuredClone(first)
    broken.world!.edges[0].a = 'missing-town'
    const raw = JSON.stringify({ schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt, state: broken })
    expect(importSave('1', raw, true, storage).ok).toBe(false)
    expect(storage.getItem('endless-odyssey.save.1')).toBe(original)
  })
})
