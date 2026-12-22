import { BALANCE, ITEMS, ORIGINS } from '../content/catalog'
import rules from '../content/resident-loadout.json'
import { marketAssortment } from '../core/economy'
import { itemSlot, statRequirementError } from '../core/equipment'
import type { GameState, Item, NPC, Slot } from '../core/types'
import { worldNode } from '../world/access'
import { integerRoll, type Roll } from '../world/generation-rng'
import { itemIntelAvailable } from './item-intelligence'

const { backpack, professions, rarityWeights } = rules
type Supply = keyof typeof professions.scholar.supplies
const baseRarities: Record<string, string> = rules.baseRarities

function supplyKind(item: Item): Supply {
  if (backpack.magicItems.includes(item.id)) return 'magic'
  if (item.tags?.some(tag => tag === 'food' || tag === 'supply')) return 'food'
  if (item.type === 'trade' || item.type === 'material') return item.type
  return 'medicine'
}

// Only ordinary shop goods are candidates. Quest, bound and unsearchable items
// are additionally excluded via the Information Agency rules at generation.
const goods = Object.values(ITEMS)
  .filter(item => item.stock && item.stock > 0 && item.price > 0 && !item.unique && item.rarity !== 'relic')
  .map(item => ({
    item, slot: itemSlot(item), supply: supplyKind(item),
    rarity: item.rarity ?? baseRarities[item.id] ?? 'common',
  }))

type Candidate = typeof goods[number] & { weight: number }

function choose(pool: Candidate[], roll: Roll) {
  let draw = roll() * pool.reduce((sum, entry) => sum + entry.weight, 0)
  for (const entry of pool) {
    draw -= entry.weight
    if (draw < 0) return entry.item
  }
}

// Creation only. Use the town's permanent assortment, never its changing stock,
// market prices or the player's reputation. No purchases or relic registrations.
export function generateLoadout(state: GameState, npc: NPC, profession: string, wealth: number,
  equipmentRoll: Roll, bagRoll: Roll): void {
  const profile = Object.hasOwn(professions, profession)
    ? professions[profession as keyof typeof professions] : professions.scholar
  const weapons: Record<string, number> = profile.weapons
  const local = marketAssortment(state, worldNode(state, npc.homeNodeId))
  const factor = Math.min(rules.maxWealthFactor, Math.sqrt(wealth))
  const gear: Candidate[] = [], supplies: Candidate[] = []
  for (const entry of goods) {
    const { item, slot, rarity, supply } = entry
    if (!itemIntelAvailable(state, item.id)) continue
    let weight = rarityWeights[rarity as keyof typeof rarityWeights] * (local[item.id] ? 1 : rules.importWeight)
    if (rarity !== 'common') weight *= factor
    if (slot) {
      if (slot === 'mainHand') {
        weight *= weapons[item.tags?.[0] ?? ''] ?? rules.otherWeaponWeight
        if (item.id === ORIGINS[npc.origin]?.weapon) weight *= rules.originWeaponWeight
      }
      if (item.id === BALANCE.start.armor) weight *= rules.starterArmorWeight
      gear.push({ ...entry, weight })
    } else {
      weight *= profile.supplies[supply]
      if (item.id === npc.preferredItem) weight *= backpack.favoriteWeight
      supplies.push({ ...entry, weight })
    }
  }

  // Authored slots and inventory take precedence over random generation.
  const equipment = { ...npc.equipment }
  function equip(slot: Slot) {
    if (equipment[slot]) return
    const valid = gear.filter(entry => entry.slot === slot && !npc.inventory?.[entry.item.id] &&
      !(equipment.offHand && entry.item.twoHanded) && !statRequirementError(npc, entry.item.requirements))
    const item = choose(valid, equipmentRoll)
    if (item) equipment[slot] = item.id
  }
  equip('mainHand')
  equip('body')
  for (const [slot, chance] of Object.entries(rules.extraSlotChances)) {
    if (equipmentRoll() >= chance * factor) continue
    if (slot === 'offHand' && ITEMS[equipment.mainHand ?? '']?.twoHanded) continue
    equip(slot as Slot)
  }
  npc.equipment = equipment

  if (npc.inventory) return
  const bag: Record<string, number> = {}
  npc.inventory = bag
  if (bagRoll() < backpack.emptyChance) return
  let space = BALANCE.economy.capacity
  function pack(item: Item, requested: number) {
    const count = Math.min(space, item.stackLimit ?? Infinity, requested)
    if (count > 0) bag[item.id] = count
    space -= count
  }
  const stacks = 1 + backpack.extraStackChances.filter(chance => bagRoll() < chance * factor).length
  for (let i = 0; i < stacks && space; i++) {
    const item = choose(supplies.filter(entry => !bag[entry.item.id]), bagRoll)
    if (item) pack(item, integerRoll(bagRoll, 1, backpack.maxQuantity))
  }

  // An inherited item may exceed the owner's current ability to equip it.
  const heirloom = bagRoll() < backpack.heirloomChance
  if (space && (heirloom || bagRoll() < backpack.spareGearChance * factor)) {
    const worn = Object.values(equipment)
    const spare = choose(gear.filter(({ item, rarity }) => !worn.includes(item.id) &&
      (!heirloom || rarity === 'rare' || rarity === 'epic')), bagRoll)
    if (spare) pack(spare, 1)
  }
}
