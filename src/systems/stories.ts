import { BALANCE } from '../content/catalog'
import { observeNpc } from './npc-intelligence'
import { changeAffinity, clamp, log, npcIsLocal } from '../core/shared'
import { advanceTime } from '../core/time'
import type { BattleOutcome, GameState, ID, NPC, StoryEndingType } from '../core/types'
import { worldNode, worldNodes } from '../world/access'
import { startCombat } from './combat'

type Story = 'mentor' | 'spirit' | 'royal' | 'underground' | 'friendship'
type EndStory = (type: StoryEndingType, reason: string, title: string) => void

export interface StoryChoice {
  id: ID
  label: string
  hours?: number
  confirm?: string
}

export interface StoryEvent {
  id: ID
  story: Story
  title: string
  text: string
  choices: StoryChoice[]
}

export interface StoryTrail {
  id: ID
  story: Story
  title: string
  text: string
  nodeId?: ID
  progress?: string
}

interface Decision extends StoryChoice {
  speakerId?: ID
  apply: (state: GameState, endStory: EndStory) => string | void
}

interface StoryEncounter extends Omit<StoryEvent, 'choices'> {
  choices: Decision[]
}

const MENTOR = {
  start: 'story:mentor:started', record: 'story:mentor:record', friend: 'story:mentor:friend',
  complete: 'story:mentor:complete', decline: 'story:mentor:declined',
}
const SPIRIT = { threshold: 'story:spirit:threshold', protect: 'story:spirit:protected', destroy: 'story:spirit:destroyed' }
const ROYAL = {
  accept: 'story:royal:accepted', decline: 'story:royal:declined', victory: 'story:royal:victory',
  honor: 'story:royal:honored', refusal: 'story:royal:refused',
}
const UNDERGROUND = {
  trial: 'story:underground:trial', victory: 'story:underground:victory', betray: 'story:underground:betrayed',
  exposed: 'story:underground:exposed', leader: 'story:underground:leader', refused: 'story:underground:refused',
}

export const SPIRIT_SHRINES = [
  { nodeId: 'oak', name: '橡根神殿', task: '扶起河水冲倒的界碑，记下水脉消失的方位。', message: '界碑下的根须指向西林，缝里有泉声。' },
  { nodeId: 'iron', name: '炉心神殿', task: '在冷炉旁整夜守火，替山谷里走失的灵体留一处归路。', message: '炉灰结出四道连通的纹路，其中一道潜入北地。' },
  { nodeId: 'cedar', name: '杉影神殿', task: '拾回被风吹落的铃坠，徒步走完林中的巡礼道。', message: '杉叶背面的光露出一条门缝，门的另一侧也有树林。' },
  { nodeId: 'harbor', name: '潮灯神殿', task: '把潮灯送上栈桥，在下一次满潮前守在那里。', message: '海面映出另一片星空，四道灵脉汇向杉影神殿。' },
] as const

function shrineSites(state: GameState): readonly { nodeId: ID; name: string; task: string; message: string }[] {
  if (!state.world) return SPIRIT_SHRINES
  const temples = Object.values(worldNodes(state)).filter(node => node.facilities.includes('temple'))
  const regional = temples.filter((node, index) => temples.findIndex(candidate => candidate.region === node.region) === index)
  const sites = [...regional, ...temples.filter(node => !regional.includes(node))].slice(0, SPIRIT_SHRINES.length)
  const findings = [
    '水纹与其他神殿的灵脉相接。',
    '炉灰中显出一条与古老界门相连的纹路。',
    '铃坠上留有开启界门的印记。',
    '灯火照亮了其余灵脉汇聚的方位。',
  ]
  return sites.map((node, index) => ({
    nodeId: node.id, name: `${node.name}神殿`,
    task: SPIRIT_SHRINES[index].task, message: findings[index],
  }))
}

const shrineFlag = (nodeId: ID) => `story:spirit:shrine:${nodeId}`
const reunionFlag = (id: ID) => `story:friendship:reunion:${id}`
const memorialFlag = (id: ID) => `story:friendship:memorial:${id}`
const CALAMITY = 'royal:calamity'
const SILENT_HALL = 'underground:duel'

function progress(state: GameState, flag: ID, text: string, subjectIds: ID[] = []) {
  state.eventFlags[flag] = true
  log(state, 'StoryProgressed', text, subjectIds)
}

