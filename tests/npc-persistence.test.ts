import { describe, expect, it } from 'vitest'
import { advanceTime, newGame } from '../src/core/game'
import type { GameState, NpcIntel } from '../src/core/types'
import { decodeSave, importSave, loadGame, saveGame } from '../src/persistence/save'
import travelRules from '../src/content/npc-travel.json'

const start = () => newGame({ name: '晚舟', origin: 'warrior', seed: 42, worldMode: 'classic' })

function storage() {
  let raw: string | null = null
  return { getItem: () => raw, setItem: (_key: string, value: string) => { raw = value } }
}

function roundTrip(state: GameState) {
  const store = storage()
  const result = saveGame('1', state, false, store)
  if (!result.ok) throw new Error(result.error)
  const saved = loadGame('1', store)
  if (!saved.ok) throw new Error(saved.error)
  return saved.value.state
}

function journey() {
  const state = start()
  advanceTime(state, 17)
  const npc = state.npcs.home_aran
  npc.status = 'travel'
  npc.activity = {
    kind: 'travel', path: ['home', 'oak', 'ford'], edgeIndex: 0, arrivalHour: 48,
    purpose: 'visit', originId: 'home', destinationId: 'ford', departureHour: 0,
    estimatedArrivalHour: 96, lastEvaluationHour: 0, replans: 0,
  }
  npc.travelHistory = [
    { kind: 'departure', hour: 0, nodeId: 'home', destinationId: 'ford', purpose: 'visit', departureHour: 0 },
  ]
  state.knownNpcIds = [npc.id]
  state.npcIntel = {
    [npc.id]: {
      npcId: npc.id, name: npc.name, role: npc.role, homeNodeId: npc.homeNodeId, source: 'agency',
      hour: 10, status: 'travel', purpose: 'visit', nodeId: 'home', nextNodeId: 'oak',
      originId: 'home', destinationId: 'ford', estimatedArrivalHour: 96,
    },
  }
  return state
}

// Also exercise overwrite-confirmed imports. Rejecting a corrupt file must leave
// the previous slot byte-for-byte intact, even if validation reaches nested data.
function rejectChanges(changes: ((state: GameState) => void)[]) {
  const store = storage()
  expect(saveGame('1', journey(), false, store).ok).toBe(true)
  const original = store.getItem()!
  for (const change of changes) {
    const file = JSON.parse(original)
    change(file.state)
    expect(importSave('1', JSON.stringify(file), true, store).ok, String(change)).toBe(false)
    expect(store.getItem()).toBe(original)
  }
}

