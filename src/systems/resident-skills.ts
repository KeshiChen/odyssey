import { BALANCE, SKILLS, SPELLS } from '../content/catalog'
import rules from '../content/resident-skills.json'
import { statRequirementError } from '../core/equipment'
import { clamp, derived } from '../core/shared'
import type { GameState, ID, NPC } from '../core/types'
import type { Roll } from '../world/generation-rng'
import { isFactionSkill } from '../world/politics-content'

type Pool = Record<ID, number>
const professions: Record<string, { stealth: number; trap: number; pool: Pool }> = rules.professions

// Creation only. The origin and authored spells have already been assigned.
// Use maximum resources here since current HP/MP/SP are filled after generation.
export function generateResidentSkills(state: GameState, npc: NPC, profession: string, aptitude: number, roll: Roll) {
  const profile = professions[profession] ?? professions.scholar
  const { equipmentTags, maxMP, maxSP } = derived(npc)
  const learned = new Set([...(npc.skills ?? []), ...npc.spells])

  function candidates(pool: Pool) {
    return Object.entries(pool).filter(([id, weight]) => {
      const skill = SKILLS[id]
      if (!skill || weight <= 0 || learned.has(id) || isFactionSkill(id)) return false
      if (state.settings.expandedArsenal === false && !SPELLS[id]) return false
      if (statRequirementError(npc, skill.requiredStats)) return false
      if (skill.requiredTags?.some(tag => !equipmentTags.includes(tag))) return false
      return skill.resourceCost <= (skill.resourceType === 'mp' ? maxMP : maxSP)
    })
  }

  function draw(available: [ID, number][]) {
    let ticket = roll() * available.reduce((sum, [, weight]) => sum + weight, 0)
    for (const [index, [id, weight]] of available.entries()) {
      ticket -= weight
      if (ticket < 0) {
        learned.add(id)
        available.splice(index, 1)
        return
      }
    }
  }

  const available = candidates(profile.pool)
  for (const chance of rules.slotChances) {
    if (!available.length) break
    if (roll() < clamp(chance + rules.aptitudeBonus * (aptitude - 1), 0, 1)) draw(available)
  }
  if (roll() < rules.crossChance) {
    const outside = candidates(rules.crossPool).filter(([id]) => !(id in profile.pool))
    if (outside.length) draw(outside)
  }
  npc.skills = [...learned].filter(id => SKILLS[id]?.kind === 'physical')
  npc.spells = [...learned].filter(id => SKILLS[id]?.kind === 'spell')

  const fieldCheck = (chance: number) => roll() < Math.min(1, chance * aptitude)
  npc.trapTraining ||= fieldCheck(profile.trap)
  const stealth = fieldCheck(profile.stealth) ? 1 + rules.extraStealthLevels.filter(fieldCheck).length : 0
  npc.stealthLevel = Math.min(BALANCE.stealth.training.maxLevel, Math.max(npc.stealthLevel ?? 0, stealth))
}
