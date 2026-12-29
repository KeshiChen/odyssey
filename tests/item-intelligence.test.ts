import { createElement } from 'react'
import { withLegacyChild } from './legacy-child'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Atlas } from '../src/ui/Atlas'
import { dateText } from '../src/core/shared'
import { ITEMS } from '../src/content/catalog'
import { classicStarterId } from '../src/content/bounties.json'
import { itemReportLimit } from '../src/content/npc-intelligence.json'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState, ItemIntel } from '../src/core/types'
import { importSave, loadGame, saveGame } from '../src/persistence/save'
import { cancelBounty } from '../src/systems/bounties'
import { adulthoodHour } from '../src/systems/dynasty'
import {
  ITEM_CATEGORIES, isSearchableItem, itemOptions, purchaseItemIntel, type ItemCategory,
} from '../src/systems/item-intelligence'
import { INTEL_FEE, intelMapNode, knownNpcIds, observeNpc } from '../src/systems/npc-intelligence'

function start() {
  return newGame({ name: '寻物者', origin: 'warrior', seed: 42 })
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  if (command.type === 'QUERY_ITEM_INTEL') {
    expect(result.autosave).toBe(true)
    expect(result.state.gold).toBe(state.gold - INTEL_FEE)
    expect(result.state.rngState).toBe(state.rngState)
    expect(result.state.worldHour).toBe(state.worldHour)
  }
  return result.state
}

const query = (state: GameState, itemId: string) => play(state, { type: 'QUERY_ITEM_INTEL', itemId })

function store(state: GameState) {
  let slot: string | null = null
  const storage = { getItem: () => slot, setItem: (_: string, text: string) => { slot = text } }
  const result = saveGame('1', state, false, storage)
  if (!result.ok) throw new Error(result.error)
  return { file: result.value, storage }
}

function reload(state: GameState) {
  const result = loadGame('1', store(state).storage)
  if (!result.ok) throw new Error(result.error)
  return result.value.state
}

