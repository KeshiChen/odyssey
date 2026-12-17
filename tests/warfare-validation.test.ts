import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, newGame } from '../src/core/game'
import type { GameState } from '../src/core/types'
import { CONTENT_VERSION, importSave, SCHEMA_VERSION } from '../src/persistence/save'
import { setDiplomacy } from '../src/systems/politics'
import { advanceWarfare, declareWar, initializeWarfare } from '../src/systems/warfare'
import { samePair, WARFARE } from '../src/systems/warfare-rules'
import { validateWarfare } from '../src/systems/warfare-validation'
import type { War, WarfareState } from '../src/world/warfare-types'

const day = BALANCE.time.hoursPerDay
const attacker = 'oak_charter'
const defender = 'tidal_league'

function campaign() {
  const state = newGame({ name: '守关人', origin: 'warrior', dynamicWorld: true, seed: 62 })
  expect(declareWar(state, attacker, defender)).toBe(true)
  return state
}

function conflict(data: WarfareState) {
  return data.wars.find(war => samePair(attacker, defender, war.attackerId, war.defenderId))!
}

function rejects(state: GameState, change: (war: War, data: WarfareState, copy: GameState) => void) {
  const copy = structuredClone(state)
  change(conflict(copy.warfare!), copy.warfare!, copy)
  expect(validateWarfare(copy), change.toString()).toBe(false)
}

