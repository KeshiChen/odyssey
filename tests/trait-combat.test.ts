import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { endLife } from '../src/core/ending'
import { dispatch, newGame } from '../src/core/game'
import { derived, maxStamina } from '../src/core/shared'
import type { Actor, GameState, Quest, Unit } from '../src/core/types'
import { actCombat, negotiationChance, startCombat, startNpcCombat, tickCombat } from '../src/systems/combat'
import { applyEffects, finishStatusTurn } from '../src/systems/effects'
import { bonusLootChance } from '../src/systems/party-rewards'
import { recordTraitEvent } from '../src/systems/trait-events'
import { TRAITS } from '../src/systems/traits'

const game = () => newGame({ name: '逐风', origin: 'warrior', seed: 62 })
const story = { type: 'story', storyId: 'trial' } as const

function equipTraits(actor: Actor, ...ids: string[]) {
  actor.traits = ids.map(id => ({ id, source: TRAITS[id].sources[0], hour: 0 }))
  const { maxHP, maxMP, maxSP } = derived(actor)
  Object.assign(actor, { hp: maxHP, mp: maxMP, sp: maxSP })
}

function recruit(state: GameState, ...traits: string[]) {
  const npc = state.npcs.home_aran
  equipTraits(npc, ...traits)
  state.partyIds.push(npc.id)
  npc.status = 'party'
  return npc
}

function reserve(state: GameState, templateId: 'capture' | 'escort'): Quest {
  const quest: Quest = {
    id: 'test', templateId, status: 'accepted', title: '测试', description: '测试',
    issuerId: 'home_aran', originNodeId: 'home', targetNodeId: 'oak', targetNpcId: 'home_tovin',
    quantity: 1, risk: 2, illegal: false, progress: 0, offerExpiryHour: 72, acceptedHour: 0, deadlineHour: 96,
    rewardGold: 20, rewardXP: 10, reimbursement: 0, discovered: false, settled: false, escorting: templateId === 'escort',
  }
  return state.quests.test = quest
}

function lethal(state: GameState, target: Unit, seed: number, hits = 1) {
  const combat = state.combat!
  const actor = combat.allies.includes(target) ? combat.enemies[0] : combat.allies[0]
  state.rngState = seed
  applyEffects({ state, actor, combat, selected: [target], name: '试炼', kind: 'item' },
    [{ kind: 'damage', power: 9999, element: 'holy', hits }])
}

