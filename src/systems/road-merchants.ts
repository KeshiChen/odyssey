import { BALANCE, BLACK_MARKET, ITEMS, NODES } from '../content/catalog'
import rules from '../content/road-merchants.json'
import { itemSlot } from '../core/item-slot'
import { clamp, log } from '../core/shared'
import type { GameState, ID, Item, MerchantKind, RoadMerchant, Segment } from '../core/types'
import { worldEdge, worldNode } from '../world/access'
import { integerRoll, pick, randomStream, streamSeed, type Roll } from '../world/generation-rng'
import { itemIntelAvailable } from './item-intelligence'
import { canUseBlackMarket } from './law'
import { townConditions, worldRoadRisk } from './world-events'

export const merchantTitle = (kind: MerchantKind) => rules.kinds[kind].name
const kinds = Object.keys(rules.kinds) as MerchantKind[]

function selectKind(state: GameState, risk: number, roll: Roll) {
  const weights = kinds.map(kind => {
    const weight = rules.kinds[kind].weight
    if (kind !== 'black') return weight
    return canUseBlackMarket(state) ? weight * (1 + risk * rules.blackRiskWeight) : 0
  })
  let value = roll() * weights.reduce((sum, weight) => sum + weight, 0)
  return kinds.find((_, i) => (value -= weights[i]) < 0)
}

function eligible(state: GameState, id: ID) {
  return itemIntelAvailable(state, id) && ITEMS[id].price > 0 && !ITEMS[id].unique && ITEMS[id].rarity !== 'relic'
}

function merchandise(state: GameState, kind: MerchantKind, nodeId: ID, roll: Roll, request?: ID) {
  const spec = rules.kinds[kind]
  const region = worldNode(state, nodeId).region
  const goods = new Set(spec.goods)
  if (kind === 'black') {
    for (const id of Object.keys(BLACK_MARKET)) goods.add(id)
    for (const item of Object.values(ITEMS)) {
      if (item.tags?.some(tag => tag === 'illegal' || tag === 'restricted')) goods.add(item.id)
    }
  }
  const valid = (id: ID) => id !== request && eligible(state, id)
  const pool = [...goods].filter(valid)
  if (!pool.length) pool.push(...rules.fallback.filter(valid))
  const inventory: Record<ID, number> = {}
  let space = BALANCE.economy.capacity
  for (let i = 0; i < spec.lines && space > 0 && pool.length; i++) {
    // Favour distant specialties, even when the generated town IDs differ from classic ones.
    const imports = kind === 'foreign' ? pool.filter(id =>
      !ITEMS[id].towns?.some(town => NODES[town]?.region === region)) : []
    const id = pick(imports.length ? imports : pool, roll)
    pool.splice(pool.indexOf(id), 1)
    const item = ITEMS[id]
    const limit = itemSlot(item) ? 1 : Math.min(spec.maxStack, item.stackLimit ?? space)
    inventory[id] = integerRoll(roll, 1, Math.min(space, limit))
    space -= inventory[id]
  }
  return inventory
}

// One offer per commercial road crossing. No named residents, scheduled trips,
// market debits or player RNG are involved. The origin is the quote reference.
export function roadMerchantOffer(state: GameState, segment: Segment): RoadMerchant | undefined {
  const { from, to } = segment
  if (state.lastMerchantHour !== undefined && state.worldHour - state.lastMerchantHour < rules.cooldownHours) return
  const nodes = [worldNode(state, from), worldNode(state, to)]
  if (nodes.some(node => node.kind !== 'town')) return
  const id = `merchant/${from}/${to}/${state.worldHour}`
  const roll = randomStream(streamSeed(state.world?.worldSeed ?? state.seed, id))
  const risk = worldRoadRisk(state, from, to)
  const conditions = nodes.map(node => townConditions(state, node.id))
  const prosperity = conditions.reduce((sum, town) => sum + (town?.prosperity ?? 50), 0) / 2
  const economy = 1 + (prosperity - 50) / 200
  const activity = rules.chance + (nodes.every(node => node.facilities.includes('shop')) ? rules.shopRoadBonus : 0)
    + (nodes[0].region !== nodes[1].region ? rules.interregionalBonus : 0)
  const safety = (1 - risk * rules.riskPenalty) * (conditions.some(town => town?.siege) ? rules.siegeFactor : 1)
  if (roll() >= clamp(activity * safety * economy, 0, 1)) return
  const kind = selectKind(state, risk, roll)
  if (!kind) return
  const spec = rules.kinds[kind]
  const gold = Math.round(integerRoll(roll, spec.gold[0], spec.gold[1]) * economy)
  const request = kind === 'purchasing' ? {
    itemId: pick(rules.requests.filter(id => eligible(state, id)), roll),
    remaining: integerRoll(roll, rules.requestQuantity[0], rules.requestQuantity[1]),
  } : undefined
  if (request && !request.itemId) return
  const inventory = merchandise(state, kind, from, roll, request?.itemId)
  if (!request && !Object.keys(inventory).length) return
  return {
    id, kind, name: spec.name, description: spec.description, from, to, hour: state.worldHour,
    referenceNodeId: from, inventory, gold, buyRate: spec.buyRate, sellRate: spec.sellRate,
    accepts: [...spec.accepts] as Item['type'][], request,
  }
}

export function beginRoadMerchant(state: GameState, segment: Segment) {
  const route = state.travel!
  if (route.merchantChecked !== false) return false
  route.merchantChecked = true
  const merchant = roadMerchantOffer(state, segment)
  if (!merchant) return false
  state.lastMerchantHour = state.worldHour
  route.paused = 'merchant'
  route.merchant = merchant
  log(state, 'RoadMerchant', `在前往${worldNode(state, segment.to).name}的途中遇到了${merchant.name}。`)
  return true
}

export function isMerchantContact(state: GameState, partnerId: ID): boolean {
  const route = state.travel
  const merchant = route?.merchant
  const segment = route?.segments[route.edgeIndex]
  return !!(state.player.alive && !state.guard && !state.combat && !state.ending && state.location.kind === 'travel'
    && route?.paused === 'merchant' && route.merchantChecked && !route.turnBack && !route.meeting && !route.waiting?.length
    && merchant && !merchant.summary && merchant.id === partnerId && merchant.hour === state.worldHour && merchant.hour === state.lastMerchantHour
    && segment && segment.from === state.location.nodeId && segment.from === merchant.from && segment.to === merchant.to
    && worldEdge(state, segment.from, segment.to)?.hours === segment.hours && segment.elapsed * 2 === segment.hours
    && (merchant.kind !== 'black' || canUseBlackMarket(state)))
}
