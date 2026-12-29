/** Run with node_modules/.bin/vite-node scripts/npc-simulation.ts, see docs/npc-simulation.md. */
import assert from 'node:assert/strict'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame, type CreateOptions } from '../src/core/game'
import type { GameState, ID } from '../src/core/types'
import { decodeSave, saveGame } from '../src/persistence/save'
import { adulthoodHour } from '../src/systems/dynasty'
import { nextNpcBoundary } from '../src/systems/life'
import { facilityUnavailable } from '../src/systems/world-events'
import { worldEdge, worldNodes } from '../src/world/access'

const { hoursPerDay: day, daysPerYear } = BALANCE.time
const cases = [
  ['classic', 42, undefined],
  ['small', 9, 0],
  ['standard', 37, 25],
  ['large', 42, 50],
  ['small', 72, 75],
  ['standard', 42, 100],
] as const

function start(i: number) {
  const [size, seed, initialChaos] = cases[i]
  const options: CreateOptions = { name: '行迹', origin: 'warrior', seed, worldSeed: seed, dynamicWorld: true,
    ...(size === 'classic' ? { worldMode: 'classic' } : { worldMode: 'random', worldSize: size, initialChaos }) }
  const state = newGame(options)
  assert.equal(Boolean(state.world), size !== 'classic')
  return state
}

function snapshot(state: GameState) {
  let raw = ''
  const result = saveGame('1', state, false, { getItem: () => null, setItem: (_, text) => { raw = text } })
  if (!result.ok) throw new Error(result.error + ' ' + state.worldHour)
  const save = decodeSave(raw)
  if (!save.ok) throw new Error(save.error)
  assert.deepEqual(save.value.state, JSON.parse(raw).state)
  return { bytes: Buffer.byteLength(raw), copy: save.value.state }
}

// No instrumentation in the timed section. Include board refresh, markets, aging and warfare.
function bench(i: number) {
  const state = start(i)
  const initialBytes = snapshot(state).bytes
  const startHour = state.worldHour
  const cpu = process.cpuUsage()
  const before = performance.now()
  advanceTime(state, day * daysPerYear)
  const wallMs = Math.round(performance.now() - before)
  const { user, system } = process.cpuUsage(cpu)
  assert.equal(state.worldHour, startHour + day * daysPerYear)
  console.log(JSON.stringify({ bench: cases[i], towns: Object.keys(state.politics!.towns).length, npcs: Object.keys(state.npcs).length,
    wallMs, cpuMs: Math.round((user + system) / 1000), initialBytes, finalBytes: snapshot(state).bytes }))
}

function checkContinuity(state: GameState, loaded: GameState) {
  const original = structuredClone(state)
  advanceTime(original, 7 * day)
  advanceTime(loaded, 7 * day)
  // JSON ignores transient optional fields set to undefined.
  assert.deepEqual(JSON.parse(JSON.stringify(original)), JSON.parse(JSON.stringify(loaded)))
}

function meetResident(initial: GameState) {
  const local = Object.values(initial.npcs).find(npc => npc.nodeId === initial.location.nodeId && npc.recruitable)!
  const talk = dispatch(initial, { type: 'TALK', npcId: local.id })
  if (!talk.ok) throw new Error(talk.error)
  assert.equal(talk.state.npcIntel?.[local.id]?.source, 'encounter')
  const query = dispatch(talk.state, { type: 'QUERY_NPC_INTEL', category: 'known', npcId: local.id })
  if (!query.ok) throw new Error(query.error)
  assert.equal(query.state.npcIntel?.[local.id]?.source, 'agency')
  return query.state
}

type Position = { nodeId: ID; next?: ID; arrival?: number }

