import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import { personalGold } from '../src/core/party-property'
import { trainingPlan } from '../src/core/training'
import type { Command, GameState } from '../src/core/types'

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function trainingGroup() {
  let state = newGame({ name: '陆遥', origin: 'warrior', seed: 178 })
  const [first, second] = Object.values(state.npcs).filter(npc => npc.nodeId === 'home' && npc.recruitable)
  state = apply(state, { type: 'RECRUIT', npcId: first.id })
  state = apply(state, { type: 'RECRUIT', npcId: second.id })
  state.location = { kind: 'town', nodeId: 'oak' }
  state.recentTown = 'oak'
  state.gold = 1000
  state.player.potential = 100
  state.npcs[first.id].gold = 500
  state.npcs[first.id].potential = 100
  state.npcs[second.id].gold = 0
  state.npcs[second.id].potential = 100
  return { state, first: first.id, second: second.id }
}

describe('同步训练与个人学费', () => {
  it('主角开课后按偏好同期训练，有能力的队友从自己的钱袋付学费', () => {
    const { state: starting, first, second } = trainingGroup()
    const state = apply(starting, { type: 'SET_TRAINING_PREFERENCE', npcId: first, stat: 'SPI' })
    const { primary, companions } = trainingPlan(state, state.player.id, 'STR')
    const course = companions.find(entry => entry.actor.id === first)!
    const trained = apply(state, { type: 'TRAIN_STAT', stat: 'STR' })

    expect(course.stat).toBe('SPI')
    expect(trained.worldHour - state.worldHour).toBe(primary.hours)
    expect(trained.gold).toBe(state.gold - primary.gold)
    expect(trained.npcs[first].gold).toBe(state.npcs[first].gold - course.gold)
    expect(trained.npcs[first].potential).toBe(state.npcs[first].potential - course.potential)
    expect(trained.npcs[first].stats.SPI).toBe(state.npcs[first].stats.SPI + 1)
    expect(trained.npcs[second].stats).toEqual(state.npcs[second].stats)
    expect(trained.npcs[second].potential).toBe(state.npcs[second].potential)
    expect(trained.history.some(event => event.type === 'CompanionTrainingSkipped' && event.subjectIds.includes(second))).toBe(true)
  })

  it('手动训练队友只收他的学费，单人机关课程不扣主角的钱', () => {
    const { state, first, second } = trainingGroup()
    state.npcs[first].trapTraining = false
    const primary = trainingPlan(state, first, 'AGI').primary
    const trained = apply(state, { type: 'TRAIN_STAT', actorId: first, stat: 'AGI' })
    expect(trained.player.stats).toEqual(state.player.stats)
    expect(trained.npcs[second].stats).toEqual(state.npcs[second].stats)
    expect(trained.gold).toBe(state.gold)
    expect(trained.npcs[first].gold).toBe(state.npcs[first].gold - primary.gold)
    const learned = apply(trained, { type: 'LEARN_TRAP_DISARM', actorId: first })
    expect(learned.npcs[first].trapTraining).toBe(true)
    expect(learned.gold).toBe(state.gold)
    expect(personalGold(learned, first)).toBe(personalGold(trained, first) - 30)
  })

  it('住宿费用按人结算，无法付费时各钱包保持原值', () => {
    const { state, first, second } = trainingGroup()
    expect(dispatch(state, { type: 'REST' }).ok).toBe(false)
    expect(state.npcs[first].gold).toBe(500)
    state.npcs[second].gold = 10
    const rested = apply(state, { type: 'REST' })
    expect(rested.gold).toBe(state.gold - 6)
    expect(rested.npcs[first].gold).toBe(494)
    expect(rested.npcs[second].gold).toBe(4)
  })
})
