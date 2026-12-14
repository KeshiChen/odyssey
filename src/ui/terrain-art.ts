import type { WorldSnapshot, WorldTerrainKind } from '../world/world-types'

type Terrain = WorldSnapshot['terrain']
type Color = readonly [number, number, number]

const SIZE = 900
const cache = new WeakMap<Terrain, HTMLCanvasElement>()
const parchment: Color = [167, 141, 95]
const sand: Color = [184, 152, 101]
const shoal: Color = [95, 130, 124]
const deep: Color = [50, 82, 91]
const colors: Record<WorldTerrainKind, Color> = {
  water: sand,
  river: [86, 119, 112],
  plain: [156, 151, 104],
  forest: [106, 123, 83],
  mountain: [149, 129, 107],
  desert: [175, 142, 90],
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (t: number) => t * t * (3 - 2 * t)

function noise(x: number, y: number, channel = 0) {
  let bits = Math.imul(x + 67, 374761393) ^ Math.imul(y + 131, 668265263) ^ Math.imul(channel, 1103515245)
  bits = Math.imul(bits ^ (bits >>> 13), 1274126177)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296
}

function seaDistances({ cells, width, height }: Terrain) {
  const distance = Float32Array.from(cells, surface => surface === 'water' ? width + height : 0)
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column
      if (column > 0) distance[index] = Math.min(distance[index], distance[index - 1] + 1)
      if (row > 0) distance[index] = Math.min(distance[index], distance[index - width] + 1)
      if (column > 0 && row > 0) distance[index] = Math.min(distance[index], distance[index - width - 1] + 1.42)
      if (column < width - 1 && row > 0) distance[index] = Math.min(distance[index], distance[index - width + 1] + 1.42)
    }
  }
  for (let row = height - 1; row >= 0; row--) {
    for (let column = width - 1; column >= 0; column--) {
      const index = row * width + column
      if (column < width - 1) distance[index] = Math.min(distance[index], distance[index + 1] + 1)
      if (row < height - 1) distance[index] = Math.min(distance[index], distance[index + width] + 1)
      if (column < width - 1 && row < height - 1) distance[index] = Math.min(distance[index], distance[index + width + 1] + 1.42)
      if (column > 0 && row < height - 1) distance[index] = Math.min(distance[index], distance[index + width - 1] + 1.42)
    }
  }
  return distance
}

function paintGround(ctx: CanvasRenderingContext2D, terrain: Terrain, depth: Float32Array) {
  const { width, height, cells } = terrain
  const pixels = ctx.createImageData(SIZE, SIZE)
  const swatches = cells.map(kind => colors[kind])
  const water = cells.map(kind => kind === 'water' ? 1 : 0)
  const rippleX = Array.from({ length: SIZE }, (_, x) => Math.cos(x * .047) * .13 + Math.sin(x * .096) * .052)
  const rippleY = Array.from({ length: SIZE }, (_, y) => Math.sin(y * .036) * .12 + Math.cos(y * .061) * .07)
  const rowWave = Array.from({ length: SIZE }, (_, y) => Math.sin(y * .008))
  const columnWave = Array.from({ length: SIZE }, (_, x) => Math.sin(x * .024))
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const column = Math.max(0, Math.min(width - 1, (x / SIZE) * width - .5 + rippleY[y] + rippleX[x] * .23))
      const row = Math.max(0, Math.min(height - 1, (y / SIZE) * height - .5 + rippleX[x] + rippleY[y] * .23))
      const left = Math.floor(column)
      const top = Math.floor(row)
      const a = top * width + left
      const b = a + Number(left < width - 1)
      const c = a + (top < height - 1 ? width : 0)
      const d = c + Number(left < width - 1)
      const tx = smooth(column - left)
      const ty = smooth(row - top)
      const wa = (1 - tx) * (1 - ty)
      const wb = tx * (1 - ty)
      const wc = (1 - tx) * ty
      const wd = tx * ty
      const sea = water[a] * wa + water[b] * wb + water[c] * wc + water[d] * wd
      const offshore = depth[a] * wa + depth[b] * wb + depth[c] * wc + depth[d] * wd
      const wet = smooth(clamp((sea - .44) * 8.3))
      const beach = clamp(1 - Math.abs(sea - .42) * 3)
      const deepness = smooth(clamp((offshore - .44) / 4.5))
      // A narrow ink line and repeated faded depth lines trace both mainland and island shores.
      const shoreline = clamp(1 - Math.abs(sea - .53) * 18)
      const rings = offshore > .69 && offshore < 5 ? Math.max(0, Math.cos((offshore - .2) * 6.8) - .79) * 27 : 0
      const grain = (noise(x, y) - .5) * 11 + columnWave[x] * rowWave[y] * 5
      const edge = 1 - clamp(Math.min(x, y, SIZE - x, SIZE - y) / 58)
      const pixel = (y * SIZE + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        const land = swatches[a][channel] * wa + swatches[b][channel] * wb + swatches[c][channel] * wc + swatches[d][channel] * wd
        const coast = lerp(land, sand[channel], beach * .61)
        const ocean = lerp(shoal[channel], deep[channel], deepness) + rings
        const surface = lerp(coast, ocean, wet) - shoreline * 24 + grain
        pixels.data[pixel + channel] = lerp(surface, parchment[channel] * .73, edge * edge * .23)
      }
      pixels.data[pixel + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
}

function mountain(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, tilt: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size, size)
  ctx.lineWidth = .065
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#514638'
  ctx.fillStyle = '#b5a282'
  ctx.beginPath()
  ctx.moveTo(-.81, .37)
  ctx.lineTo(-.47, .08)
  ctx.lineTo(-.31, -.12)
  ctx.lineTo(tilt, -.75)
  ctx.lineTo(.34, -.16)
  ctx.lineTo(.51, -.05)
  ctx.lineTo(.81, .38)
  ctx.lineTo(.26, .32)
  ctx.lineTo(-.15, .43)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#756650'
  ctx.beginPath()
  ctx.moveTo(tilt, -.73)
  ctx.lineTo(.34, -.16)
  ctx.lineTo(.51, -.05)
  ctx.lineTo(.76, .32)
  ctx.lineTo(.27, .27)
  ctx.lineTo(.11, .18)
  ctx.lineTo(.14, -.01)
  ctx.lineTo(tilt - .07, -.29)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = '#5b503e'
  ctx.beginPath()
  ctx.moveTo(-.54, .31)
  ctx.lineTo(-.35, .10)
  ctx.lineTo(-.22, .02)
  ctx.moveTo(.33, .19)
  ctx.lineTo(.41, .23)
  ctx.lineTo(.49, .26)
  ctx.stroke()
  ctx.fillStyle = '#cec0a2'
  ctx.beginPath()
  ctx.moveTo(tilt, -.67)
  ctx.lineTo(.25, -.28)
  ctx.lineTo(.09, -.36)
  ctx.lineTo(-.04, -.25)
  ctx.lineTo(-.14, -.34)
  ctx.lineTo(-.27, -.22)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function tree(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, shadow: boolean) {
  ctx.fillStyle = shadow ? '#526044' : '#758257'
  ctx.strokeStyle = '#424d35'
  ctx.lineWidth = .85
  ctx.beginPath()
  ctx.moveTo(x, y - size)
  ctx.lineTo(x - size * .25, y - size * .43)
  ctx.lineTo(x - size * .20, y - size * .46)
  ctx.lineTo(x - size * .36, y - size * .09)
  ctx.quadraticCurveTo(x, y + size * .06, x + size * .35, y - size * .09)
  ctx.lineTo(x + size * .17, y - size * .44)
  ctx.lineTo(x + size * .24, y - size * .44)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x, y - size * .06)
  ctx.lineTo(x, y + size * .17)
  ctx.stroke()
}

