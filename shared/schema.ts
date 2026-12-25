/** A span is exclusive elapsed work, not an inclusive tracing envelope. */
export interface Span {
  id: string
  name?: string
  durationMs: number
  dependsOn: string[]
  kind?: 'work' | 'wait'
  parentId?: string // descriptive only, never a scheduling constraint
}

export interface Trace {
  name: string
  spans: Span[]
}

export interface TimedSpan extends Span {
  start: number
  finish: number
  slack: number
  critical: boolean
  criticalPredecessors: string[]
}

export interface Schedule {
  rows: TimedSpan[]
  total: number
  paths: bigint
}
