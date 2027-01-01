import type { EffectDef, Element, SkillDef, Spell } from '../core/types'
import balance from './balance.json'
import dungeons from './dungeons.json'
import enemies from './enemies.json'
import items from './items.json'
import npcs from './npcs.json'
import skills from './skills.json'
import world from './world.json'
import type { ContentReferences, ContentSections } from './content-packs'

const legacyElements: Record<string, Element> = { spark: 'fire', ice: 'ice' }

function legacySkill(spell: Spell): SkillDef {
  const baseEffect = { target: 'selected', power: spell.power, flat: spell.flat } as const
  let effect: EffectDef
  if (spell.ward) effect = { kind: 'ward', target: 'selected', power: 2 }
  else if (spell.healing) effect = { ...baseEffect, kind: 'heal' }
  else effect = { ...baseEffect, kind: 'damage', element: legacyElements[spell.id] ?? 'physical' }
  return {
    id: spell.id, name: spell.name, description: spell.description, kind: 'spell',
    nativeOrigins: spell.nativeOrigins, universalLearning: spell.universalLearning,
    goldCost: spell.goldCost, potentialCost: spell.potentialCost,
    requiredStats: { [spell.stat]: spell.minimum }, learnCost: spell.cost,
    resourceType: 'mp', resourceCost: spell.mp, cooldown: 0,
    targetMode: spell.healing || spell.ward ? 'ally' : 'enemy', effects: [effect],
  }
}

if (!Array.isArray(skills)) throw new Error('游戏内容 skills.json：应为技能数组')

export const BUILTIN_CONTENT: ContentSections = {
  regions: world.regions, nodes: world.nodes, edges: world.edges, items, enemies, npcs, dungeons,
  skills: [...(balance.spells as Spell[]).map(legacySkill), ...skills],
}

export const BUILTIN_REFERENCES: ContentReferences = {
  startNodeId: balance.start.nodeId,
  originIds: balance.origins.map(origin => origin.id),
  spellIds: balance.spells.map(spell => spell.id),
}
