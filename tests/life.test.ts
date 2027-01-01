import { describe, expect, it } from 'vitest'
import { BALANCE, edgeBetween } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { advanceDescendants } from '../src/systems/dynasty'
import { actorAge, housePrice, initializeLifespans, loseCompanion, registerInteraction } from '../src/systems/life'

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

  it.each([[36, 0], [44, 0], [45, 1], [59, 1], [60, 2], [67, 2]])(
    '年满 %i 岁时每项基础属性扣除 %i 点，资源上限同步且不治疗伤势', (age, amount) => {
      const state = start()
      const actor = state.player
      actor.birthHour = DAY - age * YEAR
      actor.stats = { STR: 16, AGI: 11, INT: 9, SPI: 2 }
      actor.hp = 40
      actor.mp = derived(actor).maxMP
      actor.sp = derived(actor).maxSP
      advanceTime(state, DAY - 1)
      expect(actorAge(state, actor)).toBe(age - 1)
      expect(actor.stats).toEqual({ STR: 16, AGI: 11, INT: 9, SPI: 2 })
      advanceTime(state, 1)
      expect(actor.stats).toEqual({ STR: 16 - amount, AGI: 11 - amount, INT: 9 - amount, SPI: Math.max(1, 2 - amount) })
      expect(actor).toMatchObject({ hp: 40, mp: derived(actor).maxMP, sp: derived(actor).maxSP })
      advanceTime(state, DAY)
      expect(state.history.filter(event => event.type === 'Aged')).toHaveLength(amount ? 1 : 0)
    },
  )

  it('非零时出生的同伴在生日时刻衰老，分段推进和存读档不重复扣除，死者保持原状', () => {
    const state = start()
    const companion = localCompanion(state)
    state.partyIds.push(companion.id)
    companion.status = 'party'
    companion.birthHour = 8 - 60 * YEAR
    companion.stats = { STR: 2, AGI: 1, INT: 4, SPI: 6 }
    Object.assign(companion, { hp: 45, mp: 34, sp: 25 })
    const gear = { ...companion.equipment }
    const dead = state.npcs.oak_loran
    dead.birthHour = companion.birthHour
    loseCompanion(state, dead.id, '已故')
    const original = structuredClone(dead)
    const once = structuredClone(state)
    advanceTime(once, 2 * DAY)
    advanceTime(state, 7)
    expect(companion.stats.STR).toBe(2)
    advanceTime(state, 1)
    const { maxHP, maxSP, maxMP } = derived(companion)
    expect(companion).toMatchObject({
      stats: { STR: 1, AGI: 1, INT: 2, SPI: 4 }, hp: maxHP, mp: maxMP, sp: maxSP, equipment: gear,
    })
    const save = decodeSave(JSON.stringify({ state, schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION,
      savedAt: '2026-01-01T00:00:00Z' }))
    if (!save.ok) throw Error(save.error)
    const restored = save.value.state
    advanceTime(restored, 2 * DAY - 8)
    expect(restored.npcs[companion.id]).toEqual(once.npcs[companion.id])
    expect(restored.npcs[dead.id]).toEqual(original)
    const birthdays = (game: GameState) => game.history.filter(event => event.type === 'Aged').map(event => event.hour)
    expect(birthdays(restored)).toEqual([8])
    expect(birthdays(once)).toEqual(birthdays(restored))
  })

  it('主角在非零时的生日同样精确扣减一次，老存档不追扣往年属性', () => {
    const state = start()
    state.player.birthHour = 17 - 62 * YEAR
    const before = state.player.stats.INT
    advanceTime(state, DAY)
    expect(state.player.stats.INT).toBe(before - 2)
    expect(state.history.filter(event => event.type === 'Aged').map(event => event.hour)).toEqual([17])
  })

  it('子女接续旅程时保留原队友的训练成果和装备，之后按该队友的生日衰老', () => {
    const state = start()
    const companion = localCompanion(state)
    state.worldHour = 18 * YEAR
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.dynasty.children.push({ id: 'family-child-1', name: '清禾', origin: 'scholar', birthHour: 0,
      parentId: state.dynasty.lineageId, coParentId: 'home_yin', homeNodeId: 'home' })
    advanceDescendants(state)
    state.partyIds.push(companion.id)
    Object.assign(companion, {
      status: 'party', birthHour: state.worldHour - 45 * YEAR + DAY, lifespanHour: state.worldHour + 20 * YEAR,
      stats: { STR: 32, AGI: 40, INT: 21, SPI: 14 }, skills: ['quick_combo'], spells: ['spark'],
      potential: 4, trapTraining: true, stealthLevel: 3,
    })
    const next = apply(apply(state, { type: 'RETIRE' }), { type: 'SUCCEED', childId: 'family-child-1' })
    const prior = next.npcs[companion.id]
    expect(prior).not.toHaveProperty('lifetimeXP')
    expect(prior).toMatchObject({ status: 'alive', stats: companion.stats, equipment: companion.equipment,
      skills: companion.skills, spells: companion.spells, potential: 4, trapTraining: true, stealthLevel: 3 })
    advanceTime(next, DAY)
    expect(prior.stats).toEqual({ STR: 31, AGI: 39, INT: 20, SPI: 13 })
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
