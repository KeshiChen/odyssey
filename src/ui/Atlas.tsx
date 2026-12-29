import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowDownLeft, ArrowRight, Castle, Compass, Flag, MapPin, Minus, Mountain, Plus, Route,
  Scan, Shield, TentTree, Timer, TriangleAlert,
} from 'lucide-react'
import { ENEMIES, REGIONS } from '../content/catalog'
import { detentionHours } from '../core/game'
import { clamp, dateText, deadlineConflicts, durationText, REGION_NAME } from '../core/shared'
import type { Dispatch, GameState, IntelPin, Region, WorldNode } from '../core/types'
import { peacefulPassage, travelQuote } from '../systems/travel'
import { fineCost, wantedAt } from '../systems/law'
import { countryAt } from '../systems/politics'
import { townConditions } from '../systems/world-events'
import { worldEdges, worldNode, worldNodes, worldShortestPath } from '../world/access'
import type { WorldSnapshot } from '../world/world-types'
import { terrainArt } from './terrain-art'
import { NpcName } from './NpcName'
import { intelLocation } from './Intelligence'
import { RoadEncounter } from './RoadEncounter'
import { MerchantEncounter } from './PrivateTrade'

export const art = {
  map: '/art/map.webp',
  continent: '/art/atlas-p2.webp',
  home: '/art/home.webp',
  ruin: '/art/ruins.webp',
  west: '/art/west.webp',
  coast: '/art/coast.webp',
  south: '/art/south.webp',
  southDungeon: '/art/south-dungeon.webp',
}

export function nodeArt(node: WorldNode) {
  if (node.region === 'south') return node.kind === 'dungeon' ? art.southDungeon : art.south
  if (node.kind === 'dungeon') return art.ruin
  if (node.region === 'west') return art.west
  if (node.region === 'coast') return art.coast
  return node.id === 'home' || node.id === 'oak' ? art.home : art.map
}

export function PlaceIcon({ node, size = 16 }: { node: WorldNode; size?: number }) {
  const Icon = node.kind === 'dungeon' ? Mountain : Castle
  return <Icon size={size} strokeWidth={1.65} />
}

interface MapFrame { x: number; y: number; width: number; height: number }

const CONTINENT: MapFrame = { x: 0, y: 0, width: 1000, height: 1000 }
const CLASSIC_WORLD = {}
const TERRAIN_NAME = {
  water: '水域', river: '河流', plain: '平原', forest: '森林', mountain: '山地', desert: '荒漠',
}
const CLIMATE_NAME = { temperate: '温带', cold: '寒带', maritime: '海洋性', arid: '干旱' }
const SETTLEMENT_NAME = { village: '村落', town: '市镇', city: '城市', port: '港口', miningTown: '矿镇' }

function regionFrame(nodes: WorldNode[]): MapFrame {
  if (!nodes.length) return CONTINENT
  const x = Math.max(0, Math.min(...nodes.map(node => node.x)) - 65)
  const y = Math.max(0, Math.min(...nodes.map(node => node.y)) - 58)
  const right = Math.min(1000, Math.max(...nodes.map(node => node.x)) + 65)
  const bottom = Math.min(1000, Math.max(...nodes.map(node => node.y)) + 58)
  return { x, y, width: right - x, height: bottom - y }
}

function GeneratedTerrain({ terrain, frame }: { terrain: WorldSnapshot['terrain']; frame: MapFrame }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const raster = terrainArt(terrain)
    const paint = () => {
      const scale = Math.min(3, Math.max(1.5, devicePixelRatio * 1.5))
      canvas.width = canvas.clientWidth * scale
      canvas.height = canvas.clientHeight * scale
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.drawImage(raster, frame.x / 1000 * raster.width, frame.y / 1000 * raster.height,
        frame.width / 1000 * raster.width, frame.height / 1000 * raster.height, 0, 0, canvas.width, canvas.height)
    }
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    paint()
    return () => observer.disconnect()
  }, [terrain, frame])
  return <canvas className="map-tile atlas-terrain" ref={ref} aria-hidden="true" />
}

