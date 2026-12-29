import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { version } from '../../package.json'
import {
  ArrowLeft, ArrowRight, BedDouble, BookOpen, CalendarDays, Castle, Check, ChevronRight,
  CircleHelp, Coins, Compass, Download, Flag, Home, Hourglass, Landmark, Map, MapPin, Sparkles,
  Mountain, Save, ScrollText, Settings2, Shield, Store, Swords, Upload, UserRound, Users, Volume2, X,
} from 'lucide-react'
import { BALANCE, ITEMS, ORIGINS, REGIONS } from '../content/catalog'
import { dispatch, newGame, type CreateOptions } from '../core/game'
import { weatherAt } from '../core/economy'
import { guestAssignments, questGuests } from '../core/quest-guests'
import {
  activeQuest, age, calendar, dateText, deadlineConflicts, derived, durationText, REGION_NAME, STAT_NAME, town,
} from '../core/shared'
import type { Command, Dispatch, EndingType, Facility, GameState, IntelPin } from '../core/types'
import { browserExportSave, browserImportSave, browserListSaves, browserLoadGame, browserSaveGame } from '../persistence/browser-save'
import { isSafeToSave, SAVE_BLOCKED, type SaveSlot, type SaveSlotInfo } from '../persistence/save'
import { borderQuote, canUseBlackMarket, wantedAt } from '../systems/law'
import { countryAt } from '../systems/politics'
import { questDestination, questObjectiveAction } from '../systems/quests'
import { travelQuote } from '../systems/travel'
import { facilityUnavailable } from '../systems/world-events'
import { worldNode } from '../world/access'
import { WORLD_SIZES } from '../world/generation-config'
import { chaosBand, DEFAULT_INITIAL_CHAOS } from '../world/initial-chaos'
import type { WorldSize } from '../world/world-types'
import { art, Atlas, nodeArt, travelFeeText } from './Atlas'
import { CurrentName } from './NpcName'
import { BattleScreen } from './BattleScreen'
import { DungeonCanvas } from './DungeonCanvas'
import { Facilities, FACILITY_NAMES, type FacilityName } from './Facilities'
import { Stories } from './Stories'
import { adulthoodHour, currentChildren } from '../systems/childhood'
import { DescendantCard, Succession } from './Dynasty'
import { TownFines } from './TownFines'
import { TownAffairs, WorldAffairs, WORLD_SIZE_NAME } from './WorldAffairs'

type Page = 'world' | 'town' | 'affairs' | FacilityName
type Overlay = 'create' | 'saves' | 'settings' | 'travel' | 'retire' | 'menu' | null
const NAV = [
  { id: 'world', title: '世界地图', Icon: Map },
  { id: 'town', title: '当前地点', Icon: Castle },
  { id: 'journal', title: '委托日志', Icon: ScrollText },
  { id: 'party', title: '冒险队伍', Icon: Users },
  { id: 'affairs', title: '世界时局', Icon: Flag },
] as const

const FACILITIES = {
  tavern: { Icon: Users, text: '查看委托、招募旅伴、领取赏金' },
  inn: { Icon: BedDouble, text: '恢复状态、等待时间' },
  shop: { Icon: Store, text: '购买装备与补给' },
  training: { Icon: Swords, text: '提升属性、学习武技、潜行与机关拆解' },
  info: { Icon: BookOpen, text: '查行踪、物品持有人、商情和线索' },
  square: { Icon: Landmark, text: '与居民交流、交易或处理罚款' },
  blackmarket: { Icon: Flag, text: '隐秘生意与特别委托' },
  housing: { Icon: Home, text: '置业、储物、与家人相处' },
  temple: { Icon: Sparkles, text: '研习法术、参拜与占卜' },
} satisfies Record<Facility, { Icon: typeof Compass; text: string }>

const APPEARANCES = ['旅人', '斗篷', '轻甲']
const GENDERS = ['未说明', '女性', '男性', '非二元']

function ArsenalNotice({ state, send }: { state: GameState; send: Dispatch }) {
  const safe = isSafeToSave(state) && !state.travel
  return <section className="arsenal-notice" aria-label="扩展内容">
    <Swords size={19} aria-hidden="true" />
    <div>
      <b>此存档使用经典战斗</b>
      <p>{safe ? '启用 P2 新敌群、物品、法术和武技，并继续当前旅程。' : '结束战斗或当前路线后，即可启用 P2 的敌群、物品和技能。'}</p>
    </div>
    <button className="secondary" disabled={!safe} onClick={() => send({ type: 'ENABLE_ARSENAL' })}>启用扩展战斗</button>
  </section>
}

function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} aria-labelledby={heading} className={wide ? 'game-dialog large' : 'game-dialog'}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="dialog-card">
      <div className="dialog-heading"><h2 id={heading}>{title}</h2><button className="icon-button" aria-label="关闭弹窗" onClick={onClose}><X size={19} /></button></div>
      {children}
    </div>
  </dialog>
}

function Portrait({ look = '旅人' }: { look?: string }) {
  const Icon = look === '轻甲' ? Shield : look === '斗篷' ? Flag : UserRound
  return <span className={`portrait look-${APPEARANCES.indexOf(look)}`}><Icon size={22} strokeWidth={1.55} /></span>
}

function InitialChaos({ value, enabled, onChange }: { value: number; enabled: boolean; onChange: (value: number) => void }) {
  const id = useId()
  const band = chaosBand(value)
  return <div className="world-chaos">
    <div className="world-panel-head">
      <label htmlFor={id}>世界初始混乱度</label>
      <b>{enabled ? `${value} · ${band.label}` : '未启用'}</b>
    </div>
    <div className="world-chaos-scale">
      <span aria-hidden="true">0</span>
      <input id={id} type="range" min={0} max={100} step={1} value={value} disabled={!enabled}
        aria-valuetext={`${value}，${band.label}`} aria-describedby={`${id}-hint`}
        onChange={event => onChange(event.currentTarget.valueAsNumber)} />
      <span aria-hidden="true">100</span>
    </div>
    <p id={`${id}-hint`}>{enabled ? <>{band.description} <span>只影响开局，此后局势自行演变。</span></> :
      '世界模拟已关闭，初始混乱度不生效。'}</p>
  </div>
}

