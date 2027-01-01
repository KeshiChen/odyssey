import { useEffect, useId, useRef, useState } from 'react'
import { Eye, Hand, NotebookPen, Wrench } from 'lucide-react'
import { dungeonView, type DungeonMarker } from '../systems/dungeon'
import type { GameState } from '../core/types'
import './DungeonCanvas.css'

interface Props {
  state: GameState
  onMove: (dx: number, dy: number) => void
  onInteract: () => void
  onObserve: () => void
  onDisarm: () => void
  disabled?: boolean
}

type View = NonNullable<ReturnType<typeof dungeonView>>

const CELL = 28
const BIOMES: Record<string, [string, string]> = {
  cave: ['#40504a', '#2e3b34'],
  ruin: ['#4c4841', '#35332f'],
  grove: ['#475446', '#334439'],
  tide: ['#40565c', '#2e4041'],
  river: ['#526050', '#39463b'],
  north: ['#515558', '#363c42'],
  west: ['#48593e', '#354533'],
  coast: ['#456167', '#31464a'],
  south: ['#66523d', '#483a32'],
}
const MOVES: Record<string, [number, number]> = {
  ArrowUp: [0, -1], w: [0, -1],
  ArrowLeft: [-1, 0], a: [-1, 0],
  ArrowDown: [0, 1], s: [0, 1],
  ArrowRight: [1, 0], d: [1, 0],
}

function grain(x: number, y: number, index: number) {
  return ((x * 173 + y * 311 + index * 1397) ^ ((x + index) * 353)) >>> 0
}

function drawCreature(ctx: CanvasRenderingContext2D, px: number, py: number, tile: string) {
  const boss = tile === 'S' || tile === 'g' || tile === 't' || tile === 'B'
  ctx.fillStyle = '#0c0a0ac4'
  ctx.fillRect(px + 4, py + 21, 20, 4)
  ctx.fillStyle = tile === 'g' ? '#8c9c61' : tile === 't' ? '#729d9f' : boss ? '#a77e51' : '#a45150'
  if (tile === 'r' || tile === 'w') {
    ctx.fillRect(px + 6, py + 13, 15, 8)
    ctx.fillRect(px + 17, py + 9, 6, 8)
    ctx.fillRect(px + 18, py + 7, 2, 3)
    ctx.fillRect(px + 5, py + 11, 3, 5)
    ctx.fillRect(px + 7, py + 20, 3, 3)
    ctx.fillRect(px + 17, py + 20, 3, 3)
    ctx.fillStyle = '#ffe0b7'
    ctx.fillRect(px + 20, py + 12, 2, 2)
    return
  }
  ctx.fillRect(px + 8, py + 12, 12, 10)
  ctx.fillRect(px + 10, py + 5, 8, 8)
  ctx.fillRect(px + 7, py + 21, 4, 3)
  ctx.fillRect(px + 17, py + 21, 4, 3)
  ctx.fillStyle = boss ? '#edc880' : '#c79d85'
  ctx.fillRect(px + 11, py + 7, 6, 2)
  ctx.fillRect(px + 5, py + 13, 3, 8)
  ctx.fillRect(px + 21, py + 10, 2, 10)
  if (tile === 'B') {
    ctx.fillRect(px + 7, py + 2, 3, 4)
    ctx.fillRect(px + 18, py + 2, 3, 4)
    ctx.fillRect(px + 9, py + 4, 10, 2)
  }
}

function drawMarker(ctx: CanvasRenderingContext2D, px: number, py: number, marker: DungeonMarker) {
  if (marker === 'key') {
    ctx.strokeStyle = '#ecca68'
    ctx.strokeRect(px + 8.5, py + 8.5, 6, 6)
    ctx.fillStyle = '#ecca68'
    ctx.fillRect(px + 14, py + 13, 7, 2)
    ctx.fillRect(px + 19, py + 14, 2, 4)
    return
  }
  if (marker === 'door' || marker === 'unlocked') {
    ctx.fillStyle = '#282b28'
    ctx.fillRect(px + 4, py + 5, 20, 20)
    ctx.strokeStyle = '#7b7963'
    ctx.strokeRect(px + 4.5, py + 5.5, 19, 18)
    ctx.fillStyle = marker === 'door' ? '#b08b54' : '#706d57'
    ctx.fillRect(px + 6, py + 7, marker === 'door' ? 15 : 3, 15)
    if (marker === 'door') {
      ctx.fillStyle = '#efcd83'
      ctx.fillRect(px + 16, py + 14, 2, 3)
    }
    return
  }
  ctx.fillStyle = marker === 'trap' ? '#c98973' : '#6e6a5f'
  ctx.fillRect(px + 7, py + 18, 14, 2)
  if (marker === 'trap') {
    for (const x of [9, 13, 17]) ctx.fillRect(px + x, py + 13, 2, 6)
  }
}

