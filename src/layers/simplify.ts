/**
 * A line with fewer points that stays within `tolerance` degrees of the original (Douglas-Peucker).
 * Lines are flat [lon, lat, lon, lat, …] lists. Undefined for a line too short to see at that detail.
 */
export function simplifyLine(line: number[], tolerance: number): number[] | undefined {
  const last = line.length - 2
  // A degree of longitude is shorter away from the equator.
  const narrowing = Math.cos((line[1] * Math.PI) / 180)
  const x = (i: number) => line[i] * narrowing
  const y = (i: number) => line[i + 1]

  const keep = new Set([0, last])
  let reach = 0
  const spans: [number, number][] = [[0, last]]
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [from, to] = span
    const [dx, dy] = [x(to) - x(from), y(to) - y(from)]
    const length2 = dx * dx + dy * dy
    let [farthest, distance] = [-1, tolerance]
    for (let i = from + 2; i < to; i += 2) {
      const along = length2 && Math.min(1, Math.max(0, ((x(i) - x(from)) * dx + (y(i) - y(from)) * dy) / length2))
      const off = Math.hypot(x(i) - x(from) - along * dx, y(i) - y(from) - along * dy)
      if (off > distance) [farthest, distance] = [i, off]
    }
    reach = Math.max(reach, Math.sqrt(length2))
    if (farthest < 0) continue
    keep.add(farthest)
    spans.push([from, farthest], [farthest, to])
  }
  // A trail comes in many short pieces, from junction to junction: leaving out any but the tiniest
  // would make it look dashed.
  if (reach < tolerance / 5) return undefined
  return [...keep].sort((a, b) => a - b).flatMap((i) => [line[i], line[i + 1]])
}