describe('战斗特质 · 派生数值与战斗指令', () => {
  it('先计装备再合并同类百分比，衍生值只取整一次，移除特质后无漂移', () => {
    const { player } = game()
    const base = derived(player)
    const before = structuredClone(player)
    equipTraits(player, 'strong_arm', 'glass_cannon', 'veteran', 'robust', 'mana_rich', 'energetic', 'eagle_eye')
    const stats = derived(player)
    expect(stats).toMatchObject({
      attack: Math.round(base.attack * 1.3), magicAttack: Math.round(base.magicAttack * 1.15),
      defense: Math.round(base.defense * .9), magicDefense: Math.round(base.magicDefense * .9),
      maxHP: Math.round(base.maxHP * 1.2), maxMP: Math.round(base.maxMP * 1.2), maxSP: Math.round(base.maxSP * 1.2),
    })
    expect(stats.maxSP).toBe(maxStamina(player))
    expect(stats.critChance).toBeCloseTo(base.critChance + .05)
    expect(derived(player)).toEqual(stats)
    expect(player.stats).toEqual(before.stats)
    expect(player.equipment).toEqual(before.equipment)
    equipTraits(player, 'frail', 'mana_poor')
    expect(derived(player)).toMatchObject({ maxHP: Math.round(base.maxHP * .85), maxMP: Math.round(base.maxMP * .8) })
    equipTraits(player)
    expect(derived(player)).toEqual(base)
    player.stats.SPI = 160
    equipTraits(player, 'eagle_eye')
    expect(derived(player).critChance).toBe(.35)
  })

  it('身手敏捷与笨拙改变行动速度，战争创伤只延迟第一次行动', () => {
    const state = game()
    const base = derived(state.player)
    equipTraits(state.player, 'nimble', 'trauma')
    const npc = recruit(state, 'clumsy')
    npc.fatigue = 100
    startCombat(state, ['wolf'], story)
    const [hero, friend] = state.combat!.allies
    expect(hero.atb).toBe(-20)
    expect(hero.atbPerSecond).toBeCloseTo(1.12 * base.atbPerSecond)
    expect(friend.atbPerSecond).toBeCloseTo((14 + .65 * npc.stats.AGI) * .90 * BALANCE.combat.fatigueSpeedFactor)
    tickCombat(state)
    expect(hero.atb).toBeCloseTo(-20 + hero.atbPerSecond * BALANCE.combat.tickMs / 1000)
    hero.atb = 100
    tickCombat(state)
    expect(actCombat(state, { actorId: hero.id, action: 'guard' })).toBeUndefined()
    expect(hero.atb).toBe(0)
  })

  it('同一名居民作为敌人或临时同行者时，沿用本人装备、资源与特质', () => {
    const state = game()
    const npc = state.npcs.home_tovin
    equipTraits(npc, 'nimble', 'glass_cannon', 'energetic', 'survivor')
    npc.hp -= 3
    const enemy = structuredClone(state)
    expect(startNpcCombat(enemy, npc.id, story)).toBeUndefined()
    reserve(state, 'escort')
    expect(startCombat(state, ['wolf'], { type: 'escort', questId: 'test' })).toBeUndefined()
    const guest = state.combat!.allies.find(u => u.questGuest)!
    for (const unit of [enemy.combat!.enemies[0], guest]) {
      expect(unit).toMatchObject({ ...derived(npc), npcId: npc.id, hp: npc.hp, survivalChance: .35 })
    }
  })

  it('按实际交涉人的特质计算概率，预览不耗随机数，保持上下限及敌人限制', () => {
    const state = game()
    const friend = recruit(state, 'eloquent')
    startCombat(state, ['bandit'], { type: 'travel' })
    const before = state.rngState
    const base = negotiationChance(state)!
    expect(negotiationChance(state, friend.id)).toBeCloseTo(base + .10)
    expect(negotiationChance(state, 'oak_loran')).toBeUndefined()
    expect(state.rngState).toBe(before)
    state.player.stats.SPI = 50
    expect(negotiationChance(state, friend.id)).toBe(.8)
    state.player.stats.SPI = 1
    state.alignment = -100
    expect(negotiationChance(state)).toBe(.2)
    state.player.stats.SPI = 8
    state.alignment = 0
    state.rngState = 8700 // First roll is 51.48%, between 44.6% and 54.6%.
    state.combat!.readyQueue.push(friend.id)
    expect(actCombat(state, { actorId: friend.id, action: 'negotiate' })).toBeUndefined()
    expect(state.combat!.outcome).toBe('negotiated')
    const other = game()
    recruit(other, 'eloquent')
    startCombat(other, ['wolf'], { type: 'travel' })
    expect(negotiationChance(other, friend.id)).toBeUndefined()
  })

  it('幸运与厄运各生效一次，只影响随机战利品，不能改变必掉物品', () => {
    const state = game()
    equipTraits(state.player, 'lucky')
    const npc = recruit(state, 'lucky')
    const ids = [state.player.id, npc.id]
    expect(bonusLootChance(state, .5, ids)).toBe(.6)
    expect(bonusLootChance(state, .9, ids)).toBe(.99)
    equipTraits(npc, 'unlucky')
    expect(bonusLootChance(state, .5, ids)).toBe(.5)
    expect(bonusLootChance(state, .5, [npc.id])).toBe(.4)
    expect(bonusLootChance(state, 1, [npc.id])).toBe(1)
    expect(bonusLootChance(state, 0, ids)).toBe(0)
    npc.hp = 0
    expect(bonusLootChance(state, .5, ids)).toBe(.6)
  })

  it('实际战利品结算沿用同一次掉落掷骰，幸运可让原本落空的物品出现', () => {
    function win(...traits: string[]) {
      const state = game()
      equipTraits(state.player, ...traits)
      state.settings.expandedArsenal = false
      startCombat(state, ['rat'], story)
      const battle = state.combat!
      battle.enemies[0].hp = 0
      battle.outcome = 'victory'
      state.rngState = 4500 // 26.71%, between 25% and 30%.
      const result = dispatch(state, { type: 'COMBAT_TICK' })
      if (!result.ok) throw new Error(result.error)
      return result.state.inventory.herb ?? 0
    }
    expect(win()).toBe(0)
    expect(win('lucky')).toBe(1)
  })
})

