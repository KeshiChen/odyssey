// Copy this file unchanged to the v0.10.0 checkout for the reference measurements.
import assert from 'node:assert/strict'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, newGame } from '../src/core/game'
import type { GameState } from '../src/core/types'
import { decodeSave, saveGame } from '../src/persistence/save'
import { streamSeed } from '../src/world/generation-rng'

const { hoursPerDay, daysPerYear } = BALANCE.time
const years = 2
const seed = 42
const sizes = ['classic', 'standard', 'large'] as const

function create(size: typeof sizes[number]) {
  return newGame({ name: '旅人', origin: 'warrior', seed, worldSeed: seed, dynamicWorld: true,
    ...(size === 'classic' ? { worldMode: 'classic' } : { worldMode: 'random', worldSize: size, initialChaos: 50 }) })
}

function saveBytes(state: GameState) {
  let raw = ''
  const saved = saveGame('1', state, false, { getItem: () => null, setItem: (_, text) => { raw = text } })
  if (!saved.ok) throw new Error(saved.error)
  const loaded = decodeSave(raw)
  if (!loaded.ok) throw new Error(loaded.error)
  assert.deepEqual(loaded.value.state, JSON.parse(raw).state)
  return Buffer.byteLength(raw)
}

function measure<T>(run: () => T) {
  const startCpu = process.cpuUsage()
  const start = performance.now()
  const value = run()
  const elapsed = performance.now() - start
  const { user, system } = process.cpuUsage(startCpu)
  return { value, elapsedMs: +elapsed.toFixed(2), cpuMs: +((user + system) / 1000).toFixed(2) }
}

function fingerprint(state: GameState) {
  // Exclude traits and legitimately changed derived resources.
  const residents = Object.values(state.npcs).map(n => [n.id, n.name, n.birthHour, n.gender, n.role, n.origin, n.stats,
    n.personality, n.equipment, n.inventory, n.gold, n.skills, n.spells, n.stealthLevel, n.trapTraining])
  return streamSeed(1, JSON.stringify([residents, state.world, state.rngState, state.politics, state.warfare, state.marketState]))
}

function median(numbers: number[]) {
  return numbers.sort((a, b) => a - b)[Math.floor(numbers.length / 2)]
}

advanceTime(create('classic'), 90 * hoursPerDay)
for (const size of sizes) {
  const state = create(size)
  assert.equal(Boolean(state.world), size !== 'classic')
  const trials = Array.from({ length: 11 }, () => {
    const timing = measure(() => create(size))
    return { elapsed: timing.elapsedMs, cpu: timing.cpuMs }
  })
  const before = { residents: Object.keys(state.npcs).length, towns: Object.keys(state.politics!.towns).length,
    initialBytes: saveBytes(state), fingerprint: fingerprint(state) }
  const simulation = measure(() => advanceTime(state, years * daysPerYear * hoursPerDay))
  assert.equal(state.worldHour, years * daysPerYear * hoursPerDay)
  assert.equal(state.warfare!.lastDay, years * daysPerYear)
  console.log(JSON.stringify({ size, seed, years, ...before, createMs: median(trials.map(t => t.elapsed)),
    createCpuMs: median(trials.map(t => t.cpu)), simulateMs: simulation.elapsedMs, simulateCpuMs: simulation.cpuMs,
    finalBytes: saveBytes(state) }))
}
