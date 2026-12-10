import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { log } from '../src/core/shared'
import type { Command, GameState, ID } from '../src/core/types'
import { getLifeRumor, SPIRIT_SHRINES, storyEvents, storyTrails } from '../src/systems/stories'

function game() {
  return newGame({ name: '行旅', origin: 'warrior', seed: 421 })
}

function run(state: GameState, command: Command): GameState {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function town(state: GameState, nodeId: ID) {
  state.location = { kind: 'town', nodeId }
  state.recentTown = nodeId
}

function choose(state: GameState, id: ID, choice: ID) {
  return run(state, { type: 'STORY_CHOICE', id, choice })
}

function winStoryBattle(state: GameState) {
  const battle = state.combat!
  const unit = battle.allies.find(ally => ally.id === state.player.id)!
  const enemy = battle.enemies[0]
  enemy.hp = 1
  unit.atb = 100
  battle.readyQueue = [unit.id]
  return run(state, { type: 'COMBAT_ACTION', action: 'attack', actorId: unit.id, targetId: enemy.id })
}

describe('P1 optional life stories', () => {
  it('charges the information desk for a new lead only once', () => {
    const state = game()
    town(state, 'oak')
    const first = getLifeRumor(state)
    const updated = run(state, { type: 'LIFE_RUMOR' })
    expect(updated.gold).toBe(state.gold - 8)
    expect(updated.history.at(-1)).toMatchObject({ type: 'LifeRumor', text: first })
    expect(getLifeRumor(updated)).not.toBe(first)
  })

  it('unlocks mentor records in order and uses an archival fallback when the friend has died', () => {
    let state = game()
    const cannotSkip = dispatch(state, { type: 'STORY_CHOICE', id: 'mentor:truth', choice: 'record' })
    expect(cannotSkip.ok).toBe(false)
    const before = structuredClone(state)
    expect(getLifeRumor(state)).toContain('导师')
    expect(state).toEqual(before)

    state = choose(state, 'mentor:button', 'read')
    expect(state.worldHour).toBe(1)
    expect(storyTrails(state).find(trail => trail.id === 'mentor')?.nodeId).toBe('oak')
    town(state, 'oak')
    state = choose(state, 'mentor:record', 'copy')
    town(state, 'iron')
    state.npcs.iron_esben.alive = false
    state.npcs.iron_esben.status = 'dead'
    state.npcs.iron_esben.hp = 0
    expect(storyEvents(state).find(event => event.id === 'mentor:friend')?.title).toBe('档案室的旧封套')
    state = choose(state, 'mentor:friend', 'investigate')
    expect(storyTrails(state).find(trail => trail.id === 'mentor')?.nodeId).toBe('ruin')
    expect(storyEvents(state).some(event => event.id === 'mentor:truth')).toBe(false)
    state.eventFlags.bellEcho = true
    state = choose(state, 'mentor:truth', 'record')
    expect(storyTrails(state).some(trail => trail.id === 'mentor')).toBe(false)
    expect(state.ending).toBeUndefined()
    expect(state.history.at(-1)?.text).toContain('查明导师')
  })

  it('requires all four services and makes the two spirit endings exclusive', () => {
    let state = game()
    town(state, 'cedar')
    expect(dispatch(state, { type: 'STORY_CHOICE', id: 'spirit:threshold', choice: 'enter' }).ok).toBe(false)
    for (const shrine of SPIRIT_SHRINES) {
      town(state, shrine.nodeId)
      const hour = state.worldHour
      state = choose(state, `spirit:shrine:${shrine.nodeId}`, 'serve')
      expect(state.worldHour - hour).toBe(BALANCE.stories.shrineHours)
      expect(dispatch(state, { type: 'STORY_CHOICE', id: `spirit:shrine:${shrine.nodeId}`, choice: 'serve' }).ok).toBe(false)
    }
    town(state, 'cedar')
    state = choose(state, 'spirit:threshold', 'enter')
    expect(state.ending).toBeUndefined()
    const guarding = choose(state, 'spirit:fate', 'protect')
    const breaking = choose(state, 'spirit:fate', 'destroy')
    expect(guarding.ending?.type).toBe('guardian')
    expect(breaking.ending?.type).toBe('spirit_destroyed')
    expect(dispatch(guarding, { type: 'STORY_CHOICE', id: 'spirit:fate', choice: 'destroy' }).ok).toBe(false)
  })

  it('requires a real calamity battle and lets the player accept or refuse the title', () => {
    let state = game()
    town(state, 'iron')
    expect(storyEvents(state).some(event => event.id === 'royal:invitation')).toBe(false)
    state.regionalReputation.west = BALANCE.stories.royalReputation
    state = choose(state, 'royal:invitation', 'accept')
    state = choose(state, 'royal:calamity', 'fight')
    expect(state.combat?.source).toEqual({ type: 'story', storyId: 'royal:calamity' })
    expect(state.combat?.enemies[0].enemyId).toBe('calamity')
    state = winStoryBattle(state)
    expect(state.ending).toBeUndefined()
    expect(state.history.some(event => event.type === 'BattleWon' && event.subjectIds.includes('calamity'))).toBe(true)
    expect(choose(state, 'royal:honor', 'accept').ending?.type).toBe('ennobled')
    const refused = choose(state, 'royal:honor', 'refuse')
    expect(refused.ending).toBeUndefined()
    expect(storyEvents(refused).some(event => event.id === 'royal:honor')).toBe(false)
  })

  it('settles the organization duel or betrayal via distinct choices and no automatic ending', () => {
    const state = game()
    town(state, 'frost')
    state.underworldReputation = BALANCE.stories.underworldReputation
    const battle = choose(state, 'underground:duel', 'challenge')
    expect(battle.combat?.source).toEqual({ type: 'story', storyId: 'underground:duel' })
    const captain = winStoryBattle(battle)
    expect(captain.ending).toBeUndefined()
    expect(choose(captain, 'underground:leader', 'lead').ending?.type).toBe('underworld')

    const betrayed = choose(state, 'underground:duel', 'betray')
    expect(storyEvents(betrayed).some(event => event.id === 'underground:duel')).toBe(false)
    town(betrayed, 'iron')
    const exposed = choose(betrayed, 'underground:expose', 'expose')
    expect(exposed.underworldReputation).toBe(0)
    expect(exposed.regionalReputation.north).toBe(12)
    expect(exposed.ending).toBeUndefined()
  })

  it('uses actual companion history and records only one reunion and memorial per friend', () => {
    const id = 'home_tovin'
    let state = game()
    state.npcs[id].affinity = BALANCE.stories.memorialAffinity
    state = run(state, { type: 'RECRUIT', npcId: id })
    state = run(state, { type: 'DISMISS', npcId: id })
    expect(storyEvents(state).some(event => event.id === `friendship:reunion:${id}`)).toBe(false)
    state.worldHour += BALANCE.stories.reunionHours
    state = choose(state, `friendship:reunion:${id}`, 'talk')
    expect(state.npcs[id].affinity).toBe(BALANCE.stories.memorialAffinity + 5)
    expect(storyEvents(state).some(event => event.id === `friendship:reunion:${id}`)).toBe(false)

    state.npcs[id].alive = false
    state.npcs[id].status = 'dead'
    state.npcs[id].hp = 0
    log(state, 'NpcDied', '托温离世。', [id])
    state = choose(state, `friendship:memorial:${id}`, 'remember')
    expect(state.history.at(-1)?.text).toContain('悼念已故的托温')
    expect(storyEvents(state).some(event => event.id === `friendship:memorial:${id}`)).toBe(false)
  })
})