function lastCompanionDeparture(state: GameState, id: ID) {
  for (let index = state.history.length - 1; index >= 0; index--) {
    const event = state.history[index]
    if (event.type === 'CompanionLeft' && event.subjectIds.includes(id)) return event
    if (event.type === 'CompanionJoined' && event.subjectIds.includes(id)) return undefined
  }
}

function royalEligible(state: GameState) {
  return Object.values(state.regionalReputation).some(rep => rep >= BALANCE.stories.royalReputation)
}

function mentorEvent(state: GameState): StoryEncounter | undefined {
  const flags = state.eventFlags
  const nodeId = state.location.nodeId
  const archivist = state.npcs.iron_esben
  if (flags[MENTOR.complete] || flags[MENTOR.decline]) return
  if (!flags[MENTOR.start] && nodeId === 'home') {
    return {
      id: 'mentor:button', story: 'mentor', title: '磨钝的铜纽扣',
      text: '临行时留下的铜纽扣背面刻着一个白橡叶记号。溪桥的寄存簿上还有一封夹在导师名下、从未取回的路信。',
      choices: [
        { id: 'read', label: '拆开路信', hours: 1, apply: game => progress(game, MENTOR.start, '拆阅溪桥路信。导师最后留下的记号指向白橡镇的旧驿簿。') },
        { id: 'decline', label: '封存这封信', confirm: '封存后，本次旅途将放下对失踪导师的追查。', apply: game => progress(game, MENTOR.decline, '封存了导师的路信，将这段旧事留在溪桥。') },
      ],
    }
  }
  if (flags[MENTOR.start] && !flags[MENTOR.record] && nodeId === 'oak') {
    return {
      id: 'mentor:record', story: 'mentor', title: '白橡下的旧驿簿',
      text: '写着导师姓氏的纸页只剩半幅。旁边有位见证人的签名，埃斯本。两人曾结伴北行，借出的封套现存铁岭城档案。',
      choices: [{ id: 'copy', label: '抄下驿簿记录', hours: 1, apply: game => progress(game, MENTOR.record, '在白橡旧驿簿抄下一则北行记录，找到导师故友埃斯本的名字。', ['iron_esben']) }],
    }
  }
  if (flags[MENTOR.record] && !flags[MENTOR.friend] && nodeId === 'iron') {
    const canSpeak = archivist && npcIsLocal(state, archivist)
    return {
      id: 'mentor:friend', story: 'mentor', title: canSpeak ? '导师的故友' : '档案室的旧封套',
      text: canSpeak
        ? '埃斯本认出铜纽扣。他记得导师誊过一道钟铭，把后半句刻在古钟守卫的铜甲上，留待将来有人辨认。'
        : '埃斯本此刻无法接待来访者。铁岭旧档里还有他的封套，夹着一幅古钟铜甲的拓片和一枚未写完的名字。',
      choices: [{
        id: 'investigate', speakerId: canSpeak ? archivist.id : undefined, label: canSpeak ? '请埃斯本辨认纽扣' : '查阅埃斯本的留档', hours: 1,
        apply: game => {
          progress(game, MENTOR.friend, canSpeak
            ? '与导师的故友埃斯本核对旧信，得知遗失的钟铭在古钟守卫的铜甲上。'
            : '从埃斯本的留档找到线索，得知遗失的钟铭在古钟守卫的铜甲上。', ['iron_esben'])
          if (canSpeak && game.npcs.iron_esben?.alive) changeAffinity(game, 'iron_esben', 2, '谈起共同的故友')
        },
      }],
    }
  }
  if (flags[MENTOR.friend] && flags.bellEcho && nodeId === 'iron') {
    return {
      id: 'mentor:truth', story: 'mentor', title: '钟铭的后半句',
      text: '击败古钟守卫后记下的铭文，恰与旧拓片对上。铭文还夹着导师的落款，他当年自愿留在钟底，封住失稳的灵脉。日期晚于所有关于他失踪的传闻。',
      choices: [{ id: 'record', label: '把真相载入旅记', hours: 1, apply: game => progress(game, MENTOR.complete, '拼合古钟铭文和档案，查明导师当年自愿留下守住灵脉。', ['sentinel']) }],
    }
  }
}

