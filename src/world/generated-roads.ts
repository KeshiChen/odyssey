import type { ID, WorldNode } from '../core/types'
import { integerRoll, type Roll } from './generation-rng'
import { crossesSea, distance } from './generated-terrain'
import type { WorldEdge, WorldTerrain } from './world-types'

interface Candidate { edge: WorldEdge; weight: number }

function pairRoad(a: WorldNode, b: WorldNode, terrain: WorldTerrain, safe: boolean, roll: Roll): Candidate | undefined {
  const crossing = terrain.nodes[a.id].landmass !== terrain.nodes[b.id].landmass
  const sea = crossesSea(terrain, a, b)
  if (crossing && (!sea || terrain.nodes[a.id].settlement !== 'port' || terrain.nodes[b.id].settlement !== 'port')) return
  if (!crossing && sea) return
  const rugged = [a, b].filter(node => ['mountain', 'desert'].includes(terrain.nodes[node.id].terrain)).length
  const length = distance(a, b)
  const hours = safe ? 24 : Math.max(24, 12 * Math.round(length * (crossing ? .12 : .23 + rugged * .035) / 12))
  const risk = safe ? 0 : Math.round(Math.min(.63, .045 + Math.max(a.danger, b.danger) * .076 + rugged * .045 + roll() * .095) * 100) / 100
  const mode = crossing ? 'ferry' : 'road'
  return { edge: { a: a.id, b: b.id, hours, risk, mode }, weight: safe ? 0 : length * (1 + rugged * .12) + roll() * 13 }
}

export function buildRoads(nodes: Record<ID, WorldNode>, terrain: WorldTerrain, startNodeId: ID, safeNeighborId: ID, roll: Roll) {
  const points = Object.values(nodes)
  const candidates: Candidate[] = []
  for (let a = 0; a < points.length; a++) {
    for (let b = a + 1; b < points.length; b++) {
      const safe = points[a].id === startNodeId && points[b].id === safeNeighborId
      const candidate = pairRoad(points[a], points[b], terrain, safe, roll)
      if (candidate) candidates.push(candidate)
    }
  }
  candidates.sort((a, b) => a.weight - b.weight)
  const groups = new Map(points.map(node => [node.id, node.id]))
  function group(id: ID): ID {
    const parent = groups.get(id)!
    if (id === parent) return id
    const founder = group(parent)
    groups.set(id, founder)
    return founder
  }

  const tree: WorldEdge[] = []
  const alternatives: WorldEdge[] = []
  for (const { edge } of candidates) {
    const from = group(edge.a)
    const to = group(edge.b)
    if (from === to) {
      alternatives.push(edge)
    } else {
      groups.set(from, to)
      tree.push(edge)
    }
  }
  if (tree.length !== points.length - 1) return
  const extra = integerRoll(roll, Math.ceil(tree.length * .20), Math.floor(tree.length * .40))
  if (alternatives.length < extra) return
  return [...tree, ...alternatives.slice(0, extra)]
}
