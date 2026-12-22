import type { Item, Slot } from './types'

export function itemSlot(item: Item): Slot | undefined {
  return item.slot ?? ({ weapon: 'mainHand', armor: 'body', accessory: 'accessory' } as const)[item.type as 'weapon' | 'armor' | 'accessory']
}
