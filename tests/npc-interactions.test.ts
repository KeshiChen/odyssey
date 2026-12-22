import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import { derived, random } from '../src/core/shared'
import type { Command, GameState, NpcAction } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { activeBounty } from '../src/systems/bounties'
import { actOnNpc, interactionError } from '../src/systems/npc-interactions'
import { latestIntel } from '../src/systems/npc-intelligence'
import { stealthPreview } from '../src/systems/stealth'
import { ASSAULT_FINE } from '../src/systems/town-fines'

const civilian = 'home_aran'
const wanted = 'home_bren'
const game = () => newGame({ seed: 42, name: '巡狩', origin: 'warrior', dynamicWorld: true })
function play(state: GameState, cmd: Command) {
  const next = dispatch(state, cmd)
  if (!next.ok) throw new Error(next.error)
  return next.state
}

function attempt(state: GameState, action: NpcAction, npcId = civilian, itemId?: string) {
  return play(state, { type: 'NPC_ACTION', action, npcId, itemId })
}

function turn(state: GameState, action: 'attack' | 'surrender' | 'escape', index = 0) {
  const actorId = state.player.id
  const combat = state.combat!
  combat.allies[0].atb = 100
  combat.readyQueue = [actorId]
  return play(state, { type: 'COMBAT_ACTION', actorId, action, targetId: combat.enemies[index].id })
}

function decode(state: GameState) {
  return decodeSave(JSON.stringify({
    schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: new Date().toISOString(), state,
  }))
}

function reload(state: GameState) {
  const saved = decode(state)
  if (!saved.ok) throw new Error(saved.error)
  return saved.value.state
}

function outstanding(state: GameState) {
  const debt = state.townFines?.home
  expect(debt).toMatchObject({ enforced: true, outstanding: ASSAULT_FINE })
  expect(debt!.incidents).toHaveLength(1)
  expect(state.history.filter(event => event.type === 'TownFineIssued')).toHaveLength(1)
}

function guardedAssault(state: GameState) {
  const [target, ...guards] = state.combat!.enemies
  expect(guards.length).toBeGreaterThanOrEqual(2)
  expect(guards.length).toBeLessThanOrEqual(5)
  expect(guards.every(unit => unit.enemyId === 'guard')).toBe(true)
  expect(new Set(state.combat!.enemies.map(unit => unit.id)).size).toBe(guards.length + 1)
  return target
}

