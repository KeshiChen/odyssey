import { describe, expect, it } from 'vitest'
import { NODES, SKILLS } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import { teachableSkills } from '../src/core/skill-learning'
import type { Command, GameState, Unit } from '../src/core/types'
import { startCombat } from '../src/systems/combat'
import { getStatus } from '../src/systems/effects'
import { isFactionSkill } from '../src/world/politics-content'

const temples = Object.values(NODES).filter(node => node.facilities.includes('temple'))
const spells = Object.values(SKILLS).filter(skill => skill.kind === 'spell' && !isFactionSkill(skill.id))

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}：${result.error}`)
  return result.state
}

function assertRaised(before: Unit[], after: Unit[], stat: 'hp' | 'mp' | 'sp' | 'wardHits') {
  expect(after.some((member, index) => (member[stat] ?? 0) > (before[index][stat] ?? 0))).toBe(true)
}

describe('P2 神殿到战斗的法术覆盖', () => {
  it('四座神殿的课程合计涵盖完整的 30 个法术', () => {
    expect(spells).toHaveLength(30)
  })

  it.each(spells)('$name 可从神殿学会，并在 ATB 中结算实际效果', skill => {
    const beginning = newGame({ name: '灯序', origin: 'warrior', seed: 62 })
    beginning.gold = beginning.player.potential = 1000
    beginning.player.stats = { STR: 16, AGI: 16, INT: 24, SPI: 24 }
    beginning.player.mp = derived(beginning.player).maxMP
    const companion = Object.values(beginning.npcs).find(npc => npc.recruitable && npc.nodeId === 'home')!
    const study = apply(beginning, { type: 'RECRUIT', npcId: companion.id })
    const temple = temples.find(node => teachableSkills({ ...study, location: { kind: 'town', nodeId: node.id } }).includes(skill))
    expect(temple, skill.id).toBeDefined()
    study.location = { kind: 'town', nodeId: temple!.id }

    const learned = apply(study, { type: 'LEARN_SKILL', skillId: skill.id })
    expect(learned.player.spells).toContain(skill.id)
    expect(study.gold - learned.gold).toBe(skill.learnCost)
    expect(learned.player.potential).toBeLessThan(study.player.potential)
    expect(startCombat(learned, ['willow_troll', 'moss_troll'], { type: 'story', storyId: 'lesson-test' })).toBeUndefined()
    const combat = learned.combat!
    const [actor, ally] = combat.allies
    const [enemy] = combat.enemies
    combat.readyQueue.push(actor.id)
    actor.atb = 100
    for (const unit of combat.allies) {
      unit.hp = unit.maxHP - 40
      unit.sp = 1
    }
    ally.mp = 0
    ally.statuses = [{ id: 'poison', power: 4, remaining: 2, stacks: 1 }]
    learned.rngState = 1
    const targetId = skill.targetMode === 'enemy' ? enemy.id : skill.targetMode === 'ally' ? ally.id : undefined
    const cast = apply(learned, { type: 'COMBAT_ACTION', action: 'spell', actorId: actor.id, spellId: skill.id, targetId })

    expect(cast.combat).toBeDefined()
    const result = cast.combat!
    const [afterActor, afterAlly] = result.allies
    expect(afterActor.mp).toBe(actor.mp - skill.resourceCost)
    expect(afterActor.cooldowns?.[skill.id] ?? 0).toBe(skill.cooldown)
    expect(result.readyQueue).toEqual([])

    for (const effect of skill.effects) {
      const selectedAlly = effect.target === 'self' ? [[actor], [afterActor]] :
        effect.target === 'allAllies' ? [combat.allies, [afterActor, afterAlly]] : [[ally], [afterAlly]]
      const [beforeAllies, afterAllies] = selectedAlly
      switch (effect.kind) {
        case 'damage':
          expect(result.enemies.some((foe, index) => foe.hp < combat.enemies[index].hp)).toBe(true)
          break
        case 'heal': assertRaised(beforeAllies, afterAllies, 'hp'); break
        case 'restoreMP': assertRaised(beforeAllies, afterAllies, 'mp'); break
        case 'restoreSP': assertRaised(beforeAllies, afterAllies, 'sp'); break
        case 'ward': assertRaised(beforeAllies, afterAllies, 'wardHits'); break
        case 'cleanse': expect(getStatus(afterAlly, 'poison')).toBeUndefined(); break
        case 'status': {
          const targets = skill.targetMode === 'enemy' || skill.targetMode === 'allEnemies' ? result.enemies : afterAllies
          expect(targets.some(unit => getStatus(unit, effect.status!)), `${skill.id} 的 ${effect.status}`).toBe(true)
          break
        }
        case 'summon':
          expect(result.allies.find(unit => unit.summoned)).toMatchObject({ enemyId: effect.summonId, summonTurns: effect.duration })
          break
      }
    }
  })
})
