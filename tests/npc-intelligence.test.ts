import { describe, expect, it } from 'vitest'
import { withLegacyChild } from './legacy-child'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState, IntelCategory, Quest, QuestType } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { adulthoodHour } from '../src/systems/dynasty'
import { loseCompanion } from '../src/systems/life'
import {
  INTEL_FEE, intelMapNode, intelOptions, isNpcVisible, knownNpcIds, latestIntel, observeNpc, purchaseNpcIntel,
} from '../src/systems/npc-intelligence'
import { offeredQuests } from '../src/systems/quests'
import { worldNodes } from '../src/world/access'

const traveler = 'home_aran'
const other = 'home_tovin'
const start = (dynamicWorld = false) => newGame({ name: '旅记', origin: 'warrior', seed: 11, dynamicWorld })

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}：${result.error}`)
  return result.state
}

function visit(state: GameState, nodeId = 'oak') {
  state.location = { kind: 'town', nodeId }
  state.recentTown = nodeId
  if (!state.discovered.includes(nodeId)) state.discovered.push(nodeId)
}

function atAgency(dynamicWorld = false) {
  const state = start(dynamicWorld)
  observeNpc(state, traveler)
  visit(state)
  return state
}

function query(state: GameState, npcId = traveler, category: IntelCategory = 'known') {
  const result = dispatch(state, { type: 'QUERY_NPC_INTEL', category, npcId })
  if (!result.ok) throw new Error(result.error)
  expect(result.autosave).toBe(true)
  expect(result.state.gold).toBe(state.gold - INTEL_FEE)
  expect(result.state.worldHour).toBe(state.worldHour)
  return result.state
}

function reload(state: GameState) {
  const loaded = decodeSave(JSON.stringify({
    schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: '2026-12-01T01:00:00Z', state,
  }))
  if (!loaded.ok) throw new Error(loaded.error)
  return loaded.value.state
}

function contract(state: GameState, templateId: QuestType, id = 'contract'): Quest {
  const original = offeredQuests(state, 'home').find(quest => quest.templateId === 'delivery')!
  return state.quests[id] = {
    ...original, id, title: `委托${id}`, templateId, issuerId: 'home_yin', targetNpcId: other,
    targetNodeId: 'home', status: 'accepted', acceptedHour: 0, deadlineHour: 240,
  }
}

describe('情报所 · 名册与委托', () => {
  it('新角色看不到陌生人，交谈、赠礼和已离队的伙伴会留下记录', () => {
    let state = start()
    expect(intelOptions(state, 'known')).toEqual([])
    expect(intelOptions(state, 'quest')).toEqual([])
    expect(latestIntel(state, traveler)).toBeUndefined()
    state = play(state, { type: 'TALK', npcId: traveler })
    state = play(state, { type: 'GIFT', itemId: 'potion', npcId: 'home_yin' })
    state = play(state, { type: 'RECRUIT', npcId: other })
    expect(latestIntel(state, other)).toMatchObject({ status: 'party', source: 'encounter' })
    state = play(state, { type: 'DISMISS', npcId: other })
    visit(state)
    expect(knownNpcIds(state)).toEqual([traveler, other, 'home_yin'])
    for (const id of [traveler, other, 'home_yin']) {
      expect(latestIntel(state, id)).toMatchObject({ nodeId: 'home', source: 'encounter' })
    }
    expect(knownNpcIds(state)).not.toContain('oak_loran')
    expect(latestIntel(state, 'oak_loran')).toBeUndefined()
  })

  it('同名、同职业和同乡仍有独立选项，顺序与存档对象插入顺序无关', () => {
    const state = atAgency()
    state.knownNpcIds = [other, traveler, 'oak_loran']
    const { role, name } = state.npcs[traveler]
    Object.assign(state.npcs[other], { role, name })
    state.npcs.oak_loran.name = name
    const options = intelOptions(state, 'known')
    expect(options).toHaveLength(3)
    expect(new Set(options.map(option => option.label)).size).toBe(3)
    expect(options.find(option => option.npcId === traveler)?.label).toContain('阿兰（巡林人·溪桥村）')
    expect(options.find(option => option.npcId === 'oak_loran')?.label).toContain('佣兵')
    state.knownNpcIds.reverse()
    state.npcs = Object.fromEntries(Object.entries(state.npcs).reverse())
    expect(intelOptions(state, 'known')).toEqual(options)
  })

  it('未见面的收件人可凭委托查询，查询不相识也不触发交付，亲自交付后留下相识记录', () => {
    let state = start()
    const delivery = offeredQuests(state, 'home').find(q => q.templateId === 'delivery')!
    const recipient = delivery.targetNpcId!
    state = play(state, { type: 'ACCEPT_QUEST', questId: delivery.id })
    visit(state, delivery.targetNodeId)
    const before = structuredClone(state)
    state = query(state, recipient, 'quest')
    expect(state.npcs).toEqual(before.npcs)
    expect(state.quests).toEqual(before.quests)
    expect(state.questItems).toEqual(before.questItems)
    expect(state.rngState).toBe(before.rngState)
    expect(knownNpcIds(state)).not.toContain(recipient)
    state = play(state, { type: 'DELIVER_QUEST_ITEM', questId: delivery.id })
    expect(intelOptions(state, 'quest').map(option => option.npcId)).toContain(delivery.issuerId)
    visit(state, 'home')
    state = play(state, { type: 'REPORT_QUEST', questId: delivery.id })
    expect(intelOptions(state, 'quest')).toEqual([])
    expect(knownNpcIds(state)).toContain(recipient)
    expect(latestIntel(state, recipient)?.source).toBe('encounter')
  })

  it('委托关联人物去重，过期、放弃和结案后不再出售专属对象的情报', () => {
    const state = atAgency()
    const first = contract(state, 'find_person', '甲')
    const second = contract(state, 'collect_debt', '乙')
    expect(intelOptions(state, 'quest')).toHaveLength(2)
    const label = intelOptions(state, 'quest').find(option => option.npcId === other)?.label
    expect(label).toContain(first.title)
    expect(label).toContain(second.title)
    first.status = 'abandoned'
    expect(intelOptions(state, 'quest')).toHaveLength(2)
    second.status = 'objectiveComplete'
    expect(intelOptions(state, 'quest')).toHaveLength(2)
    for (const status of ['expired', 'reported', 'abandoned', 'offered'] as const) {
      second.status = status
      expect(intelOptions(state, 'quest')).toEqual([])
      expect(purchaseNpcIntel(state, 'quest', other)).toBeTruthy()
    }
    second.status = 'accepted'
    state.worldHour = second.deadlineHour! + 1
    expect(intelOptions(state, 'quest')).toEqual([])
  })

  it.each(['find_person', 'capture', 'collect_debt', 'escort', 'rescue', 'kidnapping', 'contraband'] as const)(
    '可查询已接委托 %s 的委托人与明确目标', templateId => {
      const state = start()
      const quest = contract(state, templateId)
      expect(intelOptions(state, 'quest').map(option => option.npcId).sort()).toEqual([quest.issuerId, other].sort())
    },
  )

  it('不暴露线索尚未揭开的身份，也不通过营救对象绕过地下城线索', () => {
    const state = atAgency()
    const quest = contract(state, 'retrieve')
    expect(intelOptions(state, 'quest').map(option => option.npcId)).not.toContain(other)
    quest.templateId = 'rescue'
    quest.targetNodeId = state.npcs[other].nodeId = 'cave'
    quest.targetFloor = 2
    const bought = query(state, other, 'quest')
    expect(bought.quests).toEqual(state.quests)
    expect(bought.discovered).toEqual(state.discovered)
    const report = bought.npcIntel![other]
    expect(report.status).toBe('unavailable')
    expect(intelMapNode(bought, report)).toBeUndefined()
    expect(JSON.stringify(report)).not.toContain('cave')
    expect(bought.history.at(-1)?.text).not.toContain('第 2 层')
  })
})

describe('情报所 · 购买与快照', () => {
  it.each(['small', 'standard', 'large'] as const)('随机世界 %s 各地区都有情报所，开启政治模拟时可查询国籍', worldSize => {
    const state = newGame({ name: '候鸟', origin: 'mage', worldSeed: 42, worldMode: 'random', worldSize })
    expect(state.world).toBeDefined()
    const towns = Object.values(worldNodes(state)).filter(node => node.kind === 'town')
    const agencies = towns.filter(node => node.facilities.includes('info'))
    expect(new Set(agencies.map(node => node.region))).toEqual(new Set(towns.map(node => node.region)))
    const npc = Object.values(state.npcs).find(npc => npc.nodeId === state.location.nodeId)!
    observeNpc(state, npc.id)
    visit(state, agencies[0].id)
    expect(query(state, npc.id).npcIntel![npc.id].citizenshipId).toBe(state.politics!.identities[npc.id].citizenshipId)
  })

  it('经典世界关闭动态模拟仍可查询，费用恰好扣一次且不动队友钱袋', () => {
    let state = play(start(), { type: 'RECRUIT', npcId: other })
    observeNpc(state, traveler)
    visit(state)
    const companionGold = state.npcs[other].gold
    expect(INTEL_FEE).toBe(10)
    state.gold = INTEL_FEE
    state = query(state)
    expect(state.gold).toBe(0)
    expect(state.npcs[other].gold).toBe(companionGold)
    expect(state.history.filter(event => event.type === 'NpcIntelQueried')).toHaveLength(1)
    expect(state.npcIntel![traveler]).toMatchObject({
      npcId: traveler, name: '阿兰', role: '巡林人', status: 'resident', homeNodeId: 'home', nodeId: 'home', source: 'agency',
    })
    expect(state.npcIntel![traveler].citizenshipId).toBeUndefined()
  })

  it('直接调用逻辑层也拒绝错误地点、分类、无效引用、未见角色、余额不足和过期选择，失败不扣费', () => {
    const state = atAgency()
    function rejected(category: IntelCategory, id: string) {
      const before = structuredClone(state)
      expect(purchaseNpcIntel(state, category, id)).toBeTruthy()
      expect(dispatch(state, { type: 'QUERY_NPC_INTEL', category, npcId: id }).ok).toBe(false)
      expect(state).toEqual(before)
    }
    rejected('known', other)
    rejected('known', '不存在')
    rejected('known', '__proto__')
    rejected('known', '')
    rejected('quest', traveler)
    rejected('other' as IntelCategory, traveler)
    state.gold = INTEL_FEE - 1
    rejected('known', traveler)
    state.gold = INTEL_FEE
    visit(state, 'willow')
    rejected('known', traveler)
  })

  it('旅行分段、旧旅程抵达时间、改道、地图与刷新各自独立，情报只保留一份', () => {
    let state = atAgency()
    const npc = state.npcs[traveler]
    npc.status = 'travel'
    npc.activity = { kind: 'quest', path: ['home', 'oak', 'port'], edgeIndex: 0, arrivalHour: 48 }
    state = query(state)
    const report = state.npcIntel![traveler]
    expect(report).toMatchObject({
      hour: 0, status: 'travel', purpose: 'quest', nodeId: 'home', nextNodeId: 'oak', originId: 'home',
      destinationId: 'port', estimatedArrivalHour: 120,
    })
    state.worldHour = 48
    const actor = state.npcs[traveler]
    actor.nodeId = 'oak'
    actor.activity!.path![2] = 'iron'
    Object.assign(actor.activity!, { edgeIndex: 1, destinationId: 'iron', arrivalHour: 120, purpose: 'trade' })
    expect(isNpcVisible(state, traveler)).toBe(false)
    expect(latestIntel(state, traveler)).toMatchObject({ hour: 0, nodeId: 'home', nextNodeId: 'oak', destinationId: 'port' })
    expect(intelMapNode(state, report)).toBe('home')
    state = query(state)
    expect(Object.keys(state.npcIntel!)).toEqual([traveler])
    expect(latestIntel(state, traveler)).toMatchObject({
      hour: 48, purpose: 'trade', nodeId: 'oak', nextNodeId: 'iron', destinationId: 'iron',
    })
    expect(intelMapNode(state, report)).toBe('home')
    expect(intelMapNode(state, state.npcIntel![traveler])).toBe('oak')
  })

  it('途经地下城时仅标示经过的最后一座城镇', () => {
    const state = atAgency()
    const npc = state.npcs[traveler]
    npc.status = 'travel'
    npc.nodeId = 'cave'
    npc.activity = { kind: 'travel', path: ['home', 'cave', 'oak'], edgeIndex: 1, arrivalHour: 48 }
    state.worldHour = 25
    const intel = query(state).npcIntel![traveler]
    expect(intel.nodeId).toBe('home')
    expect(intel.nextNodeId).toBeUndefined()
    expect(JSON.stringify(intel)).not.toContain('cave')
  })

  it('工作、休息、受阻、拘押与死亡均按查询时刻返回；旧记录不会因远处人物死亡而改变', () => {
    let state = atAgency()
    for (const kind of ['work', 'rest'] as const) {
      state.npcs[traveler].activity = { kind }
      state = query(state)
      expect(state.npcIntel![traveler].status).toBe(kind)
    }
    state.npcs[traveler].travelHistory = [{
      kind: 'interrupted', hour: 0, nodeId: 'home', destinationId: 'willow', purpose: 'trade', departureHour: 0,
    }]
    expect(query(state).npcIntel![traveler]).toMatchObject({ status: 'interrupted', destinationId: 'willow' })
    state.eventFlags[`custody:${traveler}`] = true
    state = query(state)
    expect(latestIntel(state, traveler)?.status).toBe('detained')
    state.worldHour = 36
    loseCompanion(state, traveler, '病逝')
    expect(latestIntel(state, traveler)).toMatchObject({ status: 'detained', hour: 0 })
    expect(query(state).npcIntel![traveler]).toMatchObject({ status: 'dead', deathHour: 36, hour: 36 })
    state.history = state.history.filter(event => event.type !== 'NpcDied')
    expect(query(state).npcIntel![traveler].deathHour).toBeUndefined()
  })

  it('异地行踪不会从档案泄漏，重逢后亲自确认的记录在离开后仍然保留', () => {
    let state = query(atAgency())
    state.worldHour = 24
    state.npcs[traveler].nodeId = 'port'
    expect(latestIntel(state, traveler)?.nodeId).toBe('home')
    visit(state, 'port')
    expect(latestIntel(state, traveler)).toMatchObject({ source: 'encounter', nodeId: 'port', hour: 24 })
    state = play(state, { type: 'TALK', npcId: traveler })
    visit(state)
    expect(latestIntel(state, traveler)).toMatchObject({ source: 'encounter', nodeId: 'port' })
  })
})

describe('情报所 · 存档与代际', () => {
  it('保存行踪快照，旧档仅恢复当前角色亲历的关系，不凭世界事件建立名册', () => {
    const state = query(atAgency(true))
    const loaded = reload(state)
    expect(loaded.knownNpcIds).toEqual(state.knownNpcIds)
    expect(loaded.npcIntel).toEqual(state.npcIntel)
    const old = play(start(), { type: 'TALK', npcId: traveler })
    delete old.knownNpcIds
    delete old.npcIntel
    old.history.push({ ...old.history[0], id: 'event-legacy', type: 'NpcDied', subjectIds: [other] })
    visit(old)
    const migrated = reload(old)
    expect(knownNpcIds(migrated)).toEqual([traveler])
    expect(latestIntel(migrated, traveler)).toBeUndefined()
    expect(query(migrated).npcIntel![traveler].source).toBe('agency')
  })

  it('继承人认识近亲，但并不继承上一代购买的情报与熟人名单', () => {
    let state = query(atAgency())
    const partner = state.npcs.oak_loran
    partner.affinity = 80
    state.alignment = partner.alignment
    state.houses.oak = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: partner.id, nodeId: 'oak', sinceHour: 0, lastContactDay: 0 }
    state = withLegacyChild(state, '新月', 'scholar')
    const heir = state.dynasty.children[0]
    state.worldHour = adulthoodHour(heir)
    state = play(state, { type: 'RETIRE' })
    state = play(state, { type: 'SUCCEED', childId: heir.id })
    expect(knownNpcIds(state)).toContain(partner.id)
    expect(knownNpcIds(state)).toContain('family-founder')
    expect(knownNpcIds(state)).not.toContain(traveler)
    expect(latestIntel(state, traveler)).toBeUndefined()
    expect(state.npcIntel?.[traveler]).toBeUndefined()
  })
})

describe('目击与追踪边界', () => {
  it('抵达城镇时更新可见熟人的记录，途经城镇不会自动认识全体居民', () => {
    const state = atAgency()
    observeNpc(state, 'oak_fenn')
    visit(state, 'home')
    state.rngState = 12345
    const arrival = play(query(state, 'oak_fenn'), { type: 'TRAVEL_TO', nodeId: 'oak' })
    expect(arrival.location).toMatchObject({ kind: 'town', nodeId: 'oak' })
    expect(arrival.npcIntel!.oak_fenn).toMatchObject({ source: 'encounter', nodeId: 'oak', hour: arrival.worldHour })
    expect(arrival.npcIntel![traveler].hour).toBe(0)
    expect(knownNpcIds(arrival)).not.toContain('oak_seren')
  })

  it('亲自交接临时旅伴后，不再把对方记作随队同行', () => {
    const state = start(true)
    const quest = contract(state, 'escort')
    quest.escorting = quest.handoffReady = true
    observeNpc(state, other)
    expect(state.npcIntel![other].status).toBe('party')
    const after = play(state, { type: 'QUEST_OBJECTIVE', questId: quest.id })
    expect(after.npcIntel![other]).toMatchObject({ source: 'encounter', status: 'rest', nodeId: 'home' })
    expect(after.quests[quest.id].status).toBe('objectiveComplete')
  })
})
