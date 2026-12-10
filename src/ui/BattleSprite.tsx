import { useEffect, useRef } from 'react'
import { creatureProfile, type CreatureFamily } from '../content/ecology'
import type { Unit } from '../core/types'

type Rect = (color: string, x: number, y: number, width: number, height: number) => void
type Sprite = (rect: Rect, id: string) => void

function person(rect: Rect, id: string) {
  const ally = id === 'ally'
  const coat = ally ? '#739380' : '#845d55'
  const armor = ally ? '#a6b29a' : '#ba8b6a'
  rect('#282521', 14, 34, 7, 6)
  rect('#282521', 27, 34, 7, 6)
  rect(coat, 14, 19, 20, 17)
  rect(armor, 17, 20, 14, 8)
  rect('#352a24', 15, 28, 18, 3)
  rect('#cba96b', 23, 28, 3, 3)
  rect('#4b3930', 17, 8, 14, 12)
  rect('#c19470', 18, 12, 12, 8)
  rect('#2a2d26', 19, 13, 3, 2)
  rect('#2a2d26', 25, 13, 3, 2)
  rect(armor, 11, 22, 5, 10)
  rect(armor, 32, 22, 6, 10)
  rect('#c5cec0', ally ? 39 : 7, 13, 3, 17)
  rect('#ba9b64', ally ? 37 : 5, 28, 7, 3)
}

function quadruped(rect: Rect, id: string) {
  const fur = id === 'rime_hare' ? '#c1c7c5' : id === 'dune_fox' ? '#be8559' : '#928379'
  rect('#3d2e2c', 10, 26, 29, 10)
  rect(fur, 14, 21, 22, 14)
  rect('#cfaf88', 15, 22, 17, 4)
  rect(fur, 8, 22, 10, 9)
  rect(fur, 6, 27, 9, 7)
  rect('#cfaf88', 9, id === 'rime_hare' ? 12 : 17, 5, id === 'rime_hare' ? 13 : 7)
  if (id === 'rime_hare' || id === 'shale_ram') rect('#d7cbb1', 14, 13, 4, 12)
  rect('#6b584a', 14, 34, 4, 6)
  rect('#6b584a', 31, 35, 5, 5)
  rect('#bb9476', 37, 24, 5, 3)
  rect('#bb9476', 41, 20, 3, 4)
  rect('#f0ce81', 8, 25, 3, 2)
}

function shelled(rect: Rect, id: string) {
  const shell = id === 'salt_crab' ? '#ae6955' : id === 'ember_scorpion' ? '#be7b49' : '#93966b'
  rect('#4b3930', 12, 30, 24, 7)
  rect(shell, 14, 23, 20, 11)
  rect(shell, 19, 19, 10, 6)
  rect('#cfb783', 19, 24, 10, 4)
  rect('#caac71', 11, 28, 5, 3)
  rect('#caac71', 32, 28, 5, 3)
  for (const x of [9, 15, 29, 35]) rect('#745943', x, 35, 4, 4)
  if (id === 'salt_crab' || id === 'ember_scorpion') {
    rect(shell, 5, 22, 7, 9)
    rect(shell, 38, 22, 6, 9)
  }
  if (id === 'ember_scorpion') {
    rect(shell, 35, 14, 5, 12)
    rect('#dfb476', 28, 12, 9, 5)
  }
}

function frog(rect: Rect) {
  rect('#446148', 7, 31, 34, 8)
  rect('#71915c', 12, 24, 25, 12)
  rect('#a6af69', 15, 20, 19, 10)
  rect('#bcbd81', 16, 31, 17, 4)
  rect('#283229', 16, 23, 3, 3)
  rect('#283229', 29, 23, 3, 3)
}

function bird(rect: Rect) {
  rect('#859c9b', 8, 19, 32, 6)
  rect('#849395', 5, 14, 9, 8)
  rect('#849395', 34, 13, 9, 8)
  rect('#cfd8c8', 16, 21, 17, 10)
  rect('#e8e4c7', 9, 21, 11, 7)
  rect('#d5a461', 4, 24, 7, 3)
  rect('#364a49', 12, 22, 3, 2)
  rect('#627d7b', 31, 26, 10, 5)
}

function serpent(rect: Rect, id: string) {
  const scale = id === 'basalt_drake' ? '#9c6550' : '#6b9993'
  rect('#406562', 8, 33, 32, 6)
  rect(scale, 27, 23, 13, 13)
  rect(scale, 30, 15, 9, 13)
  rect(scale, 23, 13, 13, 8)
  rect('#d4bd83', 24, 15, 3, 3)
  rect(scale, 5, 28, 11, 7)
  rect('#a5ba97', 16, 31, 14, 4)
  if (id === 'kelp_hydra' || id === 'basalt_drake') {
    rect(scale, 10, 12, 9, 16)
    rect(scale, 5, 11, 11, 8)
    rect('#d4bd83', 7, 14, 3, 3)
  }
}

function undead(rect: Rect, id: string) {
  const ghost = id !== 'skeleton' && id !== 'drowned_bellman'
  const bone = ghost ? '#9dc1ce' : '#d3c2a1'
  rect(ghost ? '#486b80' : '#634b48', 13, 17, 23, 18)
  rect(bone, 16, 8, 16, 14)
  rect('#263a3d', 18, 13, 4, 4)
  rect('#263a3d', 26, 13, 4, 4)
  for (const y of [23, 27, 31]) rect(bone, 16, y, 16, 2)
  rect(bone, 22, 21, 4, 14)
  rect(bone, 10, 22, 5, 11)
  rect(bone, 33, 22, 5, 11)
  rect(bone, 17, 34, 4, ghost ? 4 : 6)
  rect(bone, 26, 34, 4, ghost ? 3 : 6)
}

