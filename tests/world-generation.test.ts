import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import { generateWorld, validateWorldSnapshot, type WorldSize } from '../src/world/generation'
import { crossesSea, gridPosition, surroundings } from '../src/world/generated-terrain'
import { WORLD_REGIONS, WORLD_SIZES } from '../src/world/generation-config'

const SIZES = Object.keys(WORLD_SIZES) as WorldSize[]
const SEEDS = [0, 1, 7, 17, 42, 123, 419, 900, 2026, 29681342, 0x80000000, 0xfffffffe, 0xffffffff]

function snapshot(seed: number, size: WorldSize) {
  const world = generateWorld(seed, size)
  if (!world) throw new Error(`No world for ${size}/${seed}`)
  return world
}

describe('随机世界生成', () => {
  it.each(SIZES)('%s 的合法种子可生成连通地图、地域城镇、航线、居民与地牢', size => {
    const range = WORLD_SIZES[size]
    const sample = Array.from({ length: 100 - SEEDS.length }, (_, index) => Math.imul(index + 1, 0x9e3779b1) >>> 0)
    for (const seed of [...SEEDS, ...sample]) {
      const world = snapshot(seed, size)
      expect(JSON.stringify(snapshot(seed, size)) === JSON.stringify(world), `${size}/${seed}`).toBe(true)
      const nodes = Object.values(world.nodes)
      const towns = nodes.filter(node => node.kind === 'town')
      const dungeons = nodes.filter(node => node.kind === 'dungeon')
      expect(world.worldSeed).toBe(seed)
      expect(towns.length).toBeGreaterThanOrEqual(range.minimum)
      expect(towns.length).toBeLessThanOrEqual(range.maximum)
      expect(dungeons.length).toBe(Math.round(towns.length * .7))
      expect(validateWorldSnapshot(world)).toBe(true)
      const indexed = new Map(nodes.map(node => [node.id, [] as string[]]))
      for (const edge of world.edges) {
        indexed.get(edge.a)?.push(edge.b)
        indexed.get(edge.b)?.push(edge.a)
        if (edge.mode === 'road') expect(crossesSea(world.terrain, world.nodes[edge.a], world.nodes[edge.b])).toBe(false)
      }
      const connected = new Set([world.startNodeId])
      const path = [world.startNodeId]
      for (const id of path) {
        for (const next of indexed.get(id)!) {
          if (connected.has(next)) continue
          connected.add(next)
          path.push(next)
        }
      }
      expect(connected.size).toBe(nodes.length)
      const excess = world.edges.length - (nodes.length - 1)
      expect(excess).toBeGreaterThanOrEqual(Math.ceil((nodes.length - 1) * .2))
      expect(excess).toBeLessThanOrEqual(Math.floor((nodes.length - 1) * .4))
      expect(world.edges.some(edge => edge.mode === 'ferry')).toBe(true)
      expect(dungeons.some(node => node.region === 'south' && node.danger === 5)).toBe(true)
      for (const region of WORLD_REGIONS) {
        expect(towns.some(node => node.region === region &&
          node.facilities.includes('temple') && node.facilities.includes('training'))).toBe(true)
        expect(dungeons.some(node => node.region === region)).toBe(true)
      }
      for (const town of towns) {
        const { column, row } = gridPosition(world.terrain, town)
        const nearby = surroundings(world.terrain.cells, world.terrain.width, world.terrain.height, column, row)
        const metadata = world.terrain.nodes[town.id]
        if (metadata.settlement === 'port') expect(nearby).toContain('water')
        if (metadata.settlement === 'miningTown') expect([...nearby, metadata.terrain]).toContain('mountain')
      }
      const stocks = new Set(Object.values(world.marketStock).flatMap(stock => Object.keys(stock)))
      const stockedItems = Object.values(ITEMS).filter(item => item.stock && item.sellable !== false && item.type !== 'quest')
      expect(stockedItems.filter(item => !stocks.has(item.id))).toEqual([])
      const { originNodeId, targetNodeId, rewardGold } = world.starterDelivery
      const route = world.edges.find(edge => [edge.a, edge.b].includes(originNodeId) && [edge.a, edge.b].includes(targetNodeId))
      expect(originNodeId).toBe(world.startNodeId)
      expect(world.nodes[originNodeId].danger).toBe(0)
      expect(world.nodes[targetNodeId].danger).toBe(0)
      expect(world.nodes[originNodeId].facilities).toEqual(expect.arrayContaining(['inn', 'shop', 'tavern']))
      expect(route).toMatchObject({ hours: 24, mode: 'road', risk: 0 })
      const fare = Math.ceil(route!.hours * 2 / BALANCE.time.hoursPerDay) * BALANCE.travel.goldPerPersonDay
      expect(rewardGold).toBeGreaterThan(fare)
    }
  }, 60_000)

  it('同种子和规模返回相同内容，JSON 往返保留地形和布局', () => {
    for (const size of SIZES) {
      const world = snapshot(0xffffffff, size)
      expect(generateWorld(0xffffffff, size)).toEqual(world)
      expect(generateWorld(0, size)?.terrain.cells).not.toEqual(world.terrain.cells)
      expect(new Set(Object.values(world.streamSeeds)).size).toBe(Object.keys(world.streamSeeds).length)
      expect(validateWorldSnapshot(JSON.parse(JSON.stringify(world)))).toBe(true)
    }
    expect(generateWorld(-1, 'small')).toBeUndefined()
    expect(generateWorld(0x100000000, 'large')).toBeUndefined()
    expect(generateWorld(41.5, 'standard')).toBeUndefined()
  })

  it('拒绝悬空引用、伪造航线、缺失居民或短于几何的地牢', () => {
    const world = snapshot(13, 'small')
    const disconnected = structuredClone(world)
    disconnected.edges[0].a = 'w-missing'
    const noFerry = structuredClone(world)
    noFerry.edges = noFerry.edges.filter(edge => edge.mode !== 'ferry')
    const invalidPort = structuredClone(world)
    const port = Object.values(invalidPort.nodes).find(node => invalidPort.terrain.nodes[node.id].settlement === 'port')!
    invalidPort.terrain.nodes[invalidPort.startNodeId].settlement = invalidPort.terrain.nodes[port.id].settlement
    const orphan = structuredClone(world)
    const resident = Object.values(orphan.npcTemplates)[0]
    resident.homeNodeId = 'w-missing'
    const invalidFloor = structuredClone(world)
    const damaged = Object.values(invalidFloor.dungeons)[0][0].rows
    damaged[0] = damaged[0].slice(1)
    const insufficientReward = structuredClone(world)
    insufficientReward.starterDelivery.rewardGold = 1
    const invalid = { null: null, empty: {}, disconnected, noFerry, invalidPort, orphan, invalidFloor, insufficientReward }
    for (const [caseName, state] of Object.entries(invalid)) {
      expect(validateWorldSnapshot(state), caseName).toBe(false)
    }
  })
})
