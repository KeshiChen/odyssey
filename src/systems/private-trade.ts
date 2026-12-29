import { BALANCE, ITEMS } from '../content/catalog'
import { professions } from '../content/npc-travel.json'
import rules from '../content/private-trade.json'
import { marketReferencePrice, marketTraders, tradingModifiers } from '../core/economy'
import { changeEquipment, equipmentError, itemSlot } from '../core/equipment'
import { addPersonalItem, personalGold, personalInventory, removePersonalItem, setPersonalGold } from '../core/party-property'
import { clamp, derived, log } from '../core/shared'
import type { Command, GameState, ID, Item, NPC, RoadMerchant } from '../core/types'
import { itemIntelAvailable } from './item-intelligence'
import { observeNpc } from './npc-intelligence'
import { interactionError } from './npc-interactions'
import { recordTraitEvent } from './trait-events'
import { isMerchantContact } from './road-merchants'

type Trade = Extract<Command, { type: 'PRIVATE_TRADE' }>
type Side = Trade['side']
type Partner = NPC | RoadMerchant
type Quote = { unitPrice: number; maxQuantity: number; error?: string }

export function privateTradeError(state: GameState, partnerId: ID): string | undefined {
  if (typeof partnerId !== 'string' || !partnerId || partnerId === state.player.id) return '请选择交易对象。'
  if (state.travel?.merchant?.id === partnerId) {
    if (!state.player.alive || state.player.hp <= 0 || !isMerchantContact(state, partnerId)) return '商人已离开。'
    return
  }
  const error = interactionError(state, partnerId)
  if (error) return error
  const npc = state.npcs[partnerId]
  if (npc.id !== partnerId || !npc.alive) return '无法找到这位居民。'
  if (npc.affinity <= BALANCE.party.leaveAffinity) return '对方怀有敌意，拒绝交易。'
}

function partnerAt(state: GameState, partnerId: ID): Partner {
  const merchant = state.travel?.merchant
  return merchant?.id === partnerId ? merchant : state.npcs[partnerId]
}

function transferable(state: GameState, itemId: ID) {
  return itemIntelAvailable(state, itemId) && !ITEMS[itemId].unique && ITEMS[itemId].price > 0
}

// Rates are percentages of the local untaxed price, from the player's perspective.
// No rolling, inventory generation or offscreen commerce occurs during a quote.
function terms(partner: Partner, item: Item, side: Side, stock: number) {
  if (!Number.isSafeInteger(stock) || stock <= 0) return
  if ('kind' in partner) {
    if (side === 'buy') {
      // Premium requisitions go into the caravan's cargo and are never re-listed.
      if (partner.request?.itemId !== item.id) return { available: stock, rate: partner.buyRate }
    } else if (partner.request) {
      if (partner.request.itemId === item.id && partner.request.remaining > 0) {
        return { available: Math.min(stock, partner.request.remaining), rate: partner.sellRate }
      }
    } else if (partner.accepts.includes(item.type)) {
      return { available: stock, rate: partner.sellRate }
    }
    return
  }

  const profession = professions.find(job => job.keywords.some(word => partner.role.includes(word)))!.id
  const merchant = profession === 'merchant'
  const profile = merchant ? rules.merchant : rules.resident
  const needsHealing = !!item.hp && partner.hp < derived(partner).maxHP
  const useful = item.id === partner.preferredItem || (item.mp && partner.spells.length > 0) || needsHealing
  const greed = partner.personality.includes('逐利')
  const trusted = partner.affinity >= rules.trustedAffinity
  const margin = (greed ? rules.greedMargin : 0) - Math.trunc(partner.affinity / rules.affinityPointsPerPercent)
  const value = useful && !merchant ? rules.usefulMargin : 0
  if (side === 'buy') {
    const reserve = !merchant && item.hp ? Math.max(
      partner.personality.includes('谨慎') ? rules.cautiousReserve : 0,
      needsHealing ? rules.injuryReserve : 0,
    ) : 0
    if (stock > reserve) return {
      available: stock - reserve,
      rate: clamp(profile.buy + margin + value, rules.buyBounds[0], rules.buyBounds[1]),
    }
  } else {
    const interests = rules.interests[profession as keyof typeof rules.interests]
    if (!merchant && !trusted && !greed && !useful && !interests?.includes(item.type)) return
    const limit = profile.maxHeld + (trusted || useful ? rules.extraWanted : 0)
    const wanted = limit - (partner.inventory?.[item.id] ?? 0)
    if (wanted > 0) return {
      available: Math.min(stock, wanted),
      rate: clamp(profile.sell - margin + value, rules.sellBounds[0], rules.sellBounds[1]),
    }
  }
}

