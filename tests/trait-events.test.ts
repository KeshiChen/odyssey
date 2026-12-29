import { describe, expect, it, vi } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState, TraitTrigger } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, importSave, SCHEMA_VERSION } from '../src/persistence/save'
import { validateGameState } from '../src/persistence/validate'
import { adulthoodHour, advanceDescendants } from '../src/systems/dynasty'
import { counterLimits, recordTraitEvent } from '../src/systems/trait-events'
import { streamSeed } from '../src/world/generation-rng'
import { withLegacyChild } from './legacy-child'

const start = (seed = 7) => newGame({ name: '瑶', origin: 'warrior', seed, dynamicWorld: false })
const encode = (state: unknown) => JSON.stringify({ state, schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: '2026-01-02' })
function reload(state: GameState) {
  const result = decodeSave(encode(state))
  if (!result.ok) throw Error(result.error)
  return result.value.state
}
function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}
function fixtureSeed(rule: string, match: (roll: number) => boolean) {
  for (let seed = 1; seed <= 100; seed++) if (match(streamSeed(seed, 'trait/family-founder/' + rule + '/0') % 100)) return seed
  throw Error('没有找到测试种子')
}

describe('个人历练', () => {
  it('战斗里程碑失败后只能在下一阈值重试，读档不能重掷，最终获得且只记录一次', () => {
    const state = start(fixtureSeed('campaigns', n => n >= 65))
    const rng = state.rngState
    recordTraitEvent(state, state.player, 'victory', 49)
    expect(state.player.traitProgress?.milestones).toEqual({})
    recordTraitEvent(state, state.player, 'victory')
    expect(state.player.traits).toEqual([])
    expect(state.player.traitProgress?.milestones.campaigns).toBe(1)
    const copy = reload(state)
    recordTraitEvent(copy, copy.player, 'victory', 9)
    expect(copy.player.traitProgress?.milestones.campaigns).toBe(1)
    for (let i = 0; i < 100; i++) recordTraitEvent(copy, copy.player, 'victory')
    recordTraitEvent(state, state.player, 'victory', 200)
    expect(state.player).toEqual(copy.player)
    expect(state.player.traitProgress?.counters.victory).toEqual(counterLimits.get('victory'))
    const events = copy.history.filter(e => e.type === 'TraitGained')
    expect(events).toHaveLength(1)
    expect(events[0].text).toMatch(/瑶.*身经百战.*防御/)
    expect(copy.player.traits).toContainEqual({ id: 'veteran', source: 'experience', eventId: events[0].id, hour: 0 })
    expect(copy.rngState).toBe(rng)
    expect(reload(copy).player).toEqual(copy.player)
  })
  it('潜能训练引发获得事件，锻炼克服体弱不返还潜能且不补血、不漂移、不自动获得强健', () => {
    let state = start()
    state.player.traits = [{ id: 'frail', source: 'innate', hour: 0 }]
    state.location = { kind: 'town', nodeId: 'oak' }
    state.player.hp = 20
    state.gold = state.player.potential = 10000
    const original = structuredClone(state.player.stats)
    recordTraitEvent(state, state.player, 'physicalTraining', 8)
    expect(state.player.traits).toEqual([])
    expect(state.player.stats).toEqual(original)
    expect(state.player.hp).toBe(20)
    expect(state.player.potential).toBe(10000)
    expect(state.history.at(-1)?.type).toBe('TraitRemoved')
    for (let i = 0; i < 20; i++) {
      state = play(state, { type: 'TRAIN_STAT', stat: i % 2 ? 'STR' : 'AGI' })
      if (state.player.fatigue >= 100) state = play(state, { type: 'REST' })
    }
    expect(state.player.traits?.map(t => t.id)).toEqual(['diligent'])
    expect(state.history.filter(e => e.type === 'TraitGained')).toHaveLength(1)
  })
  it('负面事件只能发生一次，创伤前的休息不计，等候与同日多次休息不能刷康复', () => {
    let state = start(fixtureSeed('scars', n => n < 25))
    recordTraitEvent(state, state.player, 'recovery', 100)
    expect(state.player.traitProgress).toBeUndefined()
    recordTraitEvent(state, state.player, 'severe', 3)
    expect(state.player.traits?.[0]).toMatchObject({ id: 'trauma', source: 'event' })
    state = play(state, { type: 'WAIT', days: 7 })
    recordTraitEvent(state, state.player, 'recovery', 20)
    recordTraitEvent(state, state.player, 'recovery')
    expect(state.player.traitProgress?.counters.recovery).toBe(1)
    state.gold = 1000
    for (let i = 0; i < 11; i++) state = play(state, { type: 'REST' })
    expect(state.player.traits).toEqual([])
    state = reload(state)
    recordTraitEvent(state, state.player, 'severe', 20)
    expect(state.player.traits).toEqual([])
  })
  it('指定转化替换路痴，保留原有的其他特质并防止重复', () => {
    const state = start()
    state.player.traits = ['lost', 'alert', 'survivalist'].map(id => ({ id, hour: 0, source: 'innate' }))
    recordTraitEvent(state, state.player, 'journey', 44)
    expect(state.player.traits[0].id).toBe('lost')
    recordTraitEvent(state, state.player, 'journey', 99)
    expect(state.player.traits.map(t => t.id)).toEqual(['alert', 'survivalist', 'navigator'])
    expect(state.history.at(-1)?.type).toBe('TraitTransformed')
    expect(reload(state).player).toEqual(state.player)
    state.history.at(-1)!.subjectIds[3] = 'frail'
    expect(decodeSave(encode(state)).ok).toBe(false)
  })
  it.each([['trade','seasoned_trader'], ['theft','pickpocket'], ['social','friendly']] as const)('%s 每天至多一次，奖励属于本人', (trigger, id) => {
    const state = start()
    const npc = state.npcs.home_aran
    npc.traits = []
    for (let i = 0; i < 50; i++) recordTraitEvent(state, npc, trigger)
    expect(npc.traitProgress?.counters[trigger]).toBe(1)
    for (let i = 0; i < 31; i++) {
      state.worldHour += 24
      recordTraitEvent(state, npc, trigger)
    }
    expect(npc.traits.map(t => t.id)).toEqual([id])
    expect(npc.memory).toContain(npc.traits[0].eventId)
    expect(state.player.traitProgress).toBeUndefined()
  })
  it('解除陷阱、暗杀和濒死胜利分别产生对应经验，拒绝无效数量和死亡者', () => {
    const state = start()
    for (const trigger of ['danger','assassination','criticalVictory'] as TraitTrigger[]) {
      recordTraitEvent(state, state.player, trigger, Number.NaN)
      recordTraitEvent(state, state.player, trigger, -1)
      expect(state.player.traitProgress?.counters[trigger]).toBeUndefined()
      recordTraitEvent(state, state.player, trigger, 100)
    }
    expect(state.player.traits?.map(t => t.id)).toEqual(['alert','silent_killer','survivor'])
    state.player.alive = false
    recordTraitEvent(state, state.player, 'victory', 80)
    expect(state.player.traitProgress?.counters.victory).toBeUndefined()
  })
})

