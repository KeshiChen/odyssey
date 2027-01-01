import { BALANCE } from '../content/catalog'
import { endLife } from '../core/ending'
import { questGuests } from '../core/quest-guests'
import { clamp, potentialReward, log, party } from '../core/shared'
import type { Actor, DungeonProgress, GameState, Region } from '../core/types'
import { worldNode } from '../world/access'

interface TrapSite {
  nodeId: string
  entityId: string
  progress: DungeonProgress
}

const trapSigns: Record<Region, string> = {
  river: '积水绕开了一块略微翘起的石板',
  north: '一道泛冷光的细线横在岩隙之间',
  west: '地上的枯藤绷得异常笔直',
  coast: '盐霜下有一道半掩的石槽',
  south: '浮砂中露出一角下陷的石纹',
}

export function trapSign(region: Region) {
  return trapSigns[region]
}

function trapDamage(state: GameState, nodeId: string) {
  const { trapDamage, trapBaseDamage, trapDamagePerDanger } = BALANCE.dungeon
  return (!state.world ? (trapDamage as Record<string, number>)[nodeId] : undefined) ??
    trapBaseDamage + trapDamagePerDanger * worldNode(state, nodeId).danger
}

export function trapDisarmQuote(state: GameState, nodeId: string) {
  const candidates = [...party(state), ...questGuests(state)].filter(actor => actor?.alive && actor.hp > 0)
  const aptitude = (actor: Actor) => actor.stats.AGI + actor.stats.INT + (actor.trapTraining ? 12 : 0)
  const operator = candidates.reduce<Actor | undefined>(
    (best, actor) => !best || aptitude(actor) > aptitude(best) ? actor : best, undefined,
  )
  if (!operator) return
  const danger = worldNode(state, nodeId).danger
  const basePotential = 4 + 2 * danger
  const chance = clamp(0.31 + 0.02 * (aptitude(operator) - 20) - 0.07 * (danger - 1), 0.15, 0.95)
  return {
    actorId: operator.id, actorName: operator.name, chance, damage: trapDamage(state, nodeId),
    basePotential, potential: potentialReward(operator, basePotential), hours: BALANCE.time.dungeonMove,
  }
}

export function spendTrap(site: TrapSite) {
  if (site.progress.traps?.[site.entityId]) return false
  const traps = site.progress.traps ??= {}
  traps[site.entityId] = true
  return true
}

export function triggerTrap(state: GameState, site: TrapSite, opener?: string) {
  if (!spendTrap(site)) return
  const damage = Math.min(state.player.hp, trapDamage(state, site.nodeId))
  state.player.hp -= damage
  const cause = opener ? `${opener}拆解失败，机关突然弹动` : '脚下的石面骤然错开，触发了机关'
  log(state, 'DungeonTrap', `${cause}。${state.player.name}失去 ${damage} 点生命，机关已经触发。`, [site.nodeId, state.player.id])
  if (state.player.hp === 0) endLife(state, 'death', `在${worldNode(state, site.nodeId).name}的机关中倒下。`)
}
