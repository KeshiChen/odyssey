import { describe, expect, it } from 'vitest'
import { BALANCE, edgeBetween } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { actorAge, housePrice, initializeLifespans, registerInteraction } from '../src/systems/life'

const DAY = BALANCE.time.hoursPerDay
const YEAR = DAY * BALANCE.time.daysPerYear

function start(seed = 42) {
  return newGame({ name: '黛行', origin: 'warrior', seed })
}

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function localCompanion(state: GameState) {
  return Object.values(state.npcs).find(npc => npc.nodeId === 'home' && npc.recruitable)!
}

describe('P1 寿命与人物日程', () => {
  it('以种子和人物独立确定寿命，初始化不会改动游戏随机数', () => {
    const state = start()
    const rng = state.rngState
    const lifespan = state.player.lifespanHour
    state.player.lifespanHour = undefined
    initializeLifespans(state)
    expect(state.rngState).toBe(rng)
    expect(state.player.lifespanHour).toBe(lifespan)
    expect(state.npcs).toEqual(start().npcs)
    for (const actor of [state.player, ...Object.values(state.npcs)]) {
      const age = Math.floor((actor.lifespanHour! - actor.birthHour) / YEAR)
      expect(age).toBeGreaterThanOrEqual(55)
      expect(age).toBeLessThanOrEqual(75)
      expect(actor.lifespanHour! % DAY).toBe(0)
    }
  })

  it('在 36 和 50 岁生日降低力量敏捷，到属性下限为止', () => {
    const state = start()
    state.worldHour = (36 - actorAge(state, state.player)) * YEAR - 1
    state.player.hp = 40
    advanceTime(state, 1)
    expect(state.player.stats.STR).toBe(15)
    expect(state.player.stats.AGI).toBe(10)
    expect(state.player.hp).toBe(40)

    state.worldHour = 32 * YEAR - 1
    state.player.stats.STR = 8
    state.player.stats.AGI = 6
    state.player.hp = 80
    advanceTime(state, 1)
    expect(state.player.stats.STR).toBe(6)
    expect(state.player.stats.AGI).toBe(5)
    expect(state.player.hp).toBe(derived(state.player).maxHP)
    expect(state.history.filter(event => event.type === 'Aged')).toHaveLength(2)
  })

  it('旅行中的 NPC 未到预计时间不变更节点，按路段抵达且执行确定', () => {
    const state = start()
    const repeat = start()
    advanceTime(state, 7 * DAY)
    advanceTime(repeat, 7 * DAY)
    expect(state.npcs).toEqual(repeat.npcs)
    const traveler = Object.values(state.npcs).find(npc => npc.status === 'travel' && (npc.activity?.path?.length ?? 0) > 2)!
    expect(traveler).toBeDefined()
    const route = traveler.activity!
    const [origin, next] = route.path!
    const hours = edgeBetween(origin, next)!.hours
    expect(traveler.nodeId).toBe(origin)
    expect(route.arrivalHour).toBe(state.worldHour + hours)
    advanceTime(state, hours - 1)
    expect(traveler.nodeId).toBe(origin)
    expect(traveler.status).toBe('travel')
    advanceTime(state, 1)
    expect(traveler.nodeId).toBe(next)
    expect(traveler.activity?.edgeIndex).toBe(1)
    expect(traveler.status).toBe('travel')
    expect(state.history.some(event => event.subjectIds.includes(traveler.id))).toBe(false)
  })

  it('委托收件人自然离世，待完成委托终止且不产生违约债', () => {
    let state = start()
    const quest = Object.values(state.quests).find(candidate => candidate.title === '送往白橡的信')!
    state = apply(state, { type: 'ACCEPT_QUEST', questId: quest.id })
    const contact = state.npcs[quest.targetNpcId!]
    contact.lifespanHour = DAY
    advanceTime(state, DAY)
    expect(contact).toMatchObject({ hp: 0, alive: false, status: 'dead' })
    expect(state.quests[quest.id].status).toBe('abandoned')
    expect(state.questItems[quest.id]).toBeUndefined()
    expect(state.debts[quest.id]).toBeUndefined()
    advanceTime(state, DAY)
    expect(state.history.filter(event => event.type === 'NpcDied' && event.subjectIds.includes(contact.id))).toHaveLength(1)
  })

  it('自然寿终只结算一次且中断原定时间，不夺取战死结局', () => {
    const state = start()
    state.player.lifespanHour = DAY
    advanceTime(state, 3 * DAY)
    expect(state.worldHour).toBe(DAY)
    expect(state.ending).toMatchObject({ hour: DAY, type: 'old_age' })
    expect(state.player).toMatchObject({ alive: false, hp: 0 })
    expect(state.history.at(-1)).toMatchObject({ type: 'EndingReached', subjectIds: ['player'] })
    expect(dispatch(state, { type: 'RETIRE' }).ok).toBe(false)

    const alreadyDown = start()
    alreadyDown.player.lifespanHour = DAY
    alreadyDown.player.alive = false
    alreadyDown.player.hp = 0
    advanceTime(alreadyDown, DAY)
    expect(alreadyDown.ending).toBeUndefined()
  })
})

