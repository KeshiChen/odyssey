import { BALANCE, ITEMS } from '../content/catalog'
import rates from '../content/recruitment.json'
import { derived, STATS } from '../core/shared'
import { traitEffect } from './traits'
import type { NPC } from '../core/types'

// Quote from current abilities and catalogue prices, without rolling or moving any assets.
export function recruitmentCost(npc: NPC): number {
  if (npc.affinity >= BALANCE.party.recruitAffinity) return 0

  const primary = STATS.reduce((sum, stat) => sum + npc.stats[stat], 0)
  const { attack, defense, magicAttack, magicDefense, block } = derived(npc)
  const combat = attack + defense + magicAttack + magicDefense
  const learned = (npc.skills?.length ?? 0) + npc.spells.length
  const gear = Object.values(npc.equipment).reduce((sum, id) => sum + ITEMS[id].price, 0)
  const bag = Object.entries(npc.inventory ?? {}).reduce((sum, [id, count]) => {
    const item = ITEMS[id]
    return item.type === 'quest' || item.sellable === false ? sum : sum + item.price * count
  }, 0)

  // Attack and defense already enter through derived(). Price only uncounted combat effects here.
  const traitValue = (Object.keys(rates.traits) as (keyof typeof rates.traits)[])
    .reduce((sum, key) => sum + traitEffect(npc, key) * rates.traits[key], 0)
  const fee = BALANCE.party.recruitGold + traitValue +
    (primary - rates.baselinePrimary) * rates.primary +
    (combat - rates.baselineCombat) * rates.combat + block * rates.block +
    learned * rates.learnedSkill + (npc.stealthLevel ?? 0) * rates.stealthLevel +
    (npc.trapTraining ? rates.trapTraining : 0) +
    gear * rates.equipmentValue + bag * rates.backpackValue + npc.gold * rates.personalGold
  return Math.max(rates.minimumFee, Math.round(fee))
}