function Roads({ state, path, frame, region, intel }: Pick<Props, 'state' | 'intel'> & {
  path: string[]; frame: MapFrame; region: Region | 'all'
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const paint = () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      const scale = Math.min(devicePixelRatio, 2)
      canvas.width = width * scale
      canvas.height = height * scale
      ctx.scale(scale, scale)
      ctx.lineCap = 'round'
      const graph = state ?? CLASSIC_WORLD
      const roads = worldEdges(graph)
      for (const road of roads) {
        const a = worldNode(graph, road.a)
        const b = worldNode(graph, road.b)
        const ferry = 'mode' in road && road.mode === 'ferry'
        const crossBorder = state?.politics && countryAt(state, a.id)?.id !== countryAt(state, b.id)?.id
        const first = path.indexOf(a.id)
        const selected = first !== -1 && (path[first + 1] === b.id || path[first - 1] === b.id)
        const reported = (intel?.nodeId === a.id && intel.nextNodeId === b.id) ||
          (intel?.nodeId === b.id && intel.nextNodeId === a.id)
        if (region !== 'all' && a.region !== region && b.region !== region && !selected) continue
        ctx.beginPath()
        ctx.moveTo(width * (a.x - frame.x) / frame.width, height * (a.y - frame.y) / frame.height)
        ctx.lineTo(width * (b.x - frame.x) / frame.width, height * (b.y - frame.y) / frame.height)
        if (reported) {
          ctx.lineWidth = 5
          ctx.strokeStyle = '#74e5c9'
          ctx.setLineDash([])
          ctx.stroke()
          if (!selected) continue
        }
        ctx.lineWidth = selected ? 2.5 : 1.55
        ctx.strokeStyle = selected ? '#ebc981' : ferry ? '#a6dddd' : crossBorder ? '#eead82' : 'rgba(232, 216, 175, .63)'
        ctx.setLineDash(selected ? [7, 5] : ferry ? [2, 6] : crossBorder ? [6, 3] : [3, 6])
        ctx.shadowColor = '#16201b'
        ctx.shadowBlur = 3
        ctx.stroke()
      }
    }
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    paint()
    return () => observer.disconnect()
  }, [state, path, frame, region, intel])
  return <canvas ref={ref} className="map-roads" aria-hidden="true" />
}

interface Props {
  state: GameState | null
  intel?: IntelPin
  selected: string
  select: (id: string) => void
  begin: () => void
  continueGame?: () => void
  send: Dispatch
  visit: () => void
  confirmTravel: (target: string) => void
}

export function travelFeeText({ minPerPersonGold: min, maxPerPersonGold: max }: NonNullable<ReturnType<typeof travelQuote>>) {
  return min === max ? `${min} G` : `${min}～${max} G`
}

