import type { Schedule, TimedSpan } from '../shared/schema'

export const time = (ms: number) => ms / 1000 + ' s'
export const percent = (ms: number, total: number) => (total ? (ms * 100) / total : 0)

// Display just two example chains. The graph computes the exact count even
// when enumerating every tied chain would require exponential output.
export function previewPaths(run: Schedule): string[][] {
  const result: string[][] = []
  const map = new Map(run.rows.map((r) => [r.id, r]))
  const parents = new Set(run.rows.flatMap((r) => r.dependsOn))
  function walk(row: TimedSpan, suffix: string[]) {
    if (result.length >= 2) return
    const path = [row.id, ...suffix]
    if (!row.criticalPredecessors.length) result.push(path)
    else for (const p of row.criticalPredecessors) walk(map.get(p)!, path)
  }
  for (const row of run.rows) if (row.critical && !parents.has(row.id)) walk(row, [])
  return result
}