describe('P4.1 战争状态校验', () => {
  it('拒绝军力缺失、越界、非整数、错误的随机种子和错日记录', () => {
    const state = campaign()
    expect(validateWarfare(state)).toBe(true)
    rejects(state, (_, data) => { data.seed ^= 1 })
    rejects(state, (_, data) => { data.lastDay++ })
    rejects(state, (_, data) => { delete data.forces[attacker] })
    rejects(state, (_, data) => { data.forces.outsider = data.forces[defender] })
    for (const key of ['manpower', 'strength', 'supplies', 'exhaustion', 'mobilization'] as const) {
      for (const value of [-1, 101, NaN, .4, Infinity]) {
        rejects(state, (_, data) => { data.forces[attacker][key] = value })
      }
    }
    rejects(state, (_, data) => { Object.assign(data, { truces: [null] }) })
    rejects(state, (_, data) => { Object.assign(data, { wars: [null] }) })
    rejects(state, war => { Object.assign(war, { reports: [null] }) })
    rejects(state, war => { Object.assign(war, { constructor: {} }) })
    rejects(state, war => { war.reports = Array(5000).fill(war.reports[0]) })
  })

  it('交战和停战均须与双向外交逐对一致，不能重复、重叠或引用不存在的国家', () => {
    const state = campaign()
    rejects(state, war => { war.defenderId = 'nowhere' })
    rejects(state, war => { war.defenderId = attacker })
    rejects(state, war => { war.id = 'forged' })
    rejects(state, (war, data) => { data.wars.push(war) })
    rejects(state, (war, data) => { data.wars = data.wars.filter(other => other !== war) })
    rejects(state, (_, data) => { data.truces.push({ leftId: attacker, rightId: defender, untilDay: 2 }) })
    rejects(state, (_, data) => { data.truces[0].untilDay = 0 })
    rejects(state, (_, data) => { data.truces[0].untilDay = WARFARE.truceDays + 1 })
    rejects(state, (_, data) => { data.truces.pop() })
    rejects(state, (_, data) => {
      const { leftId, rightId, untilDay } = data.truces[0]
      data.truces.push({ leftId: rightId, rightId: leftId, untilDay })
    })
    rejects(state, (_, __, copy) => { copy.politics!.countries[defender].diplomacy[attacker].status = 'neutral' })
    rejects(state, (_, __, copy) => {
      const { countries } = copy.politics!
      countries[defender].diplomacy[attacker].status = countries[attacker].diplomacy[defender].status = 'truce'
    })
  })

  it('允许旧地图同日已有多线交战，后续围城、领土变动和战报归档仍可校验', () => {
    const prior = newGame({ name: '北岸', origin: 'warrior', worldMode: 'random', worldSeed: 93085, worldSize: 'small' })
    const state: GameState = { ...prior, warfare: undefined }
    const ids = Object.keys(state.politics!.countries)
    ids.forEach((id, index) => {
      for (const other of ids.slice(index + 1)) setDiplomacy(state, id, other, 'war')
    })
    initializeWarfare(state)
    expect(state.warfare?.wars.length).toBe(ids.length * (ids.length - 1) / 2)
    for (let elapsed = 1; elapsed <= 360; elapsed++) {
      state.worldHour += day
      advanceWarfare(state)
      expect(validateWarfare(state), String(elapsed)).toBe(true)
    }
  })

  it('拒绝抢先动员、非相邻或已易主的前线、围攻首都和无凭据的战报', () => {
    const state = campaign()
    rejects(state, war => { war.phase = 'active' })
    advanceTime(state, (WARFARE.mobilizationDays + 1) * day)
    expect(conflict(state.warfare!).siege).toBeDefined()
    expect(validateWarfare(state)).toBe(true)
    rejects(state, war => { delete war.siege })
    rejects(state, war => { war.siege!.progress = 100 })
    rejects(state, war => { war.siege!.progress = 1 })
    rejects(state, war => { war.siege!.startedDay-- })
    rejects(state, war => { war.siege!.fromId = war.siege!.attackerId === attacker ? 'home' : 'shell' })
    rejects(state, war => { war.siege!.fromId = 'missing' })
    rejects(state, war => { war.reports[1].day-- })
    rejects(state, war => { war.reports.at(-1)!.attackerId = 'iron_crown' })
    rejects(state, war => { war.reports.at(-1)!.townId = war.siege!.townId = 'oak' })
    rejects(state, (war, _, copy) => { copy.politics!.towns[war.siege!.townId].ownerCountryId = war.siege!.attackerId })
    rejects(state, war => { war.talksDay = war.startedDay })
  })

  it('围城、易主、议和、停战须按战报顺序衔接，导入失败不覆盖旧槽位', () => {
    const state = campaign()
    const war = conflict(state.warfare!)
    for (let elapsed = 0; elapsed < WARFARE.maxWarDays + WARFARE.talksDays; elapsed++) {
      advanceTime(state, day)
      if (war.siege && elapsed === WARFARE.mobilizationDays) {
        const town = state.politics!.towns[war.siege.townId]
        state.warfare!.forces[war.siege.attackerId].strength = 100
        state.warfare!.forces[town.ownerCountryId].strength = WARFARE.military.reserveFloor
      }
      expect(validateWarfare(state), String(elapsed + 1)).toBe(true)
    }
    expect(war.phase).toBe('ended')
    expect(war.captures.length).toBeGreaterThan(0)
    rejects(state, record => { record.captures[0].fromId = 'absent' })
    rejects(state, record => { record.captures[0].day-- })
    rejects(state, record => { record.captures = [] })
    rejects(state, record => { record.reports.pop() })
    rejects(state, record => { record.reports.find(r => r.kind === 'capture')!.kind = 'repelled' })
    rejects(state, record => { record.talksDay = record.talksDay! + 1 })
    rejects(state, record => { record.endedDay = record.endedDay! - 1 })
    rejects(state, record => { record.phase = 'negotiating' })
    const truce = state.warfare!.truces.find(entry => samePair(attacker, defender, entry.leftId, entry.rightId))!
    truce.untilDay--
    expect(validateWarfare(state)).toBe(false)
    const file = { schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: new Date().toISOString(), state }
    let existing = 'prior'
    const store = { getItem: () => existing, setItem: (_: string, value: string) => { existing = value } }
    expect(importSave('1', JSON.stringify(file), true, store).ok).toBe(false)
    expect(existing).toBe('prior')
  })
})
