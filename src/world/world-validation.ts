import { BALANCE, ENEMIES, ITEMS, ORIGINS, SPELLS } from '../content/catalog'
import { authoredTraits } from '../systems/trait-generation'
import { WORLD_REGIONS, WORLD_SIZES } from './generation-config'
import { crossesSea, gridPosition, surroundings } from './generated-terrain'
import { validInitialChaos } from './initial-chaos'
import { WORLD_STREAMS, type WorldSnapshot, type WorldSize } from './world-types'

const TERRAINS = new Set(['water', 'river', 'plain', 'forest', 'mountain', 'desert'])
const CLIMATES = new Set(['temperate', 'cold', 'maritime', 'arid'])
const SETTLEMENTS = new Set(['village', 'town', 'city', 'port', 'miningTown'])
const FACILITIES = new Set(['tavern', 'inn', 'shop', 'training', 'info', 'square', 'blackmarket', 'housing', 'temple'])
const PERSONALITIES = new Set(['正直', '逐利', '勇敢', '谨慎', '重情'])
const DIRECTIONS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const
const ID = /^w-[a-z0-9-]{1,58}$/
const TILES = /^[#.<>CQHrwbsBDEK^]+$/

function object(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return (prototype === Object.prototype || prototype === null) &&
    !Object.keys(value).some(key => key === '__proto__' || key === 'constructor' || key === 'prototype')
}

function string(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 && value.length < 500
}

function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function isSize(value: unknown): value is WorldSize {
  return typeof value === 'string' && Object.hasOwn(WORLD_SIZES, value)
}

function validFloor(input: unknown, terminal: boolean) {
  if (!object(input) || !string(input.name) || !Array.isArray(input.rows) || !integer(input.rows.length, 12, 70)) return false
  const rows = input.rows
  if (typeof rows[0] !== 'string' || !integer(rows[0].length, 12, 80) ||
      !rows.every(row => typeof row === 'string' && row.length === rows[0].length && TILES.test(row) &&
        row.startsWith('#') && row.endsWith('#')) ||
      !/^#+$/.test(rows[0]) || !/^#+$/.test(rows[rows.length - 1])) return false
  const map = rows.join('')
  const count = (symbol: string) => map.split(symbol).length - 1
  if (count('<') !== 1 || count('>') !== Number(!terminal) || count('K') !== count('D') || count('K') > 1 ||
      count('B') !== Number(input.boss !== undefined) || !map.includes('H') || !map.includes('Q')) return false
  if (input.boss !== undefined && (typeof input.boss !== 'string' || !Object.hasOwn(ENEMIES, input.boss))) return false
  const entrance = rows.findIndex(row => row.includes('<'))
  const x = rows[entrance].indexOf('<')
  const walk = [{ x, y: entrance, key: false }]
  const visited = new Set([`${x},${entrance},0`])
  const reachable = new Set([`${x},${entrance}`])
  for (const cell of walk) {
    for (const [dx, dy] of DIRECTIONS) {
      const x = cell.x + dx
      const y = cell.y + dy
      const tile = rows[y]?.[x] ?? '#'
      if (tile === '#' || tile === 'D' && !cell.key) continue
      const key = cell.key || tile === 'K'
      const index = `${x},${y}`
      const member = `${index},${Number(key)}`
      if (visited.has(member)) continue
      visited.add(member)
      reachable.add(index)
      walk.push({ x, y, key })
    }
  }
  return reachable.size === map.replaceAll('#', '').length
}

export function validateWorldSnapshot(value: unknown): value is WorldSnapshot {
  if (!object(value) || !integer(value.worldSeed, 0, 0xffffffff) || !integer(value.generatorVersion, 1) || !isSize(value.size) ||
      (value.initialChaos !== undefined && !validInitialChaos(value.initialChaos)) ||
      !object(value.nodes) || !Array.isArray(value.edges) || !object(value.npcTemplates) || !object(value.dungeons) ||
      !object(value.terrain) || !object(value.marketStock) || !object(value.starterDelivery) || !object(value.streamSeeds) ||
      typeof value.startNodeId !== 'string') return false
  const { nodes, dungeons, npcTemplates, terrain, marketStock, starterDelivery, streamSeeds } = value
  const { width, height, cells, climates } = terrain
  if (!integer(width, 12, 120) || !integer(height, 12, 120) || !Array.isArray(cells) || !Array.isArray(climates) ||
      cells.length !== width * height || climates.length !== cells.length || !cells.every(cell => TERRAINS.has(cell)) ||
      !climates.every(climate => CLIMATES.has(climate)) || !object(terrain.nodes) ||
      WORLD_STREAMS.some(stream => !integer(streamSeeds[stream], 0, 0xffffffff))) return false
  const { minimum, maximum } = WORLD_SIZES[value.size]
  const points = Object.entries(nodes)
  if (!integer(points.length, minimum + Math.round(minimum * .7), maximum + Math.round(maximum * .7)) ||
      value.edges.length > points.length - 1 + Math.floor((points.length - 1) * .4) ||
      Object.keys(npcTemplates).length > maximum * 20) return false
  const townIds = new Set<string>()
  const coordinates = new Set<string>()
  const regions = new Set<string>()
  for (const [id, node] of points) {
    const metadata = terrain.nodes[id]
    if (!ID.test(id) || !object(node) || node.id !== id || !string(node.name) || !string(node.description) ||
        typeof node.region !== 'string' || !WORLD_REGIONS.some(region => region === node.region) ||
        !integer(node.x, 0, 1000) || !integer(node.y, 0, 1000) || !integer(node.danger, 0, 5) ||
        !Array.isArray(node.facilities) || node.facilities.some(facility => !FACILITIES.has(facility)) ||
        new Set(node.facilities).size !== node.facilities.length ||
        node.highTraining !== undefined && typeof node.highTraining !== 'boolean' ||
        !object(metadata) || (metadata.landmass !== 'mainland' && metadata.landmass !== 'island') ||
        !Array.isArray(metadata.resources) || metadata.resources.some(resource => typeof resource !== 'string' || !Object.hasOwn(ITEMS, resource))) return false
    const { column, row } = gridPosition({ width, height }, { x: node.x, y: node.y })
    const i = row * width + column
    if (cells[i] === 'water' || cells[i] === 'river' || cells[i] !== metadata.terrain || climates[i] !== metadata.climate ||
        coordinates.has(`${node.x},${node.y}`)) return false
    coordinates.add(`${node.x},${node.y}`)
    if (node.kind === 'town') {
      const nearby = surroundings(cells, width, height, column, row)
      if (typeof metadata.settlement !== 'string' || !SETTLEMENTS.has(metadata.settlement) ||
          !['village', 'town', 'city'].includes(String(node.housingTier)) ||
          metadata.settlement === 'port' && !nearby.includes('water') ||
          metadata.settlement === 'miningTown' && cells[i] !== 'mountain' && !nearby.includes('mountain')) return false
      regions.add(node.region)
      townIds.add(id)
    } else {
      const layouts = dungeons[id]
      if (node.kind !== 'dungeon' || !integer(node.floors, 1, 25) || !Array.isArray(layouts) || layouts.length !== node.floors ||
          !layouts.every((layout, index) => validFloor(layout, index === layouts.length - 1)) || metadata.settlement !== undefined) return false
    }
  }
  const dungeonCount = Math.round(townIds.size * .7)
  if (townIds.size < minimum || townIds.size > maximum || points.length !== townIds.size + dungeonCount ||
      Object.keys(dungeons).length !== dungeonCount || Object.keys(terrain.nodes).length !== points.length ||
      regions.size !== WORLD_REGIONS.length || !townIds.has(value.startNodeId) || Object.keys(marketStock).length !== townIds.size) return false

  const typed = value as unknown as WorldSnapshot
  const start = typed.nodes[typed.startNodeId]
  const targetId = typed.starterDelivery.targetNodeId
  if (starterDelivery.originNodeId !== start.id || typeof targetId !== 'string' || targetId === start.id || !townIds.has(targetId) ||
      !integer(starterDelivery.rewardGold, 1, 10_000) || start.danger !== 0 || typed.nodes[targetId].danger !== 0 ||
      !['shop', 'inn', 'tavern'].every(facility => start.facilities.some(available => available === facility))) return false
  const adjacency = new Map(points.map(([id]) => [id, [] as string[]]))
  const existing = new Set<string>()
  let easyRoad = false
  for (const edge of value.edges) {
    if (!object(edge) || typeof edge.a !== 'string' || typeof edge.b !== 'string' || !adjacency.has(edge.a) || !adjacency.has(edge.b) ||
        edge.a === edge.b || !integer(edge.hours, 2, 10000) || edge.hours % 2 !== 0 || typeof edge.risk !== 'number' ||
        !Number.isFinite(edge.risk) || edge.risk < 0 || edge.risk > 1 || (edge.mode !== 'road' && edge.mode !== 'ferry')) return false
    const id = [edge.a, edge.b].sort().join('/')
    if (existing.has(id)) return false
    existing.add(id)
    const from = typed.terrain.nodes[edge.a]
    const to = typed.terrain.nodes[edge.b]
    const sea = crossesSea(typed.terrain, typed.nodes[edge.a], typed.nodes[edge.b])
    if (edge.mode === 'road' ? sea || from.landmass !== to.landmass : !sea || from.settlement !== 'port' || to.settlement !== 'port') return false
    adjacency.get(edge.a)!.push(edge.b)
    adjacency.get(edge.b)!.push(edge.a)
    if ((edge.a === start.id && edge.b === targetId || edge.b === start.id && edge.a === targetId) &&
        edge.mode === 'road' && edge.risk <= .08 &&
        starterDelivery.rewardGold > Math.ceil(2 * edge.hours / BALANCE.time.hoursPerDay) * BALANCE.travel.goldPerPersonDay) easyRoad = true
  }
  const reached = new Set([start.id])
  const pending = [start.id]
  for (const id of pending) for (const next of adjacency.get(id)!) {
    if (reached.has(next)) continue
    reached.add(next)
    pending.push(next)
  }
  const optionalRoads = value.edges.length - points.length + 1
  if (!easyRoad || reached.size !== points.length || optionalRoads < Math.ceil((points.length - 1) * .2) ||
      optionalRoads > Math.floor((points.length - 1) * .4)) return false

  const residents = new Map<string, { stays: number; recruits: number }>()
  for (const [id, npc] of Object.entries(npcTemplates)) {
    if (!ID.test(id) || !object(npc) || npc.id !== id || !string(npc.name) || !string(npc.gender) || !string(npc.role) ||
        !string(npc.dialogue) || typeof npc.homeNodeId !== 'string' || !townIds.has(npc.homeNodeId) ||
        typeof npc.origin !== 'string' || !Object.hasOwn(ORIGINS, npc.origin) || !integer(npc.alignment, -100, 100) ||
        (npc.innateTraits !== undefined && !authoredTraits(npc.innateTraits, npc.origin)) ||
        typeof npc.recruitable !== 'boolean' || !Array.isArray(npc.personality) || !npc.personality.length ||
        npc.personality.some(trait => !PERSONALITIES.has(trait)) || typeof npc.preferredItem !== 'string' ||
        !Object.hasOwn(ITEMS, npc.preferredItem) || npc.spells !== undefined &&
        (!Array.isArray(npc.spells) || npc.spells.some(spell => typeof spell !== 'string' || !Object.hasOwn(SPELLS, spell)))) return false
    const counts = residents.get(npc.homeNodeId) ?? { stays: 0, recruits: 0 }
    if (npc.recruitable) counts.recruits++
    else counts.stays++
    if (counts.recruits + counts.stays > 20) return false
    residents.set(npc.homeNodeId, counts)
  }
  for (const id of townIds) {
    const roster = residents.get(id)
    const stock = marketStock[id]
    if (!roster || roster.stays < 1 || roster.recruits < 2 || !object(stock) || !Object.keys(stock).length ||
        Object.entries(stock).some(([item, amount]) => !Object.hasOwn(ITEMS, item) || ITEMS[item].type === 'quest' ||
          !integer(amount, 1, 10000))) return false
  }
  return true
}
