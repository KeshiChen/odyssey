import { generateDungeon } from './generated-dungeon'
import { populateTowns, stockMarkets } from './generated-residents'
import { buildRoads } from './generated-roads'
import { placeSettlements } from './generated-settlements'
import { makeTerrain } from './generated-terrain'
import { WORLD_SIZES } from './generation-config'
import { integerRoll, randomStream, streamSeed } from './generation-rng'
import { WORLD_STREAMS, type WorldSize, type WorldSnapshot } from './world-types'
import { validateWorldSnapshot } from './world-validation'

export type { WorldSnapshot, WorldSize } from './world-types'
export { validateWorldSnapshot } from './world-validation'

const GENERATOR_VERSION = 1
const MAX_ATTEMPTS = 20

function attemptWorld(worldSeed: number, size: WorldSize, attempt: number, dynamic: boolean): WorldSnapshot | undefined {
  const attemptSeed = streamSeed(worldSeed, `world-${size}-${attempt}`)
  const streamSeeds = Object.fromEntries(WORLD_STREAMS.map(stream => [stream, streamSeed(attemptSeed, stream)])) as WorldSnapshot['streamSeeds']
  const { terrain, land } = makeTerrain(randomStream(streamSeeds.terrain))
  const placement = placeSettlements(size, terrain, land, randomStream(streamSeeds.settlements))
  if (!placement) return
  const { nodes, startNodeId, safeNeighborId } = placement
  const edges = buildRoads(nodes, terrain, startNodeId, safeNeighborId, randomStream(streamSeeds.roads))
  if (!edges) return
  const dungeons = Object.fromEntries(Object.values(nodes).filter(node => node.kind === 'dungeon').map(node =>
    [node.id, generateDungeon(node, randomStream(streamSeed(streamSeeds.dungeons, node.id)))],
  ))
  const starterDelivery = {
    originNodeId: startNodeId, targetNodeId: safeNeighborId,
    rewardGold: integerRoll(randomStream(streamSeed(streamSeeds.events, 'starter-delivery')), 36, 44),
  }
  return {
    worldSeed, generatorVersion: GENERATOR_VERSION, size, startNodeId, nodes, edges,
    npcTemplates: populateTowns(nodes, streamSeeds.residents, streamSeeds.politics, dynamic), dungeons, terrain,
    marketStock: stockMarkets(nodes, terrain, streamSeeds.market), starterDelivery, streamSeeds,
  }
}

export function generateWorld(worldSeed: number, size: WorldSize, dynamic = true): WorldSnapshot | undefined {
  if (!Number.isSafeInteger(worldSeed) || worldSeed < 0 || worldSeed > 0xffffffff || !Object.hasOwn(WORLD_SIZES, size)) return
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const snapshot = attemptWorld(worldSeed, size, attempt, dynamic)
    if (snapshot && validateWorldSnapshot(snapshot)) return snapshot
  }
}
