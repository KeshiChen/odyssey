import { traitScale } from '../systems/traits'
import { NODES, SKILLS, SPELLS } from '../content/catalog'
import { worldNode, worldNodes } from '../world/access'
import { isFactionSkill } from '../world/politics-content'
import { facilityUnavailable } from '../systems/world-events'
import { statRequirementError } from './equipment'
import { personalGold } from './party-property'
import type { Actor, GameState, ID, Region, SkillDef } from './types'

const TEMPLE_SPELLS: Record<Region, ID[]> = {
  river: ['spark', 'heal'], north: ['ice', 'ward'], west: ['heal', 'ward'], coast: ['spark', 'ice', 'heal', 'ward'],
  south: ['spark', 'heal', 'ward'],
}

function localTeaching(state: GameState, skill: SkillDef) {
  const place = worldNode(state, state.location.nodeId)
  if (state.location.kind !== 'town' || state.guard || state.combat || state.ending) return false
  const facility = skill.kind === 'spell' ? 'temple' : 'training'
  if (isFactionSkill(skill.id) || !place.facilities.includes(facility)) return false
  if (SPELLS[skill.id]) return TEMPLE_SPELLS[place.region]?.includes(skill.id) ?? false
  if (state.settings.expandedArsenal === false) return false
  if (!skill.availableAt?.length) return true
  if (!state.world) return skill.availableAt.includes(place.id)
  const sourceRegions = new Set(skill.availableAt.map(id => NODES[id]?.region))
  if (sourceRegions.has(place.region)) return true
  return !Object.values(worldNodes(state)).some(node => node.facilities.includes(facility) && sourceRegions.has(node.region))
}

export function teachableSkills(state: GameState) {
  return Object.values(SKILLS).filter(skill => localTeaching(state, skill))
}

export function skillPotential(actor: Actor, skill: SkillDef) {
  return skill.learnCost > 0 ? traitScale(actor, skill.kind === 'spell' ? 'spellLearning' : 'physicalLearning', skill.learnCost, 1) : 0
}

export function skillLearningError(state: GameState, actor: Actor, skill: SkillDef, payment: 'gold' | 'potential' = 'gold') {
  if (payment !== 'gold' && payment !== 'potential') return '请选择支付方式。'
  const closure = facilityUnavailable(state, state.location.nodeId, skill.kind === 'spell' ? 'temple' : 'training')
  if (closure) return closure
  if (!localTeaching(state, skill)) return '这里目前无法教授这项能力。'
  if (!actor.alive) return '需要选择能够训练的队员。'
  const learned = skill.kind === 'spell' ? actor.spells : actor.skills
  if (learned?.includes(skill.id)) return '已习得。'
  const requirement = statRequirementError(actor, skill.requiredStats)
  if (requirement) return requirement
  if (payment === 'potential') {
    const cost = skillPotential(actor, skill)
    return actor.potential < cost ? `个人潜能需要 ${cost} 点。` : undefined
  }
  if (personalGold(state, actor.id) < skill.learnCost) return `个人钱包需要 ${skill.learnCost} G 学费。`
}
