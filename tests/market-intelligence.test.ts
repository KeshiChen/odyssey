import { describe, expect, it } from 'vitest'
import { withLegacyChild } from './legacy-child'
import { BALANCE } from '../src/content/catalog'
import { marketReportLimit } from '../src/content/npc-intelligence.json'
import { commodityIds, equilibriumStock, localQuote, supplyStatus } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { advanceTime } from '../src/core/time'
import type { Command, GameState } from '../src/core/types'
import { importSave, loadGame, saveGame } from '../src/persistence/save'
import { adulthoodHour } from '../src/systems/dynasty'
import { purchaseMarketIntel } from '../src/systems/market-intelligence'
import { INTEL_FEE } from '../src/systems/npc-intelligence'
import { declareWar } from '../src/systems/warfare'
import { worldNodes } from '../src/world/access'

const start = () => newGame({ name: '行商', origin: 'warrior', seed: 42, worldMode: 'classic' })
function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  if (command.type === 'QUERY_MARKET_INTEL') {
    expect(result.autosave).toBe(true)
    expect(result.state.gold).toBe(state.gold - INTEL_FEE)
    expect(result.state.rngState).toBe(state.rngState)
    expect(result.state.worldHour).toBe(state.worldHour)
  }
  return result.state
}
const query = (state: GameState, itemId = 'grain') => play(state, { type: 'QUERY_MARKET_INTEL', itemId })

function store(state: GameState) {
  let slot: string | null = null
  const storage = { getItem: () => slot, setItem: (_: string, text: string) => { slot = text } }
  const result = saveGame('1', state, false, storage)
  if (!result.ok) throw Error(result.error)
  return { storage, file: result.value }
}
function reload(state: GameState) {
  const result = loadGame('1', store(state).storage)
  if (!result.ok) throw Error(result.error)
  return result.value.state
}