describe('特质存档与家族', () => {
  it('旧角色初始化为空，不重掷装备、物品、职业、属性、财富或性格', () => {
    const state = start()
    delete state.player.traits
    for (const npc of Object.values(state.npcs)) {
      delete npc.traits
      const max = derived(npc)
      npc.sp = max.maxSP
      npc.hp = max.maxHP
      npc.mp = max.maxMP
    }
    const copy = reload(state)
    expect(copy.player.traits).toEqual([])
    for (const npc of Object.values(copy.npcs)) expect(npc).toEqual({ ...state.npcs[npc.id], traits: [] })
  })
  it('错误来源、时间、事件、互斥、进度及未知特质不能导入，原存档不变', () => {
    const state = start()
    recordTraitEvent(state, state.player, 'victory', 70)
    const storage = { getItem: () => encode(state), setItem: vi.fn() }
    const first = state.player.traits![0]
    const innate = { id: 'robust', source: 'innate', hour: 0 }
    const changes = [
      { traits: [null] }, { traits: {} }, { traits: [innate, innate] }, { traits: [{ ...first, hour: -1 }] },
      { traits: [{ ...first, source: 'innate' }] }, { traits: [{ ...first, source: 'not_valid' }] },
      { traits: [{ ...first, eventId: 'event-1' }] }, { traits: [{ ...first, id: 'missing' }] },
      { traits: [innate, { ...innate, id: 'frail' }] }, { traits: [{ ...first, hour: 1 }] },
      ...[{ counters: { trade: -1 } }, { counters: { victory: 900 } }, { counters: { travel: 1 } },
        { milestones: { campaigns: 4 } }, { lastHours: { trade: 1 } }, { milestones: {} }].map(change =>
        ({ traitProgress: { ...state.player.traitProgress, ...change } })),
    ]
    expect(validateGameState(state)).toBe(true)
    for (const change of changes) {
      const bad = { ...state, player: { ...state.player, ...change } }
      expect(importSave('1', encode(bad), true, storage).ok).toBe(false)
    }
    expect(storage.setItem).not.toHaveBeenCalled()
  })
  it('已有成年子女的本人特质与进度跨代保留，退隐者保有自己的个人事件', () => {
    let state = start()
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: 'home_aran', nodeId: 'home', sinceHour: 0, lastContactDay: 0 }
    state = withLegacyChild(state, '小舟', 'mage')
    const heir = state.dynasty.children[0]
    state.worldHour = adulthoodHour(heir)
    advanceDescendants(state)
    const child = state.npcs[heir.id]
    recordTraitEvent(state, child, 'danger', 10)
    recordTraitEvent(state, child, 'victory', 17)
    recordTraitEvent(state, state.player, 'victory', 70)
    const next = play(play(state, { type: 'RETIRE' }), { type: 'SUCCEED', childId: heir.id })
    expect(next.player.traits).toEqual(child.traits)
    expect(next.player.traitProgress).toEqual(child.traitProgress)
    expect(next.npcs['family-founder'].traits).toEqual(state.player.traits)
    expect(next.dynasty.archives[0].actor.traits).toEqual(state.player.traits)
    expect(next.player.traits?.map(t => t.id)).toEqual(['alert'])
    expect(next.player.traitProgress?.counters.victory).toBe(17)
    expect(reload(next).player).toEqual(next.player)
  })
})
