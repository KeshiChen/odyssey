import { describe, expect, it } from 'vitest'
import { withLegacyChild } from './legacy-child'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import { questGuests } from '../src/core/quest-guests'
import { npcIsLocal } from '../src/core/shared'
import type { Command, GameState, NPC, Quest } from '../src/core/types'
import { adulthoodHour } from '../src/systems/dynasty'
import { borderRestriction } from '../src/systems/law'
import { nextNpcBoundary, startNpcRoute } from '../src/systems/life'
import { NPC_TRAVEL } from '../src/systems/npc-decisions'
import { actorIdentity, changeTownOwner } from '../src/systems/politics'
import { declareWar, initializeWarfare } from '../src/systems/warfare'
import { worldEdge } from '../src/world/access'

const DAY = BALANCE.time.hoursPerDay
const YEAR = DAY * BALANCE.time.daysPerYear
const start = (dynamicWorld = true) => newGame({ name: '北行', origin: 'warrior', seed: 42, worldMode: 'classic', dynamicWorld })

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function departed(npc: NPC) {
  return npc.travelHistory?.some(event => event.kind === 'departure')
}

describe('自主出行与原有人物日程', () => {
  it('倒置人物表、改变冒险随机数或分段推进都不改变日程，可招募和普通居民均会错峰出行', () => {
    const state = start()
    // Isolate scheduling from the quest board, whose draws use the adventure stream.
    state.quests = {}
    const repeat = structuredClone(state)
    repeat.npcs = Object.fromEntries(Object.entries(repeat.npcs).reverse())
    repeat.rngState = 81
    const before = state.rngState
    advanceTime(state, 28 * DAY, true)
    for (let i = 0; i < 28; i++) {
      advanceTime(repeat, 7, true)
      advanceTime(repeat, DAY - 7, true)
    }
    expect(state.rngState).toBe(before)
    expect(repeat.rngState).toBe(81)
    expect(repeat.npcs).toEqual(state.npcs)
    const travellers = Object.values(state.npcs).filter(departed)
    expect(travellers.some(npc => !npc.recruitable)).toBe(true)
    expect(travellers.some(npc => npc.recruitable)).toBe(true)
    const offsets = travellers.map(npc => npc.travelHistory![0].hour / DAY % NPC_TRAVEL.intervalDays)
    expect(new Set(offsets).size).toBeGreaterThan(1)
  })

  it('关闭动态世界时沿用每周一次、仅招募对象外出的原始日程', () => {
    const state = start(false)
    advanceTime(state, 7 * DAY - 1)
    expect(Object.values(state.npcs).some(npc => npc.status === 'travel')).toBe(false)
    advanceTime(state, 1)
    const travellers = Object.values(state.npcs).filter(npc => npc.status === 'travel')
    expect(travellers.length).toBeGreaterThan(0)
    expect(travellers.every(npc => npc.recruitable)).toBe(true)
    expect(state.politics).toBeUndefined()
    expect(state.worldSimulation).toBeUndefined()
  })

  it('按相连路段耗时移动，途中无法招募，抵达后可在当地招募并保留原有身份与财物', () => {
    const state = start()
    const npc = state.npcs.home_aran
    npc.inventory = { herb: 3 }
    npc.affinity = 65
    npc.relationships.home_tovin = 25
    const { id, name, homeNodeId, equipment, inventory, gold, affinity, relationships } = structuredClone(npc)
    const first = worldEdge(state, 'home', 'oak')!.hours
    const last = first + worldEdge(state, 'oak', 'ford')!.hours
    expect(startNpcRoute(state, npc, 'ford', 'travel', 'visit')).toBe(true)
    expect(npc.activity).toMatchObject({
      purpose: 'visit', originId: 'home', destinationId: 'ford', path: ['home', 'oak', 'ford'],
      departureHour: 0, edgeIndex: 0, arrivalHour: first, estimatedArrivalHour: last,
    })
    expect(nextNpcBoundary(state)).toBe(first / 2)
    advanceTime(state, first / 2)
    expect(nextNpcBoundary(state)).toBe(first)
    advanceTime(state, first / 2 - 1)
    expect(npc.nodeId).toBe('home')
    expect(npcIsLocal(state, npc)).toBe(false)
    expect(dispatch(state, { type: 'RECRUIT', npcId: id }).ok).toBe(false)
    advanceTime(state, 1)
    expect(npc).toMatchObject({ status: 'travel', nodeId: 'oak', activity: { edgeIndex: 1, arrivalHour: last } })
    state.location.nodeId = 'oak'
    expect(dispatch(state, { type: 'TALK', npcId: id }).ok).toBe(false)
    advanceTime(state, last - first)
    expect(npc).toMatchObject({ id, name, homeNodeId, equipment, inventory, gold, affinity, relationships, status: 'alive', nodeId: 'ford' })
    expect(npc.activity?.path).toBeUndefined()
    expect(npcIsLocal(state, npc)).toBe(false)
    expect(npc.travelHistory).toMatchObject([
      { kind: 'departure', hour: 0, nodeId: 'home', destinationId: 'ford', purpose: 'visit' },
      { kind: 'arrival', hour: last, nodeId: 'ford', departureHour: 0 },
    ])
    expect(npc.travelCooldownUntil).toBe(last + NPC_TRAVEL.cooldownDays * DAY)
    advanceTime(state, NPC_TRAVEL.cooldownDays * DAY - 1)
    expect(npc.status).toBe('alive')
    state.location.nodeId = 'ford'
    expect(npcIsLocal(state, npc)).toBe(true)
    const hired = play(state, { type: 'RECRUIT', npcId: id })
    expect(hired.partyIds).toEqual([id])
    expect(hired.npcs[id].activity).toBeUndefined()
  })

  it('伴侣返回共同住所而非出生地，随后留驻家中', () => {
    const state = start()
    state.quests = {}
    state.houses.oak = { purchasedHour: 0, storage: {} }
    const npc = state.npcs.home_aran
    npc.affinity = 90
    state.partner = { npcId: npc.id, nodeId: 'oak', sinceHour: 0, lastContactDay: 0 }
    advanceTime(state, 4 * NPC_TRAVEL.intervalDays * DAY, true)
    expect(npc).toMatchObject({ nodeId: 'oak', status: 'alive', homeNodeId: 'home' })
    expect(npc.travelHistory?.map(event => event.kind)).toEqual(['departure', 'return_home'])
    expect(npc.travelHistory?.[0].purpose).toBe('return_home')
    expect(state.partner?.npcId).toBe(npc.id)
  })

  it('队友、被扣押者、护送及已获救的临时旅伴、任务发起人与收件人不自主离开', () => {
    const initial = play(start(), { type: 'RECRUIT', npcId: 'home_aran' })
    const letter = Object.values(initial.quests).find(quest => quest.title === '送往白橡的信')!
    const state = play(initial, { type: 'ACCEPT_QUEST', questId: letter.id })
    const accepted = state.quests[letter.id]
    accepted.deadlineHour = 50 * DAY
    state.eventFlags['custody:home_bren'] = true
    for (const [templateId, targetNpcId] of [['escort', 'home_tovin'], ['rescue', 'home_ida']] as const) {
      const id = `quest-${state.nextQuestId++}`
      const quest: Quest = {
        ...accepted, id, templateId, targetNpcId, targetNodeId: templateId === 'escort' ? 'oak' : 'cave',
        title: '结伴同行', escorting: true, special: false, itemId: undefined,
      }
      state.quests[id] = quest
    }
    const guests = ['home_tovin', 'home_ida']
    expect(questGuests(state).map(npc => npc.id)).toEqual(guests)
    advanceTime(state, 42 * DAY)
    expect(questGuests(state).map(npc => npc.id)).toEqual(guests)
    expect(state.partyIds).toEqual(['home_aran'])
    expect(npcIsLocal(state, state.npcs.home_bren)).toBe(false)
    for (const id of [...guests, 'home_bren', 'home_aran', accepted.issuerId, accepted.targetNpcId!]) {
      expect(state.npcs[id].nodeId).toBe(id === accepted.targetNpcId ? 'oak' : 'home')
      expect(departed(state.npcs[id])).toBeFalsy()
    }
    expect(Object.values(state.npcs).some(departed)).toBe(true)
  })

  it('旅途中寿终不会继续移动或重复结算', () => {
    const state = start()
    const npc = state.npcs.home_aran
    expect(startNpcRoute(state, npc, 'oak', 'travel', 'explore')).toBe(true)
    npc.lifespanHour = DAY
    advanceTime(state, 3 * DAY)
    expect(npc).toMatchObject({ status: 'dead', alive: false, nodeId: 'home' })
    expect(npc.activity).toBeUndefined()
    expect(npc.travelHistory?.some(event => event.kind === 'arrival')).toBe(false)
    expect(state.history.filter(event => event.type === 'NpcDied' && event.subjectIds.includes(npc.id))).toHaveLength(1)
  })

  it('次年补入的居民也有独立身份与行程', () => {
    const next = start()
    next.worldHour = YEAR - DAY
    next.worldSimulation!.lastDay = BALANCE.time.daysPerYear - 1
    delete next.warfare
    initializeWarfare(next)
    for (const id of ['home_aran', 'oak_loran', 'port_levin', 'willow_ilse']) next.npcs[id].lifespanHour = YEAR
    advanceTime(next, 64 * DAY)
    const newcomers = Object.values(next.npcs).filter(resident => resident.id.startsWith('settler/2/'))
    expect(newcomers.length).toBeGreaterThanOrEqual(4)
    expect(newcomers.every(resident => actorIdentity(next, resident.id))).toBe(true)
    expect(newcomers.some(departed)).toBe(true)
  })

  it('继承等待期间延续在途居民的进度，继承后依照原到达时间落脚', () => {
    let state = start()
    const mate = state.npcs.home_tovin
    mate.affinity = 90
    state.alignment = mate.alignment
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: mate.id, nodeId: 'home', sinceHour: 0, lastContactDay: 0 }
    state = withLegacyChild(state, '清川', 'ranger')
    const child = state.dynasty.children[0]
    state.worldHour = adulthoodHour(child) - DAY
    state.worldSimulation!.lastDay = state.worldHour / DAY
    delete state.warfare
    initializeWarfare(state)
    const npc = state.npcs.home_aran
    npc.lifespanHour = state.worldHour + YEAR
    expect(startNpcRoute(state, npc, 'oak', 'travel', 'visit')).toBe(true)
    const activity = structuredClone(npc.activity)
    const inherited = play(play(state, { type: 'RETIRE' }), { type: 'SUCCEED', childId: child.id })
    expect(inherited.worldHour).toBe(adulthoodHour(child))
    expect(inherited.npcs[npc.id].activity).toEqual({ ...activity, road: { checkedAt: inherited.worldHour, delay: 0 } })
    expect(inherited.npcs[npc.id].travelHistory).toEqual([
      ...npc.travelHistory!,
      { ...npc.travelHistory![0], hour: inherited.worldHour, kind: 'incident', outcome: 'avoided' },
    ])
    advanceTime(inherited, activity!.arrivalHour! - inherited.worldHour)
    expect(inherited.npcs[npc.id]).toMatchObject({ nodeId: 'oak', status: 'alive' })
  })
})

