import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import {
  addPersonalItem, personalBagLoad, personalGold, personalInventory, propertyTransferQuote,
} from '../src/core/party-property'
import { derived } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'

const COMPANION = 'home_aran'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

function recruit() {
  return play(newGame({ name: '旅人', origin: 'warrior', seed: 62 }), { type: 'RECRUIT', npcId: COMPANION })
}

describe('独立的队友财物', () => {
  it('多次赠送分别转移金币与装备，首次心意增加好感，卸下的装备归原主人', () => {
    const state = recruit()
    const initialWallet = personalGold(state, COMPANION)
    const originalBag = personalInventory(state, COMPANION)
    const originalWeapon = state.npcs[COMPANION].equipment.mainHand!
    const initialAffinity = state.npcs[COMPANION].affinity
    state.inventory.road_sabre = 1
    expect(dispatch(state, { type: 'EQUIP_ITEM', actorId: COMPANION, itemId: 'road_sabre' }).ok).toBe(false)

    let next = play(state, {
      type: 'GIVE_PARTY_PROPERTY',
      npcId: COMPANION, asset: { kind: 'gold', quantity: 12 },
    })
    expect(personalGold(next, COMPANION)).toBe(initialWallet + 12)
    expect(next.gold).toBe(state.gold - 12)
    next = play(next, {
      type: 'GIVE_PARTY_PROPERTY', npcId: COMPANION,
      asset: { kind: 'item', itemId: 'road_sabre', quantity: 1 },
    })
    expect(next.npcs[COMPANION].affinity).toBe(initialAffinity + 3)
    expect(personalBagLoad(next, COMPANION)).toBe(personalBagLoad(state, COMPANION) + 1)
    expect(next.inventory.road_sabre).toBeUndefined()
    next = play(next, { type: 'EQUIP_ITEM', actorId: COMPANION, itemId: 'road_sabre' })
    expect(next.npcs[COMPANION].equipment.mainHand).toBe('road_sabre')
    expect(personalInventory(next, COMPANION)).toEqual({ ...originalBag, [originalWeapon]: 1 })
    expect(next.inventory[originalWeapon]).toBeUndefined()
    next = play(next, { type: 'UNEQUIP_ITEM', actorId: COMPANION, slot: 'mainHand' })
    expect(personalInventory(next, COMPANION)).toEqual({ ...originalBag, [originalWeapon]: 1, road_sabre: 1 })
    expect(next.inventory.road_sabre).toBeUndefined()
  })

  it('拒绝不会扣除任何人的资产，同日不能重试，次日可重新请求', () => {
    let state = recruit()
    const wallet = personalGold(state, COMPANION)
    const initialGold = state.gold
    state.rngState = 0x91e10da5
    const request = { type: 'REQUEST_PARTY_PROPERTY', npcId: COMPANION, asset: { kind: 'gold', quantity: 10 } } as const
    const chance = propertyTransferQuote(state, COMPANION, request.asset, 'request').chance!
    const affectionate = structuredClone(state)
    affectionate.npcs[COMPANION].affinity = 60
    expect(propertyTransferQuote(affectionate, COMPANION, request.asset, 'request').chance).toBeGreaterThan(chance)

    state = play(state, request)
    expect(state.history.at(-1)?.type).toBe('PropertyRefused')
    expect(state.gold).toBe(initialGold)
    expect(personalGold(state, COMPANION)).toBe(wallet)
    expect(dispatch(state, request)).toEqual({ ok: false, error: expect.stringContaining('今天') })

    state.worldHour += BALANCE.time.hoursPerDay
    state.rngState = 1
    state = play(state, request)
    expect(state.history.at(-1)?.type).toBe('PropertyReceived')
    expect(state.gold).toBe(initialGold + 10)
    expect(personalGold(state, COMPANION)).toBe(wallet - 10)
  })

  it('取得已装备的遗物需要队友同意，保留来源且只转移一件', () => {
    let state = recruit()
    expect(addPersonalItem(state, state.player.id, 'prism_signet')).toBe(true)
    const instance = state.relics?.prism_signet
    state = play(state, {
      type: 'GIVE_PARTY_PROPERTY',
      npcId: COMPANION, asset: { kind: 'item', itemId: 'prism_signet', quantity: 1 },
    })
    expect(addPersonalItem(state, state.player.id, 'prism_signet')).toBe(false)
    state.npcs[COMPANION].stats.SPI = ITEMS.prism_signet.requirements!.SPI!
    state.npcs[COMPANION].hp = 10
    state = play(state, { type: 'EQUIP_ITEM', actorId: COMPANION, itemId: 'prism_signet' })
    const equippedDefense = derived(state.npcs[COMPANION]).magicDefense
    state.rngState = 1
    const request = {
      type: 'REQUEST_PARTY_PROPERTY', npcId: COMPANION,
      asset: { kind: 'item', itemId: 'prism_signet', quantity: 1, slot: 'accessory' },
    } as const
    const result = play(state, request)
    expect(result.inventory.prism_signet).toBe(1)
    expect(result.npcs[COMPANION].equipment.accessory).toBeUndefined()
    expect(personalInventory(result, COMPANION).prism_signet).toBeUndefined()
    expect(result.relics?.prism_signet).toEqual(instance)
    expect(derived(result.npcs[COMPANION]).magicDefense).toBe(equippedDefense - ITEMS.prism_signet.magicDefense!)
    expect(result.npcs[COMPANION].hp).toBe(10)
  })

  it('携带上限、容量和非正式队友拦截在请求判定之前', () => {
    const state = recruit()
    const asset = { kind: 'item', itemId: 'trail_bread', quantity: 1 } as const
    const command = { type: 'REQUEST_PARTY_PROPERTY', npcId: COMPANION, asset } as const
    const carried = personalInventory(state, COMPANION)[asset.itemId] ?? 0
    expect(addPersonalItem(state, COMPANION, asset.itemId)).toBe(true)
    state.inventory.potion = BALANCE.economy.capacity
    const before = structuredClone(state)
    expect(dispatch(state, command)).toEqual({ ok: false, error: expect.stringContaining('背包') })
    expect(state).toEqual(before)
    delete state.inventory.potion
    state.inventory[asset.itemId] = ITEMS[asset.itemId].stackLimit!
    expect(dispatch(state, command)).toEqual({ ok: false, error: expect.stringContaining('上限') })
    delete state.inventory[asset.itemId]
    const dismissed = play(state, { type: 'DISMISS', npcId: COMPANION })
    expect(personalInventory(dismissed, COMPANION)[asset.itemId]).toBe(carried + 1)
    expect(dispatch(dismissed, command)).toEqual({ ok: false, error: expect.stringContaining('队友') })
  })
})