function TravelCard({ state, send }: { state: GameState; send: Dispatch }) {
  const trip = state.travel!
  const next = trip.segments[trip.edgeIndex]
  const place = worldNode(state, next.to)
  const origin = worldNode(state, next.from)
  const passage = peacefulPassage(state, next.encounter)
  const fee = passage.grain ? '1 份谷物' : `${passage.gold} G`
  if (state.guard) {
    const guarded = state.guard.to ?? place.id
    const jurisdiction = state.guard.countryId ? state.politics?.countries[state.guard.countryId] : countryAt(state, guarded)
    const fine = fineCost(state, state.guard.region, guarded, state.guard.countryId)
    const detain = detentionHours(state)
    return <div className="journey-card">
      <div className="card-kicker danger"><Shield size={14} /> 卫兵拦截 · {state.guard.count} 名</div>
      <h2>{place.name}</h2>
      <p>你在{jurisdiction?.name ?? REGION_NAME[state.guard.region]}的通缉值为 {wantedAt(state, guarded, state.guard.countryId)}。缴清罚款和债务后才能通行。</p>
      <button className="primary wide" disabled={state.gold < fine} title={state.gold < fine ? '金币不足' : undefined} onClick={() => send({ type: 'PAY_FINE' })}>缴纳罚款 · {fine} G</button>
      <button className="secondary wide" onClick={() => send({ type: 'RETREAT_TRAVEL' })}>返回{origin.name} · {durationText(next.elapsed)}</button>
      <details className="guard-options">
        <summary>接受拘押或反抗</summary>
        <p>拘押会推进时间并清除当地通缉。胜过卫兵后可以入城，当地通缉会增加。</p>
        {deadlineConflicts(state, detain).length > 0 && <p className="danger">拘押会让进行中的委托过期。</p>}
        <div className="card-actions">
          <button className="secondary" onClick={() => send({ type: 'GUARD_DETENTION' })}>接受拘押 · {durationText(detain)}</button>
          <button className="secondary" onClick={() => send({ type: 'GUARD_BATTLE' })}>对抗卫兵</button>
        </div>
      </details>
    </div>
  }
  if (trip.paused === 'npc' && trip.meeting) {
    return <RoadEncounter key={trip.meeting.id} state={state} send={send} />
  }
  if (trip.paused === 'merchant' && trip.merchant) {
    return <MerchantEncounter key={trip.merchant.id} state={state} send={send} />
  }
  if (trip.paused === 'encounter') {
    return <div className="journey-card">
      <div className="card-kicker danger"><TriangleAlert size={14} /> 路途遭遇</div>
      <h2>{origin.name} → {place.name}</h2>
      <p>路过半程时遇到{next.encounter.map(id => ENEMIES[id].name).join('、')}。走完此段还需 {durationText(next.hours - next.elapsed)}。</p>
      <button className="primary wide" onClick={() => send({ type: 'CONTINUE_TRAVEL' })}>迎战 <ArrowRight size={16} /></button>
      <button className="secondary wide" disabled={!passage.affordable} title={passage.affordable ? undefined : '有人付不起自己的份额'}
        onClick={() => send({ type: 'PEACE_TRAVEL' })}>和平通行 · {fee}</button>
      {!passage.grain && <p>通行费由正式队员分担。{!passage.affordable && '有人付不起自己的份额。'}</p>}
      <button className="text-button" onClick={() => send({ type: 'RETREAT_TRAVEL' })}><ArrowDownLeft size={15} /> 折返{origin.name} · {durationText(next.elapsed)}</button>
    </div>
  }
  if (trip.paused === 'town') {
    const remaining = trip.segments.slice(trip.edgeIndex + 1)
    return <div className="journey-card compact">
      <div className="card-kicker"><Flag size={14} /> 中途停靠</div>
      <h3>前往{worldNode(state, trip.path.at(-1)!).name}</h3>
      <p>剩余 {remaining.length} 段，预计 {durationText(remaining.reduce((sum, edge) => sum + edge.hours, 0))}。</p>
      <div className="card-actions"><button className="primary" onClick={() => send({ type: 'CONTINUE_TRAVEL' })}>继续旅行</button><button className="secondary" onClick={() => send({ type: 'RETREAT_TRAVEL' })}>结束路线</button></div>
    </div>
  }
  return null
}

interface MapView { zoom: number; x: number; y: number }
interface MapDrag {
  pointerId: number
  x: number
  y: number
  start: MapView
  moved: boolean
}

const FIT_MAP: MapView = { zoom: 1, x: 0, y: 0 }

function boundMap(zoom: number, x: number, y: number): MapView {
  return { zoom, x: clamp(x, 1 - zoom, 0), y: clamp(y, 1 - zoom, 0) }
}

