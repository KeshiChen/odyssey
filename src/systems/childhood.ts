import { generateTraits } from './trait-generation'
import { BALANCE, ORIGINS, SKILLS, SPELLS } from '../content/catalog'
import { dateText, log, STATS, STAT_NAME } from '../core/shared'
import type { Command, Descendant, GameState, ID, Stat, Upbringing } from '../core/types'
import { integerRoll, pick, randomStream, streamSeed } from '../world/generation-rng'
import { isFactionSkill } from '../world/politics-content'

const YEAR = BALANCE.time.hoursPerDay * BALANCE.time.daysPerYear
export const MONTH = BALANCE.time.hoursPerDay * BALANCE.time.daysPerMonth
export const FAMILY = {
  talks: 10, gestation: 10 * MONTH,
  adultAge: 18, childrenPerHousehold: 3, skillAge: 6, skillChance: 0.028,
  normalGrowth: 0.03, focusedGrowth: 0.068,
} as const

const lessons: Record<Stat, ID[]> = {
  STR: ['brace', 'armor_split', 'heavy_strike', 'sweeping_arc', 'sand_taunt'],
  AGI: ['stealth', 'traps', 'quick_combo', 'feint', 'disarm', 'duelist_step'],
  INT: ['traps', 'spark', 'firebolt', 'frost_bolt', 'root_snare', 'flame_lash', 'storm_spear'],
  SPI: ['heal', 'battle_focus', 'field_mend', 'clear_water', 'renewal', 'rime_armor', 'holy_ray'],
}

function rollFor(state: GameState, key: string) {
  return randomStream(streamSeed(state.world?.streamSeeds.residents ?? state.seed, 'family/' + key))
}

export function childName(state: GameState, childId: ID, variation = 0) {
  const roll = rollFor(state, `name/${childId}/${variation}`)
  return pick([...'星晚朝清云江宁远明洛岚青庭松溪新言怀知秋南北若安初长'], roll) +
    pick([...'川禾晴安竹舟月野白澜棠羽灯雪风辰泉遥林归夏岑时宁歌然'], roll)
}

export function childGender(state: GameState, id: ID) {
  return pick(['男', '女'] as const, rollFor(state, 'gender/' + id))
}

export function adulthoodHour(child: Descendant) {
  return child.birthHour + FAMILY.adultAge * YEAR
}

export function currentChildren(state: GameState) {
  return state.dynasty.children.filter(child => child.parentId === state.dynasty.lineageId)
}

// Only a completed conversation counts. Gifts, visits and repeated clicks never draw another threshold.
export function spouseConversation(state: GameState, npcId: ID) {
  const bond = state.partner
  if (!bond || bond.npcId !== npcId || state.dynasty.pregnancy || !state.houses[bond.nodeId]) return
  const count = currentChildren(state).length
  if (count >= FAMILY.childrenPerHousehold ||
      state.worldHour - Math.max(state.player.birthHour, state.npcs[npcId].birthHour) < FAMILY.adultAge * YEAR) return
  const parentId = state.dynasty.lineageId
  const threshold = integerRoll(rollFor(state, `talks/${parentId}/${npcId}/${bond.sinceHour}/${count}`), 1, FAMILY.talks)
  bond.familyTalks = (bond.familyTalks ?? 0) + 1
  if (bond.familyTalks < threshold) return
  delete bond.familyTalks
  const dueHour = state.worldHour + FAMILY.gestation
  state.dynasty.pregnancy = { parentId, coParentId: npcId, homeNodeId: bond.nodeId, conceivedHour: state.worldHour, dueHour }
  log(state, 'Pregnancy', `怀孕喜讯！你和${state.npcs[npcId].name}将迎来新生命，预产期为${dateText(dueHour, true)}。`, [npcId])
}

function childhood(state: GameState, child: Descendant, legacyMonths?: number): Upbringing {
  const roll = rollFor(state, 'attributes/' + child.id)
  const origin = ORIGINS[child.origin]
  const stats = { ...origin.stats }
  if (legacyMonths === undefined) {
    for (const stat of STATS) stats[stat] = Math.max(1, Math.round(stats[stat] * .5) + integerRoll(roll, -2, 2))
  }
  return {
    traits: legacyMonths === undefined ? generateTraits({ ...state, worldHour: child.birthHour }, child.id, child.origin) : [],
    gender: childGender(state, child.id), stats, months: legacyMonths ?? 0,
    spells: [...origin.spells], skills: [], trapTraining: false, stealthLevel: 0,
    needsName: legacyMonths === undefined,
  }
}