function spiritEvent(state: GameState): StoryEncounter | undefined {
  const nodeId = state.location.nodeId
  const sites = shrineSites(state)
  const shrine = sites.find(entry => entry.nodeId === nodeId)
  if (!shrine) return
  const flags = state.eventFlags
  if (flags[SPIRIT.protect] || flags[SPIRIT.destroy]) return
  if (!flags[shrineFlag(nodeId)]) {
    return {
      id: `spirit:shrine:${nodeId}`, story: 'spirit', title: shrine.name, text: shrine.task,
      choices: [{
        id: 'serve', label: '在神殿修行', hours: BALANCE.stories.shrineHours,
        apply: game => progress(game, shrineFlag(nodeId), `完成${shrine.name}的修行。${shrine.message}`, [nodeId]),
      }],
    }
  }
  const gate = sites[2] ?? sites[0]
  if (nodeId !== gate.nodeId || !sites.every(entry => flags[shrineFlag(entry.nodeId)])) return
  const gateName = state.world ? shrine.name : '杉影神殿'
  const oath = sites.length === 4 ? '四脉守约' : '灵脉守约'
  const guardian = sites.length === 4 ? '四脉守望者' : '灵脉守望者'
  if (!flags[SPIRIT.threshold]) {
    return {
      id: 'spirit:threshold', story: 'spirit', title: '四脉交汇之处',
      text: state.world ? `神殿们留下的记号拼成一张图。图上，${gateName}地砖最后一格的纹路可以推开。` : '四座神殿留下的记号拼成一张图。图上，杉影神殿地砖最后一格的纹路可以推开。',
      choices: [{
        id: 'enter', label: '打开界门', hours: 1,
        apply: game => progress(game, SPIRIT.threshold, state.world
          ? `依照神殿的记号打开${gateName}的界门，发现与艾尔岚相连的灵界。`
          : '依照四方神殿的记号打开杉影界门，发现与艾尔岚相连的灵界。', [gate.nodeId]),
      }],
    }
  }
  return {
    id: 'spirit:fate', story: 'spirit', title: '界门另一侧',
    text: state.world ? '老树下，道道灵脉穿过你的倒影。若立约守护，往后要留在界门巡守。若截断灵脉，人间免于灵潮再扰，依存于此的灵界也将消散。'
      : '老树下，四道灵脉穿过你的倒影。若立约守护，往后要留在界门巡守。若截断灵脉，人间免于灵潮再扰，依存于此的灵界也将消散。',
    choices: [
      {
        id: 'protect', label: '立约守护灵界', confirm: `立下${oath}会结束本次冒险，写下守护灵界的结局。`,
        apply: (game, end) => {
          game.alignment = clamp(game.alignment + 15, -100, 100)
          progress(game, SPIRIT.protect, state.world
            ? '立约守护灵脉，留下看守人间与灵界的界门。' : '立约守护四道灵脉，留下看守人间与灵界的界门。')
          end('guardian', `在${gateName}立下${oath}，留在界门守护两界。`, guardian)
        },
      },
      {
        id: 'destroy', label: '截断四道灵脉', confirm: '截断灵脉会毁灭灵界，并结束本次冒险。',
        apply: (game, end) => {
          game.alignment = clamp(game.alignment - 30, -100, 100)
          progress(game, SPIRIT.destroy, state.world
            ? '截断灵脉，界门后依存于灵脉的森林渐渐消散。' : '截断四道灵脉，界门后依存于灵脉的森林渐渐消散。')
          end('spirit_destroyed', `在${gateName}截断${state.world ? '' : '四道'}灵脉，亲眼见证灵界消散。`, '灵界的最后一夜')
        },
      },
    ],
  }
}