function flame(rect: Rect, id: string) {
  const hot = id === 'ember_sprite'
  const glow = hot ? '#e6a355' : '#78bfa5'
  const dim = hot ? '#a4553f' : '#467786'
  rect(dim, 12, 22, 23, 13)
  rect(dim, 26, 9, 8, 17)
  rect(glow, 17, 16, 14, 19)
  rect(glow, 21, 8, 7, 14)
  rect('#efe3af', 21, 22, 8, 9)
  rect(glow, 13, 10, 4, 4)
  rect(glow, 35, 28, 4, 4)
}

function golem(rect: Rect, id: string) {
  const metal = id === 'iron_keeper' || id === 'brine_keeper'
  const stone = metal ? '#91725b' : '#747d70'
  const bright = metal ? '#c0a276' : '#a6aa93'
  rect('#4a5048', 11, 32, 10, 8)
  rect('#4a5048', 27, 32, 10, 8)
  rect(stone, 11, 18, 26, 17)
  rect(bright, 15, 20, 18, 7)
  rect(stone, 16, 8, 16, 14)
  rect(stone, 6, 20, 7, 13)
  rect(stone, 35, 20, 7, 13)
  rect('#efd18e', 17, 13, 5, 3)
  rect('#efd18e', 26, 13, 5, 3)
  rect('#e0a56e', 22, 26, 5, 5)
}

function tallBeast(rect: Rect, id: string) {
  const hide = id === 'willow_troll' ? '#678667' : '#776c57'
  rect('#443c30', 10, 33, 11, 7)
  rect('#443c30', 26, 33, 11, 7)
  rect(hide, 10, 18, 28, 17)
  rect(hide, 15, 9, 18, 13)
  rect(hide, 6, 21, 7, 13)
  rect(hide, 35, 21, 7, 13)
  rect('#aa9867', 13, 20, 22, 7)
  rect('#e8bf78', 16, 14, 4, 3)
  rect('#e8bf78', 28, 14, 4, 3)
  rect('#e0c693', 17, 19, 4, 4)
  rect('#e0c693', 27, 19, 4, 4)
}

function woodland(rect: Rect, id: string) {
  if (id === 'cedar_mimic') {
    rect('#6c5241', 8, 23, 33, 15)
    rect('#ab8660', 12, 16, 25, 9)
    rect('#392c2a', 9, 26, 31, 7)
    for (const x of [13, 20, 27, 34]) rect('#d7bf8a', x, 26, 3, 4)
    rect('#c09552', 22, 35, 6, 4)
    return
  }
  rect('#4d6348', 14, 20, 20, 19)
  rect('#7b9a68', 13, 13, 22, 13)
  rect('#8caa65', 7, 9, 9, 7)
  rect('#8caa65', 32, 10, 9, 7)
  rect('#c2c981', 17, 17, 14, 11)
  rect('#415040', 18, 20, 4, 2)
  rect('#415040', 26, 20, 4, 2)
  rect('#829460', 9, 24, 8, 11)
  rect('#829460', 32, 25, 8, 10)
  rect('#ac8f65', 12, 34, 5, 7)
  rect('#ac8f65', 31, 33, 5, 8)
}

function rift(rect: Rect) {
  rect('#4c4968', 15, 10, 18, 24)
  rect('#6e598b', 10, 18, 28, 11)
  rect('#b19ac4', 19, 8, 10, 29)
  rect('#e9d1ba', 21, 19, 6, 7)
  rect('#9b78b5', 6, 12, 5, 5)
  rect('#9b78b5', 37, 30, 5, 6)
  rect('#b19ac4', 12, 32, 3, 4)
  rect('#b19ac4', 35, 10, 3, 4)
}

const speciesSprites: Partial<Record<string, Sprite>> = {
  reed_frog: frog, shore_gull: bird, mudshell: shelled, salt_crab: shelled, resin_beetle: shelled,
  sand_scarab: shelled, ember_scorpion: shelled, brine_eel: serpent, kelp_hydra: serpent, basalt_drake: serpent,
  forest_spirit: woodland, branch_keeper: woodland, frost_keeper: undead, astral_keeper: rift, calamity: rift,
}

const familySprites: Record<CreatureFamily, Sprite> = {
  beast: quadruped, human: person, adventurer: person, undead, fiend: tallBeast, elemental: flame,
  construct: golem, fantasy: woodland, otherworld: rift, boss: golem, unknown: person,
}

export function BattleSprite({ unit }: { unit: Unit }) {
  const element = useRef<HTMLCanvasElement>(null)
  const { enemyId, npcId, questGuest, summoned } = unit
  useEffect(() => {
    const ctx = element.current?.getContext('2d')
    if (!ctx) return
    const id = enemyId ?? (npcId && !questGuest ? 'opponent' : 'ally')
    const family = enemyId ? creatureProfile(enemyId)?.family ?? 'unknown' : 'unknown'
    const sprite = Object.hasOwn(speciesSprites, id) ? speciesSprites[id]! : familySprites[family]
    const rect: Rect = (color, x, y, width, height) => {
      ctx.fillStyle = color
      ctx.fillRect(x, y, width, height)
    }
    ctx.clearRect(0, 0, 48, 48)
    rect(summoned ? '#589b8e87' : '#1117118f', 5, 39, 38, 3)
    rect('#0c110e8f', 9, 42, 30, 2)
    sprite(rect, id)
    if (family === 'boss') {
      rect('#af946a', 15, 5, 4, 3)
      rect('#ddbd7e', 19, 6, 10, 3)
      rect('#af946a', 29, 5, 4, 3)
    }
  }, [enemyId, npcId, questGuest, summoned])
  return <canvas className="battle-sprite" ref={element} width={48} height={48} aria-hidden="true" />
}
