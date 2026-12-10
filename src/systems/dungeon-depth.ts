import type { Enemy } from '../core/types'

export function dungeonEnemyProfile<T extends Enemy>(enemy: T, floor = 1): T {
  if (floor <= 1) return enemy
  const deeper = floor - 1
  const scale = (base: number, perFloor: number) => Math.round(base * (1 + deeper * perFloor))
  return {
    ...enemy,
    hp: scale(enemy.hp, .13),
    attack: scale(enemy.attack, .08),
    defense: scale(enemy.defense, .07),
    magicDefense: scale(enemy.magicDefense, .07),
    agi: enemy.agi + deeper,
    xp: scale(enemy.xp, .1),
    gold: scale(enemy.gold, .1),
    ...(enemy.magicAttack !== undefined && { magicAttack: scale(enemy.magicAttack, .08) }),
    ...(enemy.mp !== undefined && { mp: scale(enemy.mp, .06) }),
    ...(enemy.sp !== undefined && { sp: scale(enemy.sp, .06) }),
  }
}