describe('旅行者国籍与沿途局势', () => {
  const river = 'oak_charter'
  const coast = 'tidal_league'

  it('按旅客自身国籍决定能否入境，主角的通缉、声望、钱袋和入境特权均不会借给旅客', () => {
    const state = start()
    const npc = state.npcs.oak_loran
    expect(declareWar(state, river, coast)).toBe(true)
    actorIdentity(state)!.citizenshipId = coast
    actorIdentity(state, npc.id)!.citizenshipId = river
    expect(borderRestriction(state, 'oak', 'port')).toBeUndefined()
    expect(borderRestriction(state, 'oak', 'port', npc.id)).toBeTruthy()
    actorIdentity(state)!.citizenshipId = river
    actorIdentity(state, npc.id)!.citizenshipId = coast
    state.gold = 0
    state.politics!.wanted[coast] = 90
    state.politics!.countryReputation[coast] = -90
    expect(borderRestriction(state, 'oak', 'port')).toBeTruthy()
    expect(borderRestriction(state, 'oak', 'port', npc.id)).toBeUndefined()
    expect(startNpcRoute(state, npc, 'port', 'travel', 'return_home')).toBe(true)
    advanceTime(state, worldEdge(state, 'oak', 'port')!.hours)
    expect(npc).toMatchObject({ nodeId: 'port', status: 'alive' })
    expect(state.gold).toBe(0)
  })

  it('下一段路因宣战而关闭时，先到达中转城再中断，不进入封锁边境', () => {
    const state = start()
    const npc = state.npcs.home_aran
    actorIdentity(state, npc.id)!.citizenshipId = river
    expect(startNpcRoute(state, npc, 'port', 'travel', 'trade')).toBe(true)
    expect(npc.activity?.path).toEqual(['home', 'oak', 'port'])
    const crossing = npc.activity!.arrivalHour!
    advanceTime(state, crossing - 1)
    expect(declareWar(state, river, coast)).toBe(true)
    expect(npc.nodeId).toBe('home')
    advanceTime(state, 1)
    expect(npc.nodeId).toBe('oak')
    expect(npc.travelHistory).toContainEqual(expect.objectContaining({
      kind: 'interrupted', hour: crossing, nodeId: 'oak', destinationId: 'port',
    }))
    if (npc.status === 'travel') {
      const next = npc.activity!.path![npc.activity!.edgeIndex! + 1]
      expect(next).not.toBe('port')
      expect(borderRestriction(state, 'oak', next, npc.id)).toBeUndefined()
      expect(npc.activity!.arrivalHour).toBeGreaterThan(state.worldHour)
    } else expect(npc.travelHistory!.at(-1)?.kind).toBe('cancelled')
  })

  it('途中目的地易主时重新检验边境，无法抵达则保留最后合法节点，不能反复空转', () => {
    const state = start()
    const npc = state.npcs.home_aran
    actorIdentity(state, npc.id)!.citizenshipId = river
    expect(startNpcRoute(state, npc, 'reed', 'travel', 'visit')).toBe(true)
    const crossing = npc.activity!.arrivalHour!
    advanceTime(state, crossing - 1)
    expect(declareWar(state, river, coast)).toBe(true)
    expect(changeTownOwner(state, 'reed', coast)).toBe(true)
    expect(borderRestriction(state, 'home', 'reed', npc.id)).toBeTruthy()
    advanceTime(state, 1)
    expect(npc).toMatchObject({ nodeId: 'home', status: 'alive' })
    expect(npc.activity?.path).toBeUndefined()
    expect(npc.travelHistory?.map(event => event.kind)).toEqual(['departure', 'interrupted', 'cancelled'])
    const history = structuredClone(npc.travelHistory)
    expect(startNpcRoute(state, npc, 'reed', 'travel', 'visit')).toBe(false)
    advanceTime(state, DAY)
    expect(npc.travelHistory).toEqual(history)
    expect(npc.nodeId).toBe('home')
  })

  it('原途经城镇易主后改走其他合法道路，绕路仍消耗完整路程时间', () => {
    const state = start()
    const npc = state.npcs.reed_makor
    actorIdentity(state, npc.id)!.citizenshipId = river
    expect(startNpcRoute(state, npc, 'willow', 'travel', 'explore')).toBe(true)
    expect(npc.activity?.path).toEqual(['reed', 'home', 'willow'])
    const crossing = npc.activity!.arrivalHour!
    advanceTime(state, crossing - 1)
    expect(declareWar(state, river, coast)).toBe(true)
    expect(changeTownOwner(state, 'home', coast)).toBe(true)
    advanceTime(state, 1)
    expect(npc).toMatchObject({ nodeId: 'reed', status: 'travel' })
    expect(npc.travelHistory?.at(-1)?.kind).toBe('rerouted')
    const route = npc.activity!
    const remaining = route.path!.slice(route.edgeIndex)
    expect(remaining[0]).toBe('reed')
    expect(remaining).not.toContain('home')
    expect(remaining.at(-1)).toBe('willow')
    let duration = 0
    for (let index = 1; index < remaining.length; index++) {
      const [from, to] = remaining.slice(index - 1)
      expect(borderRestriction(state, from, to, npc.id)).toBeUndefined()
      duration += worldEdge(state, from, to)!.hours
    }
    expect(route.estimatedArrivalHour).toBe(crossing + duration)
    expect(route.arrivalHour).toBe(crossing + worldEdge(state, 'reed', remaining[1])!.hours)
    advanceTime(state, duration - 1)
    expect(npc.nodeId).not.toBe('willow')
    advanceTime(state, 1)
    expect(npc).toMatchObject({ nodeId: 'willow', status: 'alive' })
  })
})

