/// <reference types="vite/client" />
import type { Edge, ID, Origin, Region, Spell } from '../core/types'
import balanceData from './balance.json'
import worldData from './world.json'
import { buildContentCatalog } from './content-packs'
import { BUILTIN_CONTENT, BUILTIN_REFERENCES } from './builtin-content'
import type { RegionDefinition } from './content-packs'

function index<T extends { id: ID }>(entries: T[]): Record<ID, T> {
  const entriesById: Record<ID, T> = Object.create(null)
  for (const entry of entries) {
    if (entriesById[entry.id]) throw new Error(`游戏数据 ID 重复：${entry.id}`)
    entriesById[entry.id] = entry
  }
  return entriesById
}

const packImports = import.meta.glob('./packs/*.json', { eager: true, import: 'default' })
const catalog = buildContentCatalog(
  BUILTIN_CONTENT, Object.entries(packImports).map(([path, data]) => ({ path, data })), BUILTIN_REFERENCES,
)

for (const node of Object.values(catalog.nodes)) Object.freeze(node)
export const NODES = Object.freeze(catalog.nodes)
export const EDGES = Object.freeze(catalog.edges.map(edge => Object.freeze(edge)))
export const REGIONS = catalog.regions as Record<Region, RegionDefinition>
export const ITEMS = catalog.items
export const ENEMIES = catalog.enemies
export const SKILLS = catalog.skills
export const NPC_TEMPLATES = catalog.npcs
export const DUNGEON_LAYOUTS = catalog.dungeons
export const PACKS = catalog.packs
export const CONTENT_PROVENANCE = catalog.provenance
export const ORIGINS = index<Origin>(balanceData.origins)
export const SPELLS = index<Spell>(balanceData.spells as Spell[])
export const BLACK_MARKET: Record<ID, number> = worldData.blackMarket
export const BALANCE = balanceData

const roads = new Map<ID, Map<ID, Edge>>()
for (const edge of EDGES) {
  if (!roads.has(edge.a)) roads.set(edge.a, new Map())
  if (!roads.has(edge.b)) roads.set(edge.b, new Map())
  roads.get(edge.a)!.set(edge.b, edge)
  roads.get(edge.b)!.set(edge.a, edge)
}

export function edgeBetween(a: ID, b: ID): Edge | undefined {
  return roads.get(a)?.get(b)
}

export interface Route {
  path: ID[]
  hours: number
  risk: number
}

const routeCache = new Map<ID, Map<ID, Route>>()

function computeRoutes(from: ID): Map<ID, Route> {
  const frontier = new Set(Object.keys(NODES))
  const routes = new Map<ID, Route>([[from, { path: [from], hours: 0, risk: 0 }]])
  while (frontier.size) {
    let current: ID | undefined
    let route: Route | undefined
    for (const id of frontier) {
      const candidate = routes.get(id)
      if (candidate && (!route || candidate.hours < route.hours)) {
        current = id
        route = candidate
      }
    }
    if (current === undefined || route === undefined) break
    frontier.delete(current)
    for (const [neighbor, edge] of roads.get(current) ?? []) {
      if (!frontier.has(neighbor)) continue
      const nextHours = route.hours + edge.hours
      const prior = routes.get(neighbor)
      if (prior && prior.hours <= nextHours) continue
      routes.set(neighbor, {
        path: [...route.path, neighbor], hours: nextHours, risk: route.risk + (1 - route.risk) * edge.risk,
      })
    }
  }
  return routes
}

export function shortestPath(from: ID, to: ID): Route | null {
  if (!NODES[from] || !NODES[to]) return null
  let routes = routeCache.get(from)
  if (!routes) {
    routes = computeRoutes(from)
    routeCache.set(from, routes)
  }
  const route = routes.get(to)
  return route ? { ...route, path: [...route.path] } : null
}

function requireContent(condition: unknown, description: string): asserts condition {
  if (!condition) throw new Error(`游戏数据无效：${description}`)
}

for (const [id, amount] of Object.entries(BLACK_MARKET)) {
  requireContent(ITEMS[id] && ITEMS[id].type !== 'quest' && Number.isInteger(amount) && amount > 0, id)
}
for (const origin of Object.values(ORIGINS)) {
  requireContent(ITEMS[origin.weapon]?.type === 'weapon' && origin.spells.every(id => SPELLS[id]), origin.id)
}
for (const spell of Object.values(SPELLS)) {
  requireContent(Number.isInteger(spell.cost) && spell.cost >= 0 && spell.mp > 0, spell.id)
}
