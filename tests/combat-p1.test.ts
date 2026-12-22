import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { actCombat, startCombat, tickCombat } from '../src/systems/combat'
import { dungeonFloor } from '../src/systems/dungeon'

function start() {
  return newGame({ name: '探灯人', origin: 'warrior', seed: 43 })
}

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}：${result.error}`)
  return result.state
}

describe('P1 战斗策略', () => {
  it('守护消耗 8 MP，并仅使随后两次受击减伤 25%', () => {
    const state = start()
    state.player.spells.push('ward')
    startCombat(state, ['wolf'], { type: 'travel' })
    const combat = state.combat!
    const hero = combat.allies[0]
    combat.readyQueue.push(hero.id)
    expect(actCombat(state, { action: 'spell', actorId: hero.id, targetId: hero.id, spellId: 'ward' })).toBeUndefined()
    expect(hero.mp).toBe(state.player.mp - 8)
    expect(hero.wardHits).toBe(2)
    const exposed = structuredClone(state)
    delete exposed.combat!.allies[0].wardHits

    for (let hit = 0; hit < 3; hit++) {
      combat.enemies[0].atb = 100
      exposed.combat!.enemies[0].atb = 100
      const before = hero.hp
      const exposedBefore = exposed.combat!.allies[0].hp
      tickCombat(state)
      tickCombat(exposed)
      const raw = exposedBefore - exposed.combat!.allies[0].hp
      expect(before - hero.hp).toBe(hit < 2 ? Math.floor(raw * 0.75) : raw)
    }
    expect(hero.wardHits).toBe(0)
  })

  it('启用自动行动的队友出手，主角依然等待玩家指令', () => {
    const initial = start()
    const member = Object.values(initial.npcs).find(npc => npc.recruitable && npc.nodeId === 'home')!
    const recruited = apply(initial, { type: 'RECRUIT', npcId: member.id })
    // Isolate the basic attack. A generated defensive technique can consume the first turn.
    recruited.npcs[member.id].skills = []
    recruited.npcs[member.id].spells = []
    const state = apply(recruited, { type: 'SET_AUTO_BATTLE', npcId: member.id, enabled: true })
    startCombat(state, ['bandit'], { type: 'story', storyId: 'test' })
    const combat = state.combat!
    combat.allies.forEach(unit => { unit.atb = 99 })
    const hp = combat.enemies[0].hp
    const next = apply(state, { type: 'COMBAT_TICK' })
    expect(next.combat?.enemies[0].hp).toBeLessThan(hp)
    expect(next.combat?.readyQueue).toEqual([state.player.id])
    expect(next.combat?.allies.find(ally => ally.id === member.id)?.atb).toBe(0)
  })

  it('普通模式可救回倒地旅伴，永久阵亡模式记录死亡且移除自动行动配置', () => {
    const initial = start()
    const member = Object.values(initial.npcs).find(npc => npc.recruitable && npc.nodeId === 'home')!
    const recruited = apply(initial, { type: 'RECRUIT', npcId: member.id })
    const manual = apply(recruited, { type: 'SET_AUTO_BATTLE', npcId: member.id, enabled: true })
    const irreversible = apply(manual, { type: 'SET_PERMADEATH', enabled: true })
    const settle = (state: GameState) => {
      startCombat(state, ['rat'], { type: 'story', storyId: 'test' })
      const combat = state.combat!
      combat.allies.find(ally => ally.id === member.id)!.hp = 0
      combat.enemies[0].hp = 1
      combat.readyQueue.push(state.player.id)
      return apply(state, { type: 'COMBAT_ACTION', action: 'attack', actorId: state.player.id, targetId: 'enemy:0' })
    }
    const ordinary = settle(manual)
    expect(ordinary.npcs[member.id].hp).toBe(1)
    expect(ordinary.partyIds).toContain(member.id)
    const permanent = settle(irreversible)
    expect(permanent.npcs[member.id].status).toBe('dead')
    expect(permanent.partyIds).not.toContain(member.id)
    expect(permanent.settings.autoBattleIds).not.toContain(member.id)
    expect(permanent.history.filter(event => event.type === 'NpcDied' && event.subjectIds.includes(member.id))).toHaveLength(1)
  })
})

describe('P1 新迷宫的机关与补给', () => {
  function nextTo(state: GameState, tile: string) {
    const rows = dungeonFloor('grove', 1, state.seed)!.rows
    const y = rows.findIndex(row => row.includes(tile))
    const x = rows[y].indexOf(tile)
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      if (rows[y - dy]?.[x - dx] === '.') {
        state.location = { kind: 'dungeon', nodeId: 'grove', floor: 1, x: x - dx, y: y - dy }
        return { dx, dy, marker: `1:${x},${y}` }
      }
    }
    throw new Error(`测试楼层的 ${tile} 缺少可站立的邻格。`)
  }

  function enter() {
    const state = start()
    state.location = { kind: 'dungeon', nodeId: 'grove' }
    return apply(state, { type: 'ENTER_DUNGEON' })
  }

  it('种子决定布局变体，钥匙打开石门，陷阱只在首次接触扣血', () => {
    const variants = new Set(Array.from({ length: 8 }, (_, seed) => dungeonFloor('grove', 1, seed)!.rows.join('')))
    expect(variants.size).toBeGreaterThan(1)
    expect(dungeonFloor('grove', 2, 43)).toEqual(dungeonFloor('grove', 2, 43))
    let state = enter()
    const door = nextTo(state, 'D')
    expect(dispatch(state, { type: 'MOVE_DUNGEON', dx: door.dx, dy: door.dy }).ok).toBe(false)
    expect(dispatch(state, { type: 'INTERACT' }).ok).toBe(false)
    const key = nextTo(state, 'K')
    state = apply(state, { type: 'MOVE_DUNGEON', dx: key.dx, dy: key.dy })
    expect(state.dungeonState.grove.keys).toContain('1')
    nextTo(state, 'D')
    state = apply(state, { type: 'INTERACT' })
    expect(state.dungeonState.grove.doors?.[door.marker]).toBe(true)
    state = apply(state, { type: 'MOVE_DUNGEON', dx: door.dx, dy: door.dy })
    const trap = nextTo(state, '^')
    const health = state.player.hp
    state = apply(state, { type: 'MOVE_DUNGEON', dx: trap.dx, dy: trap.dy })
    expect(state.player.hp).toBe(health - BALANCE.dungeon.trapDamage.grove)
    expect(state.dungeonState.grove.traps?.[trap.marker]).toBe(true)
    nextTo(state, '^')
    const again = apply(state, { type: 'MOVE_DUNGEON', dx: trap.dx, dy: trap.dy })
    expect(again.player.hp).toBe(state.player.hp)
  })

  it('满载不消耗箱子，已开的普通补给箱在冷却结束后才可再开', () => {
    let state = enter()
    const chest = nextTo(state, 'C')
    state.inventory.potion = BALANCE.economy.capacity
    expect(dispatch(state, { type: 'INTERACT' }).ok).toBe(false)
    expect(state.dungeonState.grove.opened[chest.marker]).toBeUndefined()
    state.inventory.potion = 2
    state = apply(state, { type: 'INTERACT' })
    expect(state.inventory.potion).toBe(3)
    const ready = state.dungeonState.grove.chestHours![chest.marker] + BALANCE.dungeon.supplyRefreshDays * 24
    advanceTime(state, ready - state.worldHour - 1)
    expect(dispatch(state, { type: 'INTERACT' }).ok).toBe(false)
    advanceTime(state, 1)
    const reopened = apply(state, { type: 'INTERACT' })
    expect(reopened.inventory.potion).toBe(4)
    expect(reopened.dungeonState.grove.chestHours?.[chest.marker]).toBe(ready)
  })
})