export function privateTradeStock(state: GameState, partnerId: ID, actorId: ID, side: Side): [ID, number][] {
  if (privateTradeError(state, partnerId) || !marketTraders(state).some(actor => actor.id === actorId) ||
      (side !== 'buy' && side !== 'sell')) return []
  const partner = partnerAt(state, partnerId)
  const bag = side === 'buy' ? partner.inventory : personalInventory(state, actorId)
  const rows: [ID, number][] = []
  for (const [id, stock] of Object.entries(bag ?? {})) {
    if (!transferable(state, id)) continue
    const offer = terms(partner, ITEMS[id], side, stock)
    if (offer) rows.push([id, offer.available])
  }
  return rows
}

function freeSpace(bag: Readonly<Record<ID, number>>, item: Item) {
  let load = 0
  for (const count of Object.values(bag)) {
    if (!Number.isSafeInteger(count) || count < 0) return 0
    load += count
  }
  const stackRoom = (item.stackLimit ?? BALANCE.economy.capacity) - (bag[item.id] ?? 0)
  return Math.max(0, Math.min(BALANCE.economy.capacity - load, stackRoom))
}

function reject(error: string): Quote {
  return { unitPrice: 0, maxQuantity: 0, error }
}

/** Preview and settlement deliberately share all price, willingness and ownership checks. */
export function tradeQuote(state: GameState, partnerId: ID, actorId: ID, itemId: ID,
  side: Side, quantity = 1, equip = false): Quote {
  const error = privateTradeError(state, partnerId)
  if (error) return reject(error)
  const actor = marketTraders(state).find(member => member.id === actorId)
  if (!actor || actorId === partnerId) return reject('请选择仍能行动的正式队员。')
  if (side !== 'buy' && side !== 'sell') return reject('请选择购买或出售。')
  if (!transferable(state, itemId)) return reject('这件物品不能交易。')
  const partner = partnerAt(state, partnerId)
  const item = ITEMS[itemId]
  const buying = side === 'buy'
  const bag = personalInventory(state, actorId)
  const tradeBag = partner.inventory ?? {}
  const offer = terms(partner, item, side, (buying ? tradeBag : bag)[itemId])
  if (!offer) return reject(buying ? '对方没有这件可出售的物品。' : '物品不足或对方不愿收购。')
  const nodeId = 'kind' in partner ? partner.referenceNodeId : state.travel?.meeting?.jurisdictionId ?? state.location.nodeId
  const reference = marketReferencePrice(state, itemId, nodeId)
  const bonus = tradingModifiers(actor, !('kind' in partner))
  const price = reference * offer.rate * (100 + bonus[side]) / 10000
  let unitPrice = buying ? Math.max(2, Math.ceil(price)) : Math.max(1, Math.floor(price))
  if (!buying) {
    // Honor the cheapest possible return price, even if the buyer changes.
    // Premium requests go into sealed cargo, so there is no reverse offer.
    const reverse = terms(partner, item, 'buy', Number.MAX_SAFE_INTEGER)
    if (reverse) {
      const limit = 'kind' in partner ? BALANCE.economy.shopDiscountLimit : BALANCE.economy.privateDiscountLimit
      unitPrice = Math.max(1, Math.min(unitPrice, Math.ceil(reference * reverse.rate * (100 - limit) / 10000) - 1))
    }
  }
  const gold = personalGold(state, actorId)
  if (![unitPrice, gold, partner.gold].every(Number.isSafeInteger) || gold < 0 || partner.gold < 0 ||
      !Number.isFinite(price) || price <= 0) return reject('交易金额无效。')
  if (typeof equip !== 'boolean' || (equip && !buying)) return reject('仅可在购买时装备。')
  const gearError = equip && equipmentError(state, actor, item, 'shop')
  if (gearError) return { unitPrice, maxQuantity: 0, error: gearError }
  const space = equip ? 1 : freeSpace(buying ? bag : tradeBag, item)
  const funds = Math.floor((buying ? gold : partner.gold) / unitPrice)
  const credit = Math.floor((Number.MAX_SAFE_INTEGER - (buying ? partner.gold : gold)) / unitPrice)
  const maxQuantity = Math.min(offer.available, space, funds, credit)
  let reason: string | undefined
  if (!Number.isSafeInteger(quantity) || quantity < 1) reason = '请选择有效的交易数量。'
  else if (equip && quantity !== 1) reason = '购买并装备时只能选择一件。'
  else if (quantity > offer.available) reason = buying ? '可购买的数量不足。' : '超出可出售的数量。'
  else if (quantity > funds) reason = buying ? '队员的金币不足。' : '对方的金币不足。'
  else if (quantity > space) reason = '接收方背包已满或达到该物品的携带上限。'
  else if (quantity > credit || !Number.isSafeInteger(quantity * unitPrice)) reason = '交易金额超出上限。'
  return { unitPrice, maxQuantity, error: reason }
}