function royalEvent(state: GameState): StoryEncounter | undefined {
  const flags = state.eventFlags
  if (state.location.nodeId !== 'iron' || flags[ROYAL.decline] || flags[ROYAL.honor] || flags[ROYAL.refusal]) return
  if (!flags[ROYAL.accept]) {
    if (!royalEligible(state)) return
    return {
      id: 'royal:invitation', story: 'royal', title: '国印急信',
      text: '北门收到带国印的救援请柬。裂开的灵脉正催生一头灾兽，王室邀你在铁岭集结队伍、迎战断脉灾厄。',
      choices: [
        { id: 'accept', label: '接下王室请柬', hours: 1, apply: game => progress(game, ROYAL.accept, '接下王室救援请柬，同意在铁岭北门迎战断脉灾厄。') },
        { id: 'decline', label: '婉拒邀请', confirm: '婉拒后，本次旅途中将放下王室的讨伐邀请。', apply: game => progress(game, ROYAL.decline, '婉拒王室的讨伐请柬，继续自己的旅途。') },
      ],
    }
  }
  if (!flags[ROYAL.victory]) {
    return {
      id: CALAMITY, story: 'royal', title: '铁岭北门的灾厄',
      text: '山脊下传来尖锐的碎裂声。北门外的军士已经让开通路，等你带队过去。',
      choices: [{
        id: 'fight', label: '迎战断脉灾厄', confirm: '即刻进入一场高危 ATB 战斗。胜利后仍可自行决定是否受封。',
        apply: game => startCombat(game, ['calamity'], { type: 'story', storyId: CALAMITY }),
      }],
    }
  }
  return {
    id: 'royal:honor', story: 'royal', title: '王室的封册',
    text: '北门的灾厄已经退去。授封礼后，旧山道将交由你负责，王室的使者把空白签名留给了你。',
    choices: [
      {
        id: 'accept', label: '签署封册', confirm: '签署封册会结束本次冒险，留下受封结局。',
        apply: (game, end) => {
          progress(game, ROYAL.honor, '在铁岭城签下封册，受命守护通往北地的旧山道。')
          end('ennobled', '讨伐断脉灾厄后接受王室册封，留守铁岭旧山道。', '山道守侯')
        },
      },
      {
        id: 'refuse', label: '谢绝受封', confirm: '谢绝授封后仍可继续冒险，王室会收回这份封册。',
        apply: game => progress(game, ROYAL.refusal, '讨伐断脉灾厄后谢绝受封，继续行旅。'),
      },
    ],
  }
}

function undergroundEvent(state: GameState): StoryEncounter | undefined {
  const flags = state.eventFlags
  if (flags[UNDERGROUND.exposed] || flags[UNDERGROUND.refused] || flags[UNDERGROUND.leader]) return
  if (flags[UNDERGROUND.betray]) {
    if (state.location.nodeId !== 'iron') return
    return {
      id: 'underground:expose', story: 'underground', title: '摊开密账',
      text: '铁岭的守备官愿意把密账收作证据。公堂记下你的署名后，灰烬会便会得知是谁带走了账册。',
      choices: [{
        id: 'expose', label: '向守备官公开密账', confirm: '北部边境声望提高 12，黑市关系归零。可以继续冒险。',
        apply: game => {
          game.regionalReputation.north = clamp(game.regionalReputation.north + 12, -100, 100)
          game.underworldReputation = 0
          progress(game, UNDERGROUND.exposed, '在铁岭公堂公开灰烬会密账，与地下组织决裂。')
        },
      }],
    }
  }
  if (state.location.nodeId !== 'frost') return
  if (flags[UNDERGROUND.victory]) {
    return {
      id: 'underground:leader', story: 'underground', title: '熄灯厅的灰旗',
      text: '旗卫已经认输。你可执掌灰烬会，也可把钥匙和旗一并留在空椅上。',
      choices: [
        {
          id: 'lead', label: '执掌灰烬会', confirm: '接过灰旗会结束本次冒险，写下地下领袖结局。',
          apply: (game, end) => {
            progress(game, UNDERGROUND.leader, '在灰烬会的熄灯厅接过灰旗，成为新任首领。')
            end('underworld', '击败灰烬会旗卫，留在寒石堡执掌地下组织。', '灰旗之主')
          },
        },
        {
          id: 'walk', label: '把灰旗留在空椅上', confirm: '离开熄灯厅后仍可继续冒险，这次争位将结束。',
          apply: game => progress(game, UNDERGROUND.refused, '赢下熄灯厅的争位决斗，将灰旗留在空椅上。'),
        },
      ],
    }
  }
  if (!flags[UNDERGROUND.trial] && state.underworldReputation < BALANCE.stories.underworldReputation) return
  return {
    id: SILENT_HALL, story: 'underground', title: '灰烬会的空椅',
    text: '地下会首去向成谜。会众承认两样东西，熄灯厅里守旗人的认输，或足以让整间会散去的密账。现在两样都有人愿意交到你手里。',
    choices: [
      {
        id: 'challenge', label: '挑战熄灯厅旗卫', confirm: '即刻进入 ATB 决斗。胜利后仍可自行决定是否接旗。',
        apply: game => {
          const error = startCombat(game, ['ash_captain'], { type: 'story', storyId: SILENT_HALL })
          if (error) return error
          if (!game.eventFlags[UNDERGROUND.trial]) progress(game, UNDERGROUND.trial, '在寒石堡向灰烬会旗卫挑战。')
        },
      },
      {
        id: 'betray', label: '带走密账', confirm: '取走密账会结束争位路线，并开启向铁岭城守备官作证的支线。',
        apply: game => progress(game, UNDERGROUND.betray, '带走灰烬会的密账，准备前往铁岭城作证。'),
      },
    ],
  }
}

