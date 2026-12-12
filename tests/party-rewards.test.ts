import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { personalGold } from '../src/core/party-property'
import { random } from '../src/core/shared'
import type { Command, GameState, Quest } from '../src/core/types'
import { awardLoot, canPayShared, payShared, shareGold } from '../src/systems/party-rewards'
import { peacefulPassage, travelQuote } from '../src/systems/travel'

const companionId = 'home_aran'

function command(state: GameState, action: Command) {
  const result = dispatch(state, action)
  if (!result.ok) throw new Error(`${action.type} rejected: ${result.error}`)
  return result.state
}

function withCompanion(seed = 42) {
  return command(newGame({ seed, name: '巡路者', origin: 'warrior' }), { type: 'RECRUIT', npcId: companionId })
}

describe('正式队伍的财物分配', () => {
  it('按队伍顺序分完整数余数，临时同行者和倒地者都不分成', () => {
    let state = withCompanion()
    state = command(state, { type: 'RECRUIT', npcId: 'home_tovin' })
    state.npcs.home_tovin.hp = 0
    const guest = state.npcs.home_bren
    const escort: Quest = {
      id: 'quest-guest', title: '同行', description: '同行至白橡镇。',
      templateId: 'escort', issuerId: 'home_yin', originNodeId: 'home', targetNodeId: 'oak', targetNpcId: guest.id,
      quantity: 1, status: 'accepted', risk: 1, illegal: false, escorting: true, progress: 0,
      offerExpiryHour: 24, acceptedHour: 0, deadlineHour: 72, rewardGold: 7, rewardXP: 10,
      reimbursement: 0, discovered: false, settled: false,
    }
    state.quests[escort.id] = escort
    const before = [state.gold, state.npcs[companionId].gold, state.npcs.home_tovin.gold, guest.gold]
    const shares = shareGold(state, 7)
    expect(shares.map(share => [share.actorId, share.amount])).toEqual([[state.player.id, 4], [companionId, 3]])
    expect([state.gold, state.npcs[companionId].gold, state.npcs.home_tovin.gold, guest.gold])
      .toEqual([before[0] + 4, before[1] + 3, before[2], before[3]])
  })

  it('正式队员各自掷点，最高点队员背包满时顺延到下一名', () => {
    const state = withCompanion()
    state.rngState = 2
    const expected = structuredClone(state)
    const rolls = [random(expected), random(expected)].map(value => 1 + Math.floor(value * 100))
    expect(rolls[1]).toBeGreaterThan(rolls[0])
    const awarded = awardLoot(state, 'iron_sword')
    expect(awarded).toMatchObject({ awards: [{ actorId: companionId, quantity: 1, roll: rolls[1] }], unclaimed: 0 })
    expect(state.npcs[companionId].inventory).toMatchObject({ iron_sword: 1 })
    expect(state.inventory.iron_sword).toBeUndefined()
    expect(state.rngState).toBe(expected.rngState)
    state.rngState = 2
    state.npcs[companionId].inventory = { grain: BALANCE.economy.capacity }
    const next = awardLoot(state, 'leather')
    expect(next).toMatchObject({ awards: [{ actorId: state.player.id, quantity: 1, roll: rolls[0] }], unclaimed: 0 })
    expect(state.inventory.leather).toBe(1)
    expect(state.rngState).toBe(expected.rngState)
  })

  it('两份背包都满时暂存装备，释放背包空间后才形成一次有效掷点', () => {
    const state = withCompanion()
    const companion = state.npcs[companionId]
    state.inventory = { grain: BALANCE.economy.capacity }
    companion.inventory = { grain: BALANCE.economy.capacity }
    const seed = state.rngState
    expect(awardLoot(state, 'iron_sword')).toEqual({ awards: [], unclaimed: 1 })
    expect(state.rngState).toBe(seed)
    companion.inventory.grain--
    expect(awardLoot(state, 'iron_sword')).toMatchObject({ awards: [{ actorId: companionId, quantity: 1 }], unclaimed: 0 })
    expect(companion.inventory.iron_sword).toBe(1)
    expect(state.rngState).not.toBe(seed)
  })

  it('委托报酬分给各钱包，已有的进货补偿依旧退给购买者', () => {
    const state = withCompanion()
    const quest = Object.values(state.quests).find(entry => entry.originNodeId === 'home' && !entry.illegal)!
    Object.assign(quest, { templateId: 'purchase', status: 'objectiveComplete', rewardGold: 9, reimbursement: 12, deadlineHour: 24 })
    const gold = state.gold
    const companionGold = personalGold(state, companionId)
    const rewarded = command(state, { type: 'REPORT_QUEST', questId: quest.id })
    expect(rewarded.gold).toBe(gold + 5 + 12)
    expect(personalGold(rewarded, companionId)).toBe(companionGold + 4)
    expect(dispatch(rewarded, { type: 'REPORT_QUEST', questId: quest.id }).ok).toBe(false)
  })

  it('共同缴费不足时不扣任何队友的钱，补足后各付各的份额', () => {
    const state = withCompanion()
    state.npcs[companionId].gold = 1
    const leader = state.gold
    expect(canPayShared(state, 5)).toBe(false)
    expect(payShared(state, 5)).toBe(false)
    expect([state.gold, personalGold(state, companionId)]).toEqual([leader, 1])
    state.npcs[companionId].gold++
    expect(canPayShared(state, 5)).toBe(true)
    expect(payShared(state, 5)).toBe(true)
    expect([state.gold, personalGold(state, companionId)]).toEqual([leader - 3, 0])
  })

  it('道路常规消耗由各自钱包扣除，缺钱的同行者单独增加疲劳', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const state = withCompanion(seed)
      state.npcs[companionId].gold = 1
      const quote = travelQuote(state, 'cave')!
      const arrived = command(state, { type: 'TRAVEL_TO', nodeId: 'cave' })
      if (arrived.travel) continue
      expect(quote.gold).toBe(quote.perPersonGold * 2)
      expect(arrived.gold).toBe(state.gold - quote.perPersonGold)
      expect(arrived.player.fatigue).toBe(BALANCE.travel.fatiguePerDay)
      expect(arrived.npcs[companionId].gold).toBe(1)
      expect(arrived.npcs[companionId].fatigue).toBe(BALANCE.travel.fatigueIfPoor)
      expect(arrived.history.at(-2)).toMatchObject({ type: 'TravelFatigue' })
      return
    }
    throw new Error('未取得无遭遇的洞口路线')
  })

  it('道路和平通行也由各钱包分摊，拒付时道路与财物同时保留', () => {
    const state = withCompanion()
    state.location = { kind: 'travel', nodeId: 'home' }
    state.travel = {
      path: ['home', 'oak'], edgeIndex: 0, paused: 'encounter',
      segments: [{ from: 'home', to: 'oak', hours: 48, elapsed: 24, encounter: ['wolf'], resolved: false }],
    }
    state.npcs[companionId].gold = 0
    expect(peacefulPassage(state, ['wolf'])).toMatchObject({ gold: 3, affordable: false })
    expect(dispatch(state, { type: 'PEACE_TRAVEL' }).ok).toBe(false)
    expect(state.travel.segments[0].resolved).toBe(false)
    state.npcs[companionId].gold = 10
    const arrived = command(state, { type: 'PEACE_TRAVEL' })
    const dayCost = BALANCE.travel.goldPerPersonDay
    expect(arrived.gold).toBe(state.gold - 2 - dayCost)
    expect(arrived.npcs[companionId].gold).toBe(10 - 1 - dayCost)
    expect(arrived.location.nodeId).toBe('oak')
  })
})