function Create({ create, replacingAuto }: { replacingAuto: boolean; create: (options: CreateOptions) => void }) {
  const [name, setName] = useState('洛岚')
  const [originId, setOrigin] = useState('warrior')
  const [gender, setGender] = useState(GENDERS[0])
  const [appearance, setAppearance] = useState(APPEARANCES[0])
  const [seed, setSeed] = useState('')
  const [worldMode, setWorldMode] = useState<'classic' | 'random'>('classic')
  const [worldSize, setWorldSize] = useState<WorldSize>('standard')
  const [dynamicWorld, setDynamicWorld] = useState(true)
  const [initialChaos, setInitialChaos] = useState<number>(DEFAULT_INITIAL_CHAOS)
  const origin = ORIGINS[originId] ?? Object.values(ORIGINS)[0]
  const valid = name.trim().length > 0 && [...name.trim()].length <= 20 && (seed === '' || /^\d{1,10}$/.test(seed) && Number(seed) <= 4294967295)
  return <form className="creation" onSubmit={event => {
    event.preventDefault()
    if (!valid) return
    const worldSeed = seed === '' ? undefined : Number(seed)
    create({
      name: name.trim(), origin: origin.id, gender, appearance, seed: worldSeed, worldSeed, worldMode, worldSize, dynamicWorld,
      ...(worldMode === 'random' && dynamicWorld ? { initialChaos } : {}),
    })
  }}>
    <div className="creation-cover" style={{ backgroundImage: `url("${worldMode === 'random' ? art.continent : art.home}")` }}><Portrait look={appearance} /><span><MapPin size={14} /> {worldMode === 'random' ? '随机起点' : '溪桥村'}</span></div>
    <div className="creation-fields">
      {replacingAuto && <p className="warm">开始新旅程会替换自动存档。</p>}
      <label className="field">角色姓名<input autoFocus maxLength={20} required value={name} onChange={event => setName(event.target.value)} /></label>
      <div className="field-pair">
        <label className="field">性别<select value={gender} onChange={event => setGender(event.target.value)}>{GENDERS.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="field">外观<select value={appearance} onChange={event => setAppearance(event.target.value)}>{APPEARANCES.map(item => <option key={item}>{item}</option>)}</select></label>
      </div>
      <fieldset><legend>选择出身</legend><div className="origin-grid">{Object.values(ORIGINS).map(option => <button className={origin.id === option.id ? 'origin active' : 'origin'} type="button" aria-pressed={origin.id === option.id} onClick={() => setOrigin(option.id)} key={option.id}>{option.name}</button>)}</div></fieldset>
      <p className="origin-description">{origin.description}</p>
      <div className="origin-stats">{Object.entries(origin.stats).map(([stat, value]) => <span key={stat}>{STAT_NAME[stat as keyof typeof STAT_NAME]} <b>{value}</b></span>)}</div>
      <fieldset className="world-choice">
        <legend>世界地图</legend>
        <div className="field-pair">
          <label className="world-option"><input type="radio" name="world-mode" value="classic" checked={worldMode === 'classic'} onChange={() => setWorldMode('classic')} /><span><b>经典世界</b><small>从溪桥村出发，探索固定地图</small></span></label>
          <label className="world-option"><input type="radio" name="world-mode" value="random" checked={worldMode === 'random'} onChange={() => setWorldMode('random')} /><span><b>随机世界</b><small>以种子生成地形、城镇与迷宫</small></span></label>
        </div>
        {worldMode === 'random' ? <div className="field-pair world-seed">
          <label className="field">世界规模<select value={worldSize} onChange={event => setWorldSize(event.target.value as WorldSize)}>
            {(Object.keys(WORLD_SIZE_NAME) as WorldSize[]).map(id => <option key={id} value={id}>
              {WORLD_SIZE_NAME[id]}（{WORLD_SIZES[id].minimum}–{WORLD_SIZES[id].maximum} 城镇）
            </option>)}
          </select></label>
          <label className="field">世界种子（留空随机）<input placeholder="0–4294967295" inputMode="numeric" value={seed} onChange={event => setSeed(event.target.value)} /></label>
        </div> :
          <details className="seed-field"><summary>世界种子</summary><label className="field">种子（留空随机）<input placeholder="0–4294967295" inputMode="numeric" value={seed} onChange={event => setSeed(event.target.value)} /></label></details>}
        <label className="world-checkbox"><input type="checkbox" checked={dynamicWorld} onChange={event => setDynamicWorld(event.target.checked)} />启用世界模拟（国家、组织、战争与地方事件）</label>
        {worldMode === 'random' && <InitialChaos value={initialChaos} enabled={dynamicWorld} onChange={setInitialChaos} />}
      </fieldset>
      <button className="primary wide" disabled={!valid} type="submit"><Compass size={17} /> 踏上旅途 <ArrowRight size={18} className="action-end" /></button>
      {!valid && <p className="danger">姓名须为 1–20 字，种子须为 0–4294967295 的整数。</p>}
    </div>
  </form>
}

function Chronicle({ state, openParty, openJournal }: { state: GameState | null; openParty: () => void; openJournal: () => void }) {
  const unit = state?.player
  const max = unit && derived(unit)
  const guests = state ? questGuests(state) : []
  return <div className="lower-grid">
    <section className="journal-card">
      <header className="panel-heading"><h2><BookOpen size={19} /> 行旅纪事</h2>{state && <button className="text-button" onClick={openJournal}>委托日志 <ChevronRight size={15} /></button>}</header>
      {state ? <ul className="chronicle-list">{state.history.slice(-4).reverse().map(event => <li key={event.id}><time>{calendar(event.hour).month} 月 {calendar(event.hour).day} 日</time><span>{event.text}</span></li>)}</ul> :
        <div className="empty-chronicle"><span className="quill-mark"><ScrollText size={19} strokeWidth={1.4} /></span><div>还没有行旅记录。<small>启程后，抵达的城镇、完成的委托和重要事件将记录在这里。</small></div></div>}
    </section>
    <section className="journal-card companion-card">
      <header className="panel-heading"><h2><Users size={19} /> 冒险队伍</h2>{state && <button className="text-button" onClick={openParty}>详情 <ChevronRight size={15} /></button>}</header>
      {state && unit && max ? <div className="party-summary"><Portrait look={unit.appearance} /><div><b>{unit.name}</b><small>{unit.gender} · {ORIGINS[unit.origin].name} · {age(state)} 岁 · {state.partyIds.length + 1}/{BALANCE.party.maxActors} 人</small></div><div className="party-meters"><span>HP <b>{unit.hp}/{max.maxHP}</b></span><span>MP <b>{unit.mp}/{max.maxMP}</b></span></div></div> :
        <div className="empty-chronicle"><Portrait /><div>尚未创建冒险者<small>可在旅途中邀请至多 3 位旅伴。</small></div></div>}
      {state && guests.length > 0 && <p className="party-guests">另有 {guests.length} 位临时同行者 · {guests.map((guest, index) =>
        <span key={guest.id}>{index > 0 && '、'}<CurrentName state={state} actor={guest} />（{guest.gender}）</span>)}</p>}
    </section>
  </div>
}

function GuestHandoffs({ state, send }: { state: GameState; send: Dispatch }) {
  const guests = guestAssignments(state)
  if (!guests.length) return null
  return <section className="guest-handoffs" aria-label="临时同行者">
    {guests.map(({ quest, npc }) => {
      const destination = worldNode(state, questDestination(state, quest))
      const action = quest.handoffReady && questObjectiveAction(state, quest)
      const here = state.location.nodeId === destination.id
      return <div className="guest-row" key={quest.id}>
        <Users size={17} aria-hidden="true" />
        <div><strong><CurrentName state={state} actor={npc} /></strong> · {npc.gender} · {quest.templateId === 'rescue' ? '获救同行' : '护送同行'}
          <small>{here && action ? '交接后离队，再到发布地酒馆报告。' : `请护送至${destination.name}交接。`}</small>
        </div>
        {here && action && <button className="primary" disabled={Boolean(action.reason)} title={action.reason}
          onClick={() => send({ type: 'QUEST_OBJECTIVE', questId: quest.id })}>{action.label}</button>}
      </div>
    })}
  </section>
}

function LocalScreen({ state, send, open, goMap, goAffairs, retire, modal }: { state: GameState; send: Dispatch; open: (facility: Facility) => void; goMap: () => void; goAffairs: () => void; retire: () => void; modal: boolean }) {
  const place = town(state)
  const jurisdiction = countryAt(state, place.id)
  if (place.kind === 'dungeon') {
    if (state.location.floor) {
      const rescues = Object.values(state.quests).filter(quest => quest.templateId === 'rescue' && quest.status === 'accepted' && !quest.handoffReady &&
        quest.targetNodeId === place.id && (quest.escorting || quest.targetFloor === state.location.floor))
      return <section className="local-dungeon">
        <DungeonCanvas state={state} onMove={(dx, dy) => send({ type: 'MOVE_DUNGEON', dx, dy })}
          onInteract={() => send({ type: 'INTERACT' })}
          onObserve={() => send({ type: 'OBSERVE_DUNGEON' })}
          onDisarm={() => send({ type: 'DISARM_TRAP' })} disabled={modal} />
        {rescues.map(quest => {
          const action = questObjectiveAction(state, quest)
          return <div className="dungeon-objective card-actions" key={quest.id}>
            <span>{quest.title}</span>
            {quest.escorting ? <small>请原路护送幸存者离开迷宫。</small> : action && <button className="primary" disabled={Boolean(action.reason)} title={action.reason} onClick={() => send({ type: 'QUEST_OBJECTIVE', questId: quest.id })}>{action.label}</button>}
          </div>
        })}
      </section>
    }
    return <><section className="location-hero dungeon-hero" style={{ backgroundImage: `linear-gradient(90deg, #161816ed, #16181631), url("${nodeArt(place)}")` }}>
      <div><div className="card-kicker"><Mountain size={15} /> 地下迷宫 · {place.floors} 层</div><h2>{place.name}</h2><p>{place.description}</p>
        <p className="warm"><Shield size={15} /> 危险 {'★'.repeat(place.danger)} · 进入前可从存档菜单保存。</p>
        <div className="card-actions"><button className="primary" onClick={() => send({ type: 'ENTER_DUNGEON' })}><Mountain size={17} /> 进入迷宫</button><button className="secondary" onClick={goMap}>返回世界地图</button></div>
      </div>
    </section>
    <GuestHandoffs state={state} send={send} /></>
  }
  return <>
    <section className={`location-hero location-${place.id}`} style={{ backgroundImage: `linear-gradient(90deg, #151813ed 6%, #15181324 85%), url("${nodeArt(place)}")` }}>
      <div><div className="card-kicker"><MapPin size={15} /> {REGION_NAME[place.region]} · {weatherAt(state, place.region)}</div><h2>{place.name}</h2><p>{place.description}</p>
      <button className="secondary" onClick={goMap}><Map size={17} /> 查看世界地图</button></div>
      <div className="town-reputation"><span>地区声望 <b>{state.regionalReputation[place.region]}</b></span><span>{jurisdiction ? '当地通缉' : '通缉'} <b>{wantedAt(state, place.id)}</b></span></div>
    </section>
    <GuestHandoffs state={state} send={send} />
    <TownFines state={state} send={send} />
    <TownAffairs state={state} send={send} open={goAffairs} />
    <div className="section-heading"><h2>城镇设施</h2>{state.travel?.paused === 'town' && <div className="card-actions"><button className="secondary" onClick={() => send({ type: 'RETREAT_TRAVEL' })}>在此结束路线</button><button className="primary" onClick={() => send({ type: 'CONTINUE_TRAVEL' })}>继续旅行 <ArrowRight size={16} /></button></div>}</div>
    <div className="facility-grid">{place.facilities.filter(facility => facility !== 'blackmarket' || canUseBlackMarket(state)).map(facility => {
      const { Icon, text } = FACILITIES[facility]
      const closed = facilityUnavailable(state, place.id, facility)
      return <button className="facility-tile" key={facility} disabled={Boolean(closed)} title={closed} onClick={() => open(facility)}>
        <span className="facility-emblem"><Icon size={23} strokeWidth={1.5} /></span>
        <span><b>{FACILITY_NAMES[facility]}</b><small>{closed ?? text}</small></span><ChevronRight size={17} className="tile-arrow" />
      </button>
    })}</div>
    <Stories state={state} send={send} scope="town" />
    <div className="retire-row"><button className="text-button" disabled={Boolean(state.travel)} title={state.travel ? '请先完成或结束路线' : undefined} onClick={retire}><Flag size={16} /> 结束冒险</button></div>
  </>
}

function Ending({ state, send, menu, saves, create }: { state: GameState; send: Dispatch; menu: () => void; saves: () => void; create: () => void }) {
  const ending = state.ending!
  const life = state.history.slice(state.dynasty.historyStart)
  const successes = Object.values(state.quests).filter(quest => quest.status === 'reported').length
  const failures = Object.values(state.quests).filter(quest => quest.acceptedHour !== undefined && ['abandoned', 'expired'].includes(quest.status)).length
  const events = life.filter(event => /^(LifeBegan|CompanionJoined|BattleWon|BossDefeated|Rumor|EndingReached|Story|NpcDied|Marriage|Separated|Widowed|HouseBought|Aged|Pregnancy|Child|Inherited|Trait)/.test(event.type))
  const companions = [...new Set(life.filter(event => event.type === 'CompanionJoined').flatMap(event => event.subjectIds))].map(id => state.npcs[id]?.name).filter(Boolean)
  const days = Math.floor((state.worldHour - state.dynasty.startedHour) / 24)
  const highest = life.reduce((best, event) => Math.max(best, ...(event.reputation ?? [])), Math.max(0, ...Object.values(state.regionalReputation)))
  const endings: Record<EndingType, string> = {
    death: '战死结局', retirement: '退休结局', old_age: '自然寿终', ennobled: '王国受封',
    underworld: '地下领袖', guardian: '守护灵界', spirit_destroyed: '灵界终焉',
  }
  return <section className="ending-page">
    <div className="location-hero ending-hero" style={{ backgroundImage: `linear-gradient(90deg, #151813f2, #15181326), url("${art.home}")` }}>
      <div><div className="card-kicker"><BookOpen size={16} /> {endings[ending.type]}</div><h2>{ending.title}</h2><p>{state.player.name}，{ORIGINS[state.player.origin].name}出身。{age(state)} 岁时，{ending.reason}</p></div>
    </div>
    <div className="ending-stats">
      <span>经历天数<b>{days}</b></span><span>完成委托<b>{successes}</b></span><span>失败委托<b>{failures}</b></span><span>最高声望<b>{highest}</b></span><span>阵营<b>{state.alignment}</b></span><span>金币<b>{state.gold} G</b></span>
    </div>
    <div className="journal-card ending-memory"><header className="panel-heading"><h2><ScrollText size={19} /> {state.player.name}的传记</h2></header>
      <div className="ending-copy"><p>{state.dynasty.generation === 1 ? '曾到访' : '家族地图记有'}{state.discovered.map(id => worldNode(state, id).name).join('、')}。{companions.length ? `旅伴有${companions.join('、')}。` : ''}{Object.keys(state.houses).length > 0 ? `曾在${Object.keys(state.houses).map(id => worldNode(state, id).name).join('、')}持有住宅。` : ''}</p>
      <ul className="chronicle-list">{events.slice(-12).map(event => <li key={event.id}><time>{dateText(event.hour)}</time><span>{event.text}</span></li>)}</ul></div>
    </div>
    <Succession state={state} send={send} />
    <div className="card-actions end-actions"><button className="primary" onClick={create}><Compass size={16} /> 开始新的旅程</button><button className="secondary" onClick={saves}>读取旧存档</button><button className="secondary" onClick={menu}>返回主菜单</button></div>
  </section>
}

const SLOT_NAME: Record<SaveSlot, string> = { auto: '自动存档', '1': '手动存档 1', '2': '手动存档 2', '3': '手动存档 3' }

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Saves({ state, load, saved, close }: { state: GameState | null; load: (state: GameState) => void; saved: () => void; close: () => void }) {
  const [slots, setSlots] = useState<SaveSlotInfo[]>()
  const [pending, setPending] = useState<{ slot: SaveSlot; action: 'save' | 'load' | 'import'; json?: string } | null>(null)
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)
  const safe = state && isSafeToSave(state)
  useEffect(() => {
    let active = true
    void browserListSaves().then(slots => { if (active) setSlots(slots) })
    return () => { active = false }
  }, [])
  const run = async (slot: SaveSlot, action: 'save' | 'load' | 'import', json?: string, overwrite = false) => {
    if (working) return
    setPending(null)
    setWorking(true)
    try {
      if (action === 'load') {
        const result = await browserLoadGame(slot)
        if (!result.ok) { setMessage(result.error); return }
        load(result.value.state)
        close()
        return
      }
      const result = action === 'save' && state ? await browserSaveGame(slot, state, overwrite) : await browserImportSave(slot, json ?? '', overwrite)
      setMessage(result.ok ? (action === 'save' ? '已保存进度。' : '已导入存档。') : result.error)
      if (result.ok) {
        setSlots(await browserListSaves())
        saved()
      }
    } finally {
      setWorking(false)
    }
  }
  const exportSlot = async (slot: SaveSlot) => {
    const result = await browserExportSave(slot)
    if (result.ok) download(result.value, `odyssey-${slot}.json`)
    else setMessage(result.error)
  }
  return <div className="save-body">
    {!slots && <p role="status">正在读取存档…</p>}
    {state && !safe && <p className="warm">{SAVE_BLOCKED}</p>}
    {safe && state?.travel && <p className="safe">已在{town(state).name}停靠。存档将保留前往{worldNode(state, state.travel.path.at(-1)!).name}的剩余路线。</p>}
    {slots?.map(({ slot, file, error }) => <article key={slot} className="save-slot">
      <div><h3>{SLOT_NAME[slot]}</h3><p>{file ? `${file.state.player.name} · ${town(file.state).name} · ${dateText(file.state.worldHour)}` : error ?? '空存档位'}</p>
        {file?.state.travel && <p>中途停靠 · 前往{worldNode(file.state, file.state.travel.path.at(-1)!).name}</p>}
        {file && <small className={file.state.settings.expandedArsenal === false ? 'warm' : 'safe'}>
          {file.state.settings.expandedArsenal === false ? '经典战斗' : '扩展战斗已启用'}
          {file.state.world ? ` · ${WORLD_SIZE_NAME[file.state.world.size]}随机世界 · 种子 ${file.state.world.worldSeed}` :
            file.state.settings.dynamicWorld !== undefined && ' · 经典地图'}
          {file.state.politics && ' · 世界模拟'}
          {file.state.politics && file.state.world?.initialChaos !== undefined && ` · 初始混乱度 ${file.state.world.initialChaos}`}
        </small>}
      </div>
      <div className="card-actions">
        {file && <button className="secondary" disabled={working} onClick={() => state && !state.ending ? setPending({ slot, action: 'load' }) : void run(slot, 'load')}>读取</button>}
        {slot !== 'auto' && state && <button className="secondary" disabled={!safe || working} title={safe ? undefined : SAVE_BLOCKED} onClick={() => file || error ? setPending({ slot, action: 'save' }) : void run(slot, 'save')}>保存</button>}
        {file && <button className="icon-button" disabled={working} aria-label={`导出${SLOT_NAME[slot]}`} onClick={() => void exportSlot(slot)}><Download size={16} /></button>}
        {slot !== 'auto' && <label className="icon-button upload-control" title={`导入到${SLOT_NAME[slot]}`}><Upload size={16} /><input type="file" disabled={working} accept=".json,application/json" aria-label={`导入到${SLOT_NAME[slot]}`} onChange={async event => {
          const input = event.currentTarget
          const selected = input.files?.[0]
          if (!selected) return
          input.value = ''
          try {
            const json = await selected.text()
            if (file || error) setPending({ slot, action: 'import', json })
            else await run(slot, 'import', json)
          } catch { setMessage('无法读取选择的存档文件。') }
        }} /></label>}
      </div>
    </article>)}
    {message && <p role="status">{message}</p>}
    {pending && <div className="save-confirm"><p>{pending.action === 'load' ? '载入存档会结束当前会话，确定继续？' : `确定覆盖${SLOT_NAME[pending.slot]}？`}</p><div className="card-actions"><button className="primary" disabled={working} onClick={() => void run(pending.slot, pending.action, pending.json, true)}>确认</button><button className="secondary" onClick={() => setPending(null)}>取消</button></div></div>}
  </div>
}