describe('直接交战的因果与结算', () => {
  it('目标以自己的装备、体力和技能迎战，城卫同侧参战，受伤和投降不重记罚单', () => {
    const initial = game()
    const resident = initial.npcs[civilian]
    expect(activeBounty(initial, resident.id)).toBeUndefined()
    resident.equipment = { mainHand: 'iron_sword', body: 'leather', offHand: 'willow_buckler' }
    Object.assign(resident, { hp: 75, mp: 12, sp: 14, spells: ['spark'], skills: ['quick_shot'] })
    let state = attempt(initial, 'assault')
    outstanding(state)
    const target = guardedAssault(state)
    expect(target).toMatchObject({ ...derived(resident), name: resident.name, hp: 75, mp: 12, sp: 14,
      spells: resident.spells, skills: resident.skills, npcId: civilian })
    expect(target.enemyId).toBeUndefined()
    state = turn(state, 'attack')
    expect(state.npcs[civilian].hp).toBeLessThan(75)
    expect(state.npcs[civilian].hp).toBe(state.combat!.enemies[0].hp)
    state = reload(turn(state, 'surrender'))
    outstanding(state)
    expect(state.gold).toBe(initial.gold)
    expect(state.history.find(e => e.type === 'NpcAssault')?.battleSource).toEqual({
      type: 'assault', trigger: 'assault', wanted: false, npcId: civilian,
    })
  })

  it('卫兵仍在战斗时立刻处理死亡、丧偶和委托失败，不重复处理、不搜刮遗物', () => {
    const initial = game()
    const victim = initial.npcs[civilian]
    victim.hp = 1
    initial.houses.home = { purchasedHour: 0, storage: {} }
    initial.partner = { npcId: victim.id, nodeId: 'home', sinceHour: 0, lastContactDay: 0 }
    const quest = Object.values(initial.quests)[0]
    Object.assign(quest, { targetNpcId: victim.id, templateId: 'find_person', status: 'accepted',
      targetNodeId: 'home', issuerId: 'home_yin', acceptedHour: 0, deadlineHour: 96 })
    let state = turn(attempt(initial, 'assault'), 'attack')
    const guards = state.combat!.enemies.slice(1)
    expect(guards.every(unit => unit.hp > 0)).toBe(true)
    expect(state.npcs[civilian]).toMatchObject({ alive: false, status: 'dead', hp: 0 })
    expect(state.partner).toBeUndefined()
    expect(state.quests[quest.id].status).toBe('abandoned')
    expect(latestIntel(state, civilian)?.status).toBe('dead')
    state = play(state, { type: 'COMBAT_TICK' })
    for (const [index, guard] of guards.entries()) {
      expect(state.combat!.enemies[index + 1].id).toBe(guard.id)
      state.combat!.enemies[index + 1].hp = 1
      state = turn(state, 'attack', index + 1)
      expect(state.history.filter(e => e.type === 'NpcDied')).toHaveLength(1)
    }
    expect(state.combat).toBeUndefined()
    state = reload(state)
    expect(state.history.filter(e => e.type === 'NpcDied')).toHaveLength(1)
    expect(state.gold).toBe(initial.gold)
    expect(state.inventory).toEqual(initial.inventory)
    expect(state.npcs[civilian].equipment).toEqual(victim.equipment)
    expect(state.npcs[civilian].inventory).toEqual(victim.inventory)
    outstanding(state)
    expect(dispatch(state, { type: 'RECRUIT', npcId: civilian }).ok).toBe(false)
    advanceTime(state, 24 * 8)
    expect(state.npcs[civilian].alive).toBe(false)
  })

  it('逃跑失败与成功不增减罚款，重读后仍保留袭击来源并拒绝篡改', () => {
    let state = attempt(game(), 'assault')
    state.rngState = 15872
    state = turn(state, 'escape')
    expect(state.combat).toBeDefined()
    outstanding(state)
    state.rngState = 1
    state = reload(turn(state, 'escape'))
    expect(state.combat).toBeUndefined()
    outstanding(state)
    expect(state.npcs[civilian].alive).toBe(true)
    const source = state.history.find(event => event.type === 'NpcAssault')!.battleSource!
    source.npcId = 'missing'
    expect(decode(state).ok).toBe(false)
  })

  it.each(['surrender', 'escape'] as const)('关闭永久死亡时，%s 后倒下的队友仍可随队存读档', action => {
    const party = play(game(), { type: 'RECRUIT', npcId: civilian })
    expect(party.settings.permadeath).toBe(false)
    const state = attempt(party, 'assault', 'home_tovin')
    state.combat!.allies.find(unit => unit.id === civilian)!.hp = 0
    state.rngState = 1
    const after = reload(turn(state, action))
    expect(after.npcs[civilian]).toMatchObject({ hp: 1, alive: true, status: 'party' })
    expect(after.partyIds).toContain(civilian)
    outstanding(after)
  })

  it('主角战败仍欠款', () => {
    const state = attempt(game(), 'assault')
    state.combat!.allies[0].hp = 1
    state.combat!.enemies[0].atb = 100
    const after = play(state, { type: 'COMBAT_TICK' })
    expect(after.ending?.type).toBe('death')
    outstanding(reload(after))
  })

  it('单独与通缉对象交战，自动行动击杀后保留此前的独立债务，未领赏前不发钱', () => {
    let state = turn(attempt(game(), 'assault'), 'surrender')
    state.npcs[wanted].hp = 1
    const gold = state.gold
    state = attempt(state, 'assault', wanted)
    expect(state.combat!.enemies.map(e => e.npcId)).toEqual([wanted])
    state = play(state, { type: 'SET_AUTO_BATTLE', npcId: 'player', enabled: true })
    state.combat!.allies[0].atb = 100
    state = reload(play(state, { type: 'COMBAT_TICK' }))
    expect(state.gold).toBe(gold)
    expect(state.bounties?.[wanted].status).toBe('claimable')
    expect(state.history.filter(e => e.type === 'BountyClaimable')).toHaveLength(1)
    outstanding(state)
  })
})