export function welcomeChildren(state: GameState) {
  const pregnancy = state.dynasty.pregnancy
  if (!pregnancy || pregnancy.dueHour > state.worldHour) return
  const { parentId, coParentId, homeNodeId, dueHour } = pregnancy
  delete state.dynasty.pregnancy
  const count = integerRoll(rollFor(state, `birth/${parentId}/${coParentId}/${dueHour}`), 1, 2)
  const children: Descendant[] = []
  for (let i = 0; i < count; i++) {
    let index = state.dynasty.children.length + 1
    while (state.npcs['family-child-' + index] || state.dynasty.children.some(child => child.id === 'family-child-' + index)) index++
    const id = 'family-child-' + index
    const origin = pick(Object.keys(ORIGINS), rollFor(state, 'origin/' + id))
    let name = childName(state, id)
    if (children[0]?.name === name) name = childName(state, id, 1)
    const child: Descendant = { id, name, origin, birthHour: dueHour, parentId, coParentId, homeNodeId }
    child.upbringing = childhood(state, child)
    if (parentId !== state.dynasty.lineageId) child.upbringing.needsName = false
    state.dynasty.children.push(child)
    children.push(child)
  }
  const names = children.map(child => child.name).join('、')
  log(state, 'ChildWelcomed', `家中传来喜讯，${count === 2 ? '双胞胎' : '孩子'}${names}出生了！`, children.map(c => c.id)).locationId = homeNodeId
}

function learn(state: GameState, profile: Upbringing, stat: Stat, roll: () => number) {
  const available = lessons[stat].filter(id => {
    if (id === 'stealth') return profile.stealthLevel < BALANCE.stealth.training.maxLevel
    if (id === 'traps') return !profile.trapTraining
    const skill = SKILLS[id]
    return skill && !isFactionSkill(id) && (state.settings.expandedArsenal !== false || SPELLS[id]) &&
      !profile.skills.includes(id) && !profile.spells.includes(id) &&
      STATS.every(key => profile.stats[key] >= (skill.requiredStats?.[key] ?? 0))
  })
  if (!available.length) return
  const selected = pick(available, roll)
  if (selected === 'stealth') profile.stealthLevel++
  else if (selected === 'traps') profile.trapTraining = true
  else (SKILLS[selected].kind === 'spell' ? profile.spells : profile.skills).push(selected)
}

export function nextFamilyBoundary(state: GameState) {
  let next = state.dynasty.pregnancy?.dueHour ?? Infinity
  for (const child of state.dynasty.children) {
    if (adulthoodHour(child) <= state.worldHour) continue
    const months = Math.floor((state.worldHour - child.birthHour) / MONTH)
    next = Math.min(next, child.birthHour + (months + 1) * MONTH)
  }
  return next
}

// The same monthly rolls apply during short waits and the jump to a minor's accession.
export function growChild(state: GameState, child: Descendant, until = state.worldHour) {
  const profile = child.upbringing
  if (!profile) return
  const target = Math.min(FAMILY.adultAge * YEAR / MONTH, Math.floor((until - child.birthHour) / MONTH))
  while (profile.months < target) {
    const roll = rollFor(state, `growth/${child.id}/${++profile.months}`)
    for (const key of STATS) {
      if (roll() < (profile.focus === key ? FAMILY.focusedGrowth : FAMILY.normalGrowth)) {
        profile.stats[key] = Math.min(BALANCE.training.cap, profile.stats[key] + 1)
      }
    }
    if (profile.months >= FAMILY.skillAge * YEAR / MONTH && roll() < FAMILY.skillChance) learn(state, profile, profile.focus ?? pick(STATS, roll), roll)
  }
}

export function prepareLegacyChild(state: GameState, child: Descendant) {
  if (!child.upbringing && state.worldHour < adulthoodHour(child)) {
    child.upbringing = childhood(state, child, Math.floor((state.worldHour - child.birthHour) / MONTH))
  }
  const actor = child.id === state.dynasty.lineageId ? state.player : state.npcs[child.id]
  if (actor && ['未说明', '未指定', ''].includes(actor.gender)) actor.gender = childGender(state, child.id)
}

export function guideChild(state: GameState, command: Extract<Command, { type: 'NAME_CHILD' | 'GUIDE_CHILD' }>) {
  const child = currentChildren(state).find(entry => entry.id === command.childId)
  if (!child?.upbringing || state.worldHour >= adulthoodHour(child)) return '请选择本代尚未成年的子女。'
  const age = Math.floor((state.worldHour - child.birthHour) / YEAR)
  if (command.focus !== undefined && !STATS.includes(command.focus)) return '请选择有效的成长方向。'
  if (command.type === 'NAME_CHILD') {
    if (!child.upbringing.needsName) return '这位孩子已经取过名字了。'
    const name = typeof command.name === 'string' ? command.name.trim() : ''
    if (!name || [...name].length > 20) return '请输入 1–20 字的姓名。'
    child.name = name
    child.upbringing.needsName = false
    log(state, 'ChildNamed', `你为孩子取名为${name}。`, [child.id])
  } else {
    if (state.location.kind !== 'town' || !state.houses[state.location.nodeId]) return '请在自己的住宅里指导子女。'
    if (child.upbringing.needsName) return '请先为孩子取名。'
    if (child.upbringing.lastGuidedAge === age) return '今年已经指导过这位孩子了，请等下次生日。'
    if (child.upbringing.focus === command.focus) return '成长方向没有改变。'
    log(state, 'ChildGuided', `你鼓励${child.name}${command.focus ? '侧重' + STAT_NAME[command.focus] : '均衡成长'}。`, [child.id])
  }
  child.upbringing.focus = command.focus
  child.upbringing.lastGuidedAge = age
}