function friendshipOpportunity(state: GameState, npc: NPC) {
  const { reunionHours, reunionAffinity, memorialAffinity } = BALANCE.stories
  const flags = state.eventFlags
  if (npc.status === 'dead' && npc.affinity >= memorialAffinity && !flags[memorialFlag(npc.id)]) {
    return { nodeId: npc.homeNodeId, memorial: true }
  }
  if (npc.status !== 'alive' || !npc.alive || npc.affinity < reunionAffinity || flags[reunionFlag(npc.id)]) return
  const departure = lastCompanionDeparture(state, npc.id)
  if (npcIsLocal(state, npc) && departure && state.worldHour - departure.hour >= reunionHours) return { nodeId: npc.nodeId, memorial: false }
}

function friendshipEvents(state: GameState): StoryEncounter[] {
  return Object.values(state.npcs).flatMap(npc => {
    const opportunity = friendshipOpportunity(state, npc)
    if (!opportunity || opportunity.nodeId !== state.location.nodeId) return []
    const place = worldNode(state, opportunity.nodeId)?.name
    if (!place) return []
    if (opportunity.memorial) return [{
      id: `friendship:memorial:${npc.id}`, story: 'friendship', title: `悼念${npc.name}`,
      text: `${npc.name}已离世。回到这位旧友的故乡时，你经过旅伴们为${npc.name}留下的纪念处。`,
      choices: [{ id: 'remember', label: '留下悼念', hours: 1, apply: game => progress(game, memorialFlag(npc.id), `在${place}悼念已故的${npc.name}。`, [npc.id]) }],
    }]
    return [{
      id: `friendship:reunion:${npc.id}`, story: 'friendship', title: `重逢 · ${npc.name}`,
      text: `上次辞别后你们走了不同的路。眼下，你在${place}再次遇见${npc.name}，可以聊聊近况。`,
      choices: [{
        id: 'talk', speakerId: npc.id, label: '叙叙旧', hours: 1,
        apply: game => {
          if (!game.npcs[npc.id]?.alive) return
          progress(game, reunionFlag(npc.id), `与昔日旅伴${npc.name}重逢，共叙旅途近况。`, [npc.id])
          changeAffinity(game, npc.id, 5, '久别重逢')
        },
      }],
    }]
  })
}

function encounters(state: GameState): StoryEncounter[] {
  if (state.combat || state.guard || state.ending || state.location.kind !== 'town') return []
  const classic = !state.world
  return [classic && mentorEvent(state), spiritEvent(state), classic && royalEvent(state), classic && undergroundEvent(state), ...friendshipEvents(state)]
    .filter((event): event is StoryEncounter => Boolean(event))
}

export function storyEvents(state: GameState): StoryEvent[] {
  return encounters(state)
}

export function chooseStory(state: GameState, id: ID, choice: ID, endStory: EndStory): string | undefined {
  const decision = encounters(state).find(event => event.id === id)?.choices.find(option => option.id === choice)
  if (!decision) return '这项人生事件现在不可执行。'
  if (decision.speakerId) observeNpc(state, decision.speakerId)
  if (decision.hours) advanceTime(state, decision.hours)
  if (state.ending) return
  return decision.apply(state, endStory) || undefined
}

export function resolveStoryBattle(state: GameState, storyId: ID, outcome: BattleOutcome) {
  if (state.ending || outcome !== 'victory') return
  if (storyId === CALAMITY && state.eventFlags[ROYAL.accept] && !state.eventFlags[ROYAL.victory]) {
    progress(state, ROYAL.victory, '北门外的断脉灾厄已被讨伐。王室将在铁岭城交付封册。', ['calamity'])
  }
  if (storyId === SILENT_HALL && state.eventFlags[UNDERGROUND.trial] && !state.eventFlags[UNDERGROUND.victory]) {
    progress(state, UNDERGROUND.victory, '在熄灯厅赢得灰烬会的争位决斗。会众把灰旗放在你面前。', ['ash_captain'])
  }
}

