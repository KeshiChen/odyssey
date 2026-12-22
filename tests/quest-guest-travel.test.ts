import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import { questGuests } from '../src/core/quest-guests'
import type { Command, GameState, Quest } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { travelQuote } from '../src/systems/travel'
import { worldNodes } from '../src/world/access'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}：${result.error}`)
  return result.state
}

function prepareAdventurer(state: GameState) {
  // Keep the scenario focused on travel and handoff while using the real ATB controls.
  state.player.stats.STR = 65
  state.player.stats.AGI = 50
  state.gold = 1000
  return state
}

function addOffer(state: GameState, type: 'escort' | 'rescue', targetNodeId: string, guestId: string, risk = 1) {
  const originNodeId = state.location.nodeId
  const issuer = Object.values(state.npcs).find(npc => npc.nodeId === originNodeId && !npc.recruitable && npc.id !== guestId)!
  const quest: Quest = {
    id: `quest-${state.nextQuestId++}`, templateId: type, originNodeId, targetNodeId,
    issuerId: issuer.id, targetNpcId: guestId, targetFloor: type === 'rescue' ? 1 : undefined,
    title: '临时旅伴', description: '护送至约定地点。', quantity: 1, progress: 0, status: 'offered',
    offerExpiryHour: state.worldHour + 7 * 24, risk, illegal: false, discovered: false,
    settled: false, rewardGold: 20, rewardXP: 10, reimbursement: 0,
  }
  state.quests[quest.id] = quest
  return quest
}

function expectGuests(state: GameState, ids: string[]) {
  expect(questGuests(state).map(npc => npc.id).sort()).toEqual([...ids].sort())
  for (const id of ids) {
    expect(state.npcs[id]).toMatchObject({ nodeId: state.location.nodeId, status: 'alive', alive: true })
    expect(state.partyIds).not.toContain(id)
  }
}

function winBattle(state: GameState) {
  for (let step = 0; state.combat && step < 250; step++) {
    const actorId = state.combat.readyQueue[0]
    const targetId = state.combat.enemies.find(enemy => enemy.hp > 0 && !enemy.fled)?.id
    state = play(state, actorId ? { type: 'COMBAT_ACTION', action: 'attack', actorId, targetId } : { type: 'COMBAT_TICK' })
  }
  expect(state.combat).toBeUndefined()
  expect(state.ending).toBeUndefined()
  return state
}

function continueRoad(state: GameState) {
  return play(state, { type: state.travel?.paused === 'encounter' ? 'PEACE_TRAVEL' : 'CONTINUE_TRAVEL' })
}

function travel(state: GameState, nodeId: string, ids: string[], expectEscortBattle = false) {
  state = play(state, { type: 'TRAVEL_TO', nodeId })
  let sawEscortBattle = false
  for (let step = 0; state.travel && step < 40; step++) {
    expectGuests(state, ids)
    if (state.combat) {
      if (state.combat.source.type === 'escort') sawEscortBattle = true
      expect(state.combat.allies.filter(unit => unit.questGuest).map(unit => unit.id)).toEqual(expect.arrayContaining(ids))
      state = winBattle(state)
    } else state = continueRoad(state)
  }
  expect(sawEscortBattle).toBe(expectEscortBattle)
  expect(state.location.nodeId).toBe(nodeId)
  expect(state.travel).toBeUndefined()
  expectGuests(state, ids)
  return state
}

function roundTripSave(state: GameState) {
  const values = new Map<string, string>()
  const storage = {
    setItem: (key: string, value: string) => { values.set(key, value) },
    getItem: (key: string) => values.get(key) ?? null,
  }
  const saved = saveGame('1', state, false, storage)
  if (!saved.ok) throw new Error(saved.error)
  const loaded = loadGame('1', storage)
  if (!loaded.ok) throw new Error(loaded.error)
  return loaded.value.state
}

describe('临时同行者的旅行与交接', () => {
  it('中停、过夜、存档及离开重返均保留两位护送对象，逐个交接并只结案一次', () => {
    let state = prepareAdventurer(newGame({ name: '寻路人', origin: 'warrior', seed: 91 }))
    // Reach the weekly resident scheduling boundary during the intermediate overnight stop.
    state = play(state, { type: 'WAIT', days: 4 })
    // Allow time for the return detour and for the second escort before filing the first report.
    const first = addOffer(state, 'escort', 'oak', 'home_aran', 5)
    const second = addOffer(state, 'escort', 'port', 'home_tovin')
    const both = ['home_aran', 'home_tovin']
    state = play(state, { type: 'ACCEPT_QUEST', questId: first.id })
    state = play(state, { type: 'ACCEPT_QUEST', questId: second.id })
    state = play(state, { type: 'TRAVEL_TO', nodeId: 'port' })
    for (let segment = 0; state.travel?.paused === 'encounter' && segment < 8; segment++) {
      expectGuests(state, both)
      state = continueRoad(state)
    }
    expect(state.location.nodeId).toBe('oak')
    expect(state.combat?.source.type).toBe('escort')
    expect(state.combat?.allies.filter(unit => unit.questGuest).map(unit => unit.id)).toEqual(expect.arrayContaining(both))
    state = winBattle(state)
    state = roundTripSave(state)
    expectGuests(state, both)
    expect(state.travel?.paused).toBe('town')
    expect(state.quests[first.id]).toMatchObject({ status: 'accepted', escorting: true, handoffReady: true })
    expect(state.quests[second.id].handoffReady).toBeUndefined()
    const beforeNight = state.worldHour
    state = play(state, { type: 'WAIT', days: 1 })
    expect(state.worldHour).toBe(beforeNight + 24)
    expect(beforeNight).toBeLessThan(7 * 24)
    expect(state.worldHour).toBeGreaterThanOrEqual(7 * 24)
    expectGuests(state, both)
    state = play(state, { type: 'RETREAT_TRAVEL' })
    state = roundTripSave(state)
    expectGuests(state, both)
    expect(state.quests[first.id].handoffReady).toBe(true)

    const abandoned = play(state, { type: 'ABANDON_QUEST', questId: first.id })
    expectGuests(abandoned, ['home_tovin'])
    expect(abandoned.quests[first.id]).toMatchObject({ status: 'abandoned', settled: true })
    expect(abandoned.quests[first.id].handoffReady).toBeUndefined()
    expect(dispatch(abandoned, { type: 'QUEST_OBJECTIVE', questId: first.id }).ok).toBe(false)

    state = travel(state, 'home', both)
    expect(dispatch(state, { type: 'QUEST_OBJECTIVE', questId: first.id }).ok).toBe(false)
    state = travel(state, 'oak', both)
    expect(dispatch(state, { type: 'QUEST_OBJECTIVE', questId: second.id }).ok).toBe(false)
    state = play(state, { type: 'QUEST_OBJECTIVE', questId: first.id })
    expectGuests(state, ['home_tovin'])
    expect(state.npcs.home_aran.nodeId).toBe('oak')
    expect(state.quests[first.id].status).toBe('objectiveComplete')
    state = travel(state, 'port', ['home_tovin'], true)
    state = play(state, { type: 'QUEST_OBJECTIVE', questId: second.id })
    expectGuests(state, [])
    expect(state.npcs.home_tovin.nodeId).toBe('port')
    state = travel(state, 'home', [])
    for (const quest of [first, second]) {
      state = play(state, { type: 'REPORT_QUEST', questId: quest.id })
      expect(state.quests[quest.id]).toMatchObject({ status: 'reported', settled: true })
      expect(dispatch(state, { type: 'REPORT_QUEST', questId: quest.id }).ok).toBe(false)
    }
  })

  it('随机世界中脱离地城仍同时护送救援对象和旅客，救援对象交接后旅客继续同行', () => {
    let state = prepareAdventurer(newGame({ name: '逐路者', origin: 'warrior', seed: 62, worldMode: 'random', worldSize: 'small', worldSeed: 123 }))
    expect(state.worldSimulation).toBeDefined()
    const origin = state.world!.startNodeId
    const destination = state.world!.starterDelivery.targetNodeId
    const cave = Object.values(worldNodes(state)).filter(node => node.kind === 'dungeon')
      .map(node => ({ id: node.id, route: travelQuote(state, node.id) }))
      .filter(candidate => candidate.route && !candidate.route.blocked && !candidate.route.path.includes(destination))
      .sort((first, second) => first.route!.hours - second.route!.hours)[0]
    expect(cave).toBeDefined()
    const traveler = Object.values(state.npcs).find(npc => npc.nodeId === origin && npc.recruitable)!
    const captive = Object.values(state.npcs).find(npc => npc.nodeId === destination && npc.recruitable)!
    const escort = addOffer(state, 'escort', destination, traveler.id)
    const rescue = addOffer(state, 'rescue', cave.id, captive.id)
    state = play(state, { type: 'ACCEPT_QUEST', questId: escort.id })
    state = play(state, { type: 'ACCEPT_QUEST', questId: rescue.id })
    state = travel(state, cave.id, [traveler.id])
    state = play(state, { type: 'ENTER_DUNGEON' })
    state = play(state, { type: 'QUEST_OBJECTIVE', questId: rescue.id })
    const both = [traveler.id, captive.id]
    expect(state.combat?.source).toMatchObject({ type: 'quest', questId: rescue.id })
    expect(state.combat?.allies.filter(unit => unit.questGuest).map(unit => unit.id)).toEqual(expect.arrayContaining(both))
    state = winBattle(state)
    expectGuests(state, both)
    state = play(state, { type: 'INTERACT' })
    expect(state.location).toEqual({ kind: 'dungeon', nodeId: cave.id })
    expect(state.quests[rescue.id]).toMatchObject({ status: 'accepted', escorting: true, handoffReady: true })
    state = roundTripSave(state)
    expectGuests(state, both)
    expect(dispatch(state, { type: 'QUEST_OBJECTIVE', questId: rescue.id }).ok).toBe(false)
    state = travel(state, origin, both)
    const abandoned = play(state, { type: 'ABANDON_QUEST', questId: rescue.id })
    expectGuests(abandoned, [traveler.id])
    expect(abandoned.quests[rescue.id].handoffReady).toBeUndefined()
    expect(abandoned.npcs[captive.id]).toMatchObject({ status: 'travel', nodeId: origin })
    expect(abandoned.npcs[captive.id].activity?.path?.at(-1)).toBe(captive.homeNodeId)
    expect(dispatch(state, { type: 'REPORT_QUEST', questId: rescue.id }).ok).toBe(false)
    state = play(state, { type: 'QUEST_OBJECTIVE', questId: rescue.id })
    expectGuests(state, [traveler.id])
    expect(state.npcs[captive.id].nodeId).toBe(origin)
    state = play(state, { type: 'REPORT_QUEST', questId: rescue.id })
    expect(dispatch(state, { type: 'REPORT_QUEST', questId: rescue.id }).ok).toBe(false)
    state = travel(state, destination, [traveler.id], true)
    state = play(state, { type: 'QUEST_OBJECTIVE', questId: escort.id })
    expectGuests(state, [])
  })
})