describe('情报所 · 物品持有人', () => {
  it('分类互斥并使用已启用的物品，任务品、钥匙和受保护物品不进入菜单', () => {
    const state = start()
    const options = Object.keys(ITEM_CATEGORIES).flatMap(group => {
      const list = itemOptions(state, group as ItemCategory)
      expect(list.every(item => item.type === group)).toBe(true)
      return list.map(item => item.id)
    })
    expect(options).toEqual(expect.arrayContaining(['sword', 'leather', 'charm', 'potion', 'grain']))
    expect(new Set(options).size).toBe(options.length)
    for (const id of ['parcel', 'relic', 'gate_prism', 'clock_charm', 'constructor']) {
      expect(isSearchableItem(id)).toBe(false)
      expect(options).not.toContain(id)
    }
    state.settings.expandedArsenal = false
    const expanded = Object.values(ITEMS).find(item => item.rarity && isSearchableItem(item.id))!
    expect(itemOptions(state, expanded.type as ItemCategory)).not.toContain(expanded)
    expect(purchaseItemIntel(state, expanded.id)).toBeTruthy()
  })

  it('合并同一人背包和装备的数量，可查外地陌生人，不补充人物档案或改变委托', () => {
    const state = start()
    const first = state.npcs.home_tovin
    const other = state.npcs.oak_loran
    first.equipment.mainHand = 'sword'
    first.inventory = { sword: 2 }
    other.inventory = { sword: 1 }
    other.equipment.mainHand = 'staff'
    const before = structuredClone(state)
    const after = query(state, 'sword')
    const holders = after.itemIntel![0].holders
    expect(holders.length).toBeGreaterThan(6)
    expect(new Set(holders.map(row => row.npcId)).size).toBe(holders.length)
    expect(holders.find(row => row.npcId === first.id)).toMatchObject({ carried: 2, equipped: 1, role: first.role })
    const remote = holders.find(row => row.npcId === other.id)
    expect(remote).toMatchObject({ name: other.name, role: other.role, carried: 1, equipped: 0, nodeId: 'oak' })
    for (const field of ['citizenshipId', 'homeNodeId', 'inventory', 'affinity', 'gold']) expect(remote).not.toHaveProperty(field)
    expect(after.npcs).toEqual(before.npcs)
    expect(after.quests).toEqual(before.quests)
    expect(knownNpcIds(after)).not.toContain(other.id)
    expect(after.npcIntel).toEqual(before.npcIntel)
    expect(after.history.at(-1)?.type).toBe('ItemIntelQueried')
    expect(query(after, 'sword').itemIntel).toEqual(after.itemIntel)
  })

  it('不计入商店、主角、随队角色、已故居民或地下城隐藏目标。无结果也只收费一次', () => {
    const state = start()
    for (const npc of Object.values(state.npcs)) npc.inventory = {}
    state.inventory.potion = 9
    state.marketState.home.potion = 12
    state.npcs.home_aran.status = 'party'
    state.partyIds.push('home_aran')
    state.npcs.home_aran.inventory = { potion: 4 }
    Object.assign(state.npcs.home_tovin, { alive: false, status: 'dead', inventory: { potion: 1 } })
    Object.assign(state.npcs.oak_loran, { nodeId: 'cave', inventory: { potion: 1 } })
    const after = query(state, 'potion')
    expect(after.itemIntel).toEqual([{ itemId: 'potion', hour: 0, holders: [] }])
    expect(after.history.at(-1)?.text).toContain('未查到持有人')
  })

  it('途中居民只公开查询时的路段，移动和转交物品后，重新付费才改写结果', () => {
    const state = start()
    const npc = state.npcs.home_aran
    npc.inventory = { charm: 1 }
    npc.status = 'travel'
    npc.activity = { kind: 'travel', path: ['home', 'oak', 'port'], edgeIndex: 0, arrivalHour: 48 }
    const after = query(state, 'charm')
    const report = after.itemIntel![0].holders.find(row => row.npcId === npc.id)!
    expect(report).toMatchObject({ nodeId: 'home', nextNodeId: 'oak', status: 'travel', hour: 0, carried: 1 })
    expect(report).not.toHaveProperty('destinationId')
    after.worldHour = 48
    Object.assign(after.npcs[npc.id], { status: 'alive', nodeId: 'oak', activity: undefined, inventory: {} })
    after.npcs.oak_loran.inventory = { charm: 1 }
    expect(intelMapNode(after, report)).toBe('home')
    const stored = reload(after)
    expect(stored.itemIntel).toEqual(after.itemIntel)
    const fresh = query(stored, 'charm')
    expect(fresh.itemIntel).toHaveLength(1)
    expect(fresh.itemIntel![0].hour).toBe(48)
    expect(fresh.itemIntel![0].holders.some(row => row.npcId === npc.id)).toBe(false)
    expect(fresh.itemIntel![0].holders.find(row => row.npcId === 'oak_loran')).toMatchObject({ nodeId: 'oak', carried: 1 })
  })

  it('亲自偷走背包物品后，人物档案与物品报告分别更新，目标死亡也不擦除旧报告', () => {
    const base = start()
    const npcId = 'home_aran'
    base.npcs[npcId].inventory = { charm: 2 }
    base.rngState = 1 // The two deterministic checks both succeed even at the 5% minimum.
    const first = query(base, 'charm')
    const stolen = play(first, { type: 'NPC_ACTION', action: 'theft', itemId: 'charm', npcId })
    expect(stolen.npcs[npcId].inventory?.charm).toBe(1)
    expect(stolen.itemIntel![0].holders.find(holder => holder.npcId === npcId)?.carried).toBe(2)
    const refreshed = query(stolen, 'charm')
    expect(refreshed.itemIntel![0].holders.find(holder => holder.npcId === npcId)?.carried).toBe(1)
    const dead = reload(play(refreshed, { type: 'NPC_ACTION', action: 'assassinate', npcId }))
    expect(dead.npcIntel![npcId].status).toBe('dead')
    expect(dead.itemIntel).toEqual(refreshed.itemIntel)
    expect(query(dead, 'charm').itemIntel![0].holders.some(holder => holder.npcId === npcId)).toBe(false)
  })

  it('查出新世界居民实际携带的稀有装备，偷走后存读档物品守恒，原情报保留至复查', () => {
    const state = newGame({ name: '寻物者', origin: 'warrior', seed: 14 })
    const npc = state.npcs.home_ida
    const itemId = Object.keys(npc.inventory!).find(id => ITEMS[id].slot && ITEMS[id].rarity === 'rare')!
    expect(itemId).toBeDefined()
    expect(npc.inventory![itemId]).toBe(1)
    expect(state.inventory[itemId]).toBeUndefined()
    expect(Object.values(npc.equipment)).not.toContain(itemId)
    expect(knownNpcIds(state)).not.toContain(npc.id)
    state.rngState = 1 // A guaranteed successful theft, without modifying generated possessions.
    const report = query(state, itemId)
    const historical = structuredClone(report.itemIntel!)
    const holder = historical[0].holders.find(row => row.npcId === npc.id)
    expect(holder).toMatchObject({ carried: 1, equipped: 0, nodeId: 'home', hour: 0 })
    const stolen = play(report, { type: 'NPC_ACTION', action: 'theft', npcId: npc.id, itemId })
    const expectedBag = { ...npc.inventory }
    delete expectedBag[itemId]
    const loaded = reload(stolen)
    for (const after of [stolen, loaded]) {
      expect(after.npcs[npc.id].inventory).toEqual(expectedBag)
      expect(after.npcs[npc.id].equipment).toEqual(npc.equipment)
      expect(after.inventory).toEqual({ ...state.inventory, [itemId]: 1 })
      expect(after.itemIntel).toEqual(historical)
    }
    expect(query(loaded, itemId).itemIntel![0].holders)
      .toEqual(historical[0].holders.filter(row => row.npcId !== npc.id))
  })

  it('世界模拟中的持有人走完路段后，地图仍标记原报告的两端和查询日期', () => {
    const state = newGame({ name: '旅行者', origin: 'ranger', seed: 42, worldMode: 'classic', dynamicWorld: true })
    const week = play(state, { type: 'WAIT', days: 7 })
    const traveler = week.npcs.thorn_aldren
    const saved = reload(query(week, traveler.equipment.mainHand!))
    const intel = saved.itemIntel![0].holders.find(holder => holder.npcId === traveler.id)!
    expect(intel).toMatchObject({ nodeId: 'oak', nextNodeId: 'ford', status: 'travel', equipped: 1, carried: 0 })
    const later = play(saved, { type: 'WAIT', days: 7 })
    expect(later.npcs[intel.npcId].nodeId).not.toBe(intel.nodeId)
    const map = renderToStaticMarkup(createElement(Atlas, {
      state: later, selected: intel.nodeId, intel: later.itemIntel![0].holders.find(holder => holder.npcId === intel.npcId),
      select() {}, begin() {}, send: () => ({ ok: false }), visit() {}, confirmTravel() {},
    }))
    expect(map).toContain('白橡镇 → 浅川镇 途中')
    expect(map).toContain(dateText(week.worldHour, true))
    expect(map).toMatch(/data-node="oak"[^>]+class="[^"]*reported"/)
    expect(map).toMatch(/data-node="ford"[^>]+class="[^"]*reported"/)
  })

  it('守卫拦截与作战中均不可查询，临时队员与长期队员的背包都排除在外', () => {
    const state = start()
    const guest = state.npcs.home_aran
    guest.inventory = { charm: 1 }
    state.quests.guest = {
      ...Object.values(state.quests)[0], id: 'guest', status: 'accepted', templateId: 'escort',
      targetNpcId: guest.id, escorting: true, acceptedHour: 0, deadlineHour: 24,
    }
    expect(query(state, 'charm').itemIntel![0].holders.some(holder => holder.npcId === guest.id)).toBe(false)
    state.guard = { region: 'river', to: 'home', hours: 24, count: 3 }
    expect(purchaseItemIntel(state, 'charm')).toBeTruthy()
    delete state.guard
    const fight = play(state, { type: 'NPC_ACTION', action: 'assault', npcId: 'home_tovin' })
    expect(purchaseItemIntel(fight, 'charm')).toBeTruthy()
    expect(fight.itemIntel).toBeUndefined()
    expect(fight.gold).toBe(state.gold)
  })

  it('人物和物品情报记录查询当时的通缉状态，不从新榜单倒推旧记录', () => {
    const state = start()
    const npc = state.npcs[classicStarterId]
    observeNpc(state, npc.id)
    const itemId = npc.equipment.mainHand!
    const after = query(state, itemId)
    after.eventFlags[`custody:${npc.id}`] = true
    cancelBounty(after, npc.id)
    expect(after.npcIntel![npc.id].wanted).toBe(true)
    expect(after.itemIntel![0].holders.find(row => row.npcId === npc.id)?.wanted).toBe(true)
    expect(query(after, itemId).itemIntel![0].holders.find(row => row.npcId === npc.id)?.wanted).toBe(false)
    const old = structuredClone(after)
    delete old.itemIntel
    delete old.npcIntel![npc.id].wanted
    const loaded = reload(old)
    expect(loaded.itemIntel).toBeUndefined()
    expect(loaded.npcIntel![npc.id].wanted).toBeUndefined()
  })

  it('错误地点、错误物品和金币不足都不会改写情报或扣款', () => {
    const state = query(start(), 'sword')
    function reject(id: string) {
      const before = structuredClone(state)
      expect(purchaseItemIntel(state, id)).toBeTruthy()
      expect(dispatch(state, { type: 'QUERY_ITEM_INTEL', itemId: id }).ok).toBe(false)
      expect(state).toEqual(before)
    }
    for (const id of ['__proto__', 'parcel', 'missing', 'clock_charm', '']) reject(id)
    state.location.nodeId = 'willow'
    reject('herb')
    state.location.nodeId = 'home'
    state.gold = INTEL_FEE - 1
    reject('herb')
  })

  it('随机世界和静态世界均可查询，近期结果按物品去重并限制数量', () => {
    let state = newGame({ name: '寻物者', origin: 'warrior', worldSeed: 42, worldMode: 'random', dynamicWorld: false })
    state.gold = 1000
    const ids = ['sword', 'potion', 'cloth', 'staff', 'grain', 'herb', 'potion']
    for (const id of ids) state = query(state, id)
    const saved = reload(state)
    expect(saved.itemIntel!.map(row => row.itemId)).toEqual([...new Set(ids.reverse())].slice(0, itemReportLimit))
  })

  it('存档拒绝损坏的持有人、时间、地点、数量和重复记录，并保护已有档位', () => {
    const state = query(start(), 'sword')
    const { file, storage } = store(state)
    const previous = storage.getItem()
    function reject(change: (reports: ItemIntel[]) => void) {
      const altered = structuredClone(file)
      change(altered.state.itemIntel!)
      expect(importSave('1', JSON.stringify(altered), true, storage).ok).toBe(false)
      expect(storage.getItem()).toBe(previous)
    }
    reject(reports => { reports[0].itemId = 'parcel' })
    reject(reports => { reports[0].hour++ })
    reject(reports => { reports.push(reports[0]) })
    reject(([report]) => { report.holders.push(report.holders[0]) })
    for (const patch of [
      { npcId: 'missing' }, { status: 'dead' }, { nodeId: 'cave' }, { nodeId: 'missing' },
      { nextNodeId: 'port', nodeId: 'home', status: 'travel' }, { nextNodeId: 'oak' },
      { hour: 1 }, { wanted: '是' }, { carried: -1 }, { carried: 0, equipped: 0 }, { equipped: 2 },
    ]) reject(([report]) => Object.assign(report.holders[0], patch))
  })

  it('下一代不会继承个人购买的物品情报', () => {
    let state = query(start(), 'sword')
    state.location.nodeId = 'oak'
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
    expect(state.itemIntel).toBeUndefined()
  })
})
