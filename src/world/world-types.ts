import type { DungeonFloorDefinition } from '../content/content-packs'
import type { Edge, ID, NpcTemplate, WorldNode } from '../core/types'

export type WorldSize = 'small' | 'standard' | 'large'
export type WorldTerrainKind = 'water' | 'river' | 'plain' | 'forest' | 'mountain' | 'desert'
export type WorldClimate = 'temperate' | 'cold' | 'maritime' | 'arid'
export type WorldSettlement = 'village' | 'town' | 'city' | 'port' | 'miningTown'

export interface WorldNodeTerrain {
  terrain: Exclude<WorldTerrainKind, 'water' | 'river'>
  climate: WorldClimate
  landmass: 'mainland' | 'island'
  settlement?: WorldSettlement
  resources: ID[]
}

export interface WorldTerrain {
  width: number
  height: number
  cells: WorldTerrainKind[]
  climates: WorldClimate[]
  nodes: Record<ID, WorldNodeTerrain>
}

export interface WorldEdge extends Edge {
  mode: 'road' | 'ferry'
}

export const WORLD_STREAMS = ['terrain', 'settlements', 'roads', 'politics', 'residents', 'dungeons', 'events', 'market'] as const

export interface WorldSnapshot {
  worldSeed: number
  /** Only present on new simulated worlds. Never replay initialization on load. */
  initialChaos?: number
  generatorVersion: number
  size: WorldSize
  startNodeId: ID
  nodes: Record<ID, WorldNode>
  edges: WorldEdge[]
  npcTemplates: Record<ID, NpcTemplate>
  dungeons: Record<ID, DungeonFloorDefinition[]>
  terrain: WorldTerrain
  marketStock: Record<ID, Record<ID, number>>
  starterDelivery: { originNodeId: ID; targetNodeId: ID; rewardGold: number }
  streamSeeds: Record<(typeof WORLD_STREAMS)[number], number>
}