describe('潜行行动由规则层校验和掷骰', () => {
  it.each([civilian, wanted])('暗杀成功仅消耗一次检定，直接处理死亡 %s', npcId => {
    const before = game()
    before.rngState = 1
    const expected = structuredClone(before)
    random(expected)
    const state = reload(attempt(before, 'assassinate', npcId))
    expect(state.rngState).toBe(expected.rngState)
    expect(state.combat).toBeUndefined()
    expect(state.townFines?.home).toBeUndefined()
    expect(state.npcs[npcId].status).toBe('dead')
    expect(state.history.filter(e => e.type === 'NpcDied')).toHaveLength(1)
    expect(state.gold).toBe(before.gold)
    if (npcId === wanted) expect(state.bounties?.[wanted].status).toBe('claimable')
    expect(dispatch(state, { type: 'NPC_ACTION', action: 'assassinate', npcId }).ok).toBe(false)
  })

  it.each(['theft', 'assassinate'] as const)('%s 失败仅一次检定，按此刻通缉状态决定是否有卫兵和罚款', action => {
    for (const npcId of [civilian, wanted]) {
      const initial = game()
      initial.npcs[npcId].inventory = { potion: 2 }
      initial.rngState = 15872
      const expected = structuredClone(initial)
      expect(random(expected) * 100).toBeGreaterThan(stealthPreview(initial, npcId, action)!.chance)
      const state = attempt(initial, action, npcId, action === 'theft' ? 'potion' : undefined)
      expect(state.rngState).toBe(expected.rngState)
      expect(state.combat?.source).toEqual({ type: 'assault', npcId, wanted: npcId === wanted, trigger: action })
      expect(state.inventory).toEqual(initial.inventory)
      expect(state.npcs[npcId].inventory).toEqual({ potion: 2 })
      expect(state.history.filter(e => e.type === 'StealthFailed')).toHaveLength(1)
      if (npcId === wanted) {
        expect(state.combat!.enemies).toHaveLength(1)
        expect(state.townFines?.home).toBeUndefined()
      } else {
        expect(guardedAssault(state).npcId).toBe(npcId)
        outstanding(state)
      }
    }
  })

  it('同伴潜行时物品仍逐件进入主角背包，续档后每次检定独立', () => {
    let state = play(game(), { type: 'RECRUIT', npcId: civilian })
    const npcId = 'home_tovin'
    state.npcs[npcId].inventory = { potion: 3 }
    state.rngState = 1
    expect(stealthPreview(state, npcId, 'theft')?.actorId).toBe(civilian)
    const companionBag = structuredClone(state.npcs[civilian].inventory)
    const original = state.inventory.potion
    const expected = structuredClone(state)
    for (let i = 1; i <= 2; i++) {
      random(expected)
      state = reload(attempt(state, 'theft', npcId, 'potion'))
      expect(state.rngState).toBe(expected.rngState)
      expect(state.history.at(-1)?.subjectIds[0]).toBe(civilian)
      expect(state.inventory.potion).toBe(original + i)
      expect(state.npcs[civilian].inventory).toEqual(companionBag)
      expect(state.npcs[npcId].inventory?.potion).toBe(3 - i)
      expect(state.townFines?.home).toBeUndefined()
    }
    const next = attempt(state, 'theft', npcId, 'potion')
    expect(next.combat?.source.type).toBe('assault')
    expect(next.npcs[npcId].inventory?.potion).toBe(1)
  })

  it('拒绝空包、已穿装备、任务物品及背包已满，检定之前就退出', () => {
    const state = game()
    const npc = state.npcs[civilian]
    npc.inventory = {}
    function reject(itemId: string) {
      const before = structuredClone(state)
      expect(actOnNpc(state, { type: 'NPC_ACTION', action: 'theft', npcId: npc.id, itemId })).toBeTruthy()
      expect(state).toEqual(before)
    }
    reject(npc.equipment.mainHand!)
    npc.inventory = { parcel: 1, potion: 0 }
    reject('parcel')
    reject('potion')
    npc.inventory = { potion: 1 }
    state.inventory = { grain: BALANCE.economy.capacity }
    reject('potion')
  })

  it('排除队友、外地、拘押、护送、营救及正在旅行的角色或玩家', () => {
    const state = game()
    expect(interactionError(state, 'missing')).toBeTruthy()
    expect(interactionError(state, 'oak_loran')).toBeTruthy()
    expect(interactionError(play(state, { type: 'RECRUIT', npcId: civilian }), civilian)).toBeTruthy()
    state.eventFlags['custody:home_aran'] = true
    expect(interactionError(state, civilian)).toBeTruthy()
    delete state.eventFlags['custody:home_aran']
    const contract = Object.values(state.quests)[0]
    for (const templateId of ['rescue', 'escort'] as const) {
      Object.assign(contract, { templateId, status: 'accepted', targetNpcId: civilian, escorting: true })
      expect(interactionError(state, civilian)).toBeTruthy()
    }
    contract.escorting = false
    expect(interactionError(state, civilian)).toBeUndefined()
    state.npcs[civilian].status = 'travel'
    expect(interactionError(state, civilian)).toBeTruthy()
    state.npcs[civilian].status = 'alive'
    state.travel = { path: ['home', 'oak'], segments: [], edgeIndex: 0, paused: 'town' }
    expect(interactionError(state, civilian)).toBeTruthy()
  })
})
