import { NODES, SKILLS, SPELLS } from '../content/catalog'
import { statRequirementError } from './equipment'
import { personalGold } from './party-property'
import type { Actor, GameState, ID, Region, SkillDef } from './types'

const TEMPLE_SPELLS: Record<Region, ID[]> = {
  river: ['spark', 'heal'], north: ['ice', 'ward'], west: ['heal', 'ward'], coast: ['spark', 'ice', 'heal', 'ward'],
  south: ['spark', 'heal', 'ward'],
}

function localTeaching(state: GameState, skill: SkillDef) {
  const place = NODES[state.location.nodeId]
  if (state.location.kind !== 'town' || state.guard || state.combat || state.ending) return false
  const facility = skill.kind === 'spell' ? 'temple' : 'training'
  if (!place.facilities.includes(facility)) return false
  if (SPELLS[skill.id]) return TEMPLE_SPELLS[place.region]?.includes(skill.id) ?? false
  return state.settings.expandedArsenal !== false && (!skill.availableAt?.length || skill.availableAt.includes(place.id))
}

export function teachableSkills(state: GameState) {
  return Object.values(SKILLS).filter(skill => localTeaching(state, skill))
}

export function skillLearningError(state: GameState, actor: Actor, skill: SkillDef) {
  if (!localTeaching(state, skill)) return '这里目前无法教授这项能力。'
  if (!actor.alive) return '需要选择能够训练的队员。'
  const learned = skill.kind === 'spell' ? actor.spells : actor.skills
  if (learned?.includes(skill.id)) return '已习得。'
  const requirement = statRequirementError(actor, skill.requiredStats)
  if (requirement) return requirement
  if (personalGold(state, actor.id) < skill.learnCost) return `个人钱包需要 ${skill.learnCost} G 学费。`
}
