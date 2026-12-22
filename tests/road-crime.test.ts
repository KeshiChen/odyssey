import { afterEach, describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import rules from '../src/content/road-encounters.json'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState, NpcAction } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { activeBounty } from '../src/systems/bounties'
import { startCombat, startNpcCombat } from '../src/systems/combat'
import { changeWanted, wantedAt } from '../src/systems/law'
import { startNpcRoute } from '../src/systems/life'
import { interactionError } from '../src/systems/npc-interactions'
import { changeTownOwner, countryAt } from '../src/systems/politics'
import { jurisdictionNode } from '../src/systems/road-encounters'
import { theftItems } from '../src/systems/stealth'

const civilian = 'home_aran'
const wanted = 'home_bren'
const chance = rules.meetingChance
afterEach(() => { rules.meetingChance = chance })

function play(state: GameState, cmd: Command) {
  const next = dispatch(state, cmd)
  if (!next.ok) throw new Error(next.error)
  return next.state
}

// Opposite directions along a border road. At its midpoint 'home' has the
// stable tie-break, although the player left from 'willow'.
function crossing(npcId = civilian, dynamicWorld = true) {
  const state = newGame({ seed: 42, name: '远行者', origin: 'warrior', dynamicWorld })
  state.quests = {}
  state.location = { kind: 'town', nodeId: 'willow' }
  state.recentTown = 'willow'
  state.discovered.push('willow')
  rules.meetingChance = 1
  state.rngState = 15872
  expect(startNpcRoute(state, state.npcs[npcId], 'willow', 'travel')).toBe(true)
  const result = play(state, { type: 'TRAVEL_TO', nodeId: 'home' })
  expect(result.travel?.meeting).toMatchObject({ npcId, kind: 'meeting', from: 'willow', to: 'home', jurisdictionId: 'home' })
  return result
}

function attempt(state: GameState, action: NpcAction) {
  return play(state, { type: 'NPC_ACTION', npcId: state.travel!.meeting!.npcId, action, itemId: 'potion' })
}

function turn(state: GameState, action: 'attack' | 'escape' | 'surrender') {
  const actorId = state.player.id
  state.combat!.allies[0].atb = 100
  state.combat!.readyQueue = [actorId]
  return play(state, { type: 'COMBAT_ACTION', action, actorId, targetId: state.combat!.enemies[0].id })
}

function decode(state: GameState) {
  return decodeSave(JSON.stringify({
    schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: new Date().toISOString(), state,
  }))
}

