import { afterEach, describe, expect, it } from 'vitest'
import rules from '../src/content/road-incidents.json'
import { advanceTime, newGame } from '../src/core/game'
import type { GameState, NPC } from '../src/core/types'
import { registerCaptureOffer } from '../src/systems/bounties'
import { advanceNpcSchedules, nextNpcBoundary, startNpcRoute } from '../src/systems/life'
import { observeNpc } from '../src/systems/npc-intelligence'
import {
  advanceRoadIncident, clearIncident, INCIDENT_HOURS, resolveIncident, validIncidentEnemies,
} from '../src/systems/road-incidents'
import { declareWar } from '../src/systems/warfare'
import { worldEdge } from '../src/world/access'

const defaults = structuredClone(rules)
afterEach(() => { Object.assign(rules, structuredClone(defaults)) })

// Keep the same generated character, equipment and road in each scenario.
// Vary only the classic-world seed used by the independent risk streams.
function depart(seed: number, destination = 'oak', dynamicWorld = true) {
  const state = newGame({ name: '踏歌', origin: 'warrior', worldMode: 'classic', seed: 42, dynamicWorld })
  const npc = state.npcs.home_aran
  const letter = Object.values(state.quests)[0]
  state.quests = {}
  state.seed = seed
  observeNpc(state, npc.id)
  expect(startNpcRoute(state, npc, destination, 'travel', 'visit')).toBe(true)
  const half = npc.activity!.arrivalHour! / 2
  return { state, npc, half, letter }
}

function outcomes(npc: NPC) {
  return npc.travelHistory?.filter(entry => entry.kind === 'incident').map(entry => entry.outcome)
}

