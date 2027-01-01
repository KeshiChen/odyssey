import { describe, expect, it, vi } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import type { CharacterCreationBuild, Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, importSave, SCHEMA_VERSION } from '../src/persistence/save'
import { adulthoodHour, FAMILY, welcomeChildren } from '../src/systems/childhood'
import { advanceDescendants } from '../src/systems/dynasty'
import { recordTraitEvent } from '../src/systems/trait-events'

function start(build: CharacterCreationBuild = {
  attributeBonuses: { STR: 10, AGI: 0, INT: 0, SPI: 0 },
  traitIds: ['frail'],
}) {
  return newGame({ name: '知秋', origin: 'warrior', seed: 7, dynamicWorld: false, build })
}

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

function encode(state: unknown) {
  return JSON.stringify({ schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: '2026-01-01', state })
}

function reload(state: GameState) {
  const result = decodeSave(encode(state))
  if (!result.ok) throw Error(result.error)
  return result.value.state
}

function family() {
  let state = start()
  state.houses.home = { purchasedHour: 0, storage: {} }
  state.partner = { npcId: 'home_aran', nodeId: 'home', sinceHour: 0, lastContactDay: 0 }
  state.worldHour = FAMILY.gestation
  state.dynasty.pregnancy = { parentId: 'family-founder', coParentId: 'home_aran',
    homeNodeId: 'home', conceivedHour: 0, dueHour: state.worldHour }
  welcomeChildren(state)
  for (const child of state.dynasty.children) {
    state = apply(state, { type: 'NAME_CHILD', childId: child.id, name: child.name, focus: 'AGI' })
  }
  state.worldHour = adulthoodHour(state.dynasty.children[0])
  advanceDescendants(state)
  state.player.potential = 89
  state.npcs[state.dynasty.children[0].id].potential = 47
  return state
}

function succeed(state: GameState) {
  return apply(apply(state, { type: 'RETIRE' }), { type: 'SUCCEED', childId: state.dynasty.children[0].id })
}

