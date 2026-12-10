import { describe, expect, it } from 'vitest'
import { ITEMS, NODES, shortestPath } from '../src/content/catalog'
import { localQuote } from '../src/core/economy'
import { fieldItemGains, itemSlot } from '../src/core/equipment'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState, Item } from '../src/core/types'
import { combatItemEffects, combatItemTargetMode } from '../src/systems/combat'
import { dungeonFloor } from '../src/systems/dungeon'

const items = Object.values(ITEMS)
const stocked = items.filter(item => item.stock)
const supplies = items.filter(item => item.type === 'consumable')

function fresh(seed = 84) {
  const state = newGame({ name: '试装旅人', origin: 'warrior', seed })
  state.gold = 1000
  state.inventory = {}
  return state
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

function buy(state: GameState, item: Item) {
  const shop = Object.keys(state.marketState).find(id => NODES[id] && state.marketState[id][item.id] > 0)!
  expect(shortestPath('home', shop), item.name).toBeTruthy()
  state.location = { kind: 'town', nodeId: shop }
  const quote = localQuote(state, item.id)
  const acquired = play(state, { type: 'BUY_ITEM', itemId: item.id })
  expect(acquired.gold, item.name).toBe(state.gold - quote.buy)
  expect(acquired.marketState[shop][item.id], item.name).toBe(state.marketState[shop][item.id] - 1)
  expect(acquired.inventory[item.id], item.name).toBe(1)
  return acquired
}

function enterFight(state: GameState, nodeId: string, floor: number, marker: string) {
  state.location = { kind: 'dungeon', nodeId }
  const entered = play(state, { type: 'ENTER_DUNGEON' })
  const rows = dungeonFloor(nodeId, floor, entered.seed)!.rows
  const y = rows.findIndex(row => row.includes(marker))
  const x = rows[y].indexOf(marker)
  const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) =>
    '.<K^'.includes(rows[y - dy]?.[x - dx] ?? '#'))!
  entered.location = { kind: 'dungeon', nodeId, floor, x: x - dx, y: y - dy }
  return play(entered, { type: 'MOVE_DUNGEON', dx, dy })
}

function ready(state: GameState) {
  const hero = state.combat!.allies[0]
  hero.atb = 100
  state.combat!.readyQueue = [hero.id]
  return hero
}