describe('P1 住宅与家庭', () => {
  it('按村镇城市报价，正确转移储藏物品并免费休息', () => {
    const state = start()
    expect(housePrice(state)).toBe(250)
    expect(housePrice({ ...state, location: { kind: 'town', nodeId: 'oak' } })).toBe(500)
    expect(housePrice({ ...state, location: { kind: 'town', nodeId: 'iron' } })).toBe(900)

    state.gold = 500
    let next = apply(state, { type: 'BUY_HOUSE' })
    expect(next.gold).toBe(250)
    expect(dispatch(next, { type: 'BUY_HOUSE' }).ok).toBe(false)
    expect(dispatch(next, { type: 'DEPOSIT', itemId: 'parcel', quantity: 1 }).ok).toBe(false)
    next = apply(next, { type: 'DEPOSIT', itemId: 'potion', quantity: 2 })
    expect(next.houses.home.storage.potion).toBe(2)
    expect(next.inventory.potion).toBeUndefined()
    next.inventory.herb = BALANCE.economy.capacity
    expect(dispatch(next, { type: 'WITHDRAW', itemId: 'potion', quantity: 1 }).ok).toBe(false)
    delete next.inventory.herb
    next = apply(next, { type: 'WITHDRAW', itemId: 'potion', quantity: 2 })
    expect(next.houses.home.storage.potion).toBeUndefined()
    expect(next.inventory.potion).toBe(2)

    next.player.hp = 20
    next.player.mp = 0
    next.player.fatigue = 85
    next = apply(next, { type: 'REST_HOUSE' })
    expect(next.worldHour).toBe(DAY)
    expect(next.gold).toBe(250)
    expect(next.player).toMatchObject({ hp: derived(next.player).maxHP, mp: derived(next.player).maxMP, fatigue: 0 })
  })

  it('不同日互动计一次，需双方有意、有房产与十个相处日才能结为伴侣', () => {
    let state = start()
    state.gold = 250
    state = apply(state, { type: 'BUY_HOUSE' })
    const npcId = localCompanion(state).id
    state.npcs[npcId].affinity = 80
    state.alignment = state.npcs[npcId].alignment
    state = apply(state, { type: 'COURT', npcId })
    expect(state.npcs[npcId].courtship?.interested).toBe(true)
    for (let day = 0; day < 9; day++) registerInteraction(state, npcId, day)
    expect(state.npcs[npcId].interactionDays).toHaveLength(9)
    expect(dispatch(state, { type: 'PROPOSE', npcId }).ok).toBe(false)
    state.worldHour = 9 * DAY
    registerInteraction(state, npcId)
    state = apply(state, { type: 'RECRUIT', npcId })
    state = apply(state, { type: 'PROPOSE', npcId })
    expect(state.partner).toMatchObject({ npcId, nodeId: 'home' })
    expect(state.history.some(event => event.type === 'Marriage')).toBe(true)
    expect(dispatch(state, { type: 'PROPOSE', npcId }).ok).toBe(false)

    state = apply(state, { type: 'SEPARATE' })
    expect(state.partner).toBeUndefined()
    expect(state.partyIds).toContain(npcId)
    expect(state.history.some(event => event.type === 'Separated')).toBe(true)
  })

  it('价值观不合可拒绝，拒绝和冷静期进入状态，但不影响自由冒险', () => {
    let state = start()
    const npc = localCompanion(state)
    npc.affinity = 80
    npc.alignment = 100
    state.alignment = -100
    state = apply(state, { type: 'COURT', npcId: npc.id })
    const response = state.npcs[npc.id].courtship
    expect(response?.interested).toBe(false)
    expect(response?.nextProposalHour).toBeGreaterThan(state.worldHour)
    expect(state.history.at(-1)?.type).toBe('CourtshipRefused')
    expect(dispatch(state, { type: 'COURT', npcId: npc.id }).ok).toBe(false)
    expect(dispatch(state, { type: 'WAIT', days: 1 }).ok).toBe(true)
  })

  it('六十日不相处仅降低好感，见面后恢复联系并记录重逢', () => {
    const state = start()
    const npc = localCompanion(state)
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: npc.id, nodeId: 'home', sinceHour: 0, lastContactDay: 0 }
    npc.affinity = 90
    state.alignment = npc.alignment
    advanceTime(state, 59 * DAY)
    expect(npc.affinity).toBe(90)
    advanceTime(state, DAY)
    expect(npc.affinity).toBe(89)
    expect(state.partner?.npcId).toBe(npc.id)
    const next = apply(state, { type: 'TALK', npcId: npc.id })
    expect(next.partner?.lastContactDay).toBe(60)
    expect(next.partner?.neglectedAtDay).toBeUndefined()
    expect(next.history.some(event => event.type === 'FamilyReunited')).toBe(true)
  })
})
