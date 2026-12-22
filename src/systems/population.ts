import { BALANCE, ITEMS, ORIGINS } from '../content/catalog'
import { worldNode, worldResidents } from '../world/access'
import { integerRoll, pick, randomStream, streamSeed } from '../world/generation-rng'
import { calendar, derived, initializeActorArsenal, log, npcQuestLocks } from '../core/shared'
import type { GameState, ID, NPC, NpcTemplate } from '../core/types'
import { LIFE_RULES } from './life'

const { hoursPerDay, daysPerYear } = BALANCE.time
const yearHours = hoursPerDay * daysPerYear
const settlerId = /^settler\/\d+\/([^/]+)$/
const firstSyllables = '安艾奥贝博黛朵恩斐芙加卡凯莱蕾莉洛玛梅奈诺欧瑞萨索塔托维伊尤'
const middleSyllables = '阿安奥白波丹德尔法菲加佳卡克兰莱利莉罗洛米纳尼帕瑞莎瓦亚伊泽'
const lastSyllables = '安贝达德迪多恩尔法芙格迦可拉兰莱乐丽琳伦玛娜南斯塔特温雅伊泽'

// Only run at creation, never when opening a menu or loading a resident's save.
export function initialResidentInventory(state: GameState, npc: NPC): Record<ID, number> {
  const { minQuantity, maxQuantity, goods, extraChance } = BALANCE.residentSupplies
  const roll = randomStream(streamSeed(state.world?.streamSeeds.residents ?? state.seed, `supplies/${npc.id}`))
  const ordinary = (id: ID) => {
    const item = ITEMS[id]
    return item && !item.unique && !item.tags?.includes('bound') && item.sellable !== false &&
      !item.rarity && ['consumable', 'trade', 'material'].includes(item.type)
  }
  const pool = goods.filter(ordinary)
  const first = ordinary(npc.preferredItem) ? npc.preferredItem : pick(pool, roll)
  if (!first) return {}
  const quantity = integerRoll(roll, minQuantity, maxQuantity)
  const inventory = { [first]: Math.min(quantity, BALANCE.economy.capacity, ITEMS[first].stackLimit ?? Infinity) }
  const extras = pool.filter(id => id !== first)
  if (extras.length && inventory[first] < BALANCE.economy.capacity && roll() < extraChance) inventory[pick(extras, roll)] = 1
  return inventory
}

function sample(seed: number, key: string, choices: number) {
  let hash = (2166136261 ^ seed) >>> 0
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  return ((hash ^ (hash >>> 13)) >>> 0) % choices
}

function chooseName(seed: number, id: ID, template: NpcTemplate, taken: Set<string>) {
  const combinations = firstSyllables.length * middleSyllables.length * lastSyllables.length
  const start = sample(seed, `${id}/姓名`, combinations)
  for (let offset = 0; offset < combinations; offset++) {
    const index = (start + offset) % combinations
    const first = firstSyllables[index % firstSyllables.length]
    const middle = middleSyllables[Math.floor(index / firstSyllables.length) % middleSyllables.length]
    const last = lastSyllables[Math.floor(index / (firstSyllables.length * middleSyllables.length))]
    const name = `${first}${middle}${last}`
    if (!taken.has(name)) return name
  }
  return `${template.name}·${id.split('/')[1]}年移居者`
}

