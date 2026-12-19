import type { WarfareState } from '../world/warfare-types'
import type { PoliticalState } from '../systems/politics'
import type { WorldSimulationState } from '../systems/world-events'
import type { WorldSnapshot } from '../world/world-types'

export type ID = string
export type Region = 'river' | 'north' | 'west' | 'coast' | 'south'
export type Stat = 'STR' | 'AGI' | 'INT' | 'SPI'
export type Stats = Record<Stat, number>
export type Slot = 'mainHand' | 'offHand' | 'head' | 'body' | 'hands' | 'feet' | 'accessory'
export type Rarity = 'common' | 'fine' | 'rare' | 'epic' | 'relic'
export type Element = 'physical' | 'fire' | 'ice' | 'lightning' | 'nature' | 'holy' | 'shadow'
export type PropertyAsset = { kind: 'gold'; quantity: number } | { kind: 'item'; itemId: ID; quantity: number; slot?: Slot }
export type StatusId = 'poison' | 'burn' | 'freeze' | 'silence' | 'bleed' | 'sunder' | 'shield' | 'regeneration' | 'taunt' | 'disarm' | 'counter'
export interface ActiveStatus { id: StatusId; power: number; remaining: number; stacks: number; fresh?: boolean; sourceId?: ID; shieldHP?: number }
export interface EffectDef {
  kind: 'damage' | 'heal' | 'restoreMP' | 'restoreSP' | 'status' | 'cleanse' | 'summon' | 'ward'
  target?: 'selected' | 'self' | 'allEnemies' | 'allAllies'
  power: number; flat?: number; element?: Element; hits?: number
  status?: StatusId; duration?: number; chance?: number; stackRule?: 'refresh' | 'stack' | 'replace'; maxStacks?: number
  summonId?: ID
}
export interface SkillDef {
  id: ID; name: string; description: string; kind: 'spell' | 'physical'
  requiredStats?: Partial<Stats>; requiredTags?: string[]; learnCost: number
  resourceType: 'mp' | 'sp'; resourceCost: number; cooldown: number; aiWeight?: number
  targetMode: 'enemy' | 'ally' | 'self' | 'allEnemies' | 'allAllies'
  effects: EffectDef[]; availableAt?: ID[]
}
export type Facility = 'tavern' | 'inn' | 'shop' | 'training' | 'info' | 'square' | 'blackmarket' | 'housing' | 'temple'
export type Personality = '正直' | '逐利' | '勇敢' | '谨慎' | '重情'
export type Location = { kind: 'town' | 'dungeon' | 'travel'; nodeId: ID; floor?: number; x?: number; y?: number }

