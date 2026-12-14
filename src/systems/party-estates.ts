import { ITEMS } from '../content/catalog'
import { worldNode } from '../world/access'
import { addItem, changeAffinity, countItem, hasBagSpace, log } from '../core/shared'
import type { FallenCompanion, GameState, ID, Location, NPC, Slot } from '../core/types'
import { adjustAlignment } from './law'

const recoveryCost = { moral: 5, affinity: 4 }
const fieldBurialCost = { moral: 3, affinity: 2 }

function settledLocation(state: GameState, location: Location): Location {
  return location.kind === 'travel'
    ? { kind: worldNode(state, location.nodeId).kind, nodeId: location.nodeId }
    : { ...location }
}

export function recordFallenCompanion(state: GameState, npc: NPC) {
  if (npc.status !== 'party' || !state.partyIds.includes(npc.id)) return
  const records = state.fallenCompanions ??= {}
  records[npc.id] ??= { place: settledLocation(state, state.location) }
}

export function settleCarriedRemains(state: GameState) {
  for (const [npcId, record] of Object.entries(state.fallenCompanions ?? {})) {
    if (!record.carried) continue
    const nodeId = state.recentTown
    record.place = { kind: 'town', nodeId }
    delete record.carried
    state.npcs[npcId].nodeId = nodeId
  }
}

function describeSite(state: GameState, record: FallenCompanion) {
  if (record.carried) return '随队安置中'
  const { nodeId, floor, x, y } = record.place
  const name = worldNode(state, nodeId).name
  return floor === undefined ? name : `${name} · 地下 ${floor} 层 · (${x! + 1}, ${y! + 1})`
}

function availableHere(state: GameState, record: FallenCompanion) {
  if (state.ending || state.combat || state.guard || state.travel || state.location.kind === 'travel') {
    return '请先完成当前战斗或旅程。'
  }
  const { place } = record
  if (record.carried || (state.location.kind === place.kind && state.location.nodeId === place.nodeId && state.location.floor === place.floor &&
      state.location.x === place.x && state.location.y === place.y)) return
  return `请前往${describeSite(state, record)}。`
}

function estateAssets(npc: NPC) {
  const quantities = new Map(Object.entries(npc.inventory ?? {}))
  for (const itemId of Object.values(npc.equipment)) quantities.set(itemId, (quantities.get(itemId) ?? 0) + 1)
  return [...quantities].map(([itemId, quantity]) => ({ itemId, quantity, name: ITEMS[itemId].name }))
}

function alreadyTaken(state: GameState, npcId: ID) {
  return Boolean(state.eventFlags[`estateTaken:${npcId}`])
}

function estateView(state: GameState, npcId: ID) {
  const record = state.fallenCompanions?.[npcId]
  const npc = state.npcs[npcId]
  if (!record || npc?.status !== 'dead') return
  const assets = estateAssets(npc)
  const unavailable = availableHere(state, record)
  const recoveryPaid = alreadyTaken(state, npcId)
  const fieldBurial = (record.carried ? state.location.kind : record.place.kind) !== 'town' && !record.buriedAt
  const roomForGold = npc.gold > 0 && state.gold < Number.MAX_SAFE_INTEGER
  const roomForItems = hasBagSpace(state) && assets.some(({ itemId }) => {
    const item = ITEMS[itemId]
    return countItem(state, itemId) < (item.unique ? 1 : item.stackLimit ?? Infinity)
  })
  const empty = !npc.gold && !assets.length
  return {
    npcId, name: npc.name, site: describeSite(state, record), gold: npc.gold, assets,
    buried: Boolean(record.buriedAt), carried: Boolean(record.carried),
    recoveryReason: unavailable ?? (empty ? '遗物已全部收取。' : roomForGold || roomForItems ? undefined : '没有空间再收取遗物。'),
    carryReason: unavailable ?? (record.buriedAt ? '旅伴已经安葬。' : record.carried ? '旅伴已随队安置。' : undefined),
    burialReason: unavailable ?? (record.buriedAt ? '旅伴已经安葬。' : undefined),
    recoveryMoralCost: recoveryPaid ? 0 : recoveryCost.moral,
    recoveryAffinityCost: recoveryPaid ? 0 : recoveryCost.affinity,
    burialMoralCost: fieldBurial ? fieldBurialCost.moral : 0,
    burialAffinityCost: fieldBurial ? fieldBurialCost.affinity : 0,
  }
}

