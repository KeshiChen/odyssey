import { describe, expect, it } from 'vitest'
import { BALANCE, ENEMIES, SKILLS } from '../src/content/catalog'
import { creatureProfile } from '../src/content/ecology'
import { dispatch, newGame } from '../src/core/game'
import type { CombatAction, Command, GameState, Unit } from '../src/core/types'
import { actCombat, combatActionError, startCombat, tickCombat } from '../src/systems/combat'
import { dungeonFloor, dungeonView } from '../src/systems/dungeon'
import { applyEffects, getStatus } from '../src/systems/effects'

function game() {
  return newGame({ name: '星渚', origin: 'warrior', seed: 62 })
}

function fight(ids = ['astral_keeper']) {
  const state = game()
  state.player.skills = ['heavy_strike', 'clear_water', 'summon_wisp', 'summon_guardian', 'provoke']
  state.player.spells.push('spark')
  expect(startCombat(state, ids, { type: 'story', storyId: 'combat-test' })).toBeUndefined()
  return state
}

function ready(state: GameState, unit = state.combat!.allies[0]) {
  state.combat!.readyQueue.push(unit.id)
  unit.atb = 100
}

function playerMove(state: GameState, action: Omit<CombatAction, 'actorId'>) {
  return actCombat(state, { ...action, actorId: state.player.id })
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

describe('P2 共用战斗效果', () => {
  it('物理技能消耗体力，冷却只随该单位行动结算，普攻恢复体力', () => {
    const state = fight()
    const [hero] = state.combat!.allies
    const skill = SKILLS.heavy_strike
    ready(state)
    const before = structuredClone(state)
    expect(playerMove(state, { action: 'skill', skillId: skill.id, targetId: hero.id })).toBeDefined()
    expect(state).toEqual(before)
    expect(playerMove(state, { action: 'skill', skillId: skill.id, targetId: 'enemy:0' })).toBeUndefined()
    expect(hero.sp).toBe(hero.maxSP! - skill.resourceCost)
    expect(hero.cooldowns?.[skill.id]).toBe(skill.cooldown)

    ready(state)
    for (let tick = 0; tick < 8; tick++) tickCombat(state)
    expect(hero.cooldowns?.[skill.id]).toBe(skill.cooldown)
    expect(playerMove(state, { action: 'skill', skillId: skill.id, targetId: 'enemy:0' })).toContain('冷却')
    expect(playerMove(state, { action: 'guard' })).toBeUndefined()
    expect(hero.cooldowns?.[skill.id]).toBeUndefined()

    ready(state)
    expect(playerMove(state, { action: 'attack', targetId: 'enemy:0' })).toBeUndefined()
    expect(hero.sp).toBe(hero.maxSP! - skill.resourceCost + BALANCE.combat.attackSpRecovery)
  })

  it('元素抗性、弱点和显式免疫在相同随机掷骰下改变结果，旧档保持原规则', () => {
    const base = fight()
    ready(base)
    const burn = (fire: number, immune = false) => {
      const state = structuredClone(base)
      const enemy = state.combat!.enemies[0]
      const hp = enemy.hp
      enemy.resistances = { fire }
      enemy.immunities = immune ? ['fire'] : []
      expect(playerMove(state, { action: 'spell', spellId: 'spark', targetId: enemy.id })).toBeUndefined()
      return hp - enemy.hp
    }
    const damage = burn(0)
    expect(burn(0.5)).toBe(Math.floor(damage * 0.5))
    expect(burn(-0.5)).toBe(Math.floor(damage * 1.5))
    expect(burn(0, true)).toBe(0)

    const old = game()
    old.settings.expandedArsenal = false
    old.player.skills = ['heavy_strike']
    startCombat(old, ['skeleton'], { type: 'story', storyId: 'legacy-test' })
    ready(old)
    expect(old.combat!.enemies[0].immunities).toEqual([])
    expect(playerMove(old, { action: 'skill', skillId: 'heavy_strike', targetId: 'enemy:0' })).toContain('扩展')
  })

  it('状态叠加有上限，毒伤在目标行动后结算，解毒保留友方护盾', () => {
    const state = fight(['wolf'])
    const combat = state.combat!
    const hero = combat.allies[0]
    const enemy = combat.enemies[0]
    const apply = (actor: Unit, target: Unit) => applyEffects({
      state, combat, actor, selected: [target], kind: 'spell', name: '状态测试',
    }, [{ kind: 'status', status: 'poison', power: 3, duration: 2, stackRule: 'stack', maxStacks: 2 }])

    for (let cast = 0; cast < 3; cast++) apply(hero, enemy)
    expect(getStatus(enemy, 'poison')).toMatchObject({ stacks: 2, remaining: 2 })
    const hp = enemy.hp
    tickCombat(state)
    expect(enemy.hp).toBe(hp)
    enemy.atb = 100
    tickCombat(state)
    expect(enemy.hp).toBe(hp - 6)
    expect(getStatus(enemy, 'poison')).toMatchObject({ stacks: 2, remaining: 1 })

    apply(enemy, hero)
    hero.statuses!.push({ id: 'shield', power: 12, remaining: 3, stacks: 1 })
    ready(state)
    expect(playerMove(state, { action: 'spell', spellId: 'clear_water', targetId: hero.id })).toBeUndefined()
    expect(getStatus(hero, 'poison')).toBeUndefined()
    expect(getStatus(hero, 'shield')?.remaining).toBe(2)
  })

  it('无效的药品、治疗和驱散在扩展战斗中不扣库存、灵力、行动或随机数', () => {
    const state = fight()
    const combat = state.combat!
    const [hero] = combat.allies
    state.player.spells.push('heal')
    hero.spells.push('heal')
    state.inventory.antidote = 1
    ready(state)
    const initial = structuredClone(state)
    expect(playerMove(state, { action: 'item', itemId: 'antidote', targetId: hero.id })).toContain('不起作用')
    expect(playerMove(state, { action: 'item', itemId: 'potion', targetId: hero.id })).toContain('不起作用')
    expect(playerMove(state, { action: 'spell', spellId: 'heal', targetId: hero.id })).toContain('不起作用')
    expect(playerMove(state, { action: 'spell', spellId: 'clear_water', targetId: hero.id })).toContain('不起作用')
    expect(state).toEqual(initial)

    hero.statuses = [{ id: 'poison', power: 4, remaining: 2, stacks: 1 }]
    expect(playerMove(state, { action: 'item', itemId: 'antidote', targetId: hero.id })).toBeUndefined()
    expect(state.inventory.antidote).toBeUndefined()
    expect(hero.statuses).toEqual([])
    expect(hero.hp).toBe(hero.maxHP)
  })

  it('自动行动的队友能在有召唤空间时使用已习得的召唤术', () => {
    const state = game()
    const member = Object.values(state.npcs).find(npc => npc.recruitable && npc.nodeId === 'home')!
    const recruited = play(state, { type: 'RECRUIT', npcId: member.id })
    const automatic = play(recruited, { type: 'SET_AUTO_BATTLE', npcId: member.id, enabled: true })
    automatic.npcs[member.id].spells.push('spark', 'summon_wisp')
    startCombat(automatic, ['wolf'], { type: 'story', storyId: 'combat-test' })
    const companion = automatic.combat!.allies.find(unit => unit.id === member.id)!
    companion.atb = 100
    tickCombat(automatic)
    expect(automatic.combat!.allies.some(unit => unit.summoned && unit.enemyId === 'lantern_wisp')).toBe(true)
    expect(companion.mp).toBe(companion.maxMP - SKILLS.summon_wisp.resourceCost)
  })

  it('冻结耗掉一次待命；沉默阻止施法；嘲讽使单体指令改为合法目标', () => {
    const state = fight(['wolf', 'wolf'])
    const combat = state.combat!
    const [hero] = combat.allies
    hero.statuses = [{ id: 'freeze', power: 1, remaining: 1, stacks: 1 }]
    hero.atb = 100
    tickCombat(state)
    expect(combat.readyQueue).toEqual([])
    expect(hero.atb).toBe(0)
    expect(getStatus(hero, 'freeze')).toBeUndefined()
    expect(combat.log.at(-1)).toContain('失去本次行动')

    hero.statuses = [
      { id: 'silence', power: 1, remaining: 1, stacks: 1 },
      { id: 'taunt', power: 1, remaining: 1, stacks: 1, sourceId: 'enemy:1' },
    ]
    ready(state)
    expect(playerMove(state, { action: 'spell', spellId: 'spark', targetId: 'enemy:1' })).toContain('沉默')
    expect(combatActionError(state, { actorId: hero.id, action: 'attack', targetId: 'enemy:0' })).toBeDefined()
    expect(playerMove(state, { action: 'attack', targetId: 'enemy:1' })).toBeUndefined()
    expect(hero.statuses).toEqual([])
  })

  it('同侧召唤上限生效，召唤会自动行动并到期离场', () => {
    const state = fight()
    const combat = state.combat!
    ready(state)
    expect(playerMove(state, { action: 'spell', spellId: 'summon_wisp' })).toBeUndefined()
    const creature = combat.allies.find(unit => unit.summoned)!
    expect(creature.enemyId).toBe('lantern_wisp')
    ready(state)
    expect(playerMove(state, { action: 'spell', spellId: 'summon_guardian' })).toBe('召唤位置已满。')
    expect(playerMove(state, { action: 'guard' })).toBeUndefined()

    const duration = creature.summonTurns!
    const startingHP = combat.enemies[0].hp
    for (let turn = 0; turn < duration; turn++) {
      creature.atb = 100
      tickCombat(state)
    }
    expect(combat.enemies[0].hp).toBeLessThan(startingHP)
    expect(creature.hp).toBe(0)
    expect(combat.readyQueue).toEqual([])
  })

  it('敌人因灵力不足回退合法行动，首领阶段只触发一次', () => {
    const state = fight()
    const combat = state.combat!
    const boss = combat.enemies[0]
    const phase = creatureProfile('astral_keeper')!.phase!
    boss.hp = Math.ceil(boss.maxHP * phase.threshold) - 1
    boss.mp = 0
    const before = boss.attack
    ready(state)
    expect(playerMove(state, { action: 'guard' })).toBeUndefined()
    expect(boss.phaseTriggered).toBe(true)
    expect(boss.skills).toContain(phase.skillIds![0])
    expect(boss.attack).toBe(Math.floor(before * phase.attackMultiplier!))
    boss.atb = 100
    tickCombat(state)
    expect(boss.mp).toBe(0)
    expect(combat.log.some(line => line.includes('攻击星渚') || line.includes('防御姿态'))).toBe(true)
    expect(combat.log.filter(line => line.includes('进入下一阶段'))).toHaveLength(1)
  })

  it('敌方 AI 跳过对此目标完全免疫的法术，仍能使用其他合法行动', () => {
    const state = fight(['ember_sprite'])
    const combat = state.combat!
    const [enemy] = combat.enemies
    enemy.atb = 100
    state.rngState = 10000
    const exposed = structuredClone(state)
    combat.allies[0].immunities = ['fire']
    const beforeHP = combat.allies[0].hp
    tickCombat(state)
    tickCombat(exposed)
    expect(enemy.mp).toBe(enemy.maxMP)
    expect(combat.allies[0].hp).toBeLessThan(beforeHP)
    expect(exposed.combat!.enemies[0].mp).toBeLessThan(enemy.maxMP)
  })

  it('低士气离场完成遭遇，未击杀的敌人不发金币或潜能', () => {
    const state = game()
    state.location = { kind: 'dungeon', nodeId: 'cave' }
    const entered = play(state, { type: 'ENTER_DUNGEON' })
    startCombat(entered, ['bandit'], { type: 'dungeon', nodeId: 'cave', entityId: '1:5,9', from: { x: 2, y: 10 } })
    const [enemy] = entered.combat!.enemies
    enemy.hp = Math.ceil(ENEMIES.bandit.hp / 8)
    enemy.atb = 100
    entered.rngState = 1
    const resolved = play(entered, { type: 'COMBAT_TICK' })
    expect(resolved.combat).toBeUndefined()
    expect(resolved.gold).toBe(entered.gold)
    expect(resolved.player.potential).toBe(entered.player.potential)
    expect(resolved.history.at(-1)?.text).toContain('安全通过')
    expect(resolved.dungeonState.cave.defeated['1:5,9']).toBeDefined()
  })
})

describe('P2 地牢生态与拓展钥匙', () => {
  function adjacent(state: GameState, tile: string) {
    const { nodeId, floor } = state.location
    const rows = dungeonFloor(nodeId, floor!, state.seed)!.rows
    const y = rows.findIndex(row => row.includes(tile))
    const x = rows[y].indexOf(tile)
    const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => '.^'.includes(rows[y - dy]?.[x - dx] ?? '#'))!
    state.location = { kind: 'dungeon', nodeId, floor, y: y - dy, x: x - dx }
    return { dx, dy, x, y }
  }

  it('同一房间锁定地层编队，旧档经过新增房间时保留原行为', () => {
    const state = game()
    state.location = { kind: 'dungeon', nodeId: 'cave' }
    const entered = play(state, { type: 'ENTER_DUNGEON' })
    const { dx, dy, x, y } = adjacent(entered, 'E')
    const command = { type: 'MOVE_DUNGEON', dx, dy } as const
    expect(dungeonView(entered)?.enemies.get(`${x},${y}`)).toBe('E')
    const found = play(entered, command)
    const reroll = structuredClone(entered)
    reroll.rngState = 27
    expect(play(reroll, command).combat?.enemies.map(unit => unit.enemyId)).toEqual(found.combat?.enemies.map(unit => unit.enemyId))
    expect(found.combat?.enemies.length).toBeGreaterThan(0)
    const legacy = structuredClone(entered)
    legacy.settings.expandedArsenal = false
    expect(play(legacy, command).combat).toBeUndefined()
  })

  it('星门棱钥可选择消耗，未找本层钥匙也能打开星陨深坑一道门', () => {
    const state = game()
    state.location = { kind: 'dungeon', nodeId: 'crater' }
    const entered = play(state, { type: 'ENTER_DUNGEON' })
    const { x, y } = adjacent(entered, 'D')
    expect(dispatch(entered, { type: 'INTERACT' }).ok).toBe(false)
    entered.inventory.gate_prism = 1
    const opened = play(entered, { type: 'INTERACT' })
    expect(opened.dungeonState.crater.doors?.[`1:${x},${y}`]).toBe(true)
    expect(opened.inventory.gate_prism).toBeUndefined()
    expect(opened.dungeonState.crater.keys).toBeUndefined()
  })
})
