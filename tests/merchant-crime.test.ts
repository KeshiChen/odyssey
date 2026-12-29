import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { random } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { validateGameState } from '../src/persistence/validate'
import { wantedAt } from '../src/systems/law'
import { actOnMerchant, finishMerchantRaid, merchantSecurity } from '../src/systems/merchant-crime'
import { privateTradeError, tradeQuote } from '../src/systems/private-trade'

function play(state: GameState, cmd: Command) {
  const result = dispatch(state, cmd)
  if (!result.ok) throw Error(result.error)
  return result.state
}
function meet(seed = 50) {
  const game = newGame({ name: '行路人', origin: 'warrior', seed, worldMode: 'classic', dynamicWorld: true })
  const state = play(game, { type: 'TRAVEL_TO', nodeId: 'oak' })
  if (!state.travel?.merchant) throw Error('未遇见商人')
  return state
}
const resume = { type: 'CONTINUE_TRAVEL' } as const
function order(state: GameState, action: 'rob' | 'theft', itemId?: string) {
  return { type: 'MERCHANT_ACTION', merchantId: state.travel!.merchant!.id, action, itemId } as const
}
function turn(state: GameState, action: 'attack' | 'surrender' | 'escape', index = 0) {
  const actorId = state.player.id
  const combat = state.combat!
  combat.allies[0].atb = 100
  combat.readyQueue = [actorId]
  if (action === 'attack') combat.enemies[index].hp = 1
  return play(state, { type: 'COMBAT_ACTION', actorId, action, targetId: combat.enemies[index].id })
}