function sketchLand(ctx: CanvasRenderingContext2D, surface: WorldTerrainKind, x: number, y: number, variation: number) {
  ctx.lineWidth = surface === 'desert' ? 1.2 : .9
  ctx.strokeStyle = surface === 'desert' ? '#846538' : '#596449'
  ctx.beginPath()
  if (surface === 'desert') {
    ctx.moveTo(x - 6, y + 2)
    ctx.quadraticCurveTo(x + 2, y - variation * 12, x + 10, y)
    ctx.moveTo(x - 1, y + 5)
    ctx.quadraticCurveTo(x + 3, y + 2, x + 13, y + 3)
  } else {
    ctx.moveTo(x - 2, y + 2)
    ctx.lineTo(x - 5, y - 3)
    ctx.moveTo(x + 1, y + 2)
    ctx.lineTo(x + 2, y - 3)
    if (variation > .5) {
      ctx.moveTo(x + 6, y + 5)
      ctx.lineTo(x + 8, y + 1)
    }
  }
  ctx.stroke()
}

function sketchSea(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.strokeStyle = '#a4b4a2'
  ctx.lineWidth = 1.05
  ctx.beginPath()
  ctx.moveTo(x - size, y)
  ctx.quadraticCurveTo(x - size * .55, y - 4, x, y)
  ctx.quadraticCurveTo(x + size * .56, y + 4, x + size, y)
  ctx.moveTo(x - size * .21, y + 6)
  ctx.quadraticCurveTo(x + size * .28, y + 3, x + size * .68, y + 5)
  ctx.stroke()
}

export function terrainArt(terrain: Terrain): HTMLCanvasElement {
  const cached = cache.get(terrain)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return canvas

  const depth = seaDistances(terrain)
  paintGround(ctx, terrain, depth)
  const { width, height, cells } = terrain
  const cellWidth = SIZE / width
  const cellHeight = SIZE / height
  ctx.lineCap = 'round'
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column
      const surface = cells[index]
      const variation = noise(column, row, 1)
      const x = (column + .5 + (noise(column, row, 2) - .5) * .60) * cellWidth
      const y = (row + .56 + (noise(column, row, 3) - .5) * .60) * cellHeight
      if (surface === 'mountain' && variation > .27) {
        ctx.globalAlpha = .79
        if (variation > .68) mountain(ctx, x - cellWidth * .34, y - 2, 7 + variation * 4, -.09)
        mountain(ctx, x, y, 9 + variation * 8, (variation - .5) * .46)
      } else if (surface === 'forest' && variation > .18) {
        ctx.globalAlpha = .81
        tree(ctx, x - cellWidth * .17, y - 3, 7 + variation * 4, true)
        if (variation > .57) tree(ctx, x + cellWidth * .26, y + 1, 8 + variation * 4, false)
        tree(ctx, x + cellWidth * .05, y + 4, 9 + variation * 4, false)
      } else if (surface === 'water' && depth[index] > 1.6 && variation > .79) {
        ctx.globalAlpha = .44
        sketchSea(ctx, x, y, 5 + variation * 7)
      } else if ((surface === 'plain' || surface === 'desert') && variation > .48) {
        ctx.globalAlpha = surface === 'desert' ? .58 : .45
        sketchLand(ctx, surface, x, y, variation)
      }
    }
  }
  ctx.globalAlpha = 1
  cache.set(terrain, canvas)
  return canvas
}