function soak(i: number) {
  const state = meetResident(start(i))
  const originalIntel = structuredClone(Object.values(state.npcIntel!)[0])
  const initialBytes = snapshot(state).bytes
  const nodes = worldNodes(state)
  const towns = Object.values(nodes).filter(n => n.kind === 'town')
  const agencies = towns.filter(n => n.facilities.includes('info')).length
  assert.ok(agencies)
  const year = daysPerYear * day
  const travellers = new Set<ID>(), civilians = new Set<ID>(), wars = new Set<ID>()
  const interruptions = new Set<string>()
  const positions = new Map<ID, Position>()
  const journeys = { departure: 0, arrival: 0, return_home: 0, interrupted: 0, rerouted: 0, cancelled: 0 }
  let hours = 0, maxHistory = 0, maxIntel = 0, maxDuration = 0, segments = 0
  let minLocal = Infinity, noRecruits = 0, noIssuer = 0, emptyBoards = 0, longestEmpty = 0
  const emptyDayCounts = new Map<ID, number>()
  let active = 0, finalBytes = 0, residents: number[] = []
  let previousQuest = state.nextQuestId

  function observe(previousHour: number) {
    const now = state.worldHour
    assert.equal(state.partyIds.length, 0)
    active = 0
    for (const [id, npc] of Object.entries(state.npcs)) {
      assert.equal(id, npc.id)
      assert.ok(Object.hasOwn(nodes, npc.nodeId))
      assert.equal(npc.alive, npc.status !== 'dead')
      assert.notEqual(npc.status, 'party')
      const previous = positions.get(id)
      const moved = previous && previous.nodeId !== npc.nodeId
      if (moved) {
        assert.equal(previous.next, npc.nodeId)
        assert.equal(previous.arrival, now)
        segments++
      }
      const route = npc.activity
      assert.equal(npc.status === 'travel', !!route?.path)
      if (route?.path) {
        const index = route.edgeIndex!
        const next = route.path[index + 1]
        const edge = worldEdge(state, npc.nodeId, next)
        assert.ok(edge && index >= 0 && route.path[index] === npc.nodeId)
        assert.ok(route.arrivalHour! > now && now - route.departureHour! < year)
        assert.ok(route.replans! >= 0 && route.replans! <= 3)
        if (moved || !previous?.next || previous.arrival === now) assert.equal(route.arrivalHour, now + edge.hours)
        else assert.ok(previous.next === next && previous.arrival === route.arrivalHour)
        positions.set(id, { nodeId: npc.nodeId, next, arrival: route.arrivalHour })
        active++
      } else if (!previous || moved || previous.next) {
        positions.set(id, { nodeId: npc.nodeId })
      }
      const events = npc.travelHistory
      if (!events) continue
      assert.ok(events.length <= 10)
      maxHistory = Math.max(maxHistory, events.length)
      for (let j = events.length - 1; j >= 0 && events[j].hour > previousHour; j--) {
        const event = events[j]
        assert.equal(event.hour, now)
        journeys[event.kind]++
        if (event.kind === 'departure') {
          travellers.add(id)
          if (!npc.recruitable) civilians.add(id)
        } else if (event.kind === 'interrupted') {
          interruptions.add(`${id}@${event.departureHour}`)
        } else if (event.kind === 'arrival' || event.kind === 'return_home') {
          const duration = now - event.departureHour
          assert.ok(duration > 0 && duration < year)
          hours += duration
          maxDuration = Math.max(maxDuration, duration)
        }
      }
    }
    assert.equal(positions.size, Object.keys(state.npcs).length)
  }

  function census() {
    const population = new Map(towns.map(t => [t.id, { residents: 0, recruits: 0, offers: 0 }]))
    for (const n of Object.values(state.npcs)) if (n.status === 'alive') {
      const town = population.get(n.nodeId)
      if (!town) assert.fail(`${n.id} 于第 ${state.worldHour / day} 天驻留在 ${n.nodeId}，最近记录为 ${JSON.stringify(n.travelHistory?.at(-1))}`)
      town.residents++
      if (n.recruitable) town.recruits++
    }
    for (const q of Object.values(state.quests)) {
      if (!q.illegal && q.status === 'offered' && q.offerExpiryHour >= state.worldHour) population.get(q.originNodeId)!.offers++
    }
    residents = []
    for (const town of towns) {
      for (const f of town.facilities) if (['inn', 'tavern', 'shop', 'info', 'square'].includes(f)) {
        assert.equal(facilityUnavailable(state, town.id, f), undefined)
      }
      if (town.facilities.includes('shop')) assert.ok(state.marketState[town.id].potion > 0)
      const p = population.get(town.id)!
      assert.ok(p.residents > 0, `${town.id} 第 ${state.worldHour / day} 天无人留守`)
      minLocal = Math.min(minLocal, p.residents)
      residents.push(p.residents)
      if (!p.recruits) noRecruits++
      if (p.recruits === p.residents) noIssuer++
      if (town.facilities.includes('tavern') && !p.offers) {
        emptyBoards++
        const days = (emptyDayCounts.get(town.id) ?? 0) + 1
        emptyDayCounts.set(town.id, days)
        longestEmpty = Math.max(longestEmpty, days)
      } else emptyDayCounts.delete(town.id)
    }
    const intel = Object.entries(state.npcIntel ?? {})
    maxIntel = Math.max(maxIntel, intel.length)
    assert.ok(intel.length <= positions.size)
    for (const [id, report] of intel) {
      assert.ok(id === report.npcId && positions.has(id) && report.hour <= state.worldHour)
      if (id !== originalIntel.npcId) {
        assert.ok(report.source === 'encounter' && report.nodeId === state.location.nodeId)
        assert.ok(report.status === 'dead' && report.hour === report.deathHour)
      }
    }
    const known = state.knownNpcIds ?? []
    assert.ok(known.length === new Set(known).size && known.every(id => positions.has(id)))
    assert.ok(state.warfare && state.warfare.lastDay === state.worldHour / day)
    for (const war of state.warfare.wars) wars.add(war.id)
  }

  observe(0)
  const before = performance.now()
  while (state.worldHour < 10 * year) {
    const last = state.worldHour
    const next = Math.min(nextNpcBoundary(state) ?? Infinity, (Math.floor(last / day) + 1) * day)
    assert.ok(next > last)
    advanceTime(state, next - last)
    assert.equal(state.worldHour, next)
    observe(last)
    if (next % day === 0) census()
    if (next % year === 0) {
      assert.ok(state.nextQuestId > previousQuest)
      // An unrelated death in the player's town can create an encounter record.
      // Only the paid report must remain unchanged without another observation.
      assert.deepEqual(state.npcIntel?.[originalIntel.npcId], originalIntel)
      previousQuest = state.nextQuestId
      const save = snapshot(state)
      finalBytes = save.bytes
      if (next % (5 * year) === 0) checkContinuity(state, save.copy)
    }
  }
  const completed = journeys.arrival + journeys.return_home
  assert.ok(completed && wars.size && maxIntel)
  assert.equal(journeys.departure, completed + journeys.cancelled + active)
  assert.ok(longestEmpty < daysPerYear)
  residents.sort((a, b) => a - b)
  console.log(JSON.stringify({ soak: cases[i], towns: towns.length, agencies, ...journeys, interruptedJourneys: interruptions.size,
    completed, active, segments,
    meanDuration: +(hours / completed).toFixed(2), maxDuration, travellers: travellers.size, nonRecruitable: civilians.size,
    residents, minLocal, noRecruits, noIssuer, emptyBoards, longestEmpty, wars: wars.size, maxHistory, maxIntel, initialBytes, finalBytes,
    wallMs: Math.round(performance.now() - before) }))
}