function initialVolume() {
  try { return Math.max(0, Math.min(100, Number(localStorage.getItem('odyssey-volume') ?? '0'))) } catch { return 0 }
}

export function App() {
  const [game, setGame] = useState<GameState | null>(null)
  const gameRef = useRef<GameState | null>(null)
  const [page, setPage] = useState<Page>('world')
  const [selected, setSelected] = useState('home')
  const [mapIntel, setMapIntel] = useState<IntelPin>()
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [toast, setToast] = useState<{ text: string; error: boolean; id: number } | null>(null)
  const [hasSave, setHasSave] = useState(false)
  const [volume, setVolume] = useState(initialVolume)
  const [traitNotices, setTraitNotices] = useState<string[]>([])
  const [deferredBirth, setDeferredBirth] = useState<number>()
  const sound = useRef<AudioContext | null>(null)

  const notify = useCallback((text: string, error = false) => setToast({ text, error, id: performance.now() }), [])
  const setState = useCallback((state: GameState | null) => {
    if (!state) setTraitNotices([])
    gameRef.current = state
    setGame(state)
  }, [])

  useEffect(() => {
    let active = true
    void browserListSaves().then(slots => {
      if (active && slots.some(slot => slot.file)) setHasSave(true)
    })
    return () => { active = false }
  }, [])

  const persist = useCallback((state: GameState) => {
    void browserSaveGame('auto', state).then(result => {
      if (result.ok) setHasSave(true)
      else notify(result.error, true)
    })
  }, [notify])

  const go = (destination: Page, intel?: IntelPin) => {
    setMapIntel(intel)
    setPage(destination)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  const send: Dispatch = useCallback((command: Command) => {
    const before = gameRef.current
    if (!before) return { ok: false, error: '请先开始旅程。' }
    const result = dispatch(before, command)
    if (!result.ok) {
      if (command.type !== 'COMBAT_TICK') notify(result.error, true)
      return result
    }
    const next = result.state
    setState(next)
    const changes = result.events.filter(e => e.type.startsWith('Trait'))
    if (changes.length) setTraitNotices(queue => [...queue, ...changes.map(e => e.text)].slice(-12))
    if (next.location.nodeId !== before.location.nodeId || next.location.kind !== before.location.kind) {
      setMapIntel(undefined)
      setSelected(next.location.nodeId)
      setPage(next.guard || next.location.kind === 'travel' ? 'world' : 'town')
    }
    if (next.guard) setPage('world')
    if (before.guard && !next.guard && next.location.kind === 'town') setPage('town')
    if (command.type === 'SUCCEED') {
      setSelected(next.location.nodeId)
      setPage('town')
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    if (result.autosave) persist(next)
    const event = result.events.find(entry => entry.type === 'Pregnancy' || entry.type === 'ChildWelcomed') ??
      result.events.find(entry => entry.type === 'BountyClaimable') ??
      result.events.find(entry => entry.type === 'TownFineIssued') ?? result.events.at(-1)
    const failed = result.events.find(entry => entry.type === 'StealthFailed')
    if (failed) notify(failed.text + (event?.type === 'TownFineIssued' ? event.text : '已进入战斗。'))
    else if (event && !event.type.startsWith('Trait') && command.type !== 'OBSERVE_DUNGEON' &&
        (command.type !== 'MOVE_DUNGEON' || result.events.some(entry => entry.type === 'QuestExpired'))) notify(event.text)
    return { ok: true }
  }, [notify, persist, setState])

  const fighting = Boolean(game?.combat)
  const awaitingGuards = Boolean(game?.guard?.awaitingDecision)
  useEffect(() => {
    if (!fighting || awaitingGuards || overlay) return
    const timer = window.setInterval(() => {
      const battle = gameRef.current?.combat
      if (!document.hidden && battle && battle.readyQueue.length === 0) send({ type: 'COMBAT_TICK' })
    }, BALANCE.combat.tickMs)
    return () => window.clearInterval(timer)
  }, [fighting, awaitingGuards, overlay, send])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), toast.error ? 5200 : 3600)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (volume <= 0) return
    const play = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('button:not(:disabled)')) return
      try {
        const context = sound.current ??= new AudioContext()
        if (context.state === 'suspended') void context.resume()
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        const now = context.currentTime
        oscillator.type = 'sine'
        oscillator.frequency.setValueAtTime(330, now)
        oscillator.frequency.exponentialRampToValueAtTime(220, now + 0.07)
        gain.gain.setValueAtTime(volume * 0.0009, now)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09)
        oscillator.connect(gain).connect(context.destination)
        oscillator.start(now)
        oscillator.stop(now + 0.1)
      } catch { /* The game is playable on browsers without Web Audio. */ }
    }
    document.addEventListener('click', play)
    return () => document.removeEventListener('click', play)
  }, [volume])

  const load = (state: GameState) => {
    setDeferredBirth(undefined)
    setTraitNotices([])
    setState(state)
    setSelected(state.location.nodeId)
    go('town')
    notify('已读取存档。')
  }
  const continueGame = async () => {
    const slots = await browserListSaves()
    const record = slots.find(slot => slot.slot === 'auto' && slot.file) ?? slots.find(slot => slot.file)
    if (!record?.file) { setOverlay('saves'); return }
    load(record.file.state)
  }
  const create = (options: CreateOptions) => {
    try {
      const state = newGame(options)
      setTraitNotices([])
      setDeferredBirth(undefined)
      setState(state)
      setSelected(state.location.nodeId)
      persist(state)
      setOverlay(null)
      go('town')
    } catch (error) { notify(error instanceof Error ? error.message : '创建角色失败。', true) }
  }
  const menu = () => {
    setState(null)
    setSelected('home')
    setOverlay(null)
    go('world')
  }
  const newborn = game && !game.ending && !game.combat && !game.guard && !overlay && isSafeToSave(game) ?
    currentChildren(game).find(child => child.upbringing?.needsName && game.worldHour < adulthoodHour(child) && child.birthHour !== deferredBirth) : undefined
  const title = game?.ending ? '人生结局' : awaitingGuards ? '卫兵拦截' : game?.combat ? '指令战斗' : page === 'world' ? '世界地图' :
    page === 'affairs' ? '世界时局' : page === 'town' ? (game?.location.floor ? town(game).name : '当前地点') : FACILITY_NAMES[page]
  const active = game ? Object.values(game.quests).filter(activeQuest).length : 0
  const date = calendar(game?.worldHour ?? 0)
  const route = overlay === 'travel' && game ? travelQuote(game, selected) : null
  const activeFacility = page !== 'world' && page !== 'town' && page !== 'party' && page !== 'journal' && page !== 'affairs'
  const closedFacility = game && activeFacility ? facilityUnavailable(game, game.location.nodeId, page) : undefined
  const hasAffairs = Boolean(game?.politics || game?.worldSimulation)
  const locate = (id: string, intel?: IntelPin) => { setSelected(id); go('world', intel) }
  const subtitle = game?.ending ? dateText(game.ending.hour) :
    game?.combat && game.travel?.meeting ? `${worldNode(game, game.travel.meeting.from).name} → ${worldNode(game, game.travel.meeting.to).name} · ATB 等待模式` :
    game?.combat ? `${town(game).name} · ATB 等待模式` :
    page === 'world' && game?.world ? `${WORLD_SIZE_NAME[game.world.size]}随机世界 · 种子 ${game.world.worldSeed}` :
    page === 'world' ? Object.values(REGIONS).map(region => region.name).join(' · ') :
    page === 'affairs' ? '各地公告、战争、国家与组织' :
    page === 'journal' ? `${active} 项进行中的委托` :
    page === 'party' && game ? `${game.partyIds.length + 1} 位固定队员${questGuests(game).length ? ` · ${questGuests(game).length} 位临时同行者` : ''}` :
    game ? REGION_NAME[town(game).region] : ''

  return <div className="app-shell">
    <header className="app-header">
      <div className="header-inner">
        <button className="brand" onClick={() => { if (game && !game.ending) setOverlay('menu'); else menu() }} aria-label="无尽旅途主菜单">
          <span className="brand-mark"><Compass size={28} strokeWidth={1.25} /></span>
          <span><strong>无尽旅途</strong><small>冒险者的一生</small></span>
        </button>
        <nav className="main-nav" data-world-affairs={hasAffairs} aria-label="游戏导航">{NAV.filter(item => hasAffairs || item.id !== 'affairs').map(({ id, Icon, title }) => {
          const current = page === id || (id === 'town' && activeFacility)
          const blocked = (!game && id !== 'world') || fighting || Boolean(game?.ending) || (id === 'town' && (game?.location.kind === 'travel' || Boolean(game?.guard)))
          return <button key={id} type="button" aria-current={current ? 'page' : undefined} disabled={blocked}
            title={blocked ? (!game ? '开始旅程后可使用' : '请先处理当前事件') : undefined}
            className={current ? 'nav-item current' : 'nav-item'} onClick={() => go(id)}><Icon size={17} strokeWidth={1.7} /><span>{title}</span>{id === 'journal' && active > 0 && <b>{active}</b>}</button>
        })}</nav>
        <div className="header-tools">
          <button className="icon-button" aria-label="存档与读取" title="存档与读取" onClick={() => setOverlay('saves')}><Save size={19} strokeWidth={1.65} /></button>
          <button className="icon-button" aria-label="设置" title="设置" onClick={() => setOverlay('settings')}><Settings2 size={19} strokeWidth={1.65} /></button>
        </div>
      </div>
    </header>

    <main className="app-main">
      <div className="page-heading">
        <div>
          {activeFacility && game && !game.combat && !game.ending ?
            <button className="heading-back" onClick={() => go('town')}><ArrowLeft size={14} /> {town(game).name}</button> :
            <div className="heading-back"><Compass size={14} /> {game?.ending ? '冒险者的一生' : game?.combat ? '遭遇' : '艾尔岚大陆'}</div>}
          <h1>{title}</h1><p>{subtitle}</p>
        </div>
        <div className="world-hud">
          <span><CalendarDays size={18} strokeWidth={1.6} /><span><small>旅历</small><b>{game ? `${date.year} 年 ${date.month} 月 ${date.day} 日` : '尚未启程'}</b></span></span>
          {game ? <><span><Hourglass size={17} strokeWidth={1.6} /><span><small>年龄</small><b>{age(game)} 岁</b></span></span><span><Coins size={18} strokeWidth={1.6} /><span><small>{page === 'shop' || page === 'blackmarket' ? '主角金币' : '个人金币'}</small><b className="warm">{game.gold} G</b></span></span></> :
            <span><MapPin size={18} strokeWidth={1.6} /><span><small>起始地点</small><b>溪桥村</b></span></span>}
        </div>
      </div>

      {game && !game.combat && !game.guard && game.location.kind !== 'travel' && traitNotices.length > 0 &&
        <aside className="trait-notice" role="status">
          <p>{traitNotices[0]}</p>
          <button className="text-button" type="button" onClick={() => setTraitNotices(q => q.slice(1))}>
            {traitNotices.length > 1 ? `下一条（余 ${traitNotices.length - 1}）` : '知道了'}
          </button>
        </aside>}
      {game?.settings.expandedArsenal === false && !game.ending && !game.combat && !overlay && (page === 'world' || page === 'town') &&
        <ArsenalNotice state={game} send={send} />}
      {game?.settings.worldFallback && !game.ending && !game.combat && (page === 'town' || page === 'world') &&
        <p className="world-fallback" role="status">这个种子的随机地图未通过验证，旅途已在经典地图开始。</p>}
      {game?.ending ? <Ending state={game} send={send} menu={menu} saves={() => setOverlay('saves')} create={() => setOverlay('create')} /> :
        awaitingGuards && game ? <TownFines state={game} send={send} /> :
        game?.combat ? <BattleScreen state={game} send={send} /> :
        page === 'world' || !game ? <>
          <Atlas state={game} selected={selected} select={setSelected} intel={mapIntel} begin={() => setOverlay('create')} continueGame={hasSave ? continueGame : undefined}
            send={send} visit={() => go('town')} confirmTravel={id => { setSelected(id); setOverlay('travel') }} />
          <Chronicle state={game} openParty={() => go('party')} openJournal={() => go('journal')} />
        </> : page === 'town' ? <>
          <LocalScreen state={game} send={send} open={go} goMap={() => go('world')} goAffairs={() => go('affairs')} retire={() => setOverlay('retire')} modal={Boolean(overlay)} />
          {game.location.kind === 'town' && <Chronicle state={game} openParty={() => go('party')} openJournal={() => go('journal')} />}
        </> : page === 'affairs' ? <WorldAffairs state={game} send={send} locate={locate} /> :
          closedFacility ? <section className="journal-card world-panel"><h2>设施暂停服务</h2><p>{closedFacility}</p><button className="secondary" onClick={() => go('town')}>查看当前地点</button></section> :
            <Facilities key={page} state={game} screen={page} send={send} onLocate={locate} onLeave={() => go('town')} />}
      <footer className="app-footer"><span><Compass size={15} /> 无尽旅途 · v{version}</span><button className="text-button" onClick={() => setOverlay('saves')}>{game && isSafeToSave(game) ? '存档与读取' : '管理存档'} <ChevronRight size={14} /></button></footer>
    </main>

    {game && newborn && <Modal key={newborn.id} title={currentChildren(game).filter(child => child.birthHour === newborn.birthHour).length === 2 ? '双胞胎降生' : '家中添丁'}
      onClose={() => setDeferredBirth(newborn.birthHour)}>
      <div className="facility-panel dynasty-birth">
        <p className="facility-meta">{dateText(newborn.birthHour, true)} · {worldNode(game, newborn.homeNodeId).name}</p>
        <DescendantCard child={newborn} state={game} send={send} />
        <button type="button" className="text-button" onClick={() => setDeferredBirth(newborn.birthHour)}>稍后在住宅取名</button>
      </div>
    </Modal>}
    {overlay === 'create' && <Modal title="创建冒险者" wide onClose={() => setOverlay(null)}><Create create={create} replacingAuto={hasSave} /></Modal>}
    {overlay === 'saves' && <Modal title="存档与读取" wide onClose={() => setOverlay(null)}><Saves state={game} load={load} saved={() => setHasSave(true)} close={() => setOverlay(null)} /></Modal>}
    {overlay === 'settings' && <Modal title="设置" onClose={() => setOverlay(null)}>
      <div className="settings-body">
        <label className="field"><span><Volume2 size={17} /> 音量 <b>{volume}%</b></span><input type="range" min="0" max="100" value={volume} onChange={event => {
          const value = Number(event.target.value)
          setVolume(value)
          try { localStorage.setItem('odyssey-volume', String(value)) } catch { /* Continue without storing preferences. */ }
        }} /></label>
        <div className="control-help"><CircleHelp size={18} /><p>在迷宫中用方向键或 WASD 移动，按 E 或空格互动。触屏可用方向按钮。战斗在角色待命或应用切到后台时暂停。</p></div>
        {game && !game.ending && <label className="battle-setting">
          <input type="checkbox" checked={game.settings.permadeath} disabled={Boolean(game.combat || game.guard || game.travel)} onChange={event => send({ type: 'SET_PERMADEATH', enabled: event.target.checked })} />
          <span>允许旅伴在战斗中永久阵亡</span>
        </label>}
        {game && !game.ending && (game.settings.expandedArsenal === false ? <ArsenalNotice state={game} send={send} /> :
          <p className="safe">P2 扩展战斗已启用。</p>)}
        <button className="secondary" onClick={() => setOverlay(null)}>完成</button>
      </div>
    </Modal>}
    {overlay === 'travel' && game && route && <Modal title={`前往${worldNode(game, selected).name}`} onClose={() => setOverlay(null)}>
      <div className="confirm-body">
        <p>{route.path.map(id => worldNode(game, id).name).join(' → ')}</p>
        <p>预计 {durationText(route.hours)}，旅费每人 {travelFeeText(route)}{route.borderGold > 0 && `，入境税 ${route.borderGold} G`}，总计 {route.gold} G。</p>
        {route.minPerPersonGold !== route.maxPerPersonGold &&
          <p>个人旅费 · {route.expenses.map(row => row.name + ' ' + row.gold + ' G').join('、')}</p>}
        <p>途中至少遇敌一次的概率为 {Math.round(route.risk * 100)}%。
          {route.navigation !== 0 && `已计入队伍特质，单段风险修正 ${route.navigation > 0 ? '+' : ''}${route.navigation}%（最高 ${Math.round(BALANCE.travel.partyRiskLimit * 100)}%）。`}</p>
        <p>预计抵达 {dateText(game.worldHour + route.hours, true)}。</p>
        {route.path.slice(1).map((id, index) => {
          const border = borderQuote(game, route.path[index], id)
          if (!border.country || (!border.duty && !border.blocked && !border.contraband.length)) return null
          return <p key={`${route.path[index]}:${id}`} className={border.blocked || border.contraband.length || !border.affordable ? 'danger' : 'warm'}>
            入境{border.country.name}{border.duty > 0 ? ` · 每人关税 ${border.perPersonDuty} G` : ''}{border.blocked ? ` · ${border.blocked}` : ''}
            {!border.affordable && ' · 有队员目前付不起关税'}
            {border.contraband.length > 0 && ` · 禁物 ${border.contraband.map(itemId => ITEMS[itemId].name).join('、')}`}</p>
        })}
        {deadlineConflicts(game, route.hours).map(quest => <p key={quest.id} className="danger">可能错过「{quest.title}」的截止时间。</p>)}
        {route.blocked && <p className="danger">{route.blocked}</p>}
        <div className="card-actions"><button className="primary" disabled={Boolean(route.blocked)} onClick={() => { setOverlay(null); send({ type: 'TRAVEL_TO', nodeId: selected }) }}>确认出发 <ArrowRight size={16} /></button><button className="secondary" onClick={() => setOverlay(null)}>取消</button></div>
      </div>
    </Modal>}
    {overlay === 'retire' && game && <Modal title="结束冒险" onClose={() => setOverlay(null)}>
      <div className="confirm-body"><p>确定在{town(game).name}退休？本次人生将结束，你可以阅读传记，或载入单独的旧档。</p>
        {game.dynasty.pregnancy && <p className="danger">家中有预产期为{dateText(game.dynasty.pregnancy.dueHour, true)}的孩子。现在退休，未出生的孩子无法接任。</p>}
        <div className="card-actions"><button className="primary" onClick={() => { setOverlay(null); send({ type: 'RETIRE' }) }}>确认退休</button><button className="secondary" onClick={() => setOverlay(null)}>继续冒险</button></div></div>
    </Modal>}
    {overlay === 'menu' && <Modal title="返回主菜单" onClose={() => setOverlay(null)}>
      <div className="confirm-body"><p>未保存的进度将丢失。可在存档菜单中读取最近的安全存档。</p>
        <div className="card-actions"><button className="primary" onClick={menu}>返回主菜单</button><button className="secondary" onClick={() => setOverlay(null)}>继续游戏</button></div></div>
    </Modal>}
    {toast && <div className={toast.error ? 'toast error' : 'toast'} role="status">{toast.error ? <Shield size={17} /> : <Check size={17} />}<span>{toast.text}</span><button className="icon-button" aria-label="关闭消息" onClick={() => setToast(null)}><X size={16} /></button></div>}
  </div>
}
