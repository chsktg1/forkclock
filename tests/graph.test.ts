import { describe, expect, it } from 'vitest'
import type { Span, Trace } from '../shared/schema'
import { decode, parseTrace, schedule } from '../src/graph'
import { previewPaths } from '../src/format'
import { samples } from '../src/samples'

const [parallel, retry, tied] = samples
const critical = (trace: Trace) =>
  schedule(trace)
    .rows.filter((r) => r.critical)
    .map((r) => r.id)
const node = (id: string, durationMs: number, ...dependsOn: string[]): Span => ({
  id,
  durationMs,
  dependsOn,
})
const trace = (...spans: Span[]): Trace => ({ name: 'Fixture', spans })
const parse = (data: unknown) => parseTrace(JSON.stringify(data))

describe('parallel proof in milliseconds', () => {
  const base = schedule(parallel)
  it('8 s and 6 s in parallel, then 2 s: 10 s, not 16 s', () => {
    expect(base.total).toBe(10000)
    expect(base.rows.map((r) => [r.id, r.start, r.finish, r.slack])).toEqual([
      ['A', 0, 8000, 0],
      ['B', 0, 6000, 2000],
      ['M', 8000, 10000, 0],
    ])
    expect(previewPaths(base)).toEqual([['A', 'M']])
  })
  it('halving B from 6 s to 3 s saves nothing', () => {
    const run = schedule(parallel, { id: 'B', durationMs: 3000 })
    expect(run.total).toBe(10000)
    expect(base.total - run.total).toBe(0)
    expect(run.rows[1].slack).toBe(5000)
    expect(previewPaths(run)).toEqual([['A', 'M']])
  })
  it('halving A from 8 s to 4 s saves only 2 s and moves the bottleneck', () => {
    const run = schedule(parallel, { id: 'A', durationMs: 4000 })
    expect(run.total).toBe(8000)
    expect(base.total - run.total).toBe(2000)
    expect(run.rows.map((r) => [r.start, r.finish, r.slack])).toEqual([
      [0, 4000, 2000],
      [0, 6000, 0],
      [6000, 8000, 0],
    ])
    expect(previewPaths(run)).toEqual([['B', 'M']])
    expect(schedule(parallel)).toEqual(base)
  })
  it('both branches and both incoming edges are critical on a tie', () => {
    for (const run of [schedule(tied), schedule(parallel, { id: 'A', durationMs: 6000 })]) {
      expect(run.total).toBe(8000)
      expect(run.paths).toBe(2n)
      expect(run.rows.every((r) => r.critical && r.slack === 0)).toBe(true)
      expect(run.rows[2].criticalPredecessors).toEqual(['A', 'B'])
      expect(previewPaths(run)).toEqual([
        ['A', 'M'],
        ['B', 'M'],
      ])
    }
  })
})

describe('scheduling semantics', () => {
  it('does not order nested work, including a parent that is itself an operation', () => {
    const run = schedule(trace(node('P', 10), { ...node('child', 7), parentId: 'P' }))
    expect(run.total).toBe(10)
    expect(run.rows[1].start).toBe(0)
    expect(run.rows[1].slack).toBe(3)
  })
  it('charges a wait exactly once, recomputing all descendants after an edit', () => {
    const run = schedule(retry)
    expect(critical(retry)).toEqual(['A', 'W', 'C', 'M'])
    expect(run.total).toBe(8000)
    expect(run.rows.find((r) => r.kind === 'wait')).toMatchObject({ start: 2000, finish: 3000 })
    const changed = schedule(retry, { id: 'A', durationMs: 0 })
    expect(changed.rows.map((r) => r.start)).toEqual([0, 0, 0, 1000, 5000])
    expect(changed.total).toBe(6000)
    expect(changed.paths).toBe(2n)
    expect(schedule(retry, { id: 'W', durationMs: 0 }).total).toBe(7000)
  })
  it('uses total float, not just the gap until the next operation', () => {
    const run = schedule(trace(node('end', 0, 'x', 'b'), node('x', 8), node('b', 2, 'a'), node('a', 1)))
    expect(Object.fromEntries(run.rows.map((r) => [r.id, r.slack]))).toEqual({
      a: 5,
      b: 5,
      x: 0,
      end: 0,
    })
  })
  it('excludes shortcuts between critical nodes unless the edge is tight', () => {
    const run = schedule(trace(node('a', 2), node('b', 3, 'a'), node('c', 1, 'a', 'b')))
    expect(run.rows[2].criticalPredecessors).toEqual(['b'])
    expect(run.paths).toBe(1n)
  })
  it('counts exponentially many ties without enumerating them in production', () => {
    const spans: Span[] = []
    for (let i = 0; i < 60; i++) {
      const prev = i ? ['a' + (i - 1), 'b' + (i - 1)] : []
      spans.push(node('a' + i, 1, ...prev), node('b' + i, 1, ...prev))
    }
    const run = schedule(trace(...spans))
    expect(run.paths).toBe(2n ** 60n)
    expect(previewPaths(run)).toHaveLength(2)
  })
  it('counts only root-to-sink chains even with zero-duration milestones', () => {
    const run = schedule(trace(node('a', 0), node('b', 0, 'a'), node('c', 0)))
    expect(run.total).toBe(0)
    expect(run.paths).toBe(2n)
    expect(previewPaths(run).sort()).toEqual([['a', 'b'], ['c']])
  })
})

describe('import boundary', () => {
  it('rejects a cycle in a disconnected component and a self-loop', () => {
    expect(() => parse(trace(node('x', 1), node('a', 1, 'b'), node('b', 1, 'a')))).toThrow(/cycle/)
    expect(() => parse(trace(node('a', 1, 'a')))).toThrow(/cycle/)
  })
  it('rejects a missing predecessor even if parent metadata exists', () => {
    expect(() => parse(trace({ ...node('b', 1, 'a'), parentId: 'a' }))).toThrow(/missing predecessor a/)
  })
  it('rejects repeated IDs and duplicate dependencies', () => {
    expect(() => parse(trace(node('a', 2), node('a', 1)))).toThrow(/Duplicate id/)
    expect(() => parse(trace(node('a', 1), node('b', 2, 'a', 'a')))).toThrow(/duplicate predecessor/)
  })
  it('validates shape, units, kind, sizes and explicit dependencies', () => {
    expect(() => parseTrace('{')).toThrow(/Invalid JSON/)
    expect(() => parse({ spans: [] })).toThrow(/128/)
    expect(() => decode({ spans: Array(129).fill({}) })).toThrow(/128/)
    expect(() => parse({ spans: [{ id: 'x', durationMs: 1 }] })).toThrow(/dependsOn/)
    expect(() => parse(trace(node('', 1)))).toThrow(/id/)
    expect(() => parse({ spans: [{ ...node('x', 1), kind: 'group' }] })).toThrow(/kind/)
    for (const d of [-1, 1.25, Infinity, NaN, 86400001, '1000']) {
      expect(() => decode({ spans: [{ ...node('x', 1), durationMs: d }] })).toThrow(/durationMs/)
    }
  })
  it('rejects invalid edits without mutating the input', () => {
    expect(() => schedule(parallel, { id: '?', durationMs: 3 })).toThrow(/Unknown/)
    expect(() => schedule(parallel, { id: 'A', durationMs: -1 })).toThrow(/durationMs/)
    expect(parallel.spans[0].durationMs).toBe(8000)
  })
  it('supports out-of-order rows and opaque IDs', () => {
    const input = parse(trace(node('constructor', 1, '__proto__'), node('__proto__', 2)))
    expect(schedule(input).total).toBe(3)
  })
})