describe('初代角色构筑存档', () => {
  it('训练超过初始分配上限、体弱康复后仍以原始构筑校验，康复不返还潜能', () => {
    let state = reload(start())
    const initial = structuredClone(state.player.startingBuild)
    const strength = state.player.stats.STR
    expect(state.player.traits).toEqual([{ id: 'frail', source: 'character_creation', hour: 0 }])
    state.location = { kind: 'town', nodeId: 'oak' }
    state.gold = state.player.potential = 500
    state = apply(state, { type: 'TRAIN_STAT', stat: 'STR' })
    expect(state.player.stats.STR).toBe(strength + 1)
    const potential = state.player.potential
    recordTraitEvent(state, state.player, 'physicalTraining', 7)
    expect(state.player.traits).toEqual([])
    expect(state.player.potential).toBe(potential)
    const copy = reload(state)
    expect(copy.player).toEqual(state.player)
    expect(copy.player.startingBuild).toEqual(initial)
    const forged = { ...copy, player: { ...copy.player, traitProgress: undefined } }
    expect(decodeSave(encode(forged)).ok).toBe(false)
    copy.history = copy.history.filter(event => event.type !== 'TraitRemoved')
    expect(decodeSave(encode(copy)).ok).toBe(false)
  })

  it('创建特质不能重复获得，后天新增、转化可超过初始数量上限并保留来源', () => {
    const state = start({
      attributeBonuses: { STR: 2, AGI: 0, INT: 0, SPI: 0 },
      traitIds: ['glass_cannon', 'generous', 'survivalist', 'alert', 'friendly', 'lost'],
    })
    recordTraitEvent(state, state.player, 'danger', 10)
    recordTraitEvent(state, state.player, 'journey', 60)
    recordTraitEvent(state, state.player, 'victory', 70)
    const copy = reload(state)
    expect(copy.player).toEqual(state.player)
    const traits = copy.player.traits!
    expect(traits.map(t => t.id)).toEqual(['glass_cannon', 'generous', 'survivalist', 'alert', 'friendly', 'navigator', 'veteran'])
    expect(traits.slice(0, 5).every(t => t.source === 'character_creation')).toBe(true)
    expect(traits.slice(5).every(t => t.source === 'experience' && t.eventId)).toBe(true)
    expect(copy.player.startingBuild?.traitIds).toContain('lost')
  })

  it('非法来源、身份、时刻、特质与预算均拒绝导入，原存档不被覆盖', () => {
    const state = start()
    state.worldHour = 12
    const { player } = state
    const original = encode(state)
    const storage = { getItem: () => original, setItem: vi.fn() }
    const build = player.startingBuild!
    const trait = player.traits![0]
    const changes = [
      { startingBuild: undefined }, { startingBuild: null }, { traits: [] },
      { traits: [{ ...trait, hour: 1 }] }, { traits: [{ ...trait, source: 'innate' }] },
      { traits: [{ ...trait, eventId: 'forged' }] }, { traits: [trait, trait] },
      { startingBuild: { ...build, origin: 'mage' } },
      { startingBuild: { ...build, attributeBonuses: { ...build.attributeBonuses, INT: 2 } } },
      { startingBuild: { ...build, remainingPoints: 200 } },
      ...['robust', 'veteran', 'missing'].map(id => ({
        startingBuild: { ...build, traitIds: ['frail', id] }, traits: [trait, { ...trait, id }],
      })),
    ]
    expect(decodeSave(original).ok).toBe(true)
    for (const change of changes) {
      const raw = encode({ ...state, player: { ...player, ...change } })
      expect(importSave('1', raw, true, storage).ok, JSON.stringify(change)).toBe(false)
    }
    const npc = state.npcs.home_aran
    npc.hp = npc.mp = npc.sp = 1
    npc.traits = [trait]
    expect(importSave('1', encode(state), true, storage).ok).toBe(false)
    Object.assign(npc, { startingBuild: build })
    expect(importSave('1', encode(state), true, storage).ok).toBe(false)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('子女保留成长方向、属性、技能和潜能，只有初代退隐者与生平档案保留构筑', () => {
    const state = family()
    const child = state.dynasty.children[0]
    const heir = state.npcs[child.id]
    const next = reload(succeed(state))
    expect(next.player.startingBuild).toBeUndefined()
    expect(next.player).toMatchObject({
      stats: heir.stats, potential: 47, equipment: heir.equipment, traits: heir.traits,
      skills: heir.skills, spells: heir.spells, stealthLevel: heir.stealthLevel, trapTraining: heir.trapTraining,
    })
    expect(next.dynasty.children[0].upbringing).toEqual(child.upbringing)
    expect(next.dynasty.children[0].upbringing?.focus).toBe('AGI')
    const elder = next.npcs['family-founder']
    const archive = next.dynasty.archives[0].actor
    for (const actor of [elder, archive]) {
      expect(actor).toMatchObject({ startingBuild: state.player.startingBuild, traits: state.player.traits,
        equipment: state.player.equipment, potential: 89 })
    }
    expect(elder.inventory).toEqual(state.inventory)
    recordTraitEvent(next, elder, 'physicalTraining', 8)
    const copy = reload(next)
    expect(copy.npcs['family-founder'].traits).toEqual([])
    expect(copy.dynasty.archives[0].actor.traits).toEqual(state.player.traits)
  })

  it('拒绝篡改退隐者、档案、子女和继任者的构筑记录', () => {
    const state = reload(succeed(family()))
    const build = state.npcs['family-founder'].startingBuild!
    const replacement = { ...build, attributeBonuses: { ...build.attributeBonuses, STR: 9 } }
    const targets: ((state: GameState) => object)[] = [
      s => s.npcs['family-founder'], s => s.dynasty.archives[0].actor,
      s => s.player, s => s.dynasty.children[0].upbringing!,
    ]
    for (const target of targets) {
      const bad = structuredClone(state)
      Object.assign(target(bad), { startingBuild: replacement })
      expect(decodeSave(encode(bad)).ok).toBe(false)
    }
  })
})