function makeSettler(state: GameState, id: ID, template: NpcTemplate, takenNames: Set<string>): NPC {
  const origin = ORIGINS[template.origin]
  const birthHour = state.worldHour - (20 + sample(state.seed, `${id}/年龄`, 15)) * yearHours -
    sample(state.seed, `${id}/生辰`, daysPerYear) * hoursPerDay
  const { minYears, maxYears } = LIFE_RULES.lifespan
  const lifetimeDays = minYears * daysPerYear + sample(state.seed, `${id}/寿命`, (maxYears - minYears + 1) * daysPerYear)
  const home = worldNode(state, template.homeNodeId)
  const npc: NPC = {
    ...template, id, name: chooseName(state.seed, id, template, takenNames), appearance: '旅人', birthHour,
    lifespanHour: birthHour + lifetimeDays * hoursPerDay, stats: { ...origin.stats }, hp: 0, mp: 0,
    fatigue: 0, lifetimeXP: 0, potential: 0, alive: true,
    equipment: { mainHand: origin.weapon, body: BALANCE.start.armor },
    spells: [...new Set([...origin.spells, ...(template.spells ?? [])])], personality: [...template.personality],
    affinity: 0, gold: 25 + sample(state.seed, `${id}/钱袋`, 41), status: 'alive', nodeId: home.id,
    activity: { kind: 'work' }, memory: [], relationships: {},
    dialogue: `我在${home.name}做${template.role}。赶路累了可以先去歇脚，明早再往前走。`,
  }
  const { maxHP, maxMP } = derived(npc)
  npc.hp = maxHP
  npc.mp = maxMP
  initializeActorArsenal(npc)
  npc.inventory = initialResidentInventory(state, npc)
  return npc
}

export function replenishPopulation(state: GameState): number {
  if (state.ending || state.worldHour <= 0 || state.worldHour % yearHours !== 0) return 0
  const { year } = calendar(state.worldHour)
  const marker = `populationYear/${year}`
  if (state.eventFlags[marker]) return 0
  state.eventFlags[marker] = true
  return fillSlots(state, year)
}

function roleAt(townId: ID, recruitable: boolean) {
  return townId + (recruitable ? '/recruit' : '/issuer')
}

// A death can affect the home settlement and the town where a visitor died.
// Only fill a vacant template slot, never duplicate a living traveller or ally.
export function replaceVacancies(state: GameState, deadIds: ID[]): number {
  if (!state.settings.dynamicWorld || state.ending) return 0
  const missing = new Set<string>()
  for (const id of deadIds) {
    const npc = state.npcs[id]
    if (!npc || npc.alive || npc.status !== 'dead') continue
    missing.add(roleAt(npc.homeNodeId, npc.recruitable))
    missing.add(roleAt(npc.nodeId, npc.recruitable))
  }
  return missing.size ? fillSlots(state, calendar(state.worldHour).year, missing) : 0
}

function fillSlots(state: GameState, year: number, missing?: Set<string>) {
  const locks = missing && npcQuestLocks(state)
  const occupied = new Set<ID>()
  const names = new Set<string>([state.player.name])
  for (const npc of Object.values(state.npcs)) {
    names.add(npc.name)
    if (!npc.alive || npc.status === 'dead') continue
    occupied.add(settlerId.exec(npc.id)?.[1] ?? npc.id)
    if (missing && locks && npc.nodeId === npc.homeNodeId && npc.status === 'alive' && !state.eventFlags[`custody:${npc.id}`] &&
        !locks.detained.has(npc.id) && !(npc.recruitable && locks.reserved.has(npc.id))) {
      missing.delete(roleAt(npc.nodeId, npc.recruitable))
    }
  }
  if (missing?.size === 0) return 0

  const arrivals: ID[] = []
  for (const template of Object.values(worldResidents(state))) {
    if (occupied.has(template.id)) continue
    const role = roleAt(template.homeNodeId, template.recruitable)
    if (missing && !missing.has(role)) continue
    const id = `settler/${year}/${template.id}`
    if (Object.hasOwn(state.npcs, id)) continue
    const npc = makeSettler(state, id, template, names)
    names.add(npc.name)
    state.npcs[id] = npc
    arrivals.push(id)
    missing?.delete(role)
  }
  if (arrivals.length) log(state, 'PopulationSettled', missing
    ? `有 ${arrivals.length} 位新居民到来，接手了当地急缺的差事。`
    : `新年有 ${arrivals.length} 位居民在各地定居，接手了空缺的差事。`, arrivals)
  return arrivals.length
}
