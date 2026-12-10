import { describe, expect, it } from 'vitest'
import { BALANCE, DUNGEON_LAYOUTS, EDGES, ENEMIES, ITEMS, NODES, REGIONS, shortestPath, SKILLS } from '../src/content/catalog'
import { creatureProfile, rollDungeonEncounter, rollEncounter } from '../src/content/ecology'
import encounterData from '../src/content/encounters.json'
import { dispatch, newGame } from '../src/core/game'
import { random } from '../src/core/shared'
import type { Command, GameState, Region } from '../src/core/types'
import { dungeonFloor, moveDungeon } from '../src/systems/dungeon'
import { roadEncounterDanger } from '../src/systems/travel'

const create = () => newGame({ name: '野外斥候', origin: 'warrior', seed: 1917 })

function action(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function groupThreat(enemies: string[]) {
  expect(enemies).not.toHaveLength(0)
  expect(enemies.length).toBeLessThanOrEqual(4)
  return enemies.reduce((total, id) => {
    const profile = creatureProfile(id)
    expect(profile?.summon).toBeFalsy()
    expect(profile?.threatCost).toBeGreaterThan(0)
    return total + (profile?.threatCost ?? 0)
  }, 0)
}

describe('seeded ecology', () => {
  it('uses the same weighted groups and RNG regardless of character strength', () => {
    const starting = create()
    const experienced = structuredClone(starting)
    experienced.player.stats.STR = 75
    experienced.player.lifetimeXP = 1_000
    experienced.player.hp = 250

    for (const region of Object.keys(REGIONS) as Region[]) {
      for (let danger = 1; danger <= 5; danger++) {
        const distinct = new Set<string>()
        const budget = encounterData.roads[region].budgets[danger - 1]
        for (let draw = 0; draw < 32; draw++) {
          const group = rollEncounter(starting, region, danger)
          distinct.add(group.join(','))
          expect(groupThreat(group)).toBeLessThanOrEqual(budget)
          expect(rollEncounter(experienced, region, danger)).toEqual(group)
        }
        expect(distinct.size).toBeGreaterThan(1)
      }
    }
    expect(starting.rngState).toBe(experienced.rngState)
  })

  it('uses the authored table on each floor and skips invalid floor requests', () => {
    const state = create()
    const floorTables = encounterData.dungeons as Record<string, Array<{ budget: number }>>
    for (const [id, floors] of Object.entries(DUNGEON_LAYOUTS)) {
      for (const [index] of floors.entries()) {
        const snapshot = structuredClone(state)
        const group = rollDungeonEncounter(state, id, index + 1)
        expect(groupThreat(group)).toBeLessThanOrEqual(floorTables[id][index].budget)
        expect(rollDungeonEncounter(snapshot, id, index + 1)).toEqual(group)
        expect(snapshot.rngState).toBe(state.rngState)
      }
    }
    const rng = state.rngState
    expect(rollDungeonEncounter(state, 'home', 1)).toEqual([])
    expect(rollDungeonEncounter(state, 'crater', 0)).toEqual([])
    expect(state.rngState).toBe(rng)
  })

  it('locks a weighted road formation at departure and uses it at the encounter midpoint', () => {
    const state = create()
    state.rngState = 1
    const opening = structuredClone(state)
    expect(random(opening)).toBeLessThan(0.10)
    const formation = rollEncounter(opening, 'river', 1)
    const road = action(state, { type: 'TRAVEL_TO', nodeId: 'oak' })
    expect(road.travel?.paused).toBe('encounter')
    expect(road.travel?.segments[0].encounter).toEqual(formation)
    const battle = action(road, { type: 'CONTINUE_TRAVEL' })
    expect(battle.combat?.source.type).toBe('travel')
    expect(battle.combat?.enemies.map(enemy => enemy.enemyId)).toEqual(formation)
  })

  it('locks a floor room formation independently of previous world RNG draws', () => {
    const state = create()
    state.location = { kind: 'dungeon', nodeId: 'cave' }
    const interior = action(state, { type: 'ENTER_DUNGEON' })
    const rows = dungeonFloor('cave', 1, state.seed)!.rows
    const y = rows.findIndex(row => row.includes('E'))
    const x = rows[y].indexOf('E')
    const directions = [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }]
    const { dx, dy } = directions.find(direction => rows[y - direction.dy]?.[x - direction.dx] === '.')!
    interior.location = { kind: 'dungeon', nodeId: 'cave', floor: 1, x: x - dx, y: y - dy }
    const other = structuredClone(interior)
    other.rngState = 777
    const battle = action(interior, { type: 'MOVE_DUNGEON', dx, dy })
    const alternate = action(other, { type: 'MOVE_DUNGEON', dx, dy })
    expect(battle.combat?.source.type).toBe('dungeon')
    expect(battle.combat?.enemies.map(enemy => enemy.enemyId)).toEqual(alternate.combat?.enemies.map(enemy => enemy.enemyId))
    expect(battle.rngState).toBe(interior.rngState)
    expect(alternate.rngState).toBe(other.rngState)
  })

  it('preserves creature families, status defenses, executable skill refs and legal loot', () => {
    expect(creatureProfile('wolf')).toMatchObject({ family: 'beast', movementProfile: 'pack' })
    expect(creatureProfile('skeleton')?.immunities).toContain('poison')
    expect(creatureProfile('ember_sprite')).toMatchObject({ resistances: { fire: 0.72, ice: -0.44 } })
    expect(creatureProfile('astral_keeper')?.phase?.skillIds).toContain('bone_rattle')
    expect(creatureProfile('definitely_unknown')).toBeUndefined()

    for (const id of ['lantern_wisp', 'stone_thrall', 'bramble_wolf']) {
      expect(ENEMIES[id]).toMatchObject({ summon: true, xp: 0, gold: 0 })
    }
    for (const id of Object.keys(ENEMIES)) {
      const profile = creatureProfile(id)!
      for (const skill of [...(profile.skills ?? []), ...(profile.phase?.skillIds ?? [])]) expect(SKILLS[skill]).toBeTruthy()
      for (const drop of profile.loot ?? []) {
        expect(ITEMS[drop.itemId]).toBeTruthy()
        expect(ITEMS[drop.itemId].type).not.toBe('quest')
        expect(drop.chance).toBeGreaterThan(0)
        expect(drop.chance).toBeLessThanOrEqual(1)
      }
    }
  })

  it('can encounter all 50 non-summoned creatures via reachable roads, dungeon cells, guards or stories', () => {
    const encountered = new Set<string>()
    function record(ids: Array<string | undefined>) {
      for (const id of ids) {
        if (!id) throw new Error('Enemy unit has no template ID')
        encountered.add(id)
      }
    }
    function recordBattle(state: GameState, location: string) {
      if (!state.combat) throw new Error(`No encounter at ${location}`)
      record(state.combat.enemies.map(enemy => enemy.enemyId))
    }

    const roadBands = new Map<Region, Set<number>>()
    for (const { a, b, risk } of EDGES) {
      if (!risk) continue
      for (const [from, to] of [[a, b], [b, a]]) {
        if (shortestPath(from, to)?.path.length !== 2) continue
        const region = NODES[to].region
        const bands = roadBands.get(region) ?? new Set()
        bands.add(roadEncounterDanger(from, to, risk))
        roadBands.set(region, bands)
      }
    }
    const road = create()
    for (const [region, bands] of roadBands) {
      for (const danger of bands) {
        for (let draw = 0; draw < 256; draw++) record(rollEncounter(road, region, danger))
      }
    }

    const explorer = create()
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
    for (const [nodeId, floors] of Object.entries(DUNGEON_LAYOUTS)) {
      expect(shortestPath('home', nodeId)).toBeTruthy()
      for (let floor = 1; floor <= floors.length; floor++) {
        for (let seed = 1; seed <= 64; seed++) {
          explorer.seed = seed
          const { rows } = dungeonFloor(nodeId, floor, seed)!
          for (let y = 0; y < rows.length; y++) {
            for (let x = 0; x < rows[y].length; x++) {
              const tile = rows[y][x]
              if (tile !== 'E' && (seed !== 1 || !'rwbsSgtB'.includes(tile))) continue
              const step = directions.find(([dx, dy]) => (rows[y - dy]?.[x - dx] ?? '#') !== '#')
              if (!step) throw new Error(`${nodeId} floor ${floor} has an isolated ${tile} tile`)
              const [dx, dy] = step
              explorer.combat = undefined
              explorer.dungeonState[nodeId] = { explored: {}, opened: {}, defeated: {}, immuneSteps: 0 }
              explorer.location = { kind: 'dungeon', nodeId, floor, x: x - dx, y: y - dy }
              const error = moveDungeon(explorer, dx, dy, () => {})
              if (error) throw new Error(error)
              recordBattle(explorer, `${nodeId} floor ${floor} ${x},${y}`)
            }
          }
        }
      }
    }

    const unlawful = create()
    unlawful.wanted.river = 50
    const arriving = action(unlawful, { type: 'TRAVEL_TO', nodeId: 'oak' })
    const intercepted = arriving.travel?.paused === 'encounter' ? action(arriving, { type: 'PEACE_TRAVEL' }) : arriving
    recordBattle(action(intercepted, { type: 'GUARD_BATTLE' }), 'white oak checkpoint')
    const royal = create()
    royal.location = { kind: 'town', nodeId: 'iron' }
    royal.regionalReputation.west = BALANCE.stories.royalReputation
    const invited = action(royal, { type: 'STORY_CHOICE', id: 'royal:invitation', choice: 'accept' })
    recordBattle(action(invited, { type: 'STORY_CHOICE', id: 'royal:calamity', choice: 'fight' }), 'royal calamity')
    const challenger = create()
    challenger.location = { kind: 'town', nodeId: 'frost' }
    challenger.underworldReputation = BALANCE.stories.underworldReputation
    recordBattle(action(challenger, { type: 'STORY_CHOICE', id: 'underground:duel', choice: 'challenge' }), 'underground duel')

    const regular = Object.values(ENEMIES).filter(enemy => !enemy.summon).map(enemy => enemy.id)
    expect(regular).toHaveLength(50)
    expect([...encountered].sort()).toEqual(regular.sort())
  })
})