export function storyTrails(state: GameState): StoryTrail[] {
  if (state.ending) return []
  const classic = !state.world
  const flags = state.eventFlags
  const trails: StoryTrail[] = []
  if (classic && !flags[MENTOR.complete] && !flags[MENTOR.decline]) {
    const lead = flags[MENTOR.friend] ? (flags.bellEcho
      ? { nodeId: 'iron', text: '在铁岭旧档拼合古钟守卫铜甲上的铭文。' }
      : { nodeId: 'ruin', text: '前往古钟遗迹，确认守卫铜甲上的钟铭。' })
      : flags[MENTOR.record] ? { nodeId: 'iron', text: '在铁岭城见导师的故友，或查阅埃斯本的留档。' }
      : flags[MENTOR.start] ? { nodeId: 'oak', text: '查阅白橡镇的旧驿簿，寻找导师北行的记录。' }
      : { nodeId: 'home', text: '溪桥村寄存着导师留下的一封路信。' }
    trails.push({ id: 'mentor', story: 'mentor', title: '失踪的导师', ...lead })
  }
  const sites = shrineSites(state)
  const remaining = sites.filter(shrine => !flags[shrineFlag(shrine.nodeId)])
  for (const shrine of remaining) {
    trails.push({
      id: `shrine:${shrine.nodeId}`, story: 'spirit', title: shrine.name,
      nodeId: shrine.nodeId, text: shrine.task, progress: `已完成 ${sites.length - remaining.length}/${sites.length} 座神殿`,
    })
  }
  const gate = sites[2] ?? sites[0]
  if (gate && !remaining.length && !flags[SPIRIT.protect] && !flags[SPIRIT.destroy]) {
    trails.push({
      id: 'spirit', story: 'spirit', title: '四方守护灵', nodeId: gate.nodeId,
      text: classic
        ? flags[SPIRIT.threshold] ? '杉影界门通往灵界，可以在那里决定两界的命运。' : '四脉记号已集齐，回到杉影神殿寻找界门。'
        : flags[SPIRIT.threshold] ? '界门已经开启，可以在那里决定两界的命运。' : `巡礼记号已集齐，回到${gate.name}寻找界门。`,
    })
  }
  if (classic && !flags[ROYAL.decline] && !flags[ROYAL.refusal] && (flags[ROYAL.accept] || royalEligible(state))) {
    trails.push({
      id: 'royal', story: 'royal', title: '王室的请柬', nodeId: 'iron',
      text: flags[ROYAL.victory] ? '灾厄已除，铁岭城使者等候你对封册作出答复。'
        : flags[ROYAL.accept] ? '铁岭北门仍等候你前去迎战断脉灾厄。' : '铁岭有王室的救援邀请，可以接下或婉拒。',
    })
  }
  if (classic && !flags[UNDERGROUND.exposed] && !flags[UNDERGROUND.refused] &&
      (flags[UNDERGROUND.betray] || flags[UNDERGROUND.trial] || state.underworldReputation >= BALANCE.stories.underworldReputation)) {
    trails.push({
      id: 'underground', story: 'underground', title: '灰烬会',
      nodeId: flags[UNDERGROUND.betray] ? 'iron' : 'frost',
      text: flags[UNDERGROUND.betray] ? '把灰烬会的密账带到铁岭城守备官面前。'
        : flags[UNDERGROUND.victory] ? '旗卫已认输，回寒石堡的熄灯厅决定是否接旗。'
        : '寒石堡的灰烬会正在等待空椅的新主人。',
    })
  }
  for (const npc of Object.values(state.npcs)) {
    const opportunity = friendshipOpportunity(state, npc)
    if (!opportunity) continue
    const place = worldNode(state, opportunity.nodeId)?.name
    if (!place) continue
    trails.push({
      id: `friendship:${npc.id}`, story: 'friendship', title: npc.name, nodeId: opportunity.nodeId,
      text: opportunity.memorial ? `可以前往${place}悼念旧友${npc.name}。` : `昔日旅伴${npc.name}正在${place}停留。`,
    })
  }
  return trails
}

export function getLifeRumor(state: GameState): string | undefined {
  const heard = state.history.filter(event => event.type === 'LifeRumor')
  const trails = storyTrails(state)
  const ordered = [...trails.filter(trail => trail.nodeId === state.location.nodeId), ...trails.filter(trail => trail.nodeId !== state.location.nodeId)]
  return ordered.find(trail => !heard.some(event => event.text.includes(trail.text)))?.text
}