describe('路上险情的时钟与独立结算', () => {
  it('未遇险的路段仅在中点检查一次，旧存档已过中点则不补掷', () => {
    const { state, npc, half } = depart(1)
    const legacy = structuredClone(state)
    legacy.worldHour = half + 1
    expect(nextNpcBoundary(legacy)).toBe(half * 2)
    advanceTime(legacy, 1, true)
    expect(legacy.npcs[npc.id].activity?.road).toBeUndefined()
    advanceTime(state, half - 1, true)
    expect(npc.activity?.road).toBeUndefined()
    advanceTime(state, 1, true)
    expect(npc.activity?.road).toEqual({ checkedAt: half, delay: 0 })
    rules.riskCap = 1
    rules.exposure = 100
    advanceNpcSchedules(state)
    advanceTime(state, half, true)
    expect(npc).toMatchObject({ status: 'alive', nodeId: 'oak' })
    expect(outcomes(npc)).toEqual([])
  })

  it('关闭动态世界后仍按原路线抵达，不插入中点和额外危险', () => {
    const { state, npc, half } = depart(6, 'oak', false)
    expect(nextNpcBoundary(state)).toBe(2 * half)
    advanceTime(state, half, true)
    expect(npc.activity?.road).toBeUndefined()
    advanceTime(state, half, true)
    expect(npc).toMatchObject({ nodeId: 'oak', status: 'alive' })
    expect(npc.travelHistory).toBeUndefined()
  })

  it('停留结束与抵达分开推进，下一段重新检查风险并保留之前的耽搁', () => {
    const { state, npc, half } = depart(79, 'ford')
    const estimate = npc.activity!.estimatedArrivalHour!
    advanceTime(state, half, true)
    expect(npc.activity?.road).toEqual({ checkedAt: half, delay: 6 })
    expect(nextNpcBoundary(state)).toBe(half + 6)
    expect(npc.activity?.estimatedArrivalHour).toBe(estimate + 6)
    expect(outcomes(npc)).toEqual(['delayed'])
    advanceTime(state, half + 5, true)
    expect(npc.nodeId).toBe('home')
    advanceTime(state, 1, true)
    expect(npc.activity).toMatchObject({ edgeIndex: 1, arrivalHour: estimate + 6, delayHours: 6 })
    expect(npc.activity?.road).toBeUndefined()
    advanceTime(state, worldEdge(state, 'oak', 'ford')!.hours / 2, true)
    expect(npc.activity?.road?.checkedAt).toBe(state.worldHour)
  })

  it('连续推进与逐小时推进结果相同，战斗随机数和玩家所知的旧位置不变', () => {
    const { state, npc, half } = depart(36)
    const split = structuredClone(state)
    const before = state.rngState
    const intel = structuredClone(state.npcIntel)
    split.rngState = 865
    split.npcs = Object.fromEntries(Object.entries(split.npcs).reverse())
    const hours = half * 2 + INCIDENT_HOURS
    advanceTime(state, hours, true)
    for (let i = 0; i < hours; i++) advanceTime(split, 1, true)
    expect(split.npcs[npc.id]).toEqual(npc)
    expect(outcomes(npc)).toEqual(['injured'])
    expect(state.rngState).toBe(before)
    expect(split.rngState).toBe(865)
    expect(state.npcIntel).toEqual(intel)
    expect(state.combat).toBeUndefined()
  })

  it.each([[6, 'victory'], [123, 'escaped'], [349, 'avoided']] as const)(
    '种子 %i 只记录一次 %s，不会重复获得奖励', (seed, outcome) => {
      const { state, npc, half } = depart(seed)
      const { hp, gold } = npc
      advanceTime(state, 2 * half + INCIDENT_HOURS, true)
      expect(outcomes(npc)).toEqual([outcome])
      expect(npc).toMatchObject({ status: 'alive', nodeId: 'oak', hp, gold })
      expect(resolveIncident(state, npc)).toBe('')
    })

  it('提前结算只扣除尚未花费的等待时间，不会重掷或再次延后抵达', () => {
    const { state, npc, half } = depart(6)
    advanceTime(state, half + 2, true)
    expect(npc.activity!.road?.incident).toMatchObject({ kind: 'monster', until: half + INCIDENT_HOURS })
    expect(npc.activity!.arrivalHour).toBe(2 * half + INCIDENT_HOURS)
    expect(resolveIncident(state, npc)).toContain(npc.name)
    expect(resolveIncident(state, npc)).toBe('')
    clearIncident(state, npc)
    expect(npc.activity).toMatchObject({ arrivalHour: 2 * half + 2, estimatedArrivalHour: 2 * half + 2 })
    expect(npc.activity!.road).toEqual({ checkedAt: half, delay: 2 })
    advanceTime(state, half, true)
    expect(npc.nodeId).toBe('oak')
    expect(outcomes(npc)).toEqual(['victory'])
  })

  it('路上遭劫仅损失有限的个人现金和背包物品，保留委托物品与身上装备', () => {
    const { state, npc, half } = depart(24)
    const equipped = structuredClone(npc.equipment)
    const playerGold = state.gold
    npc.gold = 500
    npc.inventory = { parcel: 1, relic: 1, herb: 2 }
    rules.robbery.itemChance = 1
    advanceTime(state, half + INCIDENT_HOURS, true)
    expect(outcomes(npc)).toEqual(['robbed'])
    expect(npc.gold).toBe(500 - rules.robbery.maxGold)
    expect(npc.inventory).toEqual({ parcel: 1, relic: 1, herb: 1 })
    expect(npc.equipment).toEqual(equipped)
    expect(state.gold).toBe(playerGold)
  })

  it('无人干涉时的死亡终止行程并注销悬赏，不向玩家发放赏金', () => {
    const { state, npc, half, letter } = depart(77420)
    registerCaptureOffer(state, { ...letter, templateId: 'capture', originNodeId: 'home', targetNpcId: npc.id })
    expect(state.bounties![npc.id].status).toBe('active')
    const gold = state.gold
    advanceTime(state, 2 * half + INCIDENT_HOURS, true)
    expect(outcomes(npc)).toEqual(['killed'])
    expect(npc).toMatchObject({ status: 'dead', alive: false, hp: 0 })
    expect(npc.activity).toBeUndefined()
    expect(state.bounties![npc.id].status).toBe('cancelled')
    expect(state.gold).toBe(gold)
    expect(state.history.filter(e => e.type === 'NpcDied' && e.subjectIds.includes(npc.id))).toMatchObject([{ onRoad: true }])
  })

  it('重伤者实际走完当前路段后才在沿途城镇停下', () => {
    const { state, npc, half } = depart(1, 'ford')
    npc.hp = 1
    advanceTime(state, half * 2 - 1, true)
    expect(npc).toMatchObject({ status: 'travel', nodeId: 'home' })
    advanceTime(state, 1, true)
    expect(npc).toMatchObject({ nodeId: 'oak', status: 'alive', activity: { kind: 'rest' } })
    expect(npc.travelHistory!.slice(-2).map(e => e.kind)).toEqual(['interrupted', 'cancelled'])
  })

  it('任务保留、扣押或在队的人物不受路上风险影响', () => {
    const { state, npc, half, letter } = depart(6)
    const cases: ((s: GameState) => void)[] = [
      s => { s.eventFlags['custody:' + npc.id] = true },
      s => { s.partyIds.push(npc.id) },
      s => { s.quests[letter.id] = { ...letter, targetNpcId: npc.id, status: 'accepted' } },
    ]
    for (const reserve of cases) {
      const copy = structuredClone(state)
      reserve(copy)
      copy.worldHour = half
      advanceRoadIncident(copy, copy.npcs[npc.id])
      expect(copy.npcs[npc.id].activity?.road).toBeUndefined()
    }
  })

  it('实际装备、体力和训练会改变受袭后的胜率', () => {
    const { state, npc, half } = depart(6)
    advanceTime(state, half, true)
    const victories = (fit: boolean) => {
      let count = 0
      for (let seed = 1; seed <= 100; seed++) {
        const actor = structuredClone(npc)
        if (!fit) {
          actor.hp = 1
          actor.fatigue = 100
          actor.equipment = {}
          actor.spells = []
          actor.skills = []
        }
        const copy = { ...state, seed, npcs: { ...state.npcs, [actor.id]: actor } }
        resolveIncident(copy, actor)
        if (outcomes(actor)?.includes('victory')) count++
      }
      return count
    }
    rules.death.cap = 0
    expect(victories(true)).toBeGreaterThan(victories(false))
  })

  it('战争改变交战道路上的敌群，配置外的敌人组合无效', () => {
    const { state } = depart(1)
    const npc = state.npcs.oak_loran
    expect(startNpcRoute(state, npc, 'port', 'travel')).toBe(true)
    expect(declareWar(state, 'oak_charter', 'tidal_league')).toBe(true)
    rules.riskCap = 1
    rules.exposure = 100
    rules.weights.war = 1e6
    rules.avoid.cap = 0
    state.worldHour = npc.activity!.arrivalHour! / 2
    advanceRoadIncident(state, npc)
    const incident = npc.activity!.road!.incident!
    expect(incident).toMatchObject({ kind: 'war', enemies: rules.enemies.war })
    expect(validIncidentEnemies(incident.kind, incident.enemies, true)).toBe(true)
    expect(validIncidentEnemies('war', ['guard'], true)).toBe(false)
    expect(validIncidentEnemies('monster', ['wolf'], false)).toBe(true)
    for (const group of Object.values(rules.enemies.regional)) {
      expect(validIncidentEnemies('monster', group, true)).toBe(true)
      expect(validIncidentEnemies('monster', group, false)).toBe(false)
    }
    expect(validIncidentEnemies('monster', rules.enemies.regional.north, true, 'river')).toBe(false)
  })
})
