import { describe, expect, it } from 'vitest'
import rules from '../src/content/road-encounters.json'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { validateGameState } from '../src/persistence/validate'
import { countryAt } from '../src/systems/politics'

const id = 'oak_loran'
const assist = { type: 'ROAD_INTERVENTION', action: 'assist', npcId: id } as const
const resume = { type: 'CONTINUE_TRAVEL' } as const

function play(s: GameState, command: Command) {
  const result = dispatch(s, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

// A natural, unmodified world, also used for the offline UI walkthrough.
function incident() {
  const s = newGame({ name: '寒星', origin: 'warrior', seed: 29, worldMode: 'classic' })
  const start = play(s, { type: 'WAIT', days: 8 })
  const crossing = play(start, { type: 'TRAVEL_TO', nodeId: 'oak' })
  expect(crossing.travel?.meeting).toMatchObject({ npcId: id, kind: 'incident', hour: 216 })
  expect(crossing.npcs[id].activity?.road?.incident).toEqual({ kind: 'bandit', enemies: ['bandit'], until: 222 })
  return crossing
}

function win(s: GameState) {
  const combat = s.combat!
  combat.enemies[0].hp = 1
  combat.allies[0].atb = 100
  combat.readyQueue = [s.player.id]
  const result = play(s, { type: 'COMBAT_ACTION', actorId: s.player.id, action: 'attack', targetId: combat.enemies[0].id })
  expect(result.combat).toBeUndefined()
  return result
}

describe('旅人遇袭与玩家介入', () => {
  it('不能招募、交谈或假借他人身份干预，一次只交给一个结算系统', () => {
    const met = incident()
    for (const command of [{ type: 'TALK', npcId: id }, { type: 'RECRUIT', npcId: id },
      { type: 'NPC_ACTION', npcId: id, action: 'assault' }, { ...assist, npcId: 'home_aran' }] as const) {
      expect(dispatch(met, command).ok).toBe(false)
    }
    const battle = play(met, assist)
    const before = met.npcs[id]
    const guest = battle.combat?.allies.find(a => a.id === id)
    expect(guest).toMatchObject({ questGuest: true, autoBattle: true, hp: before.hp, mp: before.mp,
      sp: before.sp, attack: derived(before).attack, skills: before.skills, spells: before.spells })
    expect(battle.combat?.enemies[0].enemyId).toBe('bandit')
    expect(battle.npcs[id].activity?.road?.incident).toBeUndefined()
    expect(dispatch(battle, assist).ok).toBe(false)
    expect(dispatch(battle, resume).ok).toBe(false)
  })

  it('救下旅人仅加一次好感和声望，不分队伍战利品，不强制入队，按实际剩余时间抵达', () => {
    const met = incident()
    const before = met.npcs[id]
    const battle = play(met, assist)
    const guest = battle.combat!.allies.find(unit => unit.id === id)!
    guest.hp -= 9
    const won = win(battle)
    const country = countryAt(won, 'home')!.id
    expect(won.regionalReputation.river).toBe(met.regionalReputation.river + rules.rescueReputation)
    expect(won.politics!.countryReputation[country]).toBe(met.politics!.countryReputation[country] + rules.rescueReputation)
    expect(won.npcs[id]).toMatchObject({ affinity: before.affinity + rules.rescueAffinity, hp: guest.hp,
      gold: before.gold, status: 'travel', inventory: before.inventory, equipment: before.equipment })
    expect(won.travel?.meeting?.kind).toBe('resolved')
    expect(won.npcs[id].travelHistory?.at(-1)?.kind).toBe('rescued')
    expect(won.npcs[id].activity?.arrivalHour).toBe(won.worldHour + 24)
    expect(won.partyIds).not.toContain(id)
    expect(dispatch(won, assist).ok).toBe(false)
    const end = play(won, resume)
    expect(end.location.nodeId).toBe('oak')
    expect(end.npcs[id].nodeId).toBe('home')
    expect(end.npcs[id].travelHistory?.filter(e => e.kind === 'incident' || e.kind === 'rescued')).toHaveLength(1)
    expect(validateGameState(end)).toBe(true)
  })

  it('旅人先阵亡时立即终止行程，战斗结束不重复结算，不冒领赏金或救援回报', () => {
    const battle = play(incident(), assist)
    const guest = battle.combat!.allies.find(unit => unit.id === id)!
    guest.hp = 0
    const fallen = play(battle, { type: 'COMBAT_TICK' })
    expect(fallen.combat).toBeDefined()
    expect(fallen.npcs[id].status).toBe('dead')
    expect(fallen.npcs[id].activity).toBeUndefined()
    expect(fallen.npcIntel?.[id]?.nodeId).toBeUndefined()
    expect(fallen.npcIntel?.[id]?.status).toBe('dead')
    const end = play(win(fallen), resume)
    expect(end.history.filter(e => e.type === 'NpcDied' && e.subjectIds[0] === id)).toHaveLength(1)
    expect(end.bounties?.[id]?.status).toBe('cancelled')
    expect(end.npcs[id].travelHistory?.some(e => e.kind === 'rescued')).toBe(false)
    expect(validateGameState(end)).toBe(true)
  })

  it('队伍撤离时保留旅人伤势，不发救援奖励或二次模拟', () => {
    const met = incident()
    const battle = play(met, assist)
    const guest = battle.combat!.allies.find(unit => unit.id === id)!
    guest.hp -= 8
    battle.combat!.outcome = 'escape'
    const end = play(play(battle, { type: 'COMBAT_TICK' }), resume)
    expect(end.npcs[id].hp).toBe(guest.hp)
    expect(end.npcs[id].affinity).toBe(met.npcs[id].affinity)
    expect(end.npcs[id].travelHistory?.filter(e => e.kind === 'incident' || e.kind === 'rescued')).toHaveLength(0)
  })

  it('旁观立即结算并显示结果，离开按原时限结算，同一事件的抽象结果一致', () => {
    const met = incident()
    const watched = play(met, { ...assist, action: 'observe' })
    expect(watched.travel?.meeting?.summary).toContain(met.npcs[id].name)
    expect(watched.worldHour).toBe(met.worldHour)
    expect(dispatch(watched, assist).ok).toBe(false)
    const observed = play(watched, resume)
    const left = play(met, { ...assist, action: 'leave' })
    expect(play(met, resume)).toEqual(left)
    expect(left.worldHour).toBe(observed.worldHour)
    const events = (s: GameState) => s.npcs[id].travelHistory!.filter(e => e.kind === 'incident')
    expect(events(left)).toHaveLength(1)
    expect(events(observed)).toHaveLength(1)
    expect(events(left)[0].outcome).toBe(events(observed)[0].outcome)
    expect(events(left)[0].hour).toBe(222)
    expect(events(observed)[0].hour).toBe(216)
    expect(left.npcIntel?.[id]).toEqual(met.npcIntel?.[id])
    expect(validateGameState(left)).toBe(true)
    expect(validateGameState(observed)).toBe(true)
  })
})
