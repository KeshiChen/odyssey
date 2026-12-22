import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import rules from '../src/content/road-encounters.json'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { validateGameState } from '../src/persistence/validate'
import { startNpcRoute } from '../src/systems/life'
import { observeNpc, purchaseNpcIntel, snapshot } from '../src/systems/npc-intelligence'
import { purchaseItemIntel } from '../src/systems/item-intelligence'
import { actorIdentity, changeTownOwner } from '../src/systems/politics'
import { declareWar } from '../src/systems/warfare'
import { recruitmentCost } from '../src/systems/recruitment'
import { travelQuote } from '../src/systems/travel'

const original = { ...rules }
const id = 'home_aran'
const go = { type: 'TRAVEL_TO', nodeId: 'home' } as const
const resume = { type: 'CONTINUE_TRAVEL' } as const
beforeEach(() => { rules.meetingChance = 1 })
afterEach(() => { Object.assign(rules, original) })

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

function crossing(dynamicWorld = false, seed = 42) {
  const state = newGame({ name: '旅人', origin: 'warrior', seed, dynamicWorld })
  state.quests = {}
  const npc = state.npcs[id]
  observeNpc(state, id)
  expect(startNpcRoute(state, npc, 'oak', 'travel', 'visit')).toBe(true)
  state.location.nodeId = state.recentTown = 'oak'
  state.discovered.push('oak')
  state.rngState = 15000
  return state
}

