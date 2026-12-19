import type { Facility, ID, Region, WorldNode } from '../core/types'
import { DISTRICT_NAMES, DUNGEON_SUFFIXES, SETTLEMENT_SUFFIXES, WORLD_REGIONS, WORLD_SIZES } from './generation-config'
import { integerRoll, pick, type Roll } from './generation-rng'
import { crossesSea, distance, type WorldLandCell } from './generated-terrain'
import type { WorldSettlement, WorldSize, WorldTerrain } from './world-types'

const BASE_FACILITIES: readonly Facility[] = ['tavern', 'inn', 'shop', 'square', 'housing']

function placeName(used: Set<string>, region: Region, suffixes: readonly string[], roll: Roll) {
  const names = DISTRICT_NAMES[region].prefixes.flatMap(prefix => suffixes.map(suffix => prefix + suffix))
  const unused = names.filter(name => !used.has(name))
  const name = pick(unused, roll)
  used.add(name)
  return name
}

export function placeSettlements(size: WorldSize, terrain: WorldTerrain, land: WorldLandCell[], roll: Roll) {
  const settings = WORLD_SIZES[size]
  const townCount = integerRoll(roll, settings.minimum, settings.maximum)
  const dungeonCount = Math.round(townCount * .7)
  const nodes: Record<ID, WorldNode> = {}
  const usedNames = new Set<string>()
  const occupied: WorldLandCell[] = []
  const available = land.filter(cell => cell.x >= 50 && cell.x <= 975 && cell.y >= 45 && cell.y <= 955)
  let towns = 0
  let dungeons = 0

  function select(predicate: (cell: WorldLandCell) => boolean, spacing: number) {
    const candidates = available.filter(cell => predicate(cell) && occupied.every(placed => distance(cell, placed) >= spacing))
    return candidates.length ? pick(candidates, roll) : undefined
  }

  function register(cell: WorldLandCell, node: WorldNode, settlement?: WorldSettlement) {
    occupied.push(cell)
    nodes[node.id] = node
    terrain.nodes[node.id] = {
      terrain: cell.terrain, climate: cell.climate, landmass: cell.landmass,
      resources: [...DISTRICT_NAMES[cell.region].resources],
      ...(settlement && { settlement }),
    }
    return node.id
  }

  function town(cell: WorldLandCell, settlement: WorldSettlement, center = false, safe = false) {
    const id = `w-town-${++towns}`
    const facilities = [...BASE_FACILITIES]
    if (center || safe || settlement !== 'village') facilities.push('training')
    if (center || settlement === 'city') facilities.push('temple', 'info')
    if (safe && settlement === 'village') facilities.push('info')
    if (center && (cell.region === 'north' || cell.region === 'south')) facilities.push('blackmarket')
    return register(cell, {
      id, name: placeName(usedNames, cell.region, SETTLEMENT_SUFFIXES[settlement], roll),
      x: cell.x, y: cell.y, region: cell.region, kind: 'town', facilities,
      danger: safe ? 0 : cell.landmass === 'island' ? 1 : cell.region === 'south' ? integerRoll(roll, 1, 2) : integerRoll(roll, 0, 1),
      description: DISTRICT_NAMES[cell.region].description,
      housingTier: center || settlement === 'city' ? 'city' : settlement === 'village' ? 'village' : 'town',
      ...(center || settlement === 'city' ? { highTraining: true } : {}),
    }, settlement)
  }

  function dungeon(cell: WorldLandCell, danger: number) {
    const id = `w-dungeon-${++dungeons}`
    const floors = danger <= 1 ? integerRoll(roll, 1, 2) : danger <= 3 ? integerRoll(roll, 2, 3) : integerRoll(roll, 3, 5)
    return register(cell, {
      id, name: placeName(usedNames, cell.region, DUNGEON_SUFFIXES, roll),
      x: cell.x, y: cell.y, region: cell.region, kind: 'dungeon', danger, floors, facilities: [],
      description: `沿着岔路走到地上建筑遗留的石基，一段台阶通往地下。${DISTRICT_NAMES[cell.region].description}`,
    })
  }

  const mainland = (cell: WorldLandCell) => cell.landmass === 'mainland'
  const riverPlain = (cell: WorldLandCell) => cell.region === 'river' && cell.terrain === 'plain'
  const start = select(cell => riverPlain(cell) && cell.x > 385 && cell.x < 595 && cell.y > 340 && cell.y < 665, settings.townSpacing)
  if (!start) return
  const startNodeId = town(start, 'village', false, true)
  const neighbor = select(cell => riverPlain(cell) && distance(start, cell) <= 135, settings.townSpacing)
  if (!neighbor) return
  const safeNeighborId = town(neighbor, 'town', false, true)

  for (const region of WORLD_REGIONS) {
    const cell = select(candidate => mainland(candidate) && candidate.region === region &&
      (region !== 'coast' || candidate.coastal) && (region !== 'north' || candidate.nearMountain), settings.townSpacing)
    if (!cell) return
    town(cell, region === 'coast' ? 'port' : region === 'north' ? 'miningTown' : 'city', true)
  }
  const islandPort = select(cell => cell.landmass === 'island' && cell.coastal, settings.townSpacing)
  if (!islandPort || !Object.values(nodes).some(node =>
    terrain.nodes[node.id].settlement === 'port' && terrain.nodes[node.id].landmass === 'mainland' && crossesSea(terrain, node, islandPort))) return
  town(islandPort, 'port')
  while (towns < townCount) {
    const region = WORLD_REGIONS[(towns + integerRoll(roll, 0, 1)) % WORLD_REGIONS.length]
    const cell = select(candidate => mainland(candidate) && candidate.region === region, settings.townSpacing) ??
      select(mainland, settings.townSpacing)
    if (!cell) return
    const rollForKind = roll()
    const type: WorldSettlement = cell.coastal && rollForKind < .24 ? 'port'
      : cell.nearMountain && rollForKind < .37 ? 'miningTown'
        : rollForKind > .91 ? 'city' : rollForKind > .45 ? 'town' : 'village'
    town(cell, type)
  }

  const firstDungeon = select(cell => mainland(cell) && cell.region === 'river' && distance(start, cell) <= 160, settings.dungeonSpacing)
  if (!firstDungeon) return
  dungeon(firstDungeon, 1)
  for (const region of WORLD_REGIONS.slice(1)) {
    const cell = select(candidate => mainland(candidate) && candidate.region === region, settings.dungeonSpacing)
    if (!cell) return
    dungeon(cell, region === 'south' ? 5 : integerRoll(roll, 2, 4))
  }
  while (dungeons < dungeonCount) {
    const region = WORLD_REGIONS[dungeons % WORLD_REGIONS.length]
    const cell = select(candidate => mainland(candidate) && candidate.region === region, settings.dungeonSpacing) ??
      select(mainland, settings.dungeonSpacing)
    if (!cell) return
    const danger = integerRoll(roll, region === 'south' ? 2 : 1, region === 'river' ? 3 : 5)
    dungeon(cell, danger)
  }
  return { nodes, startNodeId, safeNeighborId }
}