function MapViewport({ state, current, selected, select, path, region, nodes, frame, intel }: Pick<Props, 'state' | 'selected' | 'select' | 'intel'> & {
  current: string; path: string[]; region: Region | 'all'; nodes: WorldNode[]; frame: MapFrame
}) {
  const [view, setView] = useState(FIT_MAP)
  const [grabbing, setGrabbing] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<MapDrag | null>(null)
  const suppressClick = useRef(false)
  const zoomed = view.zoom > 1
  const generated = Boolean(state?.world)
  const maxZoom = generated ? 4 : 2.5
  const [bounds, setBounds] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = viewport.current
    if (!element || !generated) return
    const observer = new ResizeObserver(([{ contentRect }]) => {
      setBounds({ width: contentRect.width, height: contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [generated])

  // Limit hit areas by the nearest pin, then grow them as zoom creates more room.
  const markers = useMemo(() => {
    if (!generated || !bounds.width || !bounds.height) return []
    const width = bounds.width * view.zoom / frame.width
    const height = bounds.height * view.zoom / frame.height
    return nodes.map(point => {
      const clearance = Math.min(...nodes.map(other => point === other ? Infinity :
        Math.max(Math.abs(point.x - other.x) * width, Math.abs(point.y - other.y) * height)))
      const edge = 2 * Math.min((point.x - frame.x) * width, (frame.x + frame.width - point.x) * width,
        (point.y - frame.y) * height, (frame.y + frame.height - point.y) * height)
      const hit = Math.min(42, edge - 1, clearance * 1.4)
      const pin = Math.min(hit, region === 'all' && !zoomed ? 22 : 29, clearance * .92)
      return { hit, pin }
    })
  }, [bounds, generated, frame, nodes, region, view.zoom, zoomed])

  function zoomBy(step: number) {
    setView(previous => {
      const zoom = clamp(previous.zoom + step, 1, maxZoom)
      const ratio = zoom / previous.zoom
      return boundMap(zoom, 0.5 + (previous.x - 0.5) * ratio, 0.5 + (previous.y - 0.5) * ratio)
    })
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    suppressClick.current = false
    if (zoomed) drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: view, moved: false }
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current
    if (!active || active.pointerId !== event.pointerId) return
    const dx = event.clientX - active.x
    const dy = event.clientY - active.y
    const { clientWidth, clientHeight } = event.currentTarget
    if (!clientWidth || !clientHeight) return
    if (!active.moved) {
      if (Math.hypot(dx, dy) < 6) return
      event.currentTarget.setPointerCapture(event.pointerId)
      active.moved = true
      suppressClick.current = true
      setGrabbing(true)
    }
    setView(boundMap(active.start.zoom, active.start.x + dx / clientWidth, active.start.y + dy / clientHeight))
  }

  function stopDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    setGrabbing(false)
  }

  function finishPointer(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current
    // A browser may suppress the synthetic click for a tap made just after a drag.
    if (event.pointerType === 'touch' && active?.pointerId === event.pointerId && !active.moved) {
      const target = (event.target as Element).closest<HTMLButtonElement>('.map-node')
      if (target?.dataset.node) {
        select(target.dataset.node)
        suppressClick.current = true
      }
    }
    stopDrag(event)
  }

  return <div className="atlas-stage" data-overview={region === 'all'} data-generated={generated}>
    <div ref={viewport} className={`atlas-land${zoomed ? ' is-zoomed' : ''}${grabbing ? ' is-grabbing' : ''}`}
      onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={finishPointer} onPointerCancel={stopDrag}
      onPointerLeave={event => { if (!drag.current?.moved) stopDrag(event) }}
      onLostPointerCapture={event => { if (event.target === event.currentTarget) stopDrag(event) }}
      onClickCapture={event => {
        if (suppressClick.current && event.detail > 0) {
          event.preventDefault()
          event.stopPropagation()
        }
        suppressClick.current = false
      }}>
      <div className="atlas-artwork" style={{ transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.zoom})`, transformOrigin: '0 0' }}>
        {state?.world ? <GeneratedTerrain terrain={state.world.terrain} frame={frame} /> :
          <img className="map-tile" src={art.continent} alt="" draggable="false" style={region === 'all' ? undefined : {
          left: `${-frame.x / frame.width * 100}%`, top: `${-frame.y / frame.height * 100}%`,
          width: `${100000 / frame.width}%`, height: `${100000 / frame.height}%`, objectFit: 'fill',
        }} />}
        <div className="map-shade" />
        <Roads state={state} path={path} frame={frame} region={region} intel={intel} />
        {!state?.world && region === 'all' && Object.values(REGIONS).map(area => <span key={area.id} className={`region-label region-${area.id}`}>{area.name}</span>)}
        {nodes.map((point, index) => {
          const onCurrent = point.id === current && state?.location.kind !== 'travel'
          const reported = point.id === intel?.nodeId || point.id === intel?.nextNodeId
          const x = (point.x - frame.x) / frame.width
          const y = (point.y - frame.y) / frame.height
          const marker = markers[index]
          const across = view.x + view.zoom * x
          return <button type="button" key={point.id} data-node={point.id} data-region={point.region} data-label-side={x > .72 ? 'left' : 'right'}
            data-anchor={across < .18 ? 'start' : across > .82 ? 'end' : undefined}
            data-above={view.y + view.zoom * y > .83}
            className={['map-node', point.kind, selected === point.id ? 'selected' : '', onCurrent ? 'here' : '', reported ? 'reported' : ''].join(' ')}
            style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: marker?.hit, height: marker?.hit,
              transform: marker && `translate(-50%, -50%) scale(${1 / view.zoom})` }}
            aria-label={point.name} aria-pressed={selected === point.id} onClick={() => select(point.id)}
            onFocus={event => {
              if (!zoomed || !event.currentTarget.matches(':focus-visible')) return
              const visible = viewport.current?.getBoundingClientRect()
              if (!visible) return
              const marker = event.currentTarget.getBoundingClientRect()
              if (marker.left < visible.left || marker.right > visible.right || marker.top < visible.top || marker.bottom > visible.bottom) {
                setView(boundMap(view.zoom, 0.5 - view.zoom * x, 0.5 - view.zoom * y))
              }
            }}>
            <span className="node-pin" style={marker && { width: marker.pin, height: marker.pin }}>
              {(!marker || marker.pin >= 11) && <PlaceIcon node={point} size={16} />}
            </span>
            <span className="node-name">{point.name}{state && wantedAt(state, point.id) >= 20 && <i className="wanted-dot" title="通缉" />}</span>
          </button>
        })}
      </div>
      <div className="map-inset" aria-hidden="true" />
      {!generated && <div className="map-title"><span>{region === 'all' ? '艾尔岚大陆' : REGION_NAME[region]}</span><small>{zoomed ? '拖动查看地图' : '放大后可拖动'}</small></div>}
      {!generated && <div className="compass-rose" aria-hidden="true">
        <b>N</b><div><span>W</span><Compass size={43} strokeWidth={1} /><span>E</span></div><span>S</span>
      </div>}
    </div>
    <div className="map-zoom" role="group" aria-label="地图缩放">
      <button type="button" aria-label="放大地图" title="放大地图" disabled={view.zoom >= maxZoom} onClick={() => zoomBy(generated ? 0.5 : 0.25)}><Plus size={17} /></button>
      {generated && <small>{view.zoom * 100}% · {zoomed ? '拖动查看' : '放大后可拖动'}</small>}
      <button type="button" aria-label="缩小地图" title="缩小地图" disabled={!zoomed} onClick={() => zoomBy(generated ? -0.5 : -0.25)}><Minus size={17} /></button>
      <button type="button" aria-label="查看全图" title="查看全图" disabled={!zoomed} onClick={() => setView(FIT_MAP)}><Scan size={17} /></button>
    </div>
  </div>
}

export function Atlas({ state, selected, select, begin, continueGame, send, visit, confirmTravel, intel }: Props) {
  const graph = state ?? CLASSIC_WORLD
  const current = worldNode(graph, state?.location.nodeId ?? 'home')
  const node = worldNode(graph, selected) ?? current
  const locations = Object.values(worldNodes(graph))
  const maxDanger = Math.max(3, ...locations.map(place => place.danger))
  const [region, setRegion] = useState<Region | 'all'>(() => {
    if (intel?.nextNodeId && worldNode(graph, intel.nextNodeId).region !== node.region) return 'all'
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches ? node.region : 'all'
  })
  const mapNodes = region === 'all' ? locations : locations.filter(place => place.region === region)
  const frame = region === 'all' ? CONTINENT : regionFrame(mapNodes)
  const currentSelected = node.id === current.id
  const travelPlan = state ? travelQuote(state, node.id) : null
  const plan = state ? travelPlan : worldShortestPath(graph, current.id, node.id)
  const trip = state?.travel
  const routePath = trip ? trip.path.slice(trip.paused === 'town' ? trip.edgeIndex + 1 : trip.edgeIndex) : plan?.path ?? []
  const onRoad = state?.location.kind === 'travel' || Boolean(state?.guard)
  const insideDungeon = state?.location.kind === 'dungeon' && Boolean(state.location.floor)
  const conflicts = state && plan ? deadlineConflicts(state, plan.hours) : []
  const wanted = state ? wantedAt(state, node.id) : 0
  const country = state && countryAt(state, node.id)
  const conditions = state && townConditions(state, node.id)
  const terrain = state?.world?.terrain.nodes[node.id]
  const restricted = travelPlan?.blocked
  return <div className="atlas-layout" data-meeting={trip?.paused === 'npc' || trip?.paused === 'merchant' || undefined}>
    <section className="atlas-panel" aria-label={state?.world ? '随机世界旅行地图' : '艾尔岚大陆旅行地图'}>
      <div className="atlas-regions" role="group" aria-label="地图区域">
        <button type="button" aria-pressed={region === 'all'} onClick={() => setRegion('all')}>全域</button>
        {Object.values(REGIONS).map(area => <button type="button" key={area.id} aria-pressed={region === area.id} onClick={() => setRegion(area.id as Region)}>{area.name}</button>)}
      </div>
      {intel && state && <div className="map-intel" role="status">
        <strong><MapPin size={15} aria-hidden="true" /> <NpcName name={intel.name} wanted={!!intel.wanted} /> · 最后已知位置 {intelLocation(state, intel)}</strong>
        <span>情报获取日期 {dateText(intel.hour, true)}</span>
        {intel.nodeId && intel.nextNodeId && !onRoad && <div className="map-pursuit">
          <span>选择路段端点规划行程。旅人可能已离开，能否相遇取决于双方的行程。</span>
          {[intel.nodeId, intel.nextNodeId].map(id => <button type="button" key={id} aria-pressed={id === node.id}
            onClick={() => { select(id); if (region !== 'all') setRegion(worldNode(graph, id).region) }}>
            {worldNode(graph, id).name}
          </button>)}
        </div>}
      </div>}
      <MapViewport key={region} state={state} current={current.id} selected={node.id} select={select} path={routePath} region={region} nodes={mapNodes} frame={frame} intel={intel} />
      <div className="map-legend">
        <span><i className="legend-current" /> 当前位置</span>
        <span><Castle size={14} /> 城镇</span>
        <span><Mountain size={14} /> 迷宫</span>
        <span><i className="legend-road" /> 可通行道路</span>
        {state?.world && <span><i className="legend-road world-ferry" /> 渡船</span>}
        {state?.politics && <span><i className="legend-road world-border" /> 跨境陆路</span>}
        {state && <span className="visited-number">已探索 {state.discovered.length} / {locations.length}</span>}
      </div>
    </section>
    <aside className="atlas-aside" aria-label="地点信息">
      <details className="place-directory">
        <summary><Compass size={15} /> 按地区浏览地点</summary>
        <div className="directory-grid">{Object.values(REGIONS).map(area => <section key={area.id}>
          <h3>{area.name}</h3>
          {locations.filter(place => place.region === area.id).map(place => <button type="button" key={place.id} aria-current={place.id === node.id ? true : undefined} onClick={() => { select(place.id); if (region !== 'all') setRegion(place.region) }}>
            <PlaceIcon node={place} size={14} /> {place.name}
          </button>)}
        </section>)}</div>
      </details>
      {state && onRoad && state.travel ? <TravelCard state={state} send={send} /> : <div className="place-card">
        <div className={`place-picture ${node.id}`}>
          <img src={nodeArt(node)} alt="" />
          <span className="place-tag">{currentSelected ? <><MapPin size={12} /> {state ? '当前位置' : '旅程起点'}</> :
            <><PlaceIcon node={node} size={13} /> {terrain?.settlement ? SETTLEMENT_NAME[terrain.settlement] : node.kind === 'town' ? '城镇' : '地下迷宫'}</>}</span>
        </div>
        <div className="place-body">
          <div className="place-name"><h2>{node.name}</h2>{wanted >= 20 && <span className="danger"><Shield size={15} /> 通缉 {wanted}</span>}</div>
          <p>{node.description}</p>
          <dl className="place-stats">
            <div><dt><MapPin size={14} /> 所属地区</dt><dd>{REGION_NAME[node.region]}</dd></div>
            {conditions?.siege ?
              <div><dt><Shield size={14} /> 围城进度</dt><dd className="danger">{state?.politics?.countries[conditions.siege.attackerId].name} · {conditions.siege.progress}%</dd></div> :
              <div><dt><Shield size={14} /> 地点危险</dt><dd className={node.danger ? 'warm' : 'safe'} aria-label={node.danger ? `${node.danger} 星危险` : undefined}>{node.danger ? '★'.repeat(node.danger) + '☆'.repeat(maxDanger - node.danger) : '安全'}</dd></div>}
            {terrain && <div><dt><Mountain size={14} /> 地形和气候</dt><dd>{TERRAIN_NAME[terrain.terrain]} · {CLIMATE_NAME[terrain.climate]}</dd></div>}
            {country && <div><dt><Flag size={14} /> 司法辖区</dt><dd>{country.name}</dd></div>}
            {conditions && <div><dt><Shield size={14} /> 治安 / 混乱</dt><dd>{conditions.securityTier} / {conditions.unrestTier}</dd></div>}
            {node.kind === 'dungeon' && <div><dt><Mountain size={14} /> 迷宫深度</dt><dd>{node.floors} 层</dd></div>}
            {!currentSelected && plan && <div><dt><Timer size={14} /> 路程耗时</dt><dd>{durationText(plan.hours)}</dd></div>}
          </dl>
          {state && !currentSelected && travelPlan && <div className="route-summary">
            <div>{travelPlan.path.map(id => worldNode(state, id).name).join(' → ')}</div>
            <div>预计 {dateText(state.worldHour + travelPlan.hours, true)}抵达 · 每人旅费 {travelFeeText(travelPlan)}{travelPlan.borderGold > 0 && ` · 入境税 ${travelPlan.borderGold} G`} · 遇敌 {Math.round(travelPlan.risk * 100)}%</div>
            {restricted && <p className="danger">{restricted}</p>}
            {conflicts.length > 0 && <p className="danger">可能错过 {conflicts.length} 项委托的截止时间。</p>}
          </div>}
          {state && !currentSelected && !travelPlan && <p className="danger">{restricted || '目前没有可通行的路线。'}</p>}
          {!state ? <>
            <button className="primary wide" onClick={begin}><Compass size={17} /> 开始旅程 <ArrowRight size={18} className="action-end" /></button>
            {continueGame && <button className="secondary wide" onClick={continueGame}>继续游戏</button>}
          </> : currentSelected ?
            <button className="primary wide" onClick={visit}><PlaceIcon node={node} /> {node.kind === 'town' ? '进入城镇' : '查看迷宫'} <ArrowRight size={18} className="action-end" /></button> :
            <button className="primary wide" disabled={insideDungeon || !travelPlan || Boolean(restricted)} title={insideDungeon ? '请先走出迷宫' : restricted || undefined} onClick={() => confirmTravel(node.id)}><Route size={17} /> {insideDungeon ? '请先走出迷宫' : '规划并出发'} <ArrowRight size={18} className="action-end" /></button>}
        </div>
      </div>}
      {state?.travel?.paused === 'town' && !state.guard && <TravelCard state={state} send={send} />}
      {!state && <div className="atlas-note"><TentTree size={19} /><span>切换地区或点选地点，查看路程与风险。</span></div>}
    </aside>
  </div>
}
