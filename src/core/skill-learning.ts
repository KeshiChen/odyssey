import { NODES, SKILLS, SPELLS } from '../content/catalog'
import { worldNode, worldNodes } from '../world/access'
import { isFactionSkill } from '../world/politics-content'
import { facilityUnavailable } from '../systems/world-events'
import { attendCourse, courseQuote, type AdvanceCourseTime } from './course'
export { learningCosts, skillPotential } from './learning-costs'
export type { SkillLearningQuote } from './course'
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

function teaching(state: GameState, skill: SkillDef) {
  if (!localTeaching(state, skill)) return { reason: '这里目前无法教授这项能力。' }
  return { reason: facilityUnavailable(state, state.location.nodeId, skill.kind === 'spell' ? 'temple' : 'training') }
}

export function skillLearningQuote(state: GameState, actor: Actor, skill: SkillDef) {
  return courseQuote(state, actor, skill, teaching(state, skill))
}

export function skillLearningError(state: GameState, actor: Actor, skill: SkillDef) {
  return skillLearningQuote(state, actor, skill).reason
}

export function learnSkill(state: GameState, actor: Actor, skill: SkillDef, advanceTime: AdvanceCourseTime) {
  return attendCourse(state, actor, skill, teaching(state, skill), advanceTime)
}