describe('商品市场行情与商业存档', () => {
  it.each(['classic','random'] as const)('%s 大地图行情含各地实际税费与声望折扣，未修改库存或私人情报', worldMode => {
    const state = newGame({ name: '行商', origin: 'warrior', worldMode, seed: 42, worldSize: 'large', initialChaos: 100 })
    const nodes = Object.values(worldNodes(state))
    state.location.nodeId = nodes.find(node => node.facilities.includes('info'))!.id
    state.regionalReputation.river = 100
    const result = query(state, 'salt')
    const report = result.marketIntel![0]
    expect(report.hour).toBe(0)
    expect(report.towns.length).toBe(nodes.filter(node => node.facilities.includes('shop')).length)
    expect(report.towns.length).toBeGreaterThan(8)
    for (const row of report.towns) {
      const node = worldNodes(state)[row.nodeId]
      const baseline = equilibriumStock(state, node, 'salt')
      const stock = state.marketState[node.id].salt ?? 0
      expect(row).toEqual({ nodeId: node.id, stock, baseline, ...localQuote(state, 'salt', node.id), status: supplyStatus(stock, baseline) })
    }
    expect(result.marketState).toEqual(state.marketState)
    expect(result.itemIntel).toEqual(state.itemIntel)
    expect(result.npcIntel).toEqual(state.npcIntel)
    expect(reload(result).marketIntel).toEqual(result.marketIntel)
  })

  it('无效物品、非法设施、拦截、资金不足或缺少有效报价时不扣款', () => {
    const state = query(start())
    function reject(itemId = 'grain') {
      const before = structuredClone(state)
      expect(purchaseMarketIntel(state, itemId)).toBeTruthy()
      expect(dispatch(state, { type: 'QUERY_MARKET_INTEL', itemId }).ok).toBe(false)
      expect(state).toEqual(before)
    }
    for (const id of ['__proto__', 'missing', 'parcel', 'sword', 'potion', '']) reject(id)
    state.settings.expandedArsenal = false
    reject('cold_iron')
    state.location.nodeId = 'cave'
    reject()
    state.location.nodeId = 'home'
    state.guard = { region: 'river', to: 'home', hours: 24, count: 3 }
    reject()
    delete state.guard
    state.marketState.iron.grain = -1
    reject()
    state.marketState.iron.grain = 0
    state.gold = INTEL_FEE - 1
    reject()
  })

  it('实际买卖、战争和跨日不刷新历史记录，重新购买才更新，存档保留最近五种', () => {
    let state = query(start())
    const report = structuredClone(state.marketIntel![0])
    state = play(state, { type: 'BUY_ITEM', itemId: 'grain' })
    expect(state.marketIntel![0]).toEqual(report)
    expect(declareWar(state, 'tidal_league', 'oak_charter')).toBe(true)
    state.marketState.oak.grain = 100
    advanceTime(state, 24)
    state = reload(state)
    expect(state.marketIntel![0]).toEqual(report)
    state = query(state)
    expect(state.marketIntel).toHaveLength(1)
    expect(state.marketIntel![0].hour).toBe(24)
    expect(state.marketIntel![0].towns.find(row => row.nodeId === 'oak')!.stock).toBe(state.marketState.oak.grain)
    state.gold = 1000
    for (const item of commodityIds) state = query(state, item)
    expect(reload(state).marketIntel!.map(report => report.itemId)).toEqual(commodityIds.slice(-marketReportLimit).reverse())
  })

  it('海盐战时短缺在停战后消退，必须再次查询才能看到变化', () => {
    let state = play(start(), { type: 'WAIT', days: 24 })
    state = query(state, 'salt')
    const town = (s: GameState) => s.marketIntel![0].towns.find(row => row.nodeId === 'fern')
    expect(town(state)).toMatchObject({ stock: 2, status: '短缺', buy: 14, sell: 8 })
    const later = play(state, { type: 'WAIT', days: 9 })
    expect(town(later)).toEqual(town(state))
    expect(town(query(later, 'salt'))).toMatchObject({ stock: 4, status: '正常', buy: 9, sell: 6 })
  })

  it('读取无经济扩展的旧档不重置存量，存取小数余量后跨日连续', () => {
    const old = start()
    old.marketState.home.grain = 1
    const state = reload(old)
    expect(state.commodityMarket).toBeUndefined()
    expect(state.marketIntel).toBeUndefined()
    expect(state.marketState).toEqual(old.marketState)
    advanceTime(state, 48)
    const restored = reload(state)
    expect(restored.commodityMarket).toEqual(state.commodityMarket)
    advanceTime(state, 24 * 8)
    advanceTime(restored, 24 * 8)
    expect(restored.marketState).toEqual(state.marketState)
    expect(restored.commodityMarket).toEqual(state.commodityMarket)
  })

  it('拒绝伪造地点、行情、价格、数量、日期、余量和重复记录，原存档不被覆盖', () => {
    const state = query(start())
    advanceTime(state, BALANCE.time.hoursPerDay)
    const { file, storage } = store(state)
    const original = storage.getItem()
    function reject(change: (state: GameState) => void) {
      const damaged = structuredClone(file)
      change(damaged.state)
      expect(importSave('1', JSON.stringify(damaged), true, storage).ok).toBe(false)
      expect(storage.getItem()).toBe(original)
    }
    reject(s => { s.marketIntel![0].hour = 48 })
    reject(s => { s.marketIntel![0].itemId = 'parcel' })
    reject(s => { s.marketIntel!.push(s.marketIntel![0]) })
    reject(s => { s.marketIntel![0].towns.pop() })
    reject(s => { s.marketIntel![0].towns[1] = s.marketIntel![0].towns[0] })
    for (const change of [{ buy: 0 }, { sell: 999 }, { nodeId: 'cave' }, { stock: -2 }, { status: '假情报' }, { baseline: 0 }]) {
      reject(s => Object.assign(s.marketIntel![0].towns[0], change))
    }
    reject(s => { s.commodityMarket!.lastDay++ })
    reject(s => { s.commodityMarket!.fractions.home.potion = 1 })
    reject(s => { s.commodityMarket!.fractions.home.grain = 1000 })
    reject(s => { s.commodityMarket!.fractions.cave = {} })
    reject(s => { s.marketState.home.grain = -1 })
  })

  it('继承保留世界经济和真实库存，不转交前代购买的行情', () => {
    let state = query(start())
    advanceTime(state, 24)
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
    const successor = play(state, { type: 'SUCCEED', childId: heir.id })
    expect(successor.marketIntel).toBeUndefined()
    expect(successor.marketState).toEqual(state.marketState)
    expect(successor.commodityMarket).toEqual(state.commodityMarket)
  })
})