export interface WorldNode {
  id: ID; name: string; region: Region; x: number; y: number; kind: 'town' | 'dungeon'
  danger: number; floors?: number; facilities: Facility[]; description: string
  housingTier?: 'village' | 'town' | 'city'; highTraining?: boolean
}
export interface Edge { a: ID; b: ID; hours: number; risk: number }
export interface Item {
  id: ID; name: string; type: 'weapon' | 'armor' | 'accessory' | 'consumable' | 'trade' | 'quest' | 'material' | 'key'
  price: number; power?: number; defense?: number; magicPower?: number; magicDefense?: number
  hp?: number; mp?: number; stock?: number; towns?: ID[]; sellable?: boolean; description: string
  slot?: Slot; twoHanded?: boolean; block?: number; weight?: number; stackLimit?: number; rarity?: Rarity
  tags?: string[]; requirements?: Partial<Stats>; effects?: EffectDef[]; unique?: boolean
  resistances?: Partial<Record<Element, number>>
}
export interface LootDrop { itemId: ID; chance: number; quantity?: number }
export interface Enemy {
  id: ID; name: string; hp: number; attack: number; defense: number; magicDefense: number
  agi: number; xp: number; gold: number; drop?: LootDrop; loot?: LootDrop[]
  habitatTags?: string[]; factionId?: ID; behaviorProfile?: { attack?: number; guard?: number; skill?: number; heal?: number }
  resistances?: Partial<Record<Element, number>>; immunities?: (StatusId | Element)[]; skills?: ID[]; magicAttack?: number; mp?: number; sp?: number
  threatCost?: number; morale?: number; movementProfile?: 'steady' | 'pack' | 'skittish' | 'sentinel'
  phase?: { threshold: number; attackMultiplier?: number; skillIds?: ID[] }
  summon?: boolean
}
export interface Origin {
  id: ID; name: string; stats: Stats; weapon: ID; spells: ID[]
  efficiency: Partial<Record<Stat, number>>; description: string
}
export interface Spell { id: ID; name: string; mp: number; power: number; flat: number; cost: number; stat: Stat; minimum: number; healing?: boolean; ward?: boolean; description: string }
export interface Actor {
  id: ID; name: string; birthHour: number; origin: ID; gender: string; appearance: string
  stats: Stats; hp: number; mp: number; fatigue: number; lifetimeXP: number; potential: number
  equipment: Partial<Record<Slot, ID>>; spells: ID[]; alive: boolean
  lifespanHour?: number; skills?: ID[]; sp?: number; trapTraining?: boolean
}
export type TravelPurpose = 'visit' | 'explore' | 'trade' | 'seek_work' | 'return_home' | 'avoid_danger' | 'quest'
export interface NpcJourneyEvent {
  kind: 'departure' | 'arrival' | 'return_home' | 'interrupted' | 'rerouted' | 'cancelled'
  hour: number; nodeId: ID; destinationId: ID; purpose: TravelPurpose; departureHour: number
}
export type IntelCategory = 'known' | 'quest'
export interface NpcIntel {
  npcId: ID; hour: number; source: 'agency' | 'encounter'
  status: 'resident' | 'work' | 'rest' | 'travel' | 'party' | 'detained' | 'unavailable' | 'dead' | 'interrupted'
  name: string; role: string; homeNodeId: ID; citizenshipId?: ID
  nodeId?: ID; nextNodeId?: ID; purpose?: TravelPurpose; originId?: ID; destinationId?: ID
  estimatedArrivalHour?: number; deathHour?: number
}
export interface NpcActivity {
  kind: 'work' | 'travel' | 'rest' | 'quest'
  path?: ID[]; edgeIndex?: number; arrivalHour?: number
  purpose?: TravelPurpose; originId?: ID; destinationId?: ID; departureHour?: number
  estimatedArrivalHour?: number; lastEvaluationHour?: number; replans?: number
}
export interface NPC extends Actor {
  homeNodeId: ID; personality: Personality[]; alignment: number; affinity: number; gold: number
  role: string; status: 'alive' | 'party' | 'travel' | 'dead'; recruitable: boolean; nodeId: ID
  preferredItem: ID; dialogue: string; lastTalkDay?: number; lastGiftDay?: number
  memory: ID[]; relationships: Record<ID, number>
  activity?: NpcActivity
  travelHistory?: NpcJourneyEvent[]
  travelCooldownUntil?: number
  interactionDays?: number[]
  courtship?: { interested: boolean; nextProposalHour?: number }
  inventory?: Record<ID, number>
  trainingPreference?: Stat
  lastPropertyRequestDay?: number
}
export interface NpcTemplate {
  id: ID; name: string; gender: string; homeNodeId: ID; origin: ID; role: string; recruitable: boolean
  personality: Personality[]; alignment: number; preferredItem: ID; dialogue: string; spells?: ID[]
}
export type QuestType = 'delivery' | 'purchase' | 'hunt' | 'retrieve' | 'escort' | 'contraband' |
  'find_person' | 'collect_debt' | 'capture' | 'rescue' | 'theft' | 'kidnapping' | 'assassination'
export type QuestStatus = 'offered' | 'accepted' | 'objectiveComplete' | 'reported' | 'expired' | 'abandoned'
export interface Quest {
  id: ID; templateId: QuestType; title: string; description: string; issuerId: ID; originNodeId: ID; targetNodeId: ID
  targetNpcId?: ID; targetEntityId?: ID; itemId?: ID; targetFloor?: number; quantity: number; status: QuestStatus; risk: number
  illegal: boolean; progress: number; offerExpiryHour: number; acceptedHour?: number; deadlineHour?: number
  rewardGold: number; rewardXP: number; reimbursement: number; discovered: boolean; settled: boolean; special?: boolean; intel?: boolean
  chainId?: ID; chainStep?: number; parentQuestId?: ID; escorting?: boolean; handoffReady?: true; captureLoot?: Record<ID, number>
}
export interface Debt { regionId: Region; amount: number; createdHour: number; escalated: boolean; countryId?: ID }
export interface Segment { from: ID; to: ID; hours: number; elapsed: number; encounter: ID[]; resolved: boolean }
export interface Travel {
  path: ID[]; edgeIndex: number; segments: Segment[]; paused: 'road' | 'town' | 'encounter' | 'guard' | 'escort'
  returning?: boolean; escortIds?: ID[]; bypassGuard?: boolean
}
export interface Guard { region: Region; from?: ID; to: ID; hours: number; countryId?: ID }
export interface DungeonProgress {
  explored: Record<ID, string[]>; opened: Record<ID, boolean>; defeated: Record<ID, number>
  leftHour?: number; immuneSteps: number
  chestHours?: Record<ID, number>; keys?: ID[]; traps?: Record<ID, boolean>; doors?: Record<ID, boolean>
  bossLoot?: Record<ID, Record<ID, number>>
}
export type BattleSource = { type: 'travel' } | { type: 'escort'; questId: ID } |
  { type: 'quest'; questId: ID } | { type: 'guard' } | { type: 'story'; storyId: ID } |
  { type: 'dungeon'; nodeId: ID; entityId: ID; from: { x: number; y: number }; questId?: ID }
