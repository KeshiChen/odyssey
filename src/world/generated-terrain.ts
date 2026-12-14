import type { Region } from '../core/types'
import type { Roll } from './generation-rng'
import type { WorldClimate, WorldNodeTerrain, WorldTerrain, WorldTerrainKind } from './world-types'

const WIDTH = 44
const HEIGHT = 34

export interface WorldLandCell {
  column: number
  row: number
  x: number
  y: number
  region: Region
  terrain: WorldNodeTerrain['terrain']
  climate: WorldClimate
  landmass: WorldNodeTerrain['landmass']
  coastal: boolean
  nearMountain: boolean
}

export function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function surroundings(cells: WorldTerrainKind[], width: number, height: number, column: number, row: number) {
  const neighbors: WorldTerrainKind[] = []
  for (let y = Math.max(0, row - 1); y <= Math.min(height - 1, row + 1); y++) {
    for (let x = Math.max(0, column - 1); x <= Math.min(width - 1, column + 1); x++) {
      if (x !== column || y !== row) neighbors.push(cells[y * width + x])
    }
  }
  return neighbors
}

export function makeTerrain(roll: Roll): { terrain: WorldTerrain; land: WorldLandCell[] } {
  const coastPhase = roll() * Math.PI * 2
  const ridgePhase = roll() * Math.PI * 2
  const riverPhase = roll() * Math.PI * 2
  const islandCenter = { x: .93 + .009 * roll(), y: .29 + .40 * roll() }
  const islandShape = { x: .034 + .007 * roll(), y: .055 + .025 * roll() }
  const cells: WorldTerrainKind[] = []
  const climates: WorldClimate[] = []
  const land: WorldLandCell[] = []
  for (let row = 0; row < HEIGHT; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const x = (column + .5) / WIDTH
      const y = (row + .5) / HEIGHT
      const shore = .765 + .057 * Math.sin(7 * y + coastPhase) + .023 * Math.sin(18 * y + coastPhase)
      const island = ((x - islandCenter.x) / islandShape.x) ** 2 + ((y - islandCenter.y) / islandShape.y) ** 2 < 1
      const rain = .18 * Math.sin(18 * x + ridgePhase) * Math.cos(12 * y) + .14 * roll()
      const ridge = .235 + .055 * Math.sin(9 * x + ridgePhase)
      const river = .46 + .05 * Math.sin(10 * y + riverPhase) + .022 * Math.sin(21 * y)
      const region: Region = island || x > shore - .10 ? 'coast' : y < .285 ? 'north' : y > .72 ? 'south' : x < .31 ? 'west' : 'river'
      const climate: WorldClimate = region === 'coast' ? 'maritime' : region === 'north' ? 'cold' : region === 'south' ? 'arid' : 'temperate'
      climates.push(x > shore && !island ? 'maritime' : climate)
      if (x > shore && !island) {
        cells.push('water')
      } else if (region === 'river' && Math.abs(x - river) < .017) {
        cells.push('river')
      } else {
        const surface: WorldNodeTerrain['terrain'] = region === 'south' ? 'desert'
          : region === 'north' && y < ridge + rain * .18 ? 'mountain'
          : (region === 'west' && rain > -.08) || (region === 'river' && rain > .24) ? 'forest'
          : 'plain'
        cells.push(surface)
        land.push({
          column, row, x: Math.round(x * 1000), y: Math.round(y * 1000), region, terrain: surface,
          climate, landmass: island ? 'island' : 'mainland', coastal: false, nearMountain: surface === 'mountain',
        })
      }
    }
  }
  for (const cell of land) {
    const neighbors = surroundings(cells, WIDTH, HEIGHT, cell.column, cell.row)
    cell.coastal = neighbors.includes('water')
    cell.nearMountain ||= neighbors.includes('mountain')
  }
  return { terrain: { width: WIDTH, height: HEIGHT, cells, climates, nodes: {} }, land }
}

export function gridPosition(terrain: Pick<WorldTerrain, 'width' | 'height'>, point: { x: number; y: number }) {
  return {
    column: Math.min(terrain.width - 1, Math.floor(point.x / 1000 * terrain.width)),
    row: Math.min(terrain.height - 1, Math.floor(point.y / 1000 * terrain.height)),
  }
}

export function crossesSea(terrain: WorldTerrain, from: { x: number; y: number }, to: { x: number; y: number }) {
  const checks = Math.ceil(distance(from, to) * Math.max(terrain.width, terrain.height) / 500)
  for (let step = 1; step < checks; step++) {
    const t = step / checks
    const { column, row } = gridPosition(terrain, { x: from.x * (1 - t) + to.x * t, y: from.y * (1 - t) + to.y * t })
    if (terrain.cells[row * terrain.width + column] === 'water') return true
  }
  return false
}