describe('按实际轨迹交会', () => {
  it('关闭世界模拟时仍可在基准日程上迎面遇见，交会不改变随机流、时长、旅费或疲劳', () => {
    const s = crossing()
    const met = play(s, go)
    expect(met.travel?.meeting).toMatchObject({ npcId: id, playerElapsed: 24, npcElapsed: 24, hour: 24, kind: 'meeting' })
    expect(met.npcs[id].activity?.road).toBeUndefined()
    expect(play(s, go)).toEqual(met)
    const end = play(met, resume)
    rules.meetingChance = 0
    const direct = play(s, go)
    expect(end.travel).toBeUndefined()
    expect(end.worldHour).toBe(48)
    for (const key of ['worldHour', 'gold', 'travelRemainder', 'player', 'npcs', 'rngState'] as const) {
      expect(end[key]).toEqual(direct[key])
    }
    expect(end.history.filter(e => e.type === 'RoadEncounter')).toHaveLength(1)
  })

  it('迎面相距奇数小时向上取整，走过路口或异路同终点不算偶遇', () => {
    const s = crossing()
    advanceTime(s, 5)
    const met = play(s, go)
    expect(met.travel?.meeting).toMatchObject({ hour: 27, playerElapsed: 22, npcElapsed: 27 })
    advanceTime(s, 43)
    expect(play(s, go).travel?.meeting).toBeUndefined()
    const other = crossing()
    other.location.nodeId = other.recentTown = 'ford'
    expect(play(other, { ...go, nodeId: 'oak' }).travel?.meeting).toBeUndefined()
  })

  it('同向等速不相遇，赶上中途滞留的旅人才触发', () => {
    const s = crossing()
    s.location.nodeId = s.recentTown = 'home'
    advanceTime(s, 2)
    expect(play(s, { ...go, nodeId: 'oak' }).travel?.meeting).toBeUndefined()
    const delay = crossing(true, 6)
    delay.location.nodeId = delay.recentTown = 'home'
    const alongside = play(delay, { ...go, nodeId: 'oak' })
    expect(alongside.travel?.meeting).toMatchObject({ kind: 'incident', hour: 24, npcId: id })
    advanceTime(delay, 2)
    const met = play(delay, { ...go, nodeId: 'oak' })
    expect(met.travel?.meeting).toMatchObject({ kind: 'incident', hour: 26, playerElapsed: 24, npcElapsed: 24 })
    expect(met.npcs[id].activity?.road?.incident?.until).toBe(30)
    advanceTime(delay, 6)
    expect(play(delay, { ...go, nodeId: 'oak' }).travel?.meeting?.npcId).not.toBe(id)
  })

  it('委托途中到期后重新计算已释放旅人的返程，不能越过新交会点', () => {
    const s = newGame({ name: '寒星', seed: 42, origin: 'warrior', dynamicWorld: false })
    const quest = Object.values(s.quests)[0]
    s.npcs[id].nodeId = 'cave'
    s.quests = { [quest.id]: { ...quest, templateId: 'rescue', issuerId: 'home_yin', status: 'accepted',
      targetNpcId: id, targetNodeId: 'cave', deadlineHour: 0 } }
    s.rngState = 15872
    const road = play(s, { ...go, nodeId: 'cave' })
    expect(road.quests[quest.id].status).toBe('expired')
    expect(road.travel?.meeting).toMatchObject({ npcId: id, hour: 13, from: 'home', to: 'cave' })
  })

  it('战时改道后只在新路段交会，事前的目击记录仍指向旧路', () => {
    const s = newGame({ name: '寒星', seed: 42, origin: 'warrior', dynamicWorld: true })
    const npc = s.npcs.reed_makor
    actorIdentity(s, npc.id)!.citizenshipId = 'oak_charter'
    expect(startNpcRoute(s, npc, 'willow', 'travel', 'explore')).toBe(true)
    s.location.nodeId = s.recentTown = 'reed'
    s.discovered.push('reed')
    s.knownNpcIds = [npc.id]
    s.npcIntel = { [npc.id]: snapshot(s, npc, 'agency') }
    const firstArrival = npc.activity!.arrivalHour!
    advanceTime(s, firstArrival - 1)
    expect(declareWar(s, 'oak_charter', 'tidal_league')).toBe(true)
    expect(changeTownOwner(s, 'home', 'tidal_league')).toBe(true)
    advanceTime(s, 1)
    const next = npc.activity!.path![1]
    expect(next).not.toBe('home')
    expect(s.npcIntel[npc.id].nextNodeId).toBe('home')
    s.location.nodeId = s.recentTown = next
    s.rngState = 15000
    const met = play(s, { ...go, nodeId: 'reed' })
    expect(met.travel?.meeting).toMatchObject({ from: next, to: 'reed', npcId: npc.id })
    expect(met.npcIntel?.[npc.id]).toMatchObject({ source: 'encounter', nodeId: 'reed', nextNodeId: next })
  })

  it('同小时按稳定标识逐一接触，交谈只暂停这批人，不可越过队列互动', () => {
    const s = crossing()
    for (const [npcId, to] of [['home_tovin', 'oak'], ['home_yin', 'willow']]) {
      expect(startNpcRoute(s, s.npcs[npcId], to, 'travel')).toBe(true)
    }
    const first = play(s, go)
    const reversed = play({ ...s, npcs: Object.fromEntries(Object.entries(s.npcs).reverse()) }, go)
    expect(first.travel).toEqual(reversed.travel)
    expect(first.travel?.meeting?.npcId).toBe(id)
    expect(dispatch(first, { type: 'TALK', npcId: 'home_tovin' }).ok).toBe(false)
    const talked = play(first, { type: 'TALK', npcId: id })
    expect(talked.npcs.home_tovin.activity?.arrivalHour).toBe(49)
    expect(talked.npcs.home_yin.activity?.arrivalHour).toBe(first.npcs.home_yin.activity?.arrivalHour)
    const second = play(talked, resume)
    expect(second.travel?.meeting?.npcId).toBe('home_tovin')
    expect(second.worldHour).toBe(25)
    expect(play(second, resume).worldHour).toBe(49)
  })

  it('独立保留原路敌人与折返进度，不会再遇见同一人', () => {
    const s = crossing()
    s.rngState = 1
    const met = play(s, go)
    expect(met.travel?.meeting?.npcId).toBe(id)
    expect(met.travel?.segments[0].encounter.length).toBeGreaterThan(0)
    const hostile = play(met, resume)
    expect(hostile.worldHour).toBe(met.worldHour)
    expect(hostile.travel?.paused).toBe('encounter')
    expect(play(hostile, { type: 'PEACE_TRAVEL' }).location.nodeId).toBe('home')
    const back = play(hostile, { type: 'RETREAT_TRAVEL' })
    expect(back.location.nodeId).toBe('oak')
    expect(back.worldHour).toBe(48)
    expect(back.history.filter(e => e.type === 'RoadEncounter')).toHaveLength(1)
  })

  it('折返仍能遇见从原城镇新出发的旅人，不能将方向算反', () => {
    const s = crossing()
    s.rngState = 1
    const hostile = play(play(s, go), resume)
    expect(startNpcRoute(hostile, hostile.npcs.oak_loran, 'home', 'travel')).toBe(true)
    const back = play(hostile, { type: 'RETREAT_TRAVEL' })
    expect(back.travel?.meeting).toMatchObject({ from: 'home', to: 'oak', npcId: 'oak_loran', hour: 36, playerElapsed: 36, npcElapsed: 12 })
    expect(play(back, resume).location.nodeId).toBe('oak')
  })

  it('不可接触被拘押者、临时同行者或失效的交会点，无法在路上接交委托', () => {
    const s = crossing()
    s.eventFlags['custody:' + id] = true
    expect(play(s, go).travel?.meeting).toBeUndefined()
    delete s.eventFlags['custody:' + id]
    const met = play(s, go)
    expect(dispatch(met, { type: 'REPORT_QUEST', questId: 'missing' }).ok).toBe(false)
    met.travel!.meeting!.playerElapsed++
    expect(dispatch(met, { type: 'TALK', npcId: id }).ok).toBe(false)
    const guest = Object.values(newGame({ name: '甲', origin: 'warrior', seed: 42 }).quests)[0]
    s.quests[guest.id] = { ...guest, status: 'accepted', templateId: 'rescue', targetNpcId: id, escorting: true }
    expect(play(s, go).travel?.meeting).toBeUndefined()
  })
})

