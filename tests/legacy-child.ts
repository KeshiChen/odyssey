import type { GameState, ID } from '../src/core/types'

// v0.10.0 stored only the child's identity, origin and family links. These
// fixtures let unrelated succession tests keep their exact world clock.
export function withLegacyChild(state: GameState, name: string, origin: ID) {
  const family = structuredClone(state)
  const partner = family.partner
  if (!partner) throw Error('旧档子女测试需要伴侣')
  family.dynasty.children.push({
    id: `family-child-${family.dynasty.children.length + 1}`,
    name, origin, birthHour: family.worldHour, parentId: family.dynasty.lineageId,
    coParentId: partner.npcId, homeNodeId: partner.nodeId,
  })
  return family
}
