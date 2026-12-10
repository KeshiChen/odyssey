import { describe, expect, it } from 'vitest'
import { BALANCE, ENEMIES, SKILLS } from '../src/content/catalog'
import { newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { GameState, Quest } from '../src/core/types'
import { actCombat, startCombat, startNpcCombat, tickCombat } from '../src/systems/combat'

const game = () => newGame({ name: '岚舟', origin: 'warrior', seed: 62 })
const QUEST_SOURCE = { type: 'quest', questId: 'combat-test' } as const

function acceptedEscort(state: GameState, guestId: string) {
  const quest: Quest = {
    id: 'combat-test', templateId: 'escort', status: 'accepted', title: '护卫测试', description: '送旅人去白橡镇。',
    issuerId: 'home_aran', originNodeId: 'home', targetNodeId: 'oak', targetNpcId: guestId,
    quantity: 1, risk: 2, illegal: false, progress: 0, offerExpiryHour: 72, acceptedHour: 0, deadlineHour: 96,
    rewardGold: 20, rewardXP: 10, reimbursement: 0, discovered: false, settled: false, escorting: true,
  }
  state.quests[quest.id] = quest
  state.travel = {
    path: ['home', 'oak'], edgeIndex: 0, paused: 'escort', escortIds: [quest.id],
    segments: [{ from: 'home', to: 'oak', elapsed: 48, hours: 48, encounter: [], resolved: true }],
  }
}

describe('真实居民与临时同行者参战', () => {
  it('从居民实际属性、资源和装备建立对手，以现有 AI 使用真实习得的法术', () => {
    const state = game()
    const npc = state.npcs.oak_loran
    npc.equipment = { mainHand: 'iron_sword', offHand: 'willow_buckler', body: 'leather' }
    npc.hp = 65
    npc.mp = 23
    npc.sp = 30
    npc.spells = ['spark']
    npc.skills = ['quick_shot']
    const stats = derived(npc)
    expect(startNpcCombat(state, npc.id, QUEST_SOURCE)).toBeUndefined()

    const enemy = state.combat!.enemies[0]
    expect(enemy).toMatchObject({
      npcId: npc.id, name: npc.name, hp: npc.hp, mp: npc.mp, sp: npc.sp, agi: npc.stats.AGI,
      attack: stats.attack, defense: stats.defense, magicAttack: stats.magicAttack, magicDefense: stats.magicDefense,
      block: stats.block, spells: ['spark'], skills: ['quick_shot'],
    })
    expect(enemy.enemyId).toBeUndefined()
    expect(enemy.block).toBeGreaterThan(0)

    state.rngState = 0xf1234567
    enemy.atb = 100
    tickCombat(state)
    expect(enemy.mp).toBe(npc.mp - SKILLS.spark.resourceCost)
    expect(enemy.sp).toBe(npc.sp)
    expect(state.combat!.log.some(entry => entry.includes('火花'))).toBe(true)
    expect(state.player.hp).toBeGreaterThan(state.combat!.allies[0].hp)
    expect(npc.mp).toBe(23)
  })

  it('拒绝已倒下和永久同行的居民成为新对手', () => {
    const state = game()
    const npc = state.npcs.oak_loran
    npc.hp = 0
    expect(startNpcCombat(state, npc.id, QUEST_SOURCE)).toContain('无法交战')
    npc.hp = 1
    state.partyIds.push(npc.id)
    expect(startNpcCombat(state, npc.id, QUEST_SOURCE)).toContain('同行')
    expect(state.combat).toBeUndefined()
  })

  it('已满队伍仍可指挥临时同行者，同行者倒下时全队继续战斗', () => {
    const state = game()
    const guest = state.npcs.home_tovin
    const recruits = Object.values(state.npcs).filter(npc => npc.id !== guest.id && npc.recruitable).slice(0, 3)
    for (const member of recruits) {
      state.partyIds.push(member.id)
      member.status = 'party'
    }
    acceptedEscort(state, guest.id)
    expect(startCombat(state, ['bandit'], { type: 'escort', questId: 'combat-test' })).toBeUndefined()
    const battle = state.combat!
    const extra = battle.allies.find(unit => unit.id === guest.id)!
    expect(state.partyIds).toHaveLength(BALANCE.party.maxActors - 1)
    expect(battle.allies).toHaveLength(BALANCE.party.maxActors + 1)
    expect(extra).toMatchObject({ npcId: guest.id, questGuest: true, name: guest.name, hp: guest.hp })

    extra.atb = 100
    tickCombat(state)
    expect(battle.readyQueue).toContain(guest.id)
    const enemy = battle.enemies[0]
    expect(actCombat(state, { action: 'attack', actorId: guest.id, targetId: enemy.id })).toBeUndefined()
    expect(enemy.hp).toBeLessThan(ENEMIES.bandit.hp)

    state.rngState = 1
    extra.hp = 1
    enemy.atb = 100
    tickCombat(state)
    expect(extra.hp).toBe(0)
    expect(battle.outcome).toBeUndefined()
    expect(battle.allies.find(unit => unit.id === state.player.id)!.hp).toBe(state.player.hp)
  })
})
