import { expect, it } from 'vitest'
import type { Span } from '../shared/schema'
import { schedule } from '../src/graph'

/** Independent oracle: enumerate complete paths and use the longest path
 * containing v to infer its slack. No forward/backward scheduling here. */
function exhaustive(nodes: Span[]) {
  const paths: { ids: string[]; cost: number }[] = []
  function visit(v: Span, prefix: string[], cost: number) {
    const ids = prefix.concat(v.id)
    const children = nodes.filter((w) => w.dependsOn.includes(v.id))
    if (!children.length) paths.push({ ids, cost: cost + v.durationMs })
    for (const w of children) visit(w, ids, cost + v.durationMs)
  }
  for (const v of nodes) if (!v.dependsOn.length) visit(v, [], 0)
  const total = Math.max(...paths.map((p) => p.cost))
  const best = paths.filter((p) => p.cost === total)
  const rows = nodes
    .map((v) => {
      const through = paths.filter((p) => p.ids.includes(v.id))
      const slack = total - Math.max(...through.map((p) => p.cost))
      const incoming = new Set<string>()
      for (const path of best) {
        const index = path.ids.indexOf(v.id)
        if (index > 0) incoming.add(path.ids[index - 1])
      }
      return [v.id, slack, slack === 0, [...incoming].sort()]
    })
    .sort()
  return { total, paths: BigInt(best.length), rows }
}

it('matches every complete path on 512 seeded DAGs before and after one edit', () => {
  let seed = 0xf04c
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  let comparisons = 0
  for (let i = 0; i < 512; i++) {
    const spans: Span[] = []
    const density = random()
    for (let j = 0; j < 1 + (i % 8); j++) {
      spans.push({
        id: 'v' + j,
        durationMs: Math.floor(random() * 8),
        dependsOn: spans.filter(() => random() < density).map((v) => v.id),
      })
    }
    spans.reverse()
    const selected = spans[Math.floor(random() * spans.length)]
    const change = {
      id: selected.id,
      durationMs: selected.durationMs === 0 ? 1 : Math.floor(selected.durationMs / 2),
    }
    for (const edit of [undefined, change]) {
      const result = schedule({ name: 'graph ' + i, spans }, edit)
      const expected = exhaustive(spans.map((v) => (v.id === edit?.id ? { ...v, ...edit } : v)))
      const rows = result.rows
        .map((r) => [r.id, r.slack, r.critical, [...r.criticalPredecessors].sort()])
        .sort()
      expect(
        { total: result.total, paths: result.paths, rows },
        'graph ' + i + ' edit=' + !!edit,
      ).toEqual(expected)
      comparisons++
    }
  }
  expect(comparisons).toBe(1024)
})
