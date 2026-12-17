import type { ID } from '../core/types'

export interface MilitaryState {
  strength: number
  manpower: number
  supplies: number
  mobilization: number
  exhaustion: number
}

export interface Front {
  attackerId: ID
  fromId: ID
  townId: ID
  startedDay: number
}

export interface Siege extends Front {
  progress: number
}

export interface Capture extends Front {
  day: number
}

export type WarPhase = 'mobilizing' | 'active' | 'negotiating' | 'ended'
export type WarReportKind = 'declaration' | 'mobilized' | 'siege' | 'repelled' | 'capture' | 'talks' | 'peace'

export interface WarReport {
  day: number
  kind: WarReportKind
  townId?: ID
  attackerId?: ID
}

export interface War {
  id: ID
  attackerId: ID
  defenderId: ID
  phase: WarPhase
  startedDay: number
  talksDay?: number
  endedDay?: number
  siege?: Siege
  captures: Capture[]
  reports: WarReport[]
}

export interface Truce {
  leftId: ID
  rightId: ID
  untilDay: number
}

export interface WarfareState {
  version: 1
  seed: number
  lastDay: number
  forces: Record<ID, MilitaryState>
  wars: War[]
  truces: Truce[]
}