describe('P2 物品实装', () => {
  it('每件商铺货品可在可达城镇购买，每件商铺装备可放入正确槽位', () => {
    const startingState = fresh()
    expect(stocked).toHaveLength(104)
    for (const item of stocked) {
      for (const townId of item.towns ?? []) {
        expect(startingState.marketState[townId]?.[item.id], `${item.name} · ${townId}`).toBe(item.stock)
      }
      const acquired = buy(structuredClone(startingState), item)
      const slot = itemSlot(item)
      if (!slot) continue
      Object.assign(acquired.player.stats, item.requirements)
      const returningSameItem = acquired.player.equipment[slot] === item.id
      const equipped = play(acquired, { type: 'EQUIP_ITEM', itemId: item.id })
      expect(equipped.player.equipment[slot], item.name).toBe(item.id)
      expect(equipped.inventory[item.id] ?? 0, item.name).toBe(returningSameItem ? 1 : 0)
    }
  })

  it('全部治疗、补给、解药和卷轴均能实际结算对应战斗效果', () => {
    const initial = fresh()
    expect(supplies).toHaveLength(17)
    for (const item of supplies) {
      const acquire = buy(structuredClone(initial), item)
      const battle = enterFight(acquire, 'ruin', 1, 's')
      const hero = ready(battle)
      hero.hp = hero.mp = hero.sp = 1
      const enemy = battle.combat!.enemies[0]
      const effects = combatItemEffects(item)
      hero.statuses = effects.flatMap(effect => effect.kind === 'cleanse' && effect.status
        ? [{ id: effect.status, power: 1, stacks: 1, remaining: 2 }] : [])
      // Use a stable successful effect roll, including the frost scroll's chance to freeze.
      battle.rngState = 2
      const targetId = combatItemTargetMode(item) === 'enemy' ? enemy.id : hero.id
      const used = play(battle, { type: 'COMBAT_ACTION', action: 'item', itemId: item.id, targetId, actorId: hero.id })
      const user = used.combat!.allies[0]
      const target = used.combat!.enemies[0]
      expect(used.inventory[item.id], item.name).toBeUndefined()
      for (const effect of effects) {
        if (effect.kind === 'heal') expect(user.hp, item.name).toBeGreaterThan(1)
        if (effect.kind === 'restoreMP') expect(user.mp, item.name).toBeGreaterThan(1)
        if (effect.kind === 'restoreSP') expect(user.sp, item.name).toBeGreaterThan(1)
        if (effect.kind === 'damage') expect(target.hp, item.name).toBeLessThan(enemy.hp)
        if (effect.kind === 'cleanse') expect(user.statuses?.some(status => status.id === effect.status), item.name).toBe(false)
        if (effect.kind === 'status') expect(target.statuses?.some(status => status.id === effect.status), item.name).toBe(true)
      }
    }
  })

  it('离开战斗时恢复类消耗品准确补充资源，战斗专用道具保留在背包', () => {
    const initial = fresh()
    for (const item of supplies) {
      const state = buy(structuredClone(initial), item)
      state.player.hp = state.player.mp = state.player.sp = 1
      const { hp, mp, sp } = fieldItemGains(item)
      const command = { type: 'USE_ITEM', itemId: item.id } as const
      if (!hp && !mp && !sp) {
        expect(dispatch(state, command), item.name).toMatchObject({ ok: false, error: expect.stringContaining('战斗中') })
        expect(state.inventory[item.id], item.name).toBe(1)
        continue
      }
      const output = play(state, command)
      const { maxHP, maxMP, maxSP } = derived(state.player)
      expect(output.player, item.name).toMatchObject({
        hp: Math.min(1 + hp, maxHP), mp: Math.min(1 + mp, maxMP), sp: Math.min(1 + sp, maxSP),
      })
      expect(output.inventory[item.id], item.name).toBeUndefined()
    }
  })

  it.each([
    ['cave', 1, 'w', 2, 'wolf', ['wolf_hide']],
    ['ruin', 1, 's', 2, 'skeleton', ['bone']],
    ['ruin', 3, 'S', 2, 'sentinel', ['charm']],
    ['crater', 3, 'B', 2, 'astral_keeper', ['starward']],
    ['crater', 1, 'E', 23, 'star_echo', ['gate_prism', 'prism_signet']],
  ] as const)('%s 第 %s 层触发实际战斗并结算战利品', (node, floor, marker, lootSeed, enemyId, loot) => {
    const battle = enterFight(fresh(4), node, floor, marker)
    const target = battle.combat!.enemies[0]
    expect(target.enemyId).toBe(enemyId)
    const hero = ready(battle)
    // Fixture starts at the finishing blow to isolate drop settlement from ATB balance.
    hero.attack = 1000
    battle.rngState = lootSeed
    const won = play(battle, { type: 'COMBAT_ACTION', action: 'attack', actorId: hero.id, targetId: target.id })
    expect(won.combat).toBeUndefined()
    for (const id of loot) expect(won.inventory[id]).toBe(1)
    if (loot.some(id => id === 'prism_signet')) {
      expect(won.relics?.prism_signet).toMatchObject({ sourceNodeId: node })
    }
  })

  it('六种材料可以从产区进货并在异地按行情出售', () => {
    const initial = fresh()
    const materials = items.filter(item => item.type === 'material')
    expect(materials).toHaveLength(6)
    for (const item of materials) {
      const acquired = buy(structuredClone(initial), item)
      const homePrice = localQuote(acquired, item.id).sell
      const productionRegions = new Set(item.towns?.map(townId => NODES[townId].region))
      const destination = Object.values(NODES).find(node => node.facilities.includes('shop') && !productionRegions.has(node.region))!
      expect(shortestPath(acquired.location.nodeId, destination.id), item.name).toBeTruthy()
      acquired.location = { kind: 'town', nodeId: destination.id }
      const awayPrice = localQuote(acquired, item.id).sell
      expect(awayPrice, item.name).toBeGreaterThan(homePrice)
      const sold = play(acquired, { type: 'SELL_ITEM', itemId: item.id })
      expect(sold.gold, item.name).toBe(acquired.gold + awayPrice)
      expect(sold.inventory[item.id], item.name).toBeUndefined()
    }
  })
})