function drawPlayer(ctx: CanvasRenderingContext2D, px: number, py: number) {
  const halo = ctx.createRadialGradient(px + 14, py + 14, 2, px + 14, py + 14, 19)
  halo.addColorStop(0, '#ebbf6980')
  halo.addColorStop(1, '#ebbf6900')
  ctx.fillStyle = halo
  ctx.fillRect(px - 5, py - 5, 38, 38)
  ctx.fillStyle = '#14110a'
  ctx.fillRect(px + 5, py + 20, 18, 4)
  ctx.fillStyle = '#bd934c'
  ctx.fillRect(px + 8, py + 11, 12, 12)
  ctx.fillStyle = '#e6c17a'
  ctx.fillRect(px + 10, py + 6, 8, 6)
  ctx.fillRect(px + 11, py + 12, 4, 6)
  ctx.fillStyle = '#fff1ba'
  ctx.fillRect(px + 20, py + 12, 2, 9)
  ctx.fillStyle = '#725836'
  ctx.fillRect(px + 9, py + 21, 4, 3)
  ctx.fillRect(px + 16, py + 21, 4, 3)
}

function drawMap(canvas: HTMLCanvasElement, view: View) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const width = view.rows[0].length * CELL
  const height = view.rows.length * CELL
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  ctx.imageSmoothingEnabled = false
  ctx.fillStyle = '#101815'
  ctx.fillRect(0, 0, width, height)

  const [wall, floor] = BIOMES[view.nodeId] ?? BIOMES[view.region]
  for (const [y, row] of view.rows.entries()) {
    for (const [x, tile] of [...row].entries()) {
      const key = `${x},${y}`
      const px = x * CELL
      const py = y * CELL
      if (!view.explored.has(key)) {
        ctx.fillStyle = grain(x, y, 0) % 2 ? '#131b18' : '#141c19'
        ctx.fillRect(px, py, CELL - 1, CELL - 1)
        continue
      }

      ctx.fillStyle = tile === '#' ? wall : floor
      ctx.fillRect(px, py, CELL, CELL)
      ctx.fillStyle = tile === '#' ? '#ffffff0a' : '#ffffff08'
      ctx.fillRect(px, py, CELL - 1, 1)
      ctx.fillStyle = '#00000022'
      ctx.fillRect(px, py + CELL - 1, CELL, 1)
      ctx.fillRect(px + CELL - 1, py, 1, CELL)
      for (let fleck = 1; fleck <= 9; fleck++) {
        const variation = grain(x, y, fleck)
        ctx.fillStyle = variation & 1 ? '#ffffff11' : '#09171435'
        ctx.fillRect(px + 2 + variation % 22, py + 2 + (variation >>> 5) % 22, 2 + variation % 3, 1)
      }
      if (tile === '#') {
        ctx.fillStyle = '#141d19a8'
        ctx.fillRect(px, py + 17, CELL, 11)
        ctx.fillRect(px + (grain(x, y, 5) % 13) + 7, py + 17, 1, 10)
        continue
      }

      if (tile === '<' || tile === '>') {
        ctx.fillStyle = '#13221c'
        ctx.fillRect(px + 6, py + 7, 16, 15)
        ctx.fillStyle = '#a69b6b'
        for (let i = 0; i < 4; i++) {
          const stepWidth = tile === '<' ? 6 + i * 3 : 15 - i * 3
          ctx.fillRect(px + Math.floor((CELL - stepWidth) / 2), py + 8 + i * 3, stepWidth, 1)
        }
      }
      if (view.chests.has(key)) {
        ctx.fillStyle = '#211b13'
        ctx.fillRect(px + 5, py + 10, 18, 13)
        ctx.fillStyle = tile === 'C' ? '#aa8261' : '#e6bd70'
        ctx.fillRect(px + 6, py + 10, 16, 4)
        ctx.fillRect(px + 7, py + 16, 14, 5)
        ctx.fillStyle = '#f6e6a9'
        ctx.fillRect(px + 13, py + 14, 3, 4)
      }
      const marker = view.markers.get(key)
      if (marker) drawMarker(ctx, px, py, marker)
      const creature = view.enemies.get(key)
      if (creature && view.visible.has(key)) drawCreature(ctx, px, py, creature)
      if (!view.visible.has(key)) {
        ctx.fillStyle = '#09130f82'
        ctx.fillRect(px, py, CELL, CELL)
      }
    }
  }
  drawPlayer(ctx, view.x * CELL, view.y * CELL)
}