describe('出行保护边界', () => {
  it('直接请求出发也不能让执行交接的角色同时上路', () => {
    const initial = start()
    const letter = Object.values(initial.quests).find(q => q.title === '送往白橡的信')!
    const state = play(initial, { type: 'ACCEPT_QUEST', questId: letter.id })
    for (const id of [letter.issuerId, letter.targetNpcId!]) {
      expect(startNpcRoute(state, state.npcs[id], 'ford', 'travel')).toBe(false)
      expect(state.npcs[id].status).toBe('alive')
    }
  })

  it('道路风险突增且已达改道上限时停在原地，无法冒领任务收益', () => {
    const state = newGame({ name: '候风', origin: 'warrior', worldMode: 'random', worldSize: 'small', worldSeed: 9 })
    const { startNodeId, starterDelivery } = state.world!
    const npc = Object.values(state.npcs).find(n => n.homeNodeId === startNodeId && n.recruitable)!
    const money = npc.gold
    expect(startNpcRoute(state, npc, starterDelivery.targetNodeId, 'quest')).toBe(true)
    const edge = worldEdge(state, startNodeId, starterDelivery.targetNodeId)!
    advanceTime(state, edge.hours - 1)
    npc.activity!.replans = NPC_TRAVEL.maxReplans
    edge.risk = 1
    advanceTime(state, 1)
    expect(npc).toMatchObject({ status: 'alive', nodeId: startNodeId, gold: money, activity: { kind: 'rest' } })
    expect(npc.travelHistory!.slice(-2).map(e => e.kind)).toEqual(['interrupted', 'cancelled'])
  })

  it('常规行程不穿越地下城，地牢外滞留的旧居民沿道路返回城镇', () => {
    const state = start()
    const npc = state.npcs.home_aran
    npc.nodeId = 'cave'
    advanceTime(state, NPC_TRAVEL.intervalDays * DAY, true)
    const exit = npc.travelHistory!.find(e => e.kind === 'departure')!
    expect(exit).toMatchObject({ nodeId: 'cave', destinationId: 'home', purpose: 'return_home' })
    advanceTime(state, DAY, true)
    expect(npc.nodeId).toBe('home')
    expect(npc.travelHistory!.at(-1)!.hour).toBe(exit.hour + worldEdge(state, 'cave', 'home')!.hours)
    for (const resident of Object.values(state.npcs)) {
      if (resident.activity?.path) expect(resident.activity.path).not.toContain('cave')
    }
  })
})
