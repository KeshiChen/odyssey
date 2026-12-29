import { describe, expect, it } from 'vitest'
import { withLegacyChild } from './legacy-child'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, importSave, loadGame, saveGame, SCHEMA_VERSION } from '../src/persistence/save'
import { adulthoodHour } from '../src/systems/dynasty'
import { declareWar } from '../src/systems/warfare'
import { currentWar, WARFARE } from '../src/systems/warfare-rules'
import { legacyRandomGame } from './legacy-random'

const DAY = BALANCE.time.hoursPerDay
const savedAt = '2026-12-16T04:00:00Z'
const slot = 'endless-odyssey.save.1'

function storage() {
  const slots = new Map<string, string>()
  return { getItem: (key: string) => slots.get(key) ?? null, setItem: (key: string, raw: string) => { slots.set(key, raw) } }
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function start(worldMode: 'classic' | 'random' = 'classic', dynamicWorld = true) {
  return newGame({ name: '经年', origin: 'warrior', seed: 62, worldMode, worldSize: 'small', worldSeed: 93085, dynamicWorld })
}

function p3Save(state: GameState) {
  const { warfare, ...prior } = state
  return { schemaVersion: 4, contentVersion: '1.3.0', savedAt, state: { ...prior, schemaVersion: 4 } }
}

function roundTrip(state: GameState) {
  const store = storage()
  const save = saveGame('1', state, false, store)
  if (!save.ok) throw new Error(save.error)
  const loaded = loadGame('1', store)
  if (!loaded.ok) throw new Error(loaded.error)
  return loaded.value.state
}

describe('P4.1 战争存档与换代', () => {
  it.each(['classic', 'random'] as const)('%s 地图从 P3 保存当日接续原有战争、停战和个人资产，读取不覆盖旧档', mode => {
    let original = mode === 'random'
      ? legacyRandomGame({ name: '经年', origin: 'warrior', seed: 62, worldSize: 'small', worldSeed: 93085 })
      : start(mode)
    if (mode === 'classic') {
      original = play(original, { type: 'RECRUIT', npcId: 'home_aran' })
      original.npcs.home_aran.inventory = { grain: 3 }
      original.npcs.home_aran.relationships.home_tovin = 15
      delete original.settings.dynamicWorld // P3 also infers simulation from political data.
    }
    original.worldHour = 15 * DAY + 7
    original.worldSimulation!.lastDay = 15
    const file = p3Save(original)
    const store = storage()
    const raw = JSON.stringify(file)
    store.setItem(slot, raw)
    const loaded = loadGame('1', store)
    if (!loaded.ok) throw new Error(loaded.error)
    expect(loaded.value).toMatchObject({ schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt })
    const state = loaded.value.state
    const { warfare, ...preserved } = state
    expect(preserved).toEqual({ ...file.state, schemaVersion: SCHEMA_VERSION })
    expect(warfare?.lastDay).toBe(15)
    expect(currentWar(state, 'iron_crown', 'oasis_compact')?.startedDay).toBe(15)
    expect(warfare?.truces).toHaveLength(2)
    expect(roundTrip(state)).toEqual(state)
    expect(store.getItem(slot)).toBe(raw)
    advanceTime(state, DAY - 7)
    expect(state.warfare?.lastDay).toBe(16)
  })

  it.each(['classic', 'random'] as const)('%s 旧档关闭世界模拟时不会创建军队、推进战争或接受植入的战况', mode => {
    const loaded = decodeSave(JSON.stringify(p3Save(start(mode, false))))
    if (!loaded.ok) throw new Error(loaded.error)
    const state = roundTrip(play(loaded.value.state, { type: 'WAIT', days: 10 }))
    expect(state.settings.dynamicWorld).toBe(false)
    expect(state.warfare).toBeUndefined()
    expect(state.worldSimulation).toBeUndefined()
    state.warfare = start().warfare
    expect(saveGame('1', state, false, storage()).ok).toBe(false)
  })

  it('旧档中的停战协定优先于新世界的初始战争', () => {
    const file = p3Save(start())
    const countries = file.state.politics!.countries
    countries.iron_crown.diplomacy.oasis_compact = { status: 'truce', attitude: -17 }
    countries.oasis_compact.diplomacy.iron_crown = { status: 'truce', attitude: -17 }
    const loaded = decodeSave(JSON.stringify(file))
    if (!loaded.ok) throw new Error(loaded.error)
    const state = loaded.value.state
    expect(currentWar(state, 'iron_crown', 'oasis_compact')).toBeUndefined()
    expect(state.politics!.countries).toEqual(countries)
    expect(declareWar(state, 'iron_crown', 'oasis_compact')).toBe(false)
    expect(roundTrip(state).warfare?.truces).toHaveLength(3)
  })

  it('拒绝迁移损坏的旧国境或伪装成旧档的战争，现行档案丢失战争字段也不能重置战况', () => {
    const old = p3Save(start())
    const store = storage()
    const original = JSON.stringify(old)
    store.setItem(slot, original)
    const invalid = [
      { ...old, state: { ...old.state, warfare: start().warfare } },
      { ...old, schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, state: { ...old.state, schemaVersion: SCHEMA_VERSION } },
      { ...old, contentVersion: CONTENT_VERSION },
    ]
    const broken = structuredClone(old)
    broken.state.politics!.towns.iron.ownerCountryId = 'missing'
    for (const file of [broken, ...invalid]) {
      expect(importSave('1', JSON.stringify(file), true, store).ok).toBe(false)
      expect(store.getItem(slot)).toBe(original)
    }
  })

  it('围城中途存读档，后续战况、疆域、市场与原进度一致', () => {
    const state = newGame({ name: '经年', origin: 'warrior', seed: 1, worldMode: 'classic' })
    expect(declareWar(state, 'oak_charter', 'tidal_league')).toBe(true)
    advanceTime(state, (WARFARE.mobilizationDays + 3) * DAY + 6)
    const war = currentWar(state, 'oak_charter', 'tidal_league')!
    expect(war.siege?.progress).toBeGreaterThan(0)
    const loaded = roundTrip(state)
    expect(loaded.warfare).toEqual(state.warfare)
    const hours = (WARFARE.maxWarDays + WARFARE.talksDays) * DAY
    advanceTime(state, hours)
    advanceTime(loaded, hours)
    const settled = loaded.warfare!.wars.find(entry => entry.id === war.id)!
    expect(settled.phase).toBe('ended')
    expect(settled.captures.length).toBeGreaterThan(0)
    const { townId, attackerId } = settled.captures[0]
    expect(loaded.politics!.towns[townId].ownerCountryId).toBe(attackerId)
    expect(roundTrip(loaded)).toEqual(state)
  })

  it('退休后交接给即将成年的后代，等待期间战争按日继续，战报和军情不会重置', () => {
    let state = start()
    const mate = state.npcs.home_tovin
    mate.affinity = 90
    state.alignment = mate.alignment
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: mate.id, nodeId: 'home', sinceHour: 0, lastContactDay: 0 }
    state = withLegacyChild(state, '归雁', 'ranger')
    const child = state.dynasty.children[0]
    state.worldHour = adulthoodHour(child) - 2 * DAY
    state.worldSimulation!.lastDay = Math.floor(state.worldHour / DAY)
    const loaded = decodeSave(JSON.stringify(p3Save(play(state, { type: 'RETIRE' }))))
    if (!loaded.ok) throw new Error(loaded.error)
    const retired = loaded.value.state
    const before = currentWar(retired, 'iron_crown', 'oasis_compact')!
    const inherited = roundTrip(play(retired, { type: 'SUCCEED', childId: child.id }))
    expect(inherited.dynasty.generation).toBe(2)
    expect(inherited.worldHour).toBe(adulthoodHour(child))
    expect(inherited.warfare?.lastDay).toBe(before.startedDay + 2)
    expect(currentWar(inherited, before.attackerId, before.defenderId)?.id).toBe(before.id)
    expect(inherited.warfare?.forces[before.attackerId].mobilization)
      .toBeGreaterThan(retired.warfare!.forces[before.attackerId].mobilization)
  })
})