export function DungeonCanvas({ state, onMove, onInteract, onObserve, onDisarm, disabled = false }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const disarmDetailsId = useId()
  const [observedPosition, setObservedPosition] = useState<string>()
  const view = dungeonView(state)
  useEffect(() => {
    if (canvas.current && view) drawMap(canvas.current, view)
  }, [view])

  useEffect(() => {
    if (!view || disabled) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]')) return
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const move = MOVES[key]
      if (move) {
        event.preventDefault()
        onMove(...move)
      } else if ((key === 'e' || key === ' ' && !(event.target instanceof Element && event.target.closest('button'))) && !event.repeat) {
        event.preventDefault()
        onInteract()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [disabled, onInteract, onMove, view])

  if (!view) return null
  const { disarm, narration } = view
  const position = `${view.nodeId}:${view.floor}:${view.x},${view.y}`
  const directionButton = (label: string, arrow: string, dx: number, dy: number, column: number, row: number) => (
    <button type="button" aria-label={label} disabled={disabled} style={{ gridColumn: column, gridRow: row }} onClick={() => onMove(dx, dy)}>
      {arrow}
    </button>
  )

  return (
    <section aria-label="地下城探索" className="dungeon-explore">
      <header className="dungeon-heading">
        <div>
          <p className="dungeon-depth">地下第 {view.floor} 层 <span>共 {view.floorCount} 层</span></p>
          <h2>{view.name}</h2>
        </div>
        <p className="dungeon-completion">已勘察 <strong>{view.percent}%</strong></p>
      </header>
      <div className="dungeon-layout">
        <div className="dungeon-map">
          <canvas ref={canvas} role="img" aria-label={`${view.name}地图，位置 ${view.x + 1}、${view.y + 1}`} />
        </div>
        <aside className="dungeon-console" aria-label="探索操作与现场记录">
          <div className="dungeon-controls">
            <div role="group" aria-label="移动方向" className="dungeon-pad">
              {directionButton('向北', '↑', 0, -1, 2, 1)}
              {directionButton('向西', '←', -1, 0, 1, 2)}
              {directionButton('向南', '↓', 0, 1, 2, 2)}
              {directionButton('向东', '→', 1, 0, 3, 2)}
            </div>
            <div role="group" aria-label="洞内行动" className="dungeon-actions">
              <button type="button" className="secondary" disabled={disabled} onClick={() => {
                setObservedPosition(position)
                onObserve()
              }}><Eye size={16} aria-hidden="true" /> 观察</button>
              <button type="button" className="secondary" disabled={disabled || !disarm} onClick={onDisarm} aria-describedby={disarmDetailsId}>
                <Wrench size={15} aria-hidden="true" /> 解除陷阱
              </button>
              <button type="button" className="secondary dungeon-interact" disabled={disabled || !view.prompt || view.blocked} onClick={onInteract}>
                <Hand size={15} aria-hidden="true" /> {view.prompt ?? '互动'}
              </button>
            </div>
          </div>
          {disarm ? <div id={disarmDetailsId} className="dungeon-trap-details">
            <p><strong>{disarm.actorName}</strong>拆解{disarm.direction}侧机关 · 成功率 <strong>{Math.round(disarm.chance * 100)}%</strong></p>
            <p>耗时 {disarm.hours} 小时 · 成功获得 {disarm.potential} 点潜能 · 失败时领队最多损失 {disarm.damage} HP</p>
          </div> : <p id={disarmDetailsId} className="dungeon-key-help">
            {view.disarmReason ?? '靠近已发现的机关后可解除。'}
          </p>}
          <p className="dungeon-key-help">WASD 或方向键移动 · E 互动 · 每步 1 小时</p>
          <div className="dungeon-field-notes">
            <h3><NotebookPen size={16} aria-hidden="true" /> 现场记录</h3>
            <p className="dungeon-observation" aria-live="polite">
              {observedPosition === position ? view.observation : '观察周围，查看眼前的通道与线索。'}
            </p>
            {narration.length > 0 && <ul>
              {narration.slice(-3).map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}
            </ul>}
          </div>
        </aside>
      </div>
    </section>
  )
}
