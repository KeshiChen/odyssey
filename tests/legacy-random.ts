import { newGame, type CreateOptions } from '../src/core/game'
import { refillMarkets } from '../src/core/time'
import { initializePolitics } from '../src/systems/politics'
import { initializeWorldSimulation } from '../src/systems/world-events'

// P3 and v0.5.1 used the classic diplomatic table on generated maps.
export function legacyRandomGame(options: CreateOptions) {
  const state = newGame({ ...options, worldMode: 'random', dynamicWorld: false })
  if (!state.world) throw new Error('旧档测试需要随机地图')
  state.settings.dynamicWorld = true
  initializePolitics(state)
  initializeWorldSimulation(state)
  refillMarkets(state)
  return state
}
