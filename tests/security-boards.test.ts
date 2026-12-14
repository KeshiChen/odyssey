import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { log } from '../src/core/shared'
import type { Command, GameState, Quest } from '../src/core/types'
import { dungeonFloor } from '../src/systems/dungeon'
import { expireQuests, offeredQuests, refreshOffers } from '../src/systems/quests'

const start = (dynamicWorld = true) => newGame({ name: '守路旅人', origin: 'warrior', seed: 62, dynamicWorld })

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

describe('P3 治安影响委托', () => {
  it('治安降低时普通告示板增加可接取的清匪委托，走进对应讨伐点出现盗匪', () => {
    let state = start()
    const stock = offeredQuests(state, 'home').length
    expect(stock).toBe(BALANCE.quests.publicCount)
    state.politics!.towns.home.security = 22
    refreshOffers(state)
    const offers = offeredQuests(state, 'home')
    expect(offers).toHaveLength(stock + 1)
    expect(offers.some(quest => quest.risk === 1)).toBe(true)
    const hunt = offers.find(quest => quest.title === '卫兵的清匪告示')!
    expect(hunt).toMatchObject({ templateId: 'hunt', targetEntityId: 'bandit', quantity: 1, illegal: false })
    refreshOffers(state)
    expect(offeredQuests(state, 'home').map(quest => quest.id)).toEqual(offers.map(quest => quest.id))

    state = play(state, { type: 'ACCEPT_QUEST', questId: hunt.id })
    state.location = { kind: 'dungeon', nodeId: hunt.targetNodeId }
    state = play(state, { type: 'ENTER_DUNGEON' })
    const map = dungeonFloor(hunt.targetNodeId, hunt.targetFloor!, state.seed)!
    const y = map.rows.findIndex(row => row.includes('H'))
    const x = map.rows[y].indexOf('H')
    const step = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => map.rows[y - dy]?.[x - dx] === '.')!
    const [dx, dy] = step
    state.location = { kind: 'dungeon', nodeId: hunt.targetNodeId, floor: hunt.targetFloor, x: x - dx, y: y - dy }
    state = play(state, { type: 'MOVE_DUNGEON', dx, dy })
    expect(state.combat?.source).toMatchObject({ type: 'dungeon', questId: hunt.id })
    expect(state.combat?.enemies.map(unit => unit.enemyId)).toEqual(['bandit'])
  })

  it('低治安扩大黑市委托，告示真实可接取，治安恢复并到期后恢复正常数量', () => {
    let state = start()
    const original = offeredQuests(state, 'frost', true)
    expect(original).toHaveLength(BALANCE.quests.blackMarketCount)
    state.politics!.towns.frost.security = 24
    refreshOffers(state)
    const expanded = offeredQuests(state, 'frost', true)
    expect(expanded).toHaveLength(original.length + 1)
    const extra = expanded.find(quest => !original.some(previous => previous.id === quest.id))!
    expect(extra.illegal).toBe(true)
    expect(new Set(expanded.map(quest => quest.templateId)).size).toBe(expanded.length)
    state.location = { kind: 'town', nodeId: 'frost' }
    state.alignment = -30
    state = play(state, { type: 'ACCEPT_QUEST', questId: extra.id })
    expect(state.quests[extra.id].status).toBe('accepted')

    state.politics!.towns.frost.security = 70
    state.worldHour += BALANCE.quests.offerHours + 1
    expireQuests(state)
    expect(offeredQuests(state, 'frost', true)).toHaveLength(original.length)
    expect(state.quests[extra.id].status).toBe('accepted')
  })

  it('关闭 P3 的旧规则保留普通和黑市公告数量', () => {
    const state = start(false)
    expect(state.worldSimulation).toBeUndefined()
    refreshOffers(state)
    expect(offeredQuests(state).length).toBe(BALANCE.quests.publicCount)
    expect(offeredQuests(state, 'frost', true).length).toBe(BALANCE.quests.blackMarketCount)
    expect(Object.values(state.quests).some(quest => quest.title === '卫兵的清匪告示')).toBe(false)
  })
})

describe('P3 过期救济告示清理', () => {
  it('只清除已关闭事件上无人接取、无历史与后续链接的过期告示', () => {
    const state = start()
    const simulation = state.worldSimulation!
    simulation.events.push({
      id: 'world-1', templateId: 'failed_harvest', nodeId: 'home', startedHour: 0,
      expiresHour: 10 * BALANCE.time.hoursPerDay, status: 'active', progress: 0,
    })
    simulation.nextEventId = 2
    refreshOffers(state)
    const early = offeredQuests(state).find(quest => quest.chainId === 'relief:world-1')!
    expect(early).toBeDefined()
    state.worldHour = early.offerExpiryHour + 1
    expireQuests(state)
    expect(state.quests[early.id]?.status).toBe('expired')
    expect(Object.values(state.quests).filter(quest => quest.chainId === early.chainId)).toEqual([early])

    const clone = (changes: Partial<Quest>) => {
      const id = `quest-${state.nextQuestId++}`
      const quest = { ...early, id, ...changes }
      state.quests[id] = quest
      return quest
    }
    const accepted = clone({ acceptedHour: 0, deadlineHour: state.worldHour - 1 })
    const referenced = clone({})
    log(state, 'QuestChainOffered', '曾收到一份赈济后续委托。', [referenced.id])
    const parent = clone({})
    const child = clone({ acceptedHour: 0, parentQuestId: parent.id })
    const otherChain = clone({ chainId: 'honor:older' })
    const outsideRetention = clone({ chainId: 'relief:world-404' })

    simulation.events[0].status = 'resolved'
    simulation.events[0].resolvedHour = state.worldHour
    simulation.events[0].progress = 4
    simulation.events[0].resolution = '粮源已经恢复。'
    refreshOffers(state)
    expect(state.quests[early.id]).toBeUndefined()
    expect(state.quests[outsideRetention.id]).toBeUndefined()
    for (const protectedQuest of [accepted, referenced, parent, child, otherChain]) {
      expect(state.quests[protectedQuest.id]).toEqual(protectedQuest)
    }
    expect(state.history.some(event => event.subjectIds.includes(referenced.id))).toBe(true)
    expect(state.quests[child.id].parentQuestId).toBe(parent.id)
  })
})
