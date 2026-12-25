import type { Schedule, Span, TimedSpan, Trace } from '../shared/schema'

export const MAX_BYTES = 1_048_576
const MAX_MS = 86_400_000
const MAX_NODES = 128

function record(x: unknown, where: string): Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error(where + ' must be an object.')
  return x as Record<string, unknown>
}

function label(x: unknown, field: string): string {
  if (typeof x !== 'string' || !x.trim() || x.length > 80 || x !== x.trim()) {
    throw Error(field + ' must be 1 to 80 characters without surrounding spaces.')
  }
  return x
}

function checkDuration(x: unknown, id: string): asserts x is number {
  if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x > MAX_MS) {
    throw Error(id + ': durationMs must be an integer from 0 to 86400000.')
  }
}

/** Decode only recognized fields. Graph integrity is checked by schedule(). */
export function decode(input: unknown): Trace {
  const root = record(input, 'Trace')
  if (!Array.isArray(root.spans) || !root.spans.length || root.spans.length > MAX_NODES) {
    throw Error('Expected a spans array with 1 to 128 operations.')
  }
  const spans = root.spans.map((raw, i): Span => {
    const s = record(raw, 'Span ' + (i + 1))
    const id = label(s.id, 'Span ' + (i + 1) + ' id')
    checkDuration(s.durationMs, id)
    if (!Array.isArray(s.dependsOn)) throw Error(id + ': supply dependsOn, even if empty.')
    if (s.kind !== undefined && s.kind !== 'work' && s.kind !== 'wait') {
      throw Error(id + ': kind must be work or wait.')
    }
    return {
      id,
      durationMs: s.durationMs,
      dependsOn: s.dependsOn.map((x) => label(x, id + ' predecessor')),
      kind: s.kind ?? 'work',
      name: s.name === undefined ? id : label(s.name, id + ' name'),
      parentId: s.parentId === undefined ? undefined : label(s.parentId, id + ' parentId'),
    }
  })
  return { name: root.name === undefined ? 'Local trace' : label(root.name, 'Trace name'), spans }
}

export interface Edit {
  id: string
  durationMs: number
}

/** Kahn order, then forward earliest finishes and reverse latest finishes.
 * Roots start at 0; all sinks feed an implicit zero-cost completion event.
 * parentId is deliberately absent from every edge calculation.
 */
export function schedule(trace: Trace, edit?: Edit): Schedule {
  const byId = new Map<string, Span>()
  const children = new Map<string, string[]>()
  const pending = new Map<string, number>()
  const queue: string[] = []
  if (!trace.spans.length) throw Error('Empty trace.')
  for (const span of trace.spans) {
    const { id, dependsOn } = span
    if (byId.has(id)) throw Error('Duplicate id: ' + id)
    if (new Set(dependsOn).size !== dependsOn.length) throw Error(id + ': duplicate predecessor.')
    checkDuration(span.durationMs, id)
    byId.set(id, span)
    children.set(id, [])
    pending.set(id, dependsOn.length)
    if (!dependsOn.length) queue.push(id)
  }
  if (edit) {
    const base = byId.get(edit.id)
    if (!base) throw Error('Unknown operation: ' + edit.id)
    checkDuration(edit.durationMs, edit.id)
    byId.set(edit.id, { ...base, durationMs: edit.durationMs })
  }
  for (const { id, dependsOn } of byId.values()) {
    for (const p of dependsOn) {
      const out = children.get(p)
      if (!out) throw Error(id + ': missing predecessor ' + p)
      out.push(id)
    }
  }

  const times = new Map<string, TimedSpan>()
  const counts = new Map<string, bigint>()
  let total = 0
  // FIFO by index, so even a wide fan-out takes linear queue work.
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    const span = byId.get(id)!
    const start = span.dependsOn.reduce((t, p) => Math.max(t, times.get(p)!.finish), 0)
    const finish = start + span.durationMs
    const tight = span.dependsOn.filter((p) => times.get(p)!.finish === start)
    counts.set(id, tight.length ? tight.reduce((n, p) => n + counts.get(p)!, 0n) : 1n)
    times.set(id, { ...span, start, finish, slack: 0, critical: false, criticalPredecessors: tight })
    total = Math.max(total, finish)
    for (const child of children.get(id)!) {
      const left = pending.get(child)! - 1
      pending.set(child, left)
      if (left === 0) queue.push(child)
    }
  }
  if (times.size !== byId.size) throw Error('Dependency cycle: not all operations can start.')

  let paths = 0n
  for (let i = queue.length - 1; i >= 0; i--) {
    const row = times.get(queue[i])!
    const out = children.get(row.id)!
    const latestFinish = out.reduce((t, c) => {
      const child = times.get(c)!
      return Math.min(t, child.start + child.slack)
    }, total)
    row.slack = latestFinish - row.finish
    row.critical = row.slack === 0
    if (!row.critical) row.criticalPredecessors = []
    if (!out.length && row.critical) paths += counts.get(row.id)!
  }
  return { rows: [...times.values()], total, paths }
}

export function parseTrace(text: string): Trace {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw Error('Invalid JSON. Check commas and quotes.')
  }
  const trace = decode(data)
  schedule(trace)
  return trace
}
