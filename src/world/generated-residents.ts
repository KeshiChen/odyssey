import { ITEMS, NODES } from '../content/catalog'
import type { ID, NpcTemplate, Personality, WorldNode } from '../core/types'
import { DISTRICT_NAMES, FIRST_NAMES, LAST_NAMES } from './generation-config'
import { integerRoll, pick, randomStream, streamSeed } from './generation-rng'
import { CULTURES, residentCultureRegion } from './politics-content'
import type { WorldTerrain } from './world-types'

const PERSONALITIES: readonly Personality[] = ['正直', '逐利', '勇敢', '谨慎', '重情']
const RESIDENT_NAMES = FIRST_NAMES.flatMap(first => LAST_NAMES.map(last => first + last))
const CULTURE_NAMES = Object.fromEntries(Object.entries(CULTURES).map(([region, culture]) =>
  [region, culture.namingPool.flatMap(first => LAST_NAMES.map(last => first + last))],
))
const TRAVELER_ROLES = [
  { role: '行旅护卫', origin: 'warrior', item: 'grain' },
  { role: '寻路旅人', origin: 'ranger', item: 'herb' },
  { role: '行商', origin: 'scholar', item: 'salt' },
  { role: '游方法师', origin: 'mage', item: 'ether' },
  { role: '随行医师', origin: 'priest', item: 'potion' },
] as const

export function populateTowns(nodes: Record<ID, WorldNode>, seed: number, politicsSeed: number, dynamic: boolean) {
  const npcTemplates: Record<ID, NpcTemplate> = {}
  const usedNames = new Set<string>()
  for (const town of Object.values(nodes)) {
    if (town.kind !== 'town') continue
    const roll = randomStream(streamSeed(seed, town.id))
    const residentCount = town.housingTier === 'city' ? 5 : 3
    for (let index = 0; index < residentCount; index++) {
      const id = `${town.id}-person-${index + 1}`
      const culture = residentCultureRegion(politicsSeed, town.id, town.region, id)
      const culturalNames = CULTURE_NAMES[culture].filter(candidate => !usedNames.has(candidate))
      const name = pick(culturalNames.length ? culturalNames : RESIDENT_NAMES.filter(candidate => !usedNames.has(candidate)), roll)
      usedNames.add(name)
      const anchored = index === 0
      const identity = anchored ? { role: '镇务文书', origin: 'scholar', item: DISTRICT_NAMES[town.region].resources[0] }
        : pick(TRAVELER_ROLES, roll)
      const temperament = pick(PERSONALITIES, roll)
      const personality = [temperament, pick(PERSONALITIES.filter(trait => trait !== temperament), roll)]
      npcTemplates[id] = {
        // Larger dynamic settlements have one independent traveller in addition
        // to the clerk and three potential recruits. No extra random draws.
        id, name, homeNodeId: town.id, recruitable: !anchored && !(dynamic && index === 4), origin: identity.origin,
        gender: pick(['女', '男', '其他'], roll), role: identity.role,
        alignment: anchored ? integerRoll(roll, 8, 36) : index === 2 ? integerRoll(roll, -22, 0) : integerRoll(roll, -14, 38),
        personality, preferredItem: identity.item,
        dialogue: anchored ? `我是${town.name}的文书，酒馆里留有给往来旅人的委托。`
          : `我在${town.name}歇脚。出发前先看看路况，天黑之前还有好一段路。`,
        ...(identity.origin === 'priest' && { spells: ['heal'] }),
      }
    }
  }
  return npcTemplates
}

const GOODS = Object.values(ITEMS).filter(item => (item.stock ?? 0) > 0 && item.sellable !== false && item.type !== 'quest')
const STAPLES = ['potion', 'ether', 'herb', 'grain', 'sword', 'cloth'] as const

export function stockMarkets(nodes: Record<ID, WorldNode>, terrain: WorldTerrain, seed: number) {
  const market: WorldSnapshotStock = {}
  for (const town of Object.values(nodes)) {
    if (town.kind !== 'town' || !town.facilities.includes('shop')) continue
    const roll = randomStream(streamSeed(seed, town.id))
    const produce = terrain.nodes[town.id].resources
    const stock = Object.fromEntries(STAPLES.map(item => [item, integerRoll(roll, 3, 8)]))
    for (const item of GOODS) {
      const local = !item.towns?.length || item.towns.some(id => NODES[id]?.region === town.region)
      const staple = produce.includes(item.id)
      if (!local && !staple) continue
      if (!staple && town.housingTier === 'village' && item.price > 35) continue
      if (!staple && town.housingTier !== 'city' && roll() < .45) continue
      stock[item.id] = Math.max(stock[item.id] ?? 0, integerRoll(roll, 2, Math.max(2, item.stock!)))
    }
    market[town.id] = stock
  }
  return market
}

type WorldSnapshotStock = Record<ID, Record<ID, number>>