describe('九死一生与战后个人历练', () => {
  it('每人每场只有一次机会，成功仅保留一点生命，失败也消耗机会', () => {
    const state = game()
    equipTraits(state.player, 'survivor')
    recruit(state, 'survivor')
    startCombat(state, ['wolf'], story)
    const [hero, ally] = state.combat!.allies
    lethal(state, hero, 1)
    expect(hero).toMatchObject({ hp: 1, survivalChance: 0 })
    expect(ally.survivalChance).toBe(.35)
    expect(state.combat!.log.join('')).toContain('九死一生')
    lethal(state, ally, 32)
    expect(ally).toMatchObject({ hp: 0, survivalChance: 0 })
    lethal(state, hero, 1)
    expect(hero.hp).toBe(0)
    expect(state.combat!.log.filter(text => text.includes('九死一生'))).toHaveLength(1)
    state.combat = undefined
    startCombat(state, ['rat'], story)
    expect(state.combat!.allies.map(u => u.survivalChance)).toEqual([.35, .35])
  })

  it('先结算护盾，连击与持续伤害不能重复触发', () => {
    const state = game()
    equipTraits(state.player, 'survivor')
    startCombat(state, ['rat'], story)
    const battle = state.combat!
    const hero = battle.allies[0]
    const hp = hero.hp
    hero.statuses = [{ id: 'shield', power: 20000, stacks: 1, remaining: 2 }]
    lethal(state, hero, 1)
    expect(hero).toMatchObject({ hp, survivalChance: .35 })
    hero.statuses = [{ id: 'burn', power: 500, stacks: 1, remaining: 1 }]
    state.rngState = 1
    finishStatusTurn(state, battle, hero, [...hero.statuses])
    expect(hero).toMatchObject({ hp: 1, survivalChance: 0 })
    lethal(state, hero, 1, 2)
    expect(hero.hp).toBe(0)
  })

  it('拘捕目标受非致命规则保护，寿终与明确的非战斗死亡不受影响', () => {
    const state = game()
    const npc = state.npcs.home_tovin
    equipTraits(npc, 'survivor')
    const quest = reserve(state, 'capture')
    startNpcCombat(state, npc.id, { type: 'quest', questId: quest.id })
    const target = state.combat!.enemies[0]
    lethal(state, target, 1)
    expect(target.hp).toBe(0)
    expect(state.combat!.log.join('')).not.toContain('九死一生')
    state.combat!.outcome = 'victory'
    const resolved = dispatch(state, { type: 'COMBAT_TICK' })
    if (!resolved.ok) throw new Error(resolved.error)
    expect(resolved.state.eventFlags[`custody:${npc.id}`]).toBe(true)
    expect(resolved.state.npcs[npc.id]).toMatchObject({ hp: 1, alive: true, traits: npc.traits })
    equipTraits(state.player, 'survivor')
    for (const cause of ['old_age', 'death'] as const) {
      const copy = structuredClone(state)
      endLife(copy, cause)
      expect(copy.player).toMatchObject({ alive: false, hp: 0 })
    }
  })

  it('实际出手且获胜的队员得到个人记录，未行动、挂机残血及逃散的对手不产生额外历练', () => {
    const state = game()
    const friend = recruit(state)
    state.player.hp = 1
    startCombat(state, ['rat'], story)
    const battle = state.combat!
    const ally = battle.allies[1]
    ally.hp = 1
    ally.tookDamage = true
    battle.enemies[0].hp = 1
    battle.readyQueue.push(friend.id)
    const result = dispatch(state, { type: 'COMBAT_ACTION', actorId: friend.id, targetId: 'enemy:0', action: 'attack' })
    if (!result.ok) throw new Error(result.error)
    expect(result.state.combat).toBeUndefined()
    expect(result.state.player.traitProgress).toBeUndefined()
    expect(result.state.npcs[friend.id].traitProgress?.counters).toEqual({ victory: 1, severe: 1, criticalVictory: 1 })
    const retreated = game()
    startCombat(retreated, ['rat'], story)
    retreated.combat!.allies[0].acted = true
    Object.assign(retreated.combat!.enemies[0], { hp: 0, fled: true })
    retreated.combat!.outcome = 'victory'
    const next = dispatch(retreated, { type: 'COMBAT_TICK' })
    expect(next.ok && next.state.player.traitProgress).toBeUndefined()
  })

  it('多次濒危获胜后获得九死一生，下一战可发动，判定不改变战斗随机流', () => {
    const state = game()
    const before = state.rngState
    recordTraitEvent(state, state.player, 'criticalVictory', 7)
    expect(state.rngState).toBe(before)
    expect(state.player.traits?.find(t => t.id === 'survivor')?.source).toBe('experience')
    startCombat(state, ['wolf'], story)
    const hero = state.combat!.allies[0]
    lethal(state, hero, 1)
    expect(hero.hp).toBe(1)
  })
})
