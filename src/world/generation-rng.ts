export function streamSeed(seed: number, stream: string) {
  let hash = (seed ^ 0x811c9dc5) >>> 0
  for (const char of stream) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193)
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  return (hash ^ (hash >>> 16)) >>> 0
}

export function randomStream(seed: number) {
  let value = seed || 0x9e3779b9
  return () => {
    value ^= value << 13
    value ^= value >>> 17
    value ^= value << 5
    return (value >>> 0) / 4294967296
  }
}

export type Roll = ReturnType<typeof randomStream>

export function integerRoll(roll: Roll, min: number, max: number) {
  return min + Math.floor(roll() * (max - min + 1))
}

export function pick<T>(choices: readonly T[], roll: Roll): T {
  return choices[Math.floor(roll() * choices.length)]
}