export type BattleOutcome = 'victory' | 'defeat' | 'escape' | 'negotiated' | 'surrender'
export type CombatAction = { action: 'attack' | 'guard' | 'spell' | 'skill' | 'item' | 'escape' | 'negotiate' | 'surrender'; actorId: ID; targetId?: ID; itemId?: ID; spellId?: ID; skillId?: ID }
export interface Unit {
  id: ID; name: string; enemyId?: ID; npcId?: ID; questGuest?: boolean; hp: number; mp: number; maxHP: number; maxMP: number
  attack: number; defense: number; magicAttack: number; magicDefense: number; critChance: number; atbPerSecond: number
  agi: number; atb: number; guarding: boolean; spells: ID[]
  wardHits?: number; sp?: number; maxSP?: number; block?: number; equipmentTags?: string[]
  skills?: ID[]; cooldowns?: Record<ID, number>; statuses?: ActiveStatus[]
  resistances?: Partial<Record<Element, number>>; immunities?: (StatusId | Element)[]
  summoned?: boolean; summonTurns?: number; fled?: boolean; phaseTriggered?: boolean; autoBattle?: boolean
}
export interface Combat {
  allies: Unit[]; enemies: Unit[]; readyQueue: ID[]; source: BattleSource; log: string[]
  outcome?: BattleOutcome; settled: boolean
}
export interface HistoryEvent { id: ID; hour: number; type: string; subjectIds: ID[]; locationId: ID; text: string; reputation?: number[] }
export interface House { purchasedHour: number; storage: Record<ID, number> }
export interface Partner { npcId: ID; sinceHour: number; nodeId: ID; lastContactDay: number; neglectedAtDay?: number }
export interface FallenCompanion { place: Location; carried?: boolean; buriedAt?: ID }
export type StoryEndingType = 'ennobled' | 'underworld' | 'guardian' | 'spirit_destroyed'
export type EndingType = 'retirement' | 'death' | 'old_age' | StoryEndingType
export interface LifeEnding { type: EndingType; hour: number; reason: string; title: string }
export interface Descendant {
  id: ID; name: string; origin: ID; birthHour: number; parentId: ID; coParentId: ID; homeNodeId: ID
}
export interface DynastyArchive {
  generation: number; lineageId: ID; actor: Actor; ending: LifeEnding
  historyStart: number; historyEnd: number; discovered: ID[]; reported: number; failed: number
  gold: number; inheritedGold: number
}
export interface Dynasty {
  generation: number; lineageId: ID; startedHour: number; historyStart: number
  children: Descendant[]; archives: DynastyArchive[]
}
export interface GameState {
  schemaVersion: 5; seed: number; rngState: number; worldHour: number; player: Actor
  npcs: Record<ID, NPC>; partyIds: ID[]; gold: number; inventory: Record<ID, number>
  questItems: Record<ID, { questId: ID; itemId: ID; count: number }>
  alignment: number; regionalReputation: Record<Region, number>; wanted: Record<Region, number>
  debts: Record<ID, Debt>; underworldReputation: number; quests: Record<ID, Quest>; nextQuestId: number
  dungeonState: Record<ID, DungeonProgress>; marketState: Record<ID, Record<ID, number>>
  location: Location; travel?: Travel; combat?: Combat; guard?: Guard
  eventFlags: Record<ID, boolean>; history: HistoryEvent[]; discovered: ID[]
  travelRemainder: number; recentTown: ID; lastCrime: Record<ID, number>; lastWanted: Partial<Record<Region, number>>
  houses: Record<ID, House>; partner?: Partner; settings: { permadeath: boolean; autoBattleIds: ID[]; expandedArsenal?: boolean; worldFallback?: boolean; dynamicWorld?: boolean }
  dynasty: Dynasty; ending?: LifeEnding
  relics?: Record<ID, { instanceId: ID; itemId: ID; sourceNodeId: ID }>
  fallenCompanions?: Record<ID, FallenCompanion>
  world?: WorldSnapshot
  politics?: PoliticalState
  worldSimulation?: WorldSimulationState
  warfare?: WarfareState
  knownNpcIds?: ID[]
  npcIntel?: Record<ID, NpcIntel>
}
export type Command =
  | { type: 'QUERY_NPC_INTEL'; category: IntelCategory; npcId: ID }
  | { type: 'TRAVEL_TO'; nodeId: ID }
  | { type: 'FACTION_ACTION'; factionId: ID; action: 'join' | 'leave' | 'work' | 'learn' }
  | { type: 'TOWN_RELIEF'; mode: 'gold' | 'grain' | 'patrol' | 'agitation' }
  | { type: 'ADD_CHILD'; name: string; origin: ID }
  | { type: 'SUCCEED'; childId: ID }
  | { type: 'CONTINUE_TRAVEL' | 'RETREAT_TRAVEL' | 'ENTER_DUNGEON' | 'INTERACT' | 'REST' | 'PAY_FINE' | 'ABSTRACT_CRIME' | 'AID' | 'RETIRE' | 'COMBAT_TICK' | 'PEACE_TRAVEL' | 'DECLINE_EVENT' }
  | { type: 'GUARD_DETENTION' | 'GUARD_BATTLE' | 'BUY_HOUSE' | 'REST_HOUSE' | 'SEPARATE' | 'DIVINE' | 'LIFE_RUMOR' | 'HELP_STRANGER' | 'ENABLE_ARSENAL' }
  | { type: 'OBSERVE_DUNGEON' | 'DISARM_TRAP' }
  | { type: 'ACCEPT_QUEST' | 'DELIVER_QUEST_ITEM' | 'REPORT_QUEST' | 'ABANDON_QUEST' | 'QUERY_INTEL' | 'QUEST_OBJECTIVE' | 'DECLINE_CHAIN' | 'CLAIM_CAPTURE_LOOT'; questId: ID }
  | { type: 'BUY_ITEM' | 'SELL_ITEM'; itemId: ID; actorId?: ID; market?: 'blackmarket' }
  | { type: 'EQUIP_ITEM'; itemId: ID; actorId?: ID }
  | { type: 'USE_ITEM'; itemId: ID; actorId?: ID }
  | { type: 'UNEQUIP_ITEM'; slot: Slot; actorId?: ID }
  | { type: 'TRAIN_STAT'; stat: Stat; actorId?: ID; specialist?: boolean }
  | { type: 'SET_TRAINING_PREFERENCE'; npcId: ID; stat: Stat | null }
  | { type: 'LEARN_TRAP_DISARM'; actorId?: ID }
  | { type: 'TALK' | 'RECRUIT' | 'DISMISS'; npcId: ID }
  | { type: 'COURT' | 'PROPOSE'; npcId: ID }
  | { type: 'GIFT'; npcId: ID; itemId: ID }
  | { type: 'GIVE_PARTY_PROPERTY' | 'REQUEST_PARTY_PROPERTY'; npcId: ID; asset: PropertyAsset }
  | { type: 'RECOVER_FALLEN_ESTATE' | 'CARRY_FALLEN' | 'BURY_FALLEN'; npcId: ID }
  | { type: 'DEPOSIT' | 'WITHDRAW'; itemId: ID; quantity: number }
  | { type: 'SET_PERMADEATH'; enabled: boolean }
  | { type: 'SET_AUTO_BATTLE'; npcId: ID; enabled: boolean }
  | { type: 'STORY_CHOICE'; id: ID; choice: ID }
  | { type: 'LEARN_SPELL'; spellId: ID }
  | { type: 'LEARN_SKILL'; skillId: ID; actorId?: ID }
  | { type: 'WAIT'; days: number }
  | { type: 'MOVE_DUNGEON'; dx: number; dy: number }
  | ({ type: 'COMBAT_ACTION' } & CombatAction)

export type Dispatch = (command: Command) => { ok: boolean; error?: string }
