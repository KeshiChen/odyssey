import type { ID } from '../core/types'

export type DiplomaticStatus = 'friendly' | 'neutral' | 'hostile' | 'war' | 'truce'
export interface DiplomaticRelation { status: DiplomaticStatus; attitude: number }

export interface Culture {
  id: ID
  name: string
  namingPool: string[]
  languages: string[]
  clothing: string
  customs: string[]
  startingPerks: string[]
}

export interface LawProfile {
  tradeTax: number
  borderDuty: number
  contrabandTags: string[]
  entryPolicy: 'open' | 'screened' | 'closed'
  extradition: boolean
}

export interface Country {
  id: ID
  name: string
  capitalNodeId: ID
  memberTownIds: ID[]
  government: string
  lawProfile: LawProfile
  treasury: number
  diplomacy: Record<ID, DiplomaticRelation>
}

export interface Faction {
  id: ID
  name: string
  type: string
  orderChaos: number
  description: string
  territoryIds: ID[]
  memberIds: ID[]
  skillId: ID
  service: string
  reputationRules: { rankAt: number; workCooldownDays: number; learnFee: number }
}

export interface FactionMembership {
  rank: 'member' | 'trusted'
  works: number
  lastWorkDay?: number
}

export interface PoliticalIdentity {
  cultureId: ID
  citizenshipId: ID
  memberships: Record<ID, FactionMembership>
  residentCountryId?: ID
  residenceSince?: number
}

export interface TownState {
  ownerCountryId: ID
  cultureMix: Record<ID, number>
  security: number
  unrest: number
  population: number
  prosperity: number
  garrisonStrength: number
  marketModifiers: Record<ID, number>
}

export interface PoliticalCase {
  id: ID
  actorId: ID
  nodeId: ID
  countryId: ID
  hour: number
  severity: number
  reason: string
  discovered: boolean
}

export interface PoliticalState {
  version: 1
  cultures: Record<ID, Culture>
  countries: Record<ID, Country>
  factions: Record<ID, Faction>
  towns: Record<ID, TownState>
  identities: Record<ID, PoliticalIdentity>
  countryReputation: Record<ID, number>
  factionReputation: Record<ID, number>
  factionLastWork: Partial<Record<ID, number>>
  orderChaos: number
  wanted: Record<ID, number>
  lastWanted: Partial<Record<ID, number>>
  cases: Record<ID, PoliticalCase>
}
