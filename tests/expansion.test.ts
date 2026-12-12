import { describe, expect, it } from 'vitest'
import { BALANCE, NODES, REGIONS, shortestPath } from '../src/content/catalog'
import { localQuote } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { trainQuote } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function traveler() {
  return newGame({ name: '槲舟', origin: 'warrior', seed: 124 })
}

describe('大陆、交易与训练', () => {
  it('五个地区从溪桥村均可抵达，旧道路耗时不变', () => {
    expect(Object.keys(REGIONS)).toHaveLength(5)
    expect(shortestPath('home', 'oak')?.hours).toBe(48)
    expect(Object.values(NODES).filter(place => place.kind === 'dungeon').length).toBeGreaterThanOrEqual(18)
    expect(Object.values(NODES).filter(place => place.kind === 'town').length).toBeGreaterThanOrEqual(24)
    for (const node of Object.values(NODES)) expect(shortestPath('home', node.id)).not.toBeNull()
  })

  it('满载购买或卸装失败且保持金币、物品与装备，并允许满载换装', () => {
    const state = traveler()
    state.inventory = { staff: 1, potion: BALANCE.economy.capacity - 1 }
    expect(dispatch(state, { type: 'BUY_ITEM', itemId: 'staff' }).ok).toBe(false)
    expect(dispatch(state, { type: 'UNEQUIP_ITEM', slot: 'mainHand' }).ok).toBe(false)
    expect(state.player.equipment.mainHand).toBe('sword')
    expect(state.gold).toBe(120)
    const equipped = play(state, { type: 'EQUIP_ITEM', itemId: 'staff' })
    expect(equipped.inventory.sword).toBe(1)
    expect(equipped.inventory.staff).toBeUndefined()
    expect(equipped.player.equipment.mainHand).toBe('staff')
  })

  it('外地供需允许价差，同地买卖即使在最高声望下也不会凭空获得金币', () => {
    const state = traveler()
    state.regionalReputation.river = 100
    state.regionalReputation.north = 100
    state.regionalReputation.west = 100
    state.regionalReputation.coast = 100
    for (const node of Object.values(NODES).filter(node => node.kind === 'town')) {
      const quote = localQuote(state, 'salt', node.id)
      expect(quote.sell).toBeLessThan(quote.buy)
    }
    expect(localQuote(state, 'salt', 'iron').sell).toBeGreaterThan(localQuote(state, 'salt', 'harbor').buy)
    const gold = state.gold
    const bought = play(state, { type: 'BUY_ITEM', itemId: 'grain' })
    const sold = play(bought, { type: 'SELL_ITEM', itemId: 'grain' })
    expect(sold.gold).toBeLessThan(gold)
  })

  it('专业训练可让旅伴超过 40，扣双倍成本并耗时十天', () => {
    const state = traveler()
    state.location = { kind: 'town', nodeId: 'iron' }
    state.recentTown = 'iron'
    const npc = Object.values(state.npcs).find(candidate => candidate.nodeId === 'iron' && candidate.recruitable)!
    const joined = play(state, { type: 'RECRUIT', npcId: npc.id })
    joined.gold = 500
    joined.npcs[npc.id].gold = 500
    joined.npcs[npc.id].potential = 500
    joined.npcs[npc.id].stats.STR = 40
    expect(dispatch(joined, { type: 'TRAIN_STAT', stat: 'STR', actorId: npc.id }).ok).toBe(false)
    const ordinary = trainQuote(joined.npcs[npc.id], 'STR')
    const quote = trainQuote(joined.npcs[npc.id], 'STR', true)
    expect(quote.gold).toBe(ordinary.gold * 2)
    expect(quote.potential).toBe(ordinary.potential * 2)
    const trained = play(joined, { type: 'TRAIN_STAT', stat: 'STR', actorId: npc.id, specialist: true })
    expect(trained.npcs[npc.id].stats.STR).toBe(41)
    expect(trained.player.stats.STR).toBe(state.player.stats.STR)
    expect(trained.worldHour).toBe(240)
    expect(trained.gold).toBe(joined.gold)
    expect(trained.npcs[npc.id].gold).toBe(joined.npcs[npc.id].gold - quote.gold)
    expect(trained.npcs[npc.id].potential).toBe(500 - quote.potential)
  })

  it('所选属性未达到 40 时只能普通训练，其他属性达到 40 不解锁', () => {
    const state = traveler()
    state.location = { kind: 'town', nodeId: 'iron' }
    state.recentTown = 'iron'
    state.gold = 500
    state.player.potential = 500
    state.player.lifetimeXP = 500
    state.player.stats.STR = 39
    state.player.stats.AGI = 40
    const before = structuredClone(state)

    expect(dispatch(state, { type: 'TRAIN_STAT', stat: 'STR', specialist: true }).ok).toBe(false)
    expect(state).toEqual(before)

    const ordinary = trainQuote(state.player, 'STR')
    const trained = play(state, { type: 'TRAIN_STAT', stat: 'STR' })
    expect(trained.player.stats).toEqual({ ...before.player.stats, STR: 40 })
    expect(trained.gold).toBe(before.gold - ordinary.gold)
    expect(trained.player.potential).toBe(before.player.potential - ordinary.potential)
    expect(trained.player.lifetimeXP).toBe(before.player.lifetimeXP)
    expect(trained.worldHour).toBe(before.worldHour + 120)

    const atOrdinaryCap = structuredClone(trained)
    expect(dispatch(trained, { type: 'TRAIN_STAT', stat: 'STR' }).ok).toBe(false)
    expect(trained).toEqual(atOrdinaryCap)
    expect(play(trained, { type: 'TRAIN_STAT', stat: 'STR', specialist: true }).player.stats.STR).toBe(41)
  })

  it('专业训练需要专业训练所及足够资源，且最多提升至 80', () => {
    const state = traveler()
    state.location = { kind: 'town', nodeId: 'iron' }
    state.recentTown = 'iron'
    state.gold = 500
    state.player.potential = 500
    state.player.lifetimeXP = 500
    state.player.stats.STR = 79
    const quote = trainQuote(state.player, 'STR', true)
    const specialize = { type: 'TRAIN_STAT', stat: 'STR', specialist: true } as const

    const ordinaryTown = structuredClone(state)
    ordinaryTown.location = { kind: 'town', nodeId: 'oak' }
    ordinaryTown.recentTown = 'oak'
    const notEnoughGold = structuredClone(state)
    notEnoughGold.gold = quote.gold - 1
    const notEnoughPotential = structuredClone(state)
    notEnoughPotential.player.potential = quote.potential - 1
    for (const blocked of [ordinaryTown, notEnoughGold, notEnoughPotential]) {
      const before = structuredClone(blocked)
      expect(dispatch(blocked, specialize).ok).toBe(false)
      expect(blocked).toEqual(before)
    }

    const trained = play(state, specialize)
    expect(trained.player.stats.STR).toBe(80)
    expect(trained.gold).toBe(state.gold - quote.gold)
    expect(trained.player.potential).toBe(state.player.potential - quote.potential)
    expect(trained.player.lifetimeXP).toBe(state.player.lifetimeXP)
    expect(trained.worldHour).toBe(state.worldHour + 240)

    const capped = structuredClone(trained)
    expect(trainQuote(trained.player, 'STR').reason).toBe(trainQuote(trained.player, 'STR', true).reason)
    expect(dispatch(trained, specialize).ok).toBe(false)
    expect(trained).toEqual(capped)
  })

  it('卫兵拘押占用世界时间，清除当地通缉并保持异地通缉与违约债', () => {
    const state = traveler()
    state.location = { kind: 'dungeon', nodeId: 'cave' }
    state.wanted.river = 68
    state.wanted.coast = 23
    state.debts.fixture = { regionId: 'river', amount: 18, createdHour: 0, escalated: true }
    let arrived = play(state, { type: 'TRAVEL_TO', nodeId: 'home' })
    if (arrived.travel?.paused === 'encounter') arrived = play(arrived, { type: 'PEACE_TRAVEL' })
    expect(arrived.guard?.region).toBe('river')
    const released = play(arrived, { type: 'GUARD_DETENTION' })
    expect(released.worldHour).toBe(arrived.worldHour + 96)
    expect(released.wanted.river).toBe(0)
    expect(released.wanted.coast).toBe(23)
    expect(released.debts.fixture.amount).toBe(18)
    expect(released.travel).toBeUndefined()
    expect(released.guard).toBeUndefined()
  })
})