export function fallenCompanionEstates(state: GameState) {
  return Object.keys(state.fallenCompanions ?? {}).flatMap(npcId => {
    const estate = estateView(state, npcId)
    return estate ? [estate] : []
  })
}

function applyEstateCost(state: GameState, cost: { moral: number; affinity: number }, reason: string) {
  adjustAlignment(state, -cost.moral)
  for (const id of [...state.partyIds]) {
    const npc = state.npcs[id]
    if (npc.alive && (npc.alignment > 0 || npc.personality.includes('正直') || npc.personality.includes('重情'))) {
      changeAffinity(state, id, -cost.affinity, reason)
    }
  }
}

export function recoverFallenEstate(state: GameState, npcId: ID) {
  const estate = estateView(state, npcId)
  if (!estate) return '没有这位旅伴的遗物记录。'
  if (estate.recoveryReason) return estate.recoveryReason
  const npc = state.npcs[npcId]
  const collected: string[] = []
  const gold = Math.min(npc.gold, Number.MAX_SAFE_INTEGER - state.gold)
  if (gold > 0) {
    npc.gold -= gold
    state.gold += gold
    collected.push(`${gold} G`)
  }
  for (const slot of Object.keys(npc.equipment) as Slot[]) {
    const itemId = npc.equipment[slot]
    if (itemId && addItem(state, itemId, 1, true)) {
      delete npc.equipment[slot]
      collected.push(ITEMS[itemId].name)
    }
  }
  const inventory = npc.inventory
  if (inventory) {
    for (const [itemId, total] of Object.entries(inventory)) {
      let remaining = total
      while (remaining > 0 && addItem(state, itemId, 1, true)) remaining--
      const taken = total - remaining
      if (!taken) continue
      if (remaining) inventory[itemId] = remaining
      else delete inventory[itemId]
      collected.push(`${ITEMS[itemId].name} ×${taken}`)
    }
  }
  if (!collected.length) return '没有空间再收取遗物。'
  if (!alreadyTaken(state, npcId)) {
    state.eventFlags[`estateTaken:${npcId}`] = true
    applyEstateCost(state, recoveryCost, '收取已故旅伴的遗物')
  }
  const remaining = npc.gold || estateAssets(npc).length
  log(state, 'CompanionEstateRecovered', `收取了${npc.name}留下的${collected.join('、')}。${remaining ? '未带走的遗物仍留在原处。' : ''}`, [npcId])
}

export function carryFallenCompanion(state: GameState, npcId: ID) {
  const estate = estateView(state, npcId)
  if (!estate) return '没有这位旅伴的遗体记录。'
  if (estate.carryReason) return estate.carryReason
  state.fallenCompanions![npcId].carried = true
  log(state, 'FallenCompanionCarried', `队伍将${estate.name}的遗体暂作安置，准备带往城镇。`, [npcId])
}

export function buryFallenCompanion(state: GameState, npcId: ID) {
  const estate = estateView(state, npcId)
  if (!estate) return '没有这位旅伴的遗体记录。'
  if (estate.burialReason) return estate.burialReason
  const record = state.fallenCompanions![npcId]
  const { nodeId } = state.location
  const npc = state.npcs[npcId]
  record.place = { ...state.location }
  record.buriedAt = nodeId
  delete record.carried
  npc.nodeId = nodeId
  const inTown = state.location.kind === 'town'
  if (!inTown) applyEstateCost(state, fieldBurialCost, '就地安葬旅伴')
  const scene = inTown ? '安置了墓地，与旅伴郑重道别' : '在近旁垒起一座石冢，草草安葬了旅伴'
  log(state, 'FallenCompanionBuried', `你在${worldNode(state, nodeId).name}${scene}${estate.name}。`, [npcId, nodeId])
}