describe('旅途商人打劫与偷窃', () => {
  it('优先由擅长潜行的队友偷一件，预览不掷骰，货单与交易、再次偷取共用有限库存', () => {
    const state = meet()
    const ally = state.npcs.home_aran
    ally.status = 'party'
    ally.stealthLevel = 10
    state.partyIds.push(ally.id)
    state.rngState = 1
    const before = structuredClone(state)
    const { check } = merchantSecurity(state)
    expect(check?.actorId).toBe(ally.id)
    expect(state).toEqual(before)
    const cmd = order(state, 'theft', 'potion')
    const next = play(state, cmd)
    random(before)
    expect(next.rngState).toBe(before.rngState)
    expect(next.inventory.potion).toBe(state.inventory.potion + 1)
    expect(next.travel!.merchant!.inventory.potion).toBe(4)
    expect(next.npcs[ally.id].inventory).toEqual(ally.inventory)
    expect(next.gold).toBe(state.gold)
    expect(next.alignment).toBe(state.alignment - BALANCE.npcActions.theftAlignmentLoss)
    expect(next.worldHour).toBe(state.worldHour)
    expect(next.combat).toBeUndefined()
    expect(wantedAt(next, 'home')).toBe(0)
    const again = play(next, cmd)
    expect(again.travel!.merchant!.inventory.potion).toBe(3)
    expect(again.inventory.potion).toBe(next.inventory.potion + 1)
    expect(again.history.at(-1)?.text).toContain(ally.name)
    const quote = tradeQuote(again, cmd.merchantId, state.player.id, 'potion', 'buy', 4)
    expect(quote.error).toMatch(/可购买的数量不足/)
  })

  it('拒绝冒用旧商人、偷窃已售罄或受保护货物与背包已满，不进行检定', () => {
    const state = meet()
    state.travel!.merchant!.inventory = { potion: 0, parcel: 1, grain: 2 }
    state.inventory = { salt: BALANCE.economy.capacity }
    const before = structuredClone(state)
    for (const cmd of [order(state, 'theft', 'parcel'), order(state, 'theft', 'potion'), order(state, 'theft', 'grain'),
      order(state, 'theft', '__proto__'), { ...order(state, 'rob'), merchantId: 'old' }]) {
      expect(actOnMerchant(state, cmd)).toBeTruthy()
    }
    expect(state).toEqual(before)
    expect(dispatch(play(state, resume), order(state, 'rob')).ok).toBe(false)
  })

  it('打劫只分实际剩余货款与货物，不叠加敌人掉落和潜能，战后不能再次打劫或交易', () => {
    const initial = meet()
    const partnerId = initial.travel!.merchant!.id
    const actorId = initial.player.id
    const quote = tradeQuote(initial, partnerId, actorId, 'potion', 'buy')
    const state = play(initial, { type: 'PRIVATE_TRADE', actorId, partnerId, itemId: 'potion', quantity: 1,
      side: 'buy', unitPrice: quote.unitPrice })
    const merchant = state.travel!.merchant!
    const cmd = order(state, 'rob')
    const battle = play(state, cmd)
    expect(battle.combat!.enemies.map(enemy => enemy.name)).toEqual([merchant.name])
    expect(battle.combat!.log[0]).toContain(merchant.name)
    expect(battle.npcs[partnerId]).toBeUndefined()
    expect(wantedAt(battle, 'home')).toBe(BALANCE.townJustice.assaultSeverity)
    expect(battle.townFines?.home).toBeUndefined()
    expect(battle.alignment).toBe(state.alignment - BALANCE.npcActions.assaultAlignmentLoss)
    expect(dispatch(battle, resume).ok).toBe(false)
    const after = turn(battle, 'attack')
    expect(after.combat).toBeUndefined()
    expect(after.gold).toBe(state.gold + merchant.gold)
    expect(after.player.potential).toBe(state.player.potential)
    expect(after.travel!.merchant).toMatchObject({ gold: 0, inventory: {} })
    for (const [id, count] of Object.entries(merchant.inventory)) {
      expect(after.inventory[id]).toBe((state.inventory[id] ?? 0) + count)
    }
    expect(after.travel!.segments).toEqual(state.travel!.segments)
    expect(after.history.filter(e => e.type === 'CrimeDiscovered')).toHaveLength(1)
    expect(dispatch(after, cmd).ok).toBe(false)
    expect(dispatch(after, order(after, 'theft', 'potion')).ok).toBe(false)
    expect(privateTradeError(after, partnerId)).toBeTruthy()
    const snapshot = structuredClone(after)
    finishMerchantRaid(after, { type: 'merchantRaid', merchantId: partnerId, trigger: 'rob' }, 'victory', [actorId])
    expect(after).toEqual(snapshot)
    const end = play(after, resume)
    expect(end.worldHour).toBe(48 + BALANCE.time.battle)
    expect(end.travel).toBeUndefined()
    expect(validateGameState(JSON.parse(JSON.stringify(end)))).toBe(true)
  })

  it('与存活队友分配奇数金额，背包有限时优先收取贵重货物，无法带走的留下', () => {
    const state = meet()
    const ally = state.npcs.home_aran
    ally.status = 'party'
    state.partyIds.push(ally.id)
    ally.inventory = { salt: BALANCE.economy.capacity - 1 }
    state.inventory = { salt: BALANCE.economy.capacity }
    const merchant = state.travel!.merchant!
    merchant.gold = 51
    merchant.inventory = { grain: 1, iron_sword: 1 }
    const after = turn(play(state, order(state, 'rob')), 'attack')
    expect(after.gold).toBe(state.gold + 26)
    expect(after.npcs[ally.id].gold).toBe(ally.gold + 25)
    expect(after.inventory).toEqual(state.inventory)
    expect(after.npcs[ally.id].inventory).toEqual({ ...ally.inventory, iron_sword: 1 })
    expect(after.travel!.merchant!.inventory).toEqual({ grain: 1 })
    expect(after.travel!.merchant!.summary).toContain('背包装不下')
  })

  it('偷回已售给求购商人的货物，不重开订单也不刷新钱包', () => {
    const state = meet(21)
    const { id: partnerId, request } = state.travel!.merchant!
    const { itemId, remaining: quantity } = request!
    state.inventory = { [itemId]: quantity }
    const actorId = state.player.id
    const { unitPrice } = tradeQuote(state, partnerId, actorId, itemId, 'sell', quantity)
    const sold = play(state, { type: 'PRIVATE_TRADE', actorId, partnerId, itemId, quantity, side: 'sell', unitPrice })
    sold.rngState = 1
    const after = play(sold, order(sold, 'theft', itemId))
    expect(after.inventory[itemId]).toBe(1)
    expect(after.travel!.merchant!.inventory[itemId]).toBe(quantity - 1)
    expect(after.travel!.merchant!.request!.remaining).toBe(0)
    expect(after.travel!.merchant!.gold).toBe(sold.travel!.merchant!.gold)
    expect(tradeQuote(after, partnerId, actorId, itemId, 'sell').error).toBeTruthy()
  })

  it('求购商人带护卫，偷窃失败只登记一次路上袭击，打赢也拿不到财物', () => {
    const state = meet(21)
    const merchant = state.travel!.merchant!
    expect(merchant.kind).toBe('purchasing')
    state.rngState = 15872
    const battle = play(state, order(state, 'theft', Object.keys(merchant.inventory)[0]))
    expect(battle.combat!.enemies.map(enemy => enemy.name)).toEqual([merchant.name, '商队护卫'])
    expect(battle.combat!.source).toEqual({ type: 'merchantRaid', merchantId: merchant.id, trigger: 'theft' })
    expect(battle.inventory).toEqual(state.inventory)
    const after = turn(turn(battle, 'attack'), 'attack', 1)
    expect(after.gold).toBe(state.gold)
    expect(after.inventory).toEqual(state.inventory)
    expect(after.travel!.merchant!.inventory).toEqual(merchant.inventory)
    expect(after.history.filter(e => e.type === 'CrimeDiscovered')).toHaveLength(1)
    expect(wantedAt(after, 'home')).toBe(BALANCE.townJustice.assaultSeverity)
  })

  it.each(['surrender', 'escape'] as const)('%s 保留通缉，商人离去，仍需处理原定敌袭', action => {
    const state = meet()
    state.travel!.segments[0].encounter = ['wolf']
    state.rngState = 1
    const merchantId = state.travel!.merchant!.id
    const after = turn(play(state, order(state, 'rob')), action)
    expect(after.gold).toBe(state.gold)
    expect(after.inventory).toEqual(state.inventory)
    expect(wantedAt(after, 'home')).toBe(BALANCE.townJustice.assaultSeverity)
    expect(privateTradeError(after, merchantId)).toBeTruthy()
    const hostile = play(after, resume)
    expect(hostile.travel?.paused).toBe('encounter')
    expect(hostile.travel?.merchant).toBeUndefined()
    expect(hostile.travel?.segments[0].elapsed).toBe(24)
    expect(hostile.history.filter(e => e.type === 'RoadMerchant')).toHaveLength(1)
  })
})