describe('途中结识与情报', () => {
  it('真实交谈与赠礼消耗互动时间，旅费只计赶路时长，物品进入本人背包', () => {
    const s = crossing(true)
    const met = play(s, go)
    const talked = play(met, { type: 'TALK', npcId: id })
    expect(talked.npcIntel?.[id]).toMatchObject({ hour: 25, source: 'encounter', nodeId: 'home', nextNodeId: 'oak', estimatedArrivalHour: 49 })
    expect(talked.npcs[id].affinity).toBe(s.npcs[id].affinity + 2)
    expect(dispatch(talked, { type: 'TALK', npcId: id }).ok).toBe(false)
    const gift = { type: 'GIFT', npcId: id, itemId: 'potion' } as const
    const full = structuredClone(talked)
    full.npcs[id].inventory = { herb: BALANCE.economy.capacity }
    expect(dispatch(full, gift).ok).toBe(false)
    const gifted = play(talked, gift)
    expect(gifted.inventory.potion).toBe(s.inventory.potion - 1)
    expect(gifted.npcs[id].inventory?.potion).toBe((s.npcs[id].inventory?.potion ?? 0) + 1)
    const end = play(gifted, resume)
    expect(end.worldHour).toBe(50)
    expect(end.travelRemainder).toBe(0)
    expect(end.npcs[id].nodeId).toBe('oak')
    expect(end.npcIntel?.[id]?.status).toBe('travel')
    expect(validateGameState(end)).toBe(true)
  })

  it('近期同路情报提高发现机会，过时情报不保证追上，旧物品情报不随赠礼变化', () => {
    const s = crossing(true)
    rules.meetingChance = 0
    rules.reportedChance = 1
    expect(play(s, go).travel?.meeting).toBeUndefined()
    s.npcs[id].inventory = { potion: 1 }
    expect(purchaseNpcIntel(s, 'known', id)).toBeUndefined()
    expect(play(s, go).travel?.meeting?.npcId).toBe(id)
    expect(purchaseItemIntel(s, 'potion')).toBeUndefined()
    delete s.npcIntel![id]
    const met = play(s, go)
    expect(met.travel?.meeting?.npcId).toBe(id)
    const gifted = play(met, { type: 'GIFT', npcId: id, itemId: 'potion' })
    expect(gifted.itemIntel).toEqual(s.itemIntel)
    expect(gifted.npcs[id].inventory?.potion).toBe(2)
    rules.reportHours = 23
    expect(play(s, go).travel?.meeting).toBeUndefined()
  })

  it('中途招募保留财物，按各人实际同行时间扣费，拒绝重复或无支付能力的招募', () => {
    const s = crossing(true)
    advanceTime(s, 6)
    s.gold = 1000
    const met = play(s, go)
    const command = { type: 'RECRUIT', npcId: id } as const
    expect(dispatch({ ...met, gold: 0 }, command).ok).toBe(false)
    const npc = met.npcs[id]
    const hired = play(met, command)
    expect(hired.gold).toBe(met.gold - recruitmentCost(npc))
    expect(hired.npcs[id]).toMatchObject({ status: 'party', equipment: npc.equipment, inventory: npc.inventory, gold: npc.gold })
    expect(hired.npcs[id].activity).toBeUndefined()
    expect(dispatch(hired, command).ok).toBe(false)
    const end = play(hired, resume)
    expect(end.npcs[id].roadHours).toBe(3)
    expect(end.npcs[id].gold).toBe(npc.gold - BALANCE.travel.goldPerPersonDay)
    expect(end.partyIds).toEqual([id])
    expect(validateGameState(end)).toBe(true)
    end.npcs[id].roadHours = 23
    const quote = travelQuote(end, 'willow')!
    expect(quote.gold).toBe(quote.minPerPersonGold + quote.maxPerPersonGold + quote.borderGold)
  })
})
