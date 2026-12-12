import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import { addPersonalItem, personalInventory } from '../src/core/party-property'
import type { Command, GameState, Quest } from '../src/core/types'
import { combatUnitAutomatic, startCombat } from '../src/systems/combat'

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function setup() {
  const game = newGame({ name: '桥舟', origin: 'warrior', seed: 84 })
  const member = Object.values(game.npcs).find(npc => npc.homeNodeId === 'home' && npc.recruitable)!
  const state = apply(game, { type: 'RECRUIT', npcId: member.id })
  expect(startCombat(state, ['astral_keeper'], { type: 'story', storyId: 'combat-controls' })).toBeUndefined()
  return { state, memberId: member.id }
}

function auto(state: GameState, id: string, enabled: boolean) {
  return apply(state, { type: 'SET_AUTO_BATTLE', npcId: id, enabled })
}

describe('战斗个人物品与自动行动', () => {
  it('从行动者自己的袋子扣除消耗品，仍可为其他队员使用药品', () => {
    const { state, memberId } = setup()
    const hero = state.combat!.allies.find(unit => unit.id === state.player.id)!
    const member = state.combat!.allies.find(unit => unit.id === memberId)!
    hero.hp = 20
    hero.mp = 5
    member.hp = 20
    state.npcs[memberId].inventory = { ether: 1 }
    state.combat!.readyQueue.push(memberId, hero.id)
    const before = structuredClone(state)

    const cannotBorrow = dispatch(state, { type: 'COMBAT_ACTION', actorId: memberId, action: 'item', itemId: 'potion', targetId: hero.id })
    expect(cannotBorrow).toMatchObject({ ok: false, error: expect.stringContaining('随身') })
    const cannotTake = dispatch(state, { type: 'COMBAT_ACTION', actorId: hero.id, action: 'item', itemId: 'ether', targetId: hero.id })
    expect(cannotTake).toMatchObject({ ok: false, error: expect.stringContaining('随身') })
    expect(state).toEqual(before)

    expect(addPersonalItem(state, memberId, 'potion')).toBe(true)
    const treated = apply(state, { type: 'COMBAT_ACTION', actorId: memberId, action: 'item', itemId: 'potion', targetId: hero.id })
    expect(treated.combat!.allies.find(unit => unit.id === hero.id)?.hp).toBeGreaterThan(hero.hp)
    expect(treated.combat!.allies.find(unit => unit.id === memberId)?.hp).toBe(member.hp)
    expect(personalInventory(treated, memberId)).toEqual({ ether: 1 })
    expect(treated.inventory).toEqual(before.inventory)

    const second = apply(treated, { type: 'COMBAT_ACTION', actorId: hero.id, action: 'item', itemId: 'potion', targetId: memberId })
    expect(second.inventory.potion).toBe(before.inventory.potion - 1)
    expect(personalInventory(second, memberId)).toEqual({ ether: 1 })
  })

  it('开启满条角色的自动行动移出手动队列，并在正常时钟上出手', () => {
    const { state, memberId } = setup()
    const heroId = state.player.id
    for (const unit of state.combat!.allies) unit.atb = 100
    const ready = apply(state, { type: 'COMBAT_TICK' })
    expect(ready.combat?.readyQueue).toEqual([memberId, heroId].sort())

    const autoHero = auto(ready, heroId, true)
    expect(autoHero.combat?.readyQueue).toEqual([memberId])
    expect(autoHero.combat?.allies.find(unit => unit.id === heroId)?.atb).toBe(100)
    expect(autoHero.rngState).toBe(ready.rngState)
    expect(autoHero.worldHour).toBe(ready.worldHour)
    expect(dispatch(autoHero, { type: 'COMBAT_ACTION', actorId: heroId, action: 'guard' })).toMatchObject({
      ok: false, error: expect.stringContaining('自动行动'),
    })

    const allAuto = auto(autoHero, memberId, true)
    expect(allAuto.combat?.readyQueue).toEqual([])
    const enemyHp = allAuto.combat!.enemies[0].hp
    const after = apply(allAuto, { type: 'COMBAT_TICK' })
    expect(after.combat?.enemies[0].hp).toBeLessThan(enemyHp)
    expect(after.combat?.allies.every(unit => unit.atb === 0)).toBe(true)
    expect(after.combat?.readyQueue).toEqual([])
  })

  it('全员自动时也可接管，仍已就绪的角色立即回到手动队列', () => {
    const { state, memberId } = setup()
    const heroId = state.player.id
    for (const unit of state.combat!.allies) unit.atb = 100
    const allAuto = auto(auto(state, heroId, true), memberId, true)
    const manual = auto(allAuto, heroId, false)
    expect(manual.settings.autoBattleIds).toEqual([memberId])
    expect(manual.combat?.readyQueue).toEqual([heroId])
    expect(manual.combat?.allies.find(unit => unit.id === heroId)?.atb).toBe(100)
    expect(apply(manual, { type: 'COMBAT_TICK' }).combat).toEqual(manual.combat)

    const guarding = apply(manual, { type: 'COMBAT_ACTION', actorId: heroId, action: 'guard' })
    expect(guarding.combat?.allies.find(unit => unit.id === heroId)?.guarding).toBe(true)
    expect(guarding.combat?.readyQueue).toEqual([])
    const acted = apply(guarding, { type: 'COMBAT_TICK' })
    expect(acted.combat?.allies.find(unit => unit.id === memberId)?.atb).toBe(0)
  })

  it('临时同行者可在本场独立开启或撤销自动行动', () => {
    const state = newGame({ name: '桥舟', origin: 'warrior', seed: 84 })
    const guest = state.npcs.home_tovin
    const quest: Quest = {
      id: 'guest', templateId: 'escort', title: '护卫旅人', description: '同行至白橡镇。',
      issuerId: 'home_aran', originNodeId: 'home', targetNodeId: 'oak', targetNpcId: guest.id,
      quantity: 1, status: 'accepted', risk: 2, illegal: false, progress: 0, offerExpiryHour: 72,
      rewardGold: 20, rewardXP: 10, reimbursement: 0, acceptedHour: 0, deadlineHour: 96,
      discovered: false, settled: false, escorting: true,
    }
    state.quests[quest.id] = quest
    expect(startCombat(state, ['bandit'], { type: 'escort', questId: quest.id })).toBeUndefined()
    const participant = state.combat!.allies.find(unit => unit.id === guest.id)!
    participant.atb = 100
    const automatic = auto(state, guest.id, true)
    expect(combatUnitAutomatic(automatic, automatic.combat!.allies.find(unit => unit.id === guest.id)!)).toBe(true)
    expect(automatic.settings.autoBattleIds).toEqual([])
    const manual = auto(automatic, guest.id, false)
    expect(manual.combat!.readyQueue).toEqual([guest.id])
    expect(combatUnitAutomatic(manual, manual.combat!.allies.find(unit => unit.id === guest.id)!)).toBe(false)
  })
})
