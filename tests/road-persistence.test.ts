import { describe, expect, it } from 'vitest'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { GameState, NpcActivity } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, importSave, isSafeToSave, saveGame, SCHEMA_VERSION } from '../src/persistence/save'
import { validateGameState } from '../src/persistence/validate'
import { startNpcRoute } from '../src/systems/life'

const id = 'home_aran'
function start() {
  const s = newGame({ name: '寒星', seed: 6, origin: 'warrior', worldMode: 'classic' })
  s.quests = {}
  expect(startNpcRoute(s, s.npcs[id], 'oak', 'travel', 'visit')).toBe(true)
  advanceTime(s, 25)
  expect(s.npcs[id].activity?.road?.incident?.until).toBe(30)
  return s
}

function serialize(state: GameState) {
  return JSON.stringify({ state, schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: new Date().toISOString() })
}
function load(s: GameState) {
  const copy = decodeSave(serialize(s))
  if (!copy.ok) throw Error(copy.error)
  return copy.value.state
}

describe('道路事件与安全存档', () => {
  it('其他旅人的未决袭击、到期时间、结算标记和财产均能续接，读档不补掷', () => {
    const s = start()
    const copy = load(s)
    expect(copy.npcs[id]).toEqual(s.npcs[id])
    advanceTime(s, 5)
    for (let hour = 0; hour < 5; hour++) advanceTime(copy, 1)
    expect(copy).toEqual(s)
    expect(copy.npcs[id].activity?.road?.incident).toBeUndefined()
    const settled = load(copy)
    advanceTime(settled, 24)
    expect(settled.npcs[id].travelHistory?.filter(e => e.kind === 'incident')).toHaveLength(1)
    expect(settled.npcs[id].status).toBe('alive')
    expect(validateGameState(settled)).toBe(true)
  })

  it('兼容 0.8 已过中点的行程，保留路线、角色财产、外交与市场', () => {
    const s = start()
    const route = s.npcs[id].activity!
    delete route.road
    route.arrivalHour = route.estimatedArrivalHour = 48
    const restored = load(s)
    expect(restored).toEqual(s)
    advanceTime(restored, 23)
    expect(restored.npcs[id].nodeId).toBe('oak')
    expect(restored.npcs[id].travelHistory?.map(e => e.kind)).toEqual(['departure', 'arrival'])
  })

  it('拒绝伪造的路段、袭击者、进度和期限，原存档完好', () => {
    const state = start()
    const values = new Map<string, string>()
    const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v) } }
    expect(saveGame('1', state, false, storage).ok).toBe(true)
    const original = [...values]
    const corrupt: ((a: NpcActivity) => void)[] = [
      a => { a.path!.reverse() }, a => { a.edgeIndex = 1 }, a => { a.arrivalHour!++ },
      a => { a.delayHours = -1 }, a => { a.road!.checkedAt++ }, a => { a.road!.delay = 12 },
      a => { a.road!.incident!.enemies = ['guard'] }, a => { a.road!.incident!.enemies = ['ice_marten'] },
      a => { a.road!.incident!.kind = 'war' }, a => { a.road!.incident!.until-- },
      a => { a.road!.incident!.until = state.worldHour }, a => { a.road!.incident!.enemies = [] },
    ]
    for (const mutate of corrupt) {
      const bad = structuredClone(state)
      mutate(bad.npcs[id].activity!)
      expect(importSave('1', serialize(bad), true, storage).ok).toBe(false)
      expect([...values]).toEqual(original)
    }
    state.npcs[id].roadHours = 24
    expect(validateGameState(state)).toBe(false)
    delete state.npcs[id].roadHours
    advanceTime(state, 5)
    delete state.npcs[id].travelHistory!.at(-1)!.outcome
    expect(validateGameState(state)).toBe(false)
  })

  it('只在安全地点保存，不接受伪装成城镇停靠的偶遇、队列或折返标记', () => {
    const s = newGame({ name: '寒星', seed: 41, origin: 'warrior', worldMode: 'classic' })
    const result = dispatch(s, { type: 'TRAVEL_TO', nodeId: 'oak' })
    if (!result.ok) throw Error(result.error)
    expect(result.state.travel?.paused).toBe('npc')
    expect(isSafeToSave(result.state)).toBe(false)
    expect(decodeSave(serialize(result.state)).ok).toBe(false)
    const old = newGame({ name: '乌霭', origin: 'mage', seed: 42 })
    const stop = dispatch(old, { type: 'TRAVEL_TO', nodeId: 'port' })
    if (!stop.ok) throw Error(stop.error)
    expect(validateGameState(stop.state)).toBe(true)
    for (const payload of [{ meeting: result.state.travel!.meeting }, { waiting: [] }, { metIds: [id] }, { turnBack: 'retreat' }]) {
      const bad = structuredClone(stop.state)
      Object.assign(bad.travel!, payload)
      expect(decodeSave(serialize(bad)).ok).toBe(false)
    }
  })
})