describe('P4.2.1 人物旅程与情报存档', () => {
  it('接续 v0.5.2 途中存档，保留已走过的路段、下一段抵达时刻与既有世界状态', () => {
    const state = start()
    advanceTime(state, 53)
    delete state.knownNpcIds
    delete state.npcIntel
    for (const npc of Object.values(state.npcs)) {
      delete npc.travelHistory
      delete npc.travelCooldownUntil
      if (npc.status === 'travel') {
        const { kind, path, edgeIndex, arrivalHour } = npc.activity!
        npc.activity = { kind, path, edgeIndex, arrivalHour }
      }
    }
    const npc = state.npcs.home_aran
    npc.status = 'travel'
    npc.nodeId = 'oak'
    npc.activity = { kind: 'quest', path: ['home', 'oak', 'ford'], edgeIndex: 1, arrivalHour: 96 }
    const raw = JSON.stringify({ schemaVersion: 5, contentVersion: '1.4.0', savedAt: '2026-12-16T00:00:00Z', state })
    const decoded = decodeSave(raw)
    if (!decoded.ok) throw new Error(decoded.error)
    const restored = roundTrip(decoded.value.state)
    expect(restored).toEqual(state)
    advanceTime(restored, 42)
    expect(restored.npcs[npc.id]).toMatchObject({ nodeId: 'oak', status: 'travel', activity: npc.activity })
    advanceTime(restored, 1)
    expect(restored.npcs[npc.id]).toMatchObject({ nodeId: 'ford', status: 'alive', gold: npc.gold + 5 })
    expect(roundTrip(restored)).toEqual(restored)
  })

  it('分段存读档与连续模拟一致，历史情报保留过时的路段和预计时间', () => {
    const state = journey()
    const report = structuredClone(state.npcIntel)
    const saved = roundTrip(state)
    advanceTime(state, 90)
    advanceTime(saved, 32)
    expect(saved.npcs.home_aran.activity).toMatchObject({ edgeIndex: 1, arrivalHour: 96 })
    const midway = roundTrip(saved)
    advanceTime(midway, 58)
    expect(roundTrip(midway)).toEqual(state)
    expect(midway.npcs.home_aran.nodeId).toBe('ford')
    expect(midway.npcIntel).toEqual(report)
  })

  it('旧行程到达中间站后补齐时间字段，仍能在下一段途中再存档', () => {
    const state = journey()
    const npc = state.npcs.home_aran
    npc.activity = { kind: 'travel', path: ['home', 'oak', 'ford'], edgeIndex: 0, arrivalHour: 48 }
    delete npc.travelHistory
    const restored = roundTrip(state)
    advanceTime(restored, 32)
    expect(roundTrip(restored).npcs[npc.id].activity).toMatchObject({
      edgeIndex: 1, arrivalHour: 96, lastEvaluationHour: 48, originId: 'home', destinationId: 'ford',
      departureHour: 0, estimatedArrivalHour: 96, purpose: 'visit', replans: 0,
    })
  })

  it('仅任务中认识的角色可以保留独立快照，各类记录允许合理的隐去字段', () => {
    const state = journey()
    state.knownNpcIds = []
    const base = { npcId: 'home_aran', name: '昔日称呼', role: '行商', homeNodeId: 'oak', hour: 12, source: 'agency' } as const
    const reports: NpcIntel[] = [
      { ...base, status: 'travel', originId: 'oak', destinationId: 'ford', nodeId: 'oak', estimatedArrivalHour: 16, purpose: 'trade' },
      { ...base, status: 'interrupted', nodeId: 'oak', purpose: 'return_home' },
      { ...base, status: 'unavailable' }, { ...base, status: 'party', source: 'encounter' },
      { ...base, status: 'detained' }, { ...base, status: 'dead' }, { ...base, status: 'dead', deathHour: 4 },
    ]
    for (const report of reports) {
      state.npcIntel = { [report.npcId]: report }
      expect(roundTrip(state).npcIntel).toEqual(state.npcIntel)
    }
  })

  it('拒绝断路、回环、时间矛盾、字段缺失、重复占位及拘押中的旅客', () => {
    const invalid = [
      { kind: 'quest' }, { kind: 'rest' }, { purpose: undefined }, { purpose: 'unknown' },
      { departureHour: -1 }, { departureHour: 2 }, { lastEvaluationHour: 18 },
      { estimatedArrivalHour: 48 }, { arrivalHour: 17 }, { arrivalHour: 49, estimatedArrivalHour: 97 },
      { edgeIndex: -1 }, { edgeIndex: 2 }, { edgeIndex: 0.5 },
      { destinationId: 'oak' }, { originId: 'missing' }, { originId: 'oak' },
      { path: ['home', 'ford'], estimatedArrivalHour: 48 },
      { path: ['home', 'oak', 'home', 'oak', 'ford'], estimatedArrivalHour: 192 },
      { replans: travelRules.maxReplans + 1 }, { replans: 0.5 }, { replans: 1 },
    ]
    rejectChanges([
      ...invalid.map(patch => (state: GameState) => Object.assign(state.npcs.home_aran.activity!, patch)),
      s => { s.npcs.home_aran.status = 'alive' }, s => { s.npcs.home_aran.alive = false },
      s => { s.npcs.home_aran.nodeId = 'oak' }, s => { s.partyIds.push('home_aran') },
      s => { s.eventFlags['custody:home_aran'] = true }, s => { delete s.npcs.home_aran.activity },
      s => { s.npcs.home_aran.travelCooldownUntil = Number.MAX_SAFE_INTEGER },
      s => { s.npcs.home_aran.activity = { kind: 'travel', path: ['home', 'oak', 'ford'], edgeIndex: 0, arrivalHour: 24 } },
    ])
  })

  it('拒绝旅行中的委托人及同时作为正式队员与临时旅客的人物', () => {
    rejectChanges([
      state => {
        Object.assign(Object.values(state.quests)[0], {
          issuerId: 'home_aran', status: 'accepted', acceptedHour: 10, deadlineHour: 250,
        })
      },
      state => {
        state.partyIds.push('home_tovin')
        state.npcs.home_tovin.status = 'party'
        Object.assign(Object.values(state.quests)[0], {
          templateId: 'escort', status: 'accepted', acceptedHour: 10, deadlineHour: 250,
          targetNpcId: 'home_tovin', escorting: true,
        })
      },
    ])
  })

  it('拒绝超长、时间倒序或引用错误的出行记录', () => {
    const invalid = [
      { hour: 18, departureHour: 18 }, { departureHour: 1 }, { kind: 'invalid' }, { kind: 'arrival' },
      { nodeId: 'missing' }, { destinationId: 'cave' }, { purpose: 'lost' },
    ]
    rejectChanges([
      ...invalid.map(patch => (s: GameState) => Object.assign(s.npcs.home_aran.travelHistory![0], patch)),
      s => { s.npcs.home_aran.travelHistory = Array(travelRules.historyLimit + 1).fill(s.npcs.home_aran.travelHistory![0]) },
      s => {
        const history = s.npcs.home_aran.travelHistory!
        history.unshift({ ...history[0], hour: 1, departureHour: 1 })
      },
    ])
  })

  it('拒绝无效的熟人、快照身份、时间、情报来源、地点、路段与隐蔽位置', () => {
    const invalid = [
      { npcId: 'home_tovin' }, { name: ' ' }, { role: '\n' }, { status: 'missing' }, { source: 'invalid' },
      { homeNodeId: 'cave' }, { citizenshipId: 'missing' }, { purpose: 'unknown' }, { hour: -1 }, { hour: 18 },
      { deathHour: 1 }, { estimatedArrivalHour: 10 }, { estimatedArrivalHour: Number.MAX_SAFE_INTEGER },
      { nextNodeId: 'ford' }, { nextNodeId: 'cave' }, { destinationId: 'home' },
      { originId: 'missing' }, { destinationId: 'cave' }, { nodeId: undefined }, { status: 'rest' },
    ]
    rejectChanges([
      ...invalid.map(patch => (s: GameState) => Object.assign(s.npcIntel!.home_aran, patch)),
      s => { s.knownNpcIds = ['home_aran', 'home_aran'] }, s => { s.knownNpcIds = ['missing'] },
      s => { s.npcIntel!.missing = { ...s.npcIntel!.home_aran, npcId: 'missing' } },
      s => {
        const { npcId, name, role, source, hour, homeNodeId } = s.npcIntel!.home_aran
        s.npcIntel!.home_aran = { npcId, name, role, source, hour, homeNodeId, status: 'dead', deathHour: hour + 1 }
      },
    ])
  })
})