describe('旅途交战与执法', () => {
  it('按所处半段选择辖区，正中交会时与行进方向无关', () => {
    expect(jurisdictionNode('willow', 'home', 23, 48)).toBe('willow')
    expect(jurisdictionNode('willow', 'home', 25, 48)).toBe('home')
    expect(jurisdictionNode('willow', 'home', 24, 48)).toBe(jurisdictionNode('home', 'willow', 24, 48))
  })

  it('在路上迎战真实旅人，按辖区通缉一次，不派城卫、不罚城款、不扣城镇治安', () => {
    const before = crossing()
    const npc = before.npcs[civilian]
    expect(activeBounty(before, civilian)).toBeUndefined()
    const owner = countryAt(before, 'home')!.id
    const { assaultSeverity, assaultReputationLoss } = BALANCE.townJustice
    let state = attempt(before, 'assault')
    expect(state.combat!.enemies).toHaveLength(1)
    expect(state.combat!.enemies[0]).toMatchObject({
      ...derived(npc), npcId: npc.id, hp: npc.hp, mp: npc.mp, sp: npc.sp, skills: npc.skills, spells: npc.spells,
    })
    expect(state.combat!.source).toMatchObject({ road: { from: 'willow', to: 'home', jurisdictionId: 'home' } })
    expect(state.location).toEqual(before.location)
    expect(wantedAt(state, 'home')).toBe(assaultSeverity)
    expect(wantedAt(state, 'willow')).toBe(0)
    expect(state.politics!.countryReputation[owner]).toBe(-assaultReputationLoss)
    expect(state.politics!.towns).toEqual(before.politics!.towns)
    expect(state.townFines).toEqual(before.townFines)
    expect(Object.values(state.politics!.cases)).toMatchObject([{ countryId: owner, nodeId: 'home', discovered: true }])
    state = turn(state, 'attack')
    const hp = state.combat!.enemies[0].hp
    expect(hp).toBeLessThan(npc.hp)
    state.rngState = 1
    state = turn(state, 'escape')
    expect(state.npcs[civilian].hp).toBe(hp)
    expect(state.npcs[civilian].status).toBe('travel')
    expect(state.npcs[civilian].activity!.arrivalHour).toBe(npc.activity!.arrivalHour! + BALANCE.time.battle)
    expect(state.travel?.meeting?.kind).toBe('resolved')
    expect(dispatch(state, { type: 'NPC_ACTION', action: 'assault', npcId: civilian }).ok).toBe(false)
    state = play(state, { type: 'CONTINUE_TRAVEL' })
    expect(state.npcs[civilian].nodeId).toBe('willow')
    expect(state.location).toEqual({ kind: 'town', nodeId: 'home' })
    expect(state.history.filter(e => e.type === 'CrimeDiscovered')).toHaveLength(1)
    expect(decode(state).ok).toBe(true)
    state.history.find(e => e.type === 'NpcAssault')!.battleSource!.road!.jurisdictionId = 'iron'
    expect(decode(state).ok).toBe(false)
  })

  it('关闭动态世界仍有区域通缉，途中投降不抹去违法记录', () => {
    const initial = crossing(civilian, false)
    const state = turn(attempt(initial, 'assault'), 'surrender')
    expect(state.wanted.river).toBe(BALANCE.townJustice.assaultSeverity)
    expect(state.wanted.west).toBe(0)
    expect(state.npcs[civilian].alive).toBe(true)
    expect(state.travel?.meeting?.kind).toBe('resolved')
    expect(state.gold).toBe(initial.gold)
    expect(decode(play(state, { type: 'CONTINUE_TRAVEL' })).ok).toBe(true)
  })

  it('按袭击时的实际领土记案，易主不会转移旧案', () => {
    const initial = crossing()
    const oldOwner = countryAt(initial, 'home')!.id
    const newOwner = countryAt(initial, 'willow')!.id
    expect(changeTownOwner(initial, 'home', newOwner)).toBe(true)
    const state = attempt(initial, 'assault')
    expect(changeTownOwner(state, 'home', oldOwner)).toBe(true)
    expect(wantedAt(state, 'home')).toBe(0)
    expect(wantedAt(state, 'willow')).toBe(BALANCE.townJustice.assaultSeverity)
    expect(Object.values(state.politics!.cases)).toMatchObject([{ countryId: newOwner, nodeId: 'home' }])
  })

  it('公路上不会派卫兵，但累积通缉照常触发进城拦截', () => {
    const initial = crossing()
    changeWanted(initial, 'river', 30, 'home')
    const state = attempt(initial, 'assault')
    expect(state.guard).toBeUndefined()
    expect(state.combat!.enemies).toHaveLength(1)
    const entered = play(turn(state, 'surrender'), { type: 'CONTINUE_TRAVEL' })
    expect(entered.guard?.to).toBe('home')
    expect(entered.travel?.paused).toBe('guard')
    expect(entered.travel?.meeting).toBeUndefined()
  })

  it.each(['theft', 'assassinate'] as const)('%s 失手转为同一条路上袭击，通缉目标保留豁免', action => {
    for (const id of [civilian, wanted]) {
      const initial = crossing(id)
      initial.npcs[id].inventory = { potion: 2 }
      initial.rngState = 15872
      const state = attempt(initial, action)
      expect(state.npcs[id].inventory).toEqual(initial.npcs[id].inventory)
      expect(state.inventory).toEqual(initial.inventory)
      expect(state.combat!.source).toMatchObject({ type: 'assault', trigger: action, wanted: id === wanted })
      expect(state.combat!.enemies).toHaveLength(1)
      expect(state.history.filter(e => e.type === 'StealthFailed')).toHaveLength(1)
      expect(state.history.filter(e => e.type === 'NpcAssault')).toHaveLength(1)
      expect(state.townFines).toEqual(initial.townFines)
      expect(wantedAt(state, 'home')).toBe(id === wanted ? 0 : BALANCE.townJustice.assaultSeverity)
    }
  })

  it.each(['assault', 'assassinate'] as const)('%s 击杀通缉旅人保留签发城镇，抵达后仅能领取一次', action => {
    const initial = crossing(wanted)
    const record = activeBounty(initial, wanted)!
    expect(record.townId).toBe('home')
    initial.rngState = 1
    initial.npcs[wanted].hp = 1
    let state = attempt(initial, action)
    if (action === 'assault') state = turn(state, 'attack')
    expect(state.combat).toBeUndefined()
    expect(state.npcs[wanted]).toMatchObject({ alive: false, status: 'dead' })
    expect(state.npcs[wanted].activity).toBeUndefined()
    expect(state.travel!.meeting!.kind).toBe('resolved')
    expect(state.bounties![wanted]).toMatchObject({ townId: record.townId, status: 'claimable' })
    expect(state.gold).toBe(initial.gold)
    expect(state.politics!.cases).toEqual(initial.politics!.cases)
    expect(state.history.filter(e => e.type === 'BountyClaimable')).toHaveLength(1)
    state = play(state, { type: 'CONTINUE_TRAVEL' })
    const claim = { type: 'CLAIM_BOUNTY', bountyId: record.id } as const
    const paid = play(state, claim)
    expect(paid.gold).toBe(state.gold + record.rewardGold)
    expect(dispatch(paid, claim).ok).toBe(false)
    expect(decode(paid).ok).toBe(true)
  })

  it('暗杀普通旅人成功时无罚款和战斗，伤亡不会回滚', () => {
    const initial = crossing()
    initial.rngState = 1
    const state = attempt(initial, 'assassinate')
    expect(state.combat).toBeUndefined()
    expect(state.politics!.cases).toEqual(initial.politics!.cases)
    expect(state.townFines).toEqual(initial.townFines)
    expect(state.alignment).toBe(-BALANCE.npcActions.assassinationAlignmentLoss)
    expect(play(state, { type: 'CONTINUE_TRAVEL' }).npcs[civilian].alive).toBe(false)
  })

  it('只可向已交会者行动，偷窃只转移背包中的单件物品，不得远程发起战斗或救援', () => {
    const initial = crossing()
    initial.rngState = 1
    initial.npcs[civilian].inventory = { potion: 2 }
    initial.npcs[wanted].inventory = { potion: 1 }
    expect(theftItems(initial, civilian)).toEqual([['potion', 2]])
    expect(theftItems(initial, wanted)).toEqual([])
    expect(interactionError(initial, wanted)).toBeTruthy()
    expect(dispatch(initial, { type: 'NPC_ACTION', npcId: wanted, action: 'assault' }).ok).toBe(false)
    expect(startNpcCombat(initial, wanted, { type: 'assault', npcId: wanted, wanted: true, trigger: 'assault' })).toBeTruthy()
    expect(startCombat(initial, ['bandit'], { type: 'roadRescue', npcId: civilian })).toBeTruthy()
    expect(initial.combat).toBeUndefined()
    const state = attempt(initial, 'theft')
    expect(state.inventory.potion).toBe(initial.inventory.potion + 1)
    expect(state.npcs[civilian].inventory!.potion).toBe(1)
    expect(state.npcs[civilian].equipment).toEqual(initial.npcs[civilian].equipment)
    expect(state.combat).toBeUndefined()
    expect(state.history.filter(e => e.type === 'TheftSucceeded')).toHaveLength(1)
    expect(wantedAt(state, 'home')).toBe(0)
  })
})
