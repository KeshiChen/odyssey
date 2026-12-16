import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import { moveQuestGuests } from '../src/core/quest-guests'
import type { Command, GameState, QuestType } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { recordViolation, wantedAt } from '../src/systems/law'
import { countryAt } from '../src/systems/politics'
import { finishEscort, offeredQuests, questDurationHours, refreshOffers } from '../src/systems/quests'
import { storyTrails } from '../src/systems/stories'
import { worldEdge, worldNode } from '../src/world/access'

function generated(worldSeed = 123) {
  return newGame({ name: '逐路者', origin: 'warrior', seed: 62, worldMode: 'random', worldSize: 'small', worldSeed })
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

function travel(state: GameState, nodeId: string) {
  state = play(state, { type: 'TRAVEL_TO', nodeId })
  for (let step = 0; state.travel && step < 10; step++) {
    state = play(state, { type: state.travel.paused === 'encounter' ? 'PEACE_TRAVEL' : 'CONTINUE_TRAVEL' })
  }
  expect(state.location.nodeId).toBe(nodeId)
  expect(state.travel).toBeUndefined()
  return state
}

describe('随机世界委托', () => {
  it('以真实驿信完成安全往返、交货和结案，奖励仅结算一次', () => {
    let state = generated()
    const { originNodeId, targetNodeId, rewardGold } = state.world!.starterDelivery
    const startingGold = state.gold
    expect(state.location.nodeId).toBe(originNodeId)
    expect(worldEdge(state, originNodeId, targetNodeId)?.risk).toBe(0)
    const quest = offeredQuests(state).find(entry => entry.templateId === 'delivery' && entry.targetNodeId === targetNodeId)!
    expect(quest.title).toContain(worldNode(state, targetNodeId).name)
    expect(quest.rewardGold).toBe(rewardGold)
    state = play(state, { type: 'ACCEPT_QUEST', questId: quest.id })
    expect(state.quests[quest.id].deadlineHour).toBe(state.worldHour + questDurationHours(quest, state))
    expect(state.questItems[quest.id].itemId).toBe('parcel')
    state = travel(state, targetNodeId)
    state = play(state, { type: 'DELIVER_QUEST_ITEM', questId: quest.id })
    expect(state.questItems[quest.id]).toBeUndefined()
    state = travel(state, originNodeId)
    state = play(state, { type: 'REPORT_QUEST', questId: quest.id })
    expect(state.quests[quest.id].status).toBe('reported')
    expect(state.gold).toBeGreaterThan(startingGold)
    expect(dispatch(state, { type: 'REPORT_QUEST', questId: quest.id }).ok).toBe(false)
  })

  it('普通、黑市和地牢委托只索引当前的城镇、居民、库存与实际楼层', () => {
    const observed = new Set<QuestType>()
    for (const seed of [17, 62, 123, 231, 900]) {
      const state = generated(seed)
      const snapshot = state.world!
      for (const quest of Object.values(state.quests)) {
        observed.add(quest.templateId)
        expect(snapshot.nodes[quest.originNodeId]?.facilities).toContain(quest.illegal ? 'blackmarket' : 'tavern')
        expect(snapshot.nodes[quest.targetNodeId]).toBeDefined()
        expect(state.npcs[quest.issuerId]?.nodeId).toBe(quest.originNodeId)
        if (quest.targetNpcId) expect(state.npcs[quest.targetNpcId]?.alive).toBe(true)
        if (quest.templateId === 'purchase') {
          expect(state.marketState[quest.targetNodeId]?.[quest.itemId!] ?? 0).toBeGreaterThanOrEqual(quest.quantity)
        }
        if (quest.templateId === 'hunt' || quest.templateId === 'retrieve' || quest.templateId === 'rescue') {
          const layout = snapshot.dungeons[quest.targetNodeId]?.[quest.targetFloor! - 1]
          expect(layout).toBeDefined()
          if (quest.templateId !== 'rescue') {
            expect(layout?.rows.join('')).toContain(quest.templateId === 'hunt' ? 'H' : 'Q')
          }
        }
      }
    }
    expect([...observed]).toEqual(expect.arrayContaining([
      'delivery', 'purchase', 'hunt', 'retrieve', 'escort', 'find_person', 'collect_debt', 'capture', 'rescue', 'contraband',
    ]))
  })

  it('只向随机世界的神殿登记巡礼，可完成界门传承', () => {
    let state = generated()
    const trails = storyTrails(state)
    expect(trails.map(trail => trail.story).every(story => story === 'spirit')).toBe(true)
    expect(trails.length).toBeGreaterThan(0)
    for (const trail of trails) {
      const nodeId = trail.nodeId!
      expect(worldNode(state, nodeId).facilities).toContain('temple')
      state.location = { kind: 'town', nodeId }
      state.recentTown = nodeId
      state = play(state, { type: 'STORY_CHOICE', id: `spirit:shrine:${nodeId}`, choice: 'serve' })
    }
    const temple = storyTrails(state).find(trail => trail.id === 'spirit')!.nodeId!
    state.location = { kind: 'town', nodeId: temple }
    state = play(state, { type: 'STORY_CHOICE', id: 'spirit:threshold', choice: 'enter' })
    state = play(state, { type: 'STORY_CHOICE', id: 'spirit:fate', choice: 'protect' })
    expect(state.ending?.type).toBe('guardian')
    expect(state.ending?.reason).toContain(worldNode(state, temple).name)
  })

  it('违约债记入发布地辖区，秩序与善恶分开变化', () => {
    let state = generated()
    const quest = offeredQuests(state).find(entry => entry.templateId === 'delivery')!
    const country = countryAt(state, quest.originNodeId)!
    const before = state.politics!
    const alignment = state.alignment
    state = play(state, { type: 'ACCEPT_QUEST', questId: quest.id })
    state = play(state, { type: 'ABANDON_QUEST', questId: quest.id })
    expect(state.debts[quest.id].countryId).toBe(country.id)
    expect(state.politics?.orderChaos).toBe(before.orderChaos - 2)
    expect(state.politics?.countryReputation[country.id]).toBe(before.countryReputation[country.id] - 3)
    expect(state.alignment).toBe(alignment)
  })

  it('接取随机地牢委托后读档，保留目标楼层、世界快照和原期限', () => {
    let state = generated()
    const quest = Object.values(state.quests).find(entry => entry.templateId === 'retrieve')!
    state.location = { kind: 'town', nodeId: quest.originNodeId }
    state.recentTown = quest.originNodeId
    state = play(state, { type: 'ACCEPT_QUEST', questId: quest.id })
    const restored = decodeSave(JSON.stringify({
      schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: '2026-12-14T00:00:00.000Z', state,
    }))
    if (!restored.ok) throw new Error(restored.error)
    expect(restored.value.state.quests[quest.id]).toEqual(state.quests[quest.id])
    expect(restored.value.state.world).toEqual(state.world)
    expect(restored.value.state.rngState).toBe(state.rngState)
  })
})

describe('P3 委托与社会局势', () => {
  it('采购与接续护送只缓解特定的歉收事件，并拒绝重复领取', () => {
    let state = newGame({ name: '赈济者', origin: 'warrior', seed: 62, worldMode: 'classic' })
    const town = state.location.nodeId
    const simulation = state.worldSimulation!
    const common = { nodeId: town, startedHour: 0, expiresHour: 240, status: 'active', progress: 0 } as const
    simulation.events = [
      { ...common, id: 'world-1', templateId: 'outbreak' },
      { ...common, id: 'world-2', templateId: 'failed_harvest' },
    ]
    simulation.nextEventId = 3
    refreshOffers(state)
    refreshOffers(state)
    const stale = structuredClone(state)
    const outbreak = Object.values(stale.quests).find(quest => quest.chainId === 'relief:world-1')!
    stale.worldSimulation!.events[0].status = 'resolved'
    expect(offeredQuests(stale)).not.toContainEqual(outbreak)
    expect(dispatch(stale, { type: 'ACCEPT_QUEST', questId: outbreak.id }).ok).toBe(false)
    const chain = Object.values(state.quests).filter(quest => quest.chainId === 'relief:world-2')
    expect(chain).toHaveLength(1)
    const shipment = chain[0]
    expect(shipment.itemId).toBe('grain')
    state = play(state, { type: 'ACCEPT_QUEST', questId: shipment.id })
    // Stage the market stop and use the normal purchase and delivery commands.
    state.location = { kind: 'town', nodeId: shipment.targetNodeId }
    for (let index = 0; index < shipment.quantity; index++) {
      state = play(state, { type: 'BUY_ITEM', itemId: shipment.itemId! })
    }
    state.location = { kind: 'town', nodeId: town }
    state = play(state, { type: 'DELIVER_QUEST_ITEM', questId: shipment.id })
    state = play(state, { type: 'REPORT_QUEST', questId: shipment.id })
    expect(state.worldSimulation?.events.map(event => event.progress)).toEqual([0, 2])

    const escort = Object.values(state.quests).find(quest => quest.parentQuestId === shipment.id)!
    expect(escort).toMatchObject({ chainId: 'relief:world-2', chainStep: 2, templateId: 'escort' })
    state = play(state, { type: 'ACCEPT_QUEST', questId: escort.id })
    state.location = { kind: 'town', nodeId: escort.targetNodeId }
    moveQuestGuests(state, escort.targetNodeId)
    finishEscort(state, escort.id, true)
    state = play(state, { type: 'QUEST_OBJECTIVE', questId: escort.id })
    state.location = { kind: 'town', nodeId: town }
    state = play(state, { type: 'REPORT_QUEST', questId: escort.id })
    expect(state.worldSimulation?.events[1]).toMatchObject({ status: 'resolved', progress: 4 })
    expect(state.worldSimulation?.events[0].progress).toBe(0)
    expect(dispatch(state, { type: 'REPORT_QUEST', questId: escort.id }).ok).toBe(false)
  })

  it('禁运未查获仍留案件记录，已在同一辖区查获时交付不再叠加通缉', () => {
    let state = newGame({ name: '边地行者', origin: 'warrior', seed: 62, worldMode: 'classic' })
    state.alignment = -30
    state.location = { kind: 'town', nodeId: 'frost' }
    const quest = offeredQuests(state, 'frost', true).find(entry => entry.templateId === 'contraband')!
    state = play(state, { type: 'ACCEPT_QUEST', questId: quest.id })
    state.location = { kind: 'town', nodeId: quest.targetNodeId }
    const hidden = structuredClone(state)
    hidden.rngState = 0x91e10da5
    const unseen = play(hidden, { type: 'DELIVER_QUEST_ITEM', questId: quest.id })
    expect(Object.values(unseen.politics!.cases)).toMatchObject([{ discovered: false, severity: 15 }])
    expect(wantedAt(unseen, quest.targetNodeId)).toBe(0)

    const target = worldNode(state, quest.targetNodeId)
    recordViolation(state, target.region, 15, '边境先前已发现同一包货物', target.id, quest.id, 15)
    state.rngState = 1
    const twice = play(state, { type: 'DELIVER_QUEST_ITEM', questId: quest.id })
    expect(Object.values(twice.politics!.cases)).toMatchObject([{ discovered: true, severity: 15 }])
    expect(wantedAt(twice, quest.targetNodeId)).toBe(15)
  })
})