function succession() {
  let state = start(3)
  // Arrange only the household prerequisites. Exercise the actual inheritance command.
  const home = state.location.nodeId
  const partner = Object.values(state.npcs).find(npc => npc.nodeId === home && npc.recruitable)!
  partner.affinity = 90
  state.alignment = partner.alignment
  state.houses[home] = { purchasedHour: 0, storage: {} }
  state.partner = { npcId: partner.id, nodeId: home, sinceHour: 0, lastContactDay: 0 }
  const invite = dispatch(state, { type: 'RECRUIT', npcId: partner.id })
  if (!invite.ok) throw new Error(invite.error)
  state = invite.state
  for (let i = 0; i < 10 && !state.dynasty.pregnancy; i++) {
    if (i) advanceTime(state, day)
    const talk = dispatch(state, { type: 'TALK', npcId: partner.id })
    if (!talk.ok) throw new Error(talk.error)
    state = talk.state
  }
  const pregnancy = state.dynasty.pregnancy
  assert.ok(pregnancy)
  advanceTime(state, pregnancy.dueHour - state.worldHour)
  const newborns = state.dynasty.children
  assert.ok(newborns.length === 1 || newborns.length === 2)
  for (const [i, newborn] of newborns.entries()) {
    const naming = dispatch(state, { type: 'NAME_CHILD', childId: newborn.id, name: ['初晴', '初雨'][i] })
    if (!naming.ok) throw new Error(naming.error)
    state = naming.state
  }
  const retire = dispatch(state, { type: 'RETIRE' })
  if (!retire.ok) throw new Error(retire.error)
  const child = retire.state.dynasty.children[0]
  const cpu = process.cpuUsage()
  const before = performance.now()
  const result = dispatch(retire.state, { type: 'SUCCEED', childId: child.id })
  const wallMs = Math.round(performance.now() - before)
  const { user, system } = process.cpuUsage(cpu)
  if (!result.ok) throw new Error(result.error)
  const next = result.state
  assert.equal(next.worldHour, adulthoodHour(child))
  assert.equal(next.dynasty.generation, 2)
  assert.equal(next.dynasty.lineageId, child.id)
  assert.equal(next.warfare!.lastDay, Math.floor(next.worldHour / day))
  assert.ok(Object.values(next.quests).some(q => q.status === 'offered'))
  const active = Object.values(next.npcs).filter(npc => npc.status === 'travel').length
  const save = snapshot(next)
  checkContinuity(next, save.copy)
  console.log(JSON.stringify({ succession: cases[3], waitingDays: (next.worldHour - retire.state.worldHour) / day,
    active, wallMs, cpuMs: Math.round((user + system) / 1000), bytes: save.bytes }))
}

if (process.env.NPC_SUCCESSION) {
  succession()
} else if (process.env.NPC_BENCH) {
  advanceTime(start(0), 30 * day)
  for (const i of cases.keys()) bench(i)
} else {
  for (const i of cases.keys()) if (!process.env.NPC_CASE || i === Number(process.env.NPC_CASE)) soak(i)
}
