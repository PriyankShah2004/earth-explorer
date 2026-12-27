export interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
}

/** How far a name moves at each try, and at most, in pixels. */
const STEP = 8
const FURTHEST = 120

const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/**
 * Where a name fits without covering the names already placed: its own spot if that's free, or else
 * the nearest free one towards either of `ends`, given as [x, y] distances in pixels from its spot.
 * It stops half its height short of an end. Undefined if there's no room.
 */
export function findRoom<Box extends Rect>(box: Box, placed: Rect[], ends: () => [number, number][] = () => []): Box | undefined {
  const isFree = (rect: Rect) => !placed.some((other) => overlaps(rect, other))
  if (isFree(box)) return box

  const halfHeight = (box.y1 - box.y0) / 2
  const directions = ends().map(([x, y]) => {
    const length = Math.hypot(x, y)
    return { x: x / length, y: y / length, reach: Math.min(length - halfHeight, FURTHEST) }
  })
  for (let distance = STEP; distance <= FURTHEST; distance += STEP) {
    for (const { x, y, reach } of directions) {
      if (!(distance <= reach)) continue
      const [dx, dy] = [x * distance, y * distance]
      const moved = { ...box, x0: box.x0 + dx, x1: box.x1 + dx, y0: box.y0 + dy, y1: box.y1 + dy }
      if (isFree(moved)) return moved
    }
  }
  return undefined
}