export function executePrivateTrade(state: GameState, command: Trade): string | undefined {
  const { partnerId, actorId, itemId, side, quantity, unitPrice, equip } = command
  if (!Number.isSafeInteger(quantity)) return '请选择有效的交易数量。'
  const quote = tradeQuote(state, partnerId, actorId, itemId, side, quantity, equip)
  if (quote.error) return quote.error
  if (quote.unitPrice !== unitPrice) return '报价已变化，请重新确认。'

  const actor = marketTraders(state).find(member => member.id === actorId)!
  const partner = partnerAt(state, partnerId)
  const item = ITEMS[itemId]
  const total = quantity * unitPrice
  const buying = side === 'buy'
  const cost = buying ? total : -total
  // The quote already validated both wallets and both inventories. The only
  // fallible inventory operation comes first, before either balance is touched.
  if (equip) {
    const error = changeEquipment(state, actor, itemSlot(item)!, item, 'shop')
    if (error) return error
  } else if (buying ? !addPersonalItem(state, actorId, itemId, quantity, true)
                    : !removePersonalItem(state, actorId, itemId, quantity)) return '队员的背包已变化，请重新确认。'
  const goods = partner.inventory ??= {}
  const remaining = (goods[itemId] ?? 0) + (buying ? -quantity : quantity)
  if (remaining) goods[itemId] = remaining
  else delete goods[itemId]
  if ('kind' in partner && partner.request && !buying) partner.request.remaining -= quantity
  setPersonalGold(state, actorId, personalGold(state, actorId) - cost)
  partner.gold += cost
  if (!('kind' in partner)) observeNpc(state, partner.id)
  const action = buying ? `向${partner.name}购买` : `卖给${partner.name}`
  log(state, 'PrivateTrade', `${actor.name}${action}${item.name} × ${quantity}，${buying ? '支付' : '获得'} ${total} G。`,
    [actorId, itemId, ...('kind' in partner ? [] : [partner.id])])
  if (total >= BALANCE.economy.tradeExperienceMinimumGold) recordTraitEvent(state, actor, 'trade')
}
