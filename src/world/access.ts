import { EDGES, NODES, NPC_TEMPLATES, edgeBetween, shortestPath, type Route } from '../content/catalog'
import type { Edge, GameState, ID } from '../core/types'
import type { WorldSnapshot } from './world-types'

type WorldState = Pick<GameState, 'world'>
type Roads = Map<ID, Map<ID, Edge>>

export const worldNodes = (state: WorldState) => state.world?.nodes ?? NODES
export const worldNode = (state: WorldState, id: ID) => worldNodes(state)[id]
export const worldEdges = (state: WorldState) => state.world?.edges ?? EDGES
export const worldResidents = (state: WorldState) => state.world?.npcTemplates ?? NPC_TEMPLATES

const classicRoads = indexEdges(EDGES)
const worlds = new WeakMap<WorldSnapshot, { roads: Roads; routes: Map<ID, Map<ID, Route>> }>()

function indexEdges(edges: readonly Edge[]) {
  const roads: Roads = new Map()
  for (const { a, b } of edges) {
    if (!roads.has(a)) roads.set(a, new Map())
    if (!roads.has(b)) roads.set(b, new Map())
  }
  for (const edge of edges) {
    roads.get(edge.a)!.set(edge.b, edge)
    roads.get(edge.b)!.set(edge.a, edge)
  }
  return roads
}

function graph(world: WorldSnapshot) {
  let entry = worlds.get(world)
  if (!entry) {
    entry = { roads: indexEdges(world.edges), routes: new Map() }
    worlds.set(world, entry)
  }
  return entry
}

export function worldEdge(state: WorldState, a: ID, b: ID) {
  return state.world ? graph(state.world).roads.get(a)?.get(b) : edgeBetween(a, b)
}

function routesFrom(nodes: readonly ID[], roads: Roads, from: ID, allowed?: (from: ID, to: ID) => boolean) {
  const unvisited = new Set(nodes)
  const routes = new Map<ID, Route>([[from, { path: [from], hours: 0, risk: 0 }]])
  while (unvisited.size) {
    let current: ID | undefined
    let best: Route | undefined
    for (const id of unvisited) {
      const candidate = routes.get(id)
      if (candidate && (!best || candidate.hours < best.hours)) {
        current = id
        best = candidate
      }
    }
    if (!current || !best) break
    unvisited.delete(current)
    for (const [next, edge] of roads.get(current) ?? []) {
      if (!unvisited.has(next) || (allowed && !allowed(current, next))) continue
      const hours = best.hours + edge.hours
      if (hours >= (routes.get(next)?.hours ?? Infinity)) continue
      const risk = best.risk + (1 - best.risk) * edge.risk
      routes.set(next, { path: [...best.path, next], hours, risk })
    }
  }
  return routes
}

export function worldShortestPath(state: WorldState, from: ID, to: ID, allowed?: (from: ID, to: ID) => boolean) {
  if (!state.world && !allowed) return shortestPath(from, to)
  const route = worldRoutesFrom(state, from, allowed).get(to)
  return route ? { ...route, path: [...route.path] } : null
}

export function worldRoutesFrom(state: WorldState, from: ID, allowed?: (from: ID, to: ID) => boolean): ReadonlyMap<ID, Route> {
  const nodes = worldNodes(state)
  if (!Object.hasOwn(nodes, from)) return new Map()
  const snapshot = state.world && graph(state.world)
  let routes = !allowed ? snapshot?.routes.get(from) : undefined
  if (!routes) {
    routes = routesFrom(Object.keys(nodes), snapshot?.roads ?? classicRoads, from, allowed)
    if (!allowed) snapshot?.routes.set(from, routes)
  }
  return routes
}

// Many towns issue contracts on the same day. Reuse route tables while the
// directed crossings are unchanged, keeping only the last policy per map.
type RouteTable = Map<ID, ReadonlyMap<ID, Route>>
const openRoutes = new WeakMap<object, { policy: string; table: RouteTable }>()

export function worldRoutePlanner(state: WorldState, allowed: (from: ID, to: ID) => boolean) {
  const edges = worldEdges(state)
  const closed = new Map<ID, Set<ID>>()
  const blocked: number[] = []
  function check(from: ID, to: ID, direction: number) {
    if (allowed(from, to)) return
    blocked.push(direction)
    if (!closed.has(from)) closed.set(from, new Set())
    closed.get(from)!.add(to)
  }
  edges.forEach(({ a, b }, index) => {
    check(a, b, index * 2)
    check(b, a, index * 2 + 1)
  })
  const policy = blocked.join(',')
  let entry = openRoutes.get(edges)
  if (!entry || entry.policy !== policy) {
    entry = { policy, table: new Map() }
    openRoutes.set(edges, entry)
  }
  const { table } = entry
  const passable = blocked.length ? (from: ID, to: ID) => !closed.get(from)?.has(to) : undefined
  return (origin: ID) => {
    let routes = table.get(origin)
    if (!routes) {
      routes = worldRoutesFrom(state, origin, passable)
      table.set(origin, routes)
    }
    return routes
  }
}
