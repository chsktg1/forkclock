import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import {
  ArrowDownRight,
  BookOpen,
  ChevronDown,
  Clock3,
  FileUp,
  GitFork,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react'
import type { Schedule, TimedSpan, Trace } from '../shared/schema'
import { MAX_BYTES, parseTrace, schedule } from './graph'
import { samples } from './samples'
import { percent, previewPaths, time } from './format'
import { Waterfall } from './Waterfall'

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close()
      }}
    >
      <article>
        <div className="panelHead">
          <h2>{title}</h2>
          <button className="plain" aria-label="Close" onClick={() => ref.current?.close()}>
            <X />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  )
}

function Guide() {
  return (
    <div className="guide">
      <h3>Read the waterfall</h3>
      <p>
        Each row starts when all its predecessors finish. Orange bars form the longest blocking paths.
        Stripes show total slack: how far an operation can slip without delaying completion.
      </p>
      <h3>Try both branches</h3>
      <p>
        Open Parallel branches. Select B, then Halve. Now select A and halve it instead. Each selection
        starts from the original trace. Choose Tie to set A to 6 s.
      </p>
      <p>
        The axis stays at the original scale. A dashed green line marks an earlier finish. Replay sweeps
        the simulated schedule, compressed to at most 12 seconds.
      </p>
      <h3>Import a local fixture</h3>
      <p>
        Use the code button to inspect the input format. Each operation needs a unique string id, integer
        durationMs and a dependsOn array. Use exclusive work only. Split out any waits as separate
        operations with kind "wait". Parent IDs never create edges.
      </p>
      <p>
        Read-only, in memory. Up to 128 operations and 1 MiB per JSON file. There is no agent execution
        or prediction of new retries, answers or queueing.
      </p>
    </div>
  )
}

function Summary({ base, run }: { base: Schedule; run: Schedule }) {
  const saved = base.total - run.total
  const chains = previewPaths(run)
    .map((p) => p.join(' → '))
    .join('  ·  ')
  return (
    <section aria-label="Simulation summary" className="summary panel" aria-live="polite">
      <div>
        <span>
          <Clock3 />
          Baseline
        </span>
        <strong>{time(base.total)}</strong>
      </div>
      <div>
        <span>
          <Timer />
          Simulated
        </span>
        <strong data-testid="total">{time(run.total)}</strong>
      </div>
      <div>
        <span>
          <ArrowDownRight />
          Time saved
        </span>
        <strong className={saved ? 'positive' : ''} data-testid="saved">
          {time(saved)}
          <small>{+percent(saved, base.total).toFixed(1)}%</small>
        </strong>
      </div>
      <div>
        <span>
          <GitFork />
          Critical {run.paths === 1n ? 'path' : 'paths'}
        </span>
        <strong className="chain accent" title={chains}>
          {run.paths > 2n || chains.length > 25 ? run.paths.toString() + ' paths' : chains}
        </strong>
      </div>
    </section>
  )
}

function Insight({
  original,
  row,
  base,
  run,
  potential,
}: {
  original: TimedSpan
  row: TimedSpan
  base: Schedule
  run: Schedule
  potential: number
}) {
  const cut = original.durationMs - row.durationMs
  const saved = base.total - run.total
  const alternative = run.rows.find((r) => r.critical && !base.rows.find((b) => b.id === r.id)!.critical)
  let heading = 'On the critical path'
  let detail = 'Shortening ' + row.id + ' can save up to ' + time(potential) + ' of wall time.'
  if (!original.durationMs) {
    heading = 'Zero-duration event'
    detail = 'This event has no work to shorten. Choose another operation.'
  } else if (run.total === 0) {
    heading = 'All work removed'
    detail = 'The remaining operations take no time.'
  } else if (run.paths > 1n && row.critical && saved === potential && row.durationMs > 0) {
    heading = 'Tied critical paths'
    detail =
      'Another path finishes at the same time. Shortening ' + row.id + ' further won’t move the finish.'
  } else if (cut > 0 && saved === 0) {
    heading = 'No wall time saved'
    detail =
      'You cut ' +
      time(cut) +
      ' from ' +
      row.id +
      ', but another path still takes ' +
      time(run.total) +
      '.'
  } else if (cut > saved) {
    heading = 'The bottleneck moved'
    detail =
      'Cutting ' +
      time(cut) +
      ' saves only ' +
      time(saved) +
      '. ' +
      (alternative ? alternative.id + ' now sets the pace.' : 'A different path now limits the run.')
  } else if (!row.critical) {
    heading = 'Off the critical path'
    detail =
      row.id + ' has ' + time(row.slack) + ' of slack. Shortening it alone won’t reduce wall time.'
  } else if (cut) {
    heading = 'Every millisecond counts'
    detail = 'The full ' + time(saved) + ' reduction translates into wall time saved.'
  }
  return (
    <aside>
      <div>
        <Lightbulb />
        {heading}
      </div>
      <p>{detail}</p>
    </aside>
  )
}

function useReplay(total: number) {
  const [elapsed, setElapsed] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const offset = useRef(0)
  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    const initial = offset.current
    const timer = window.setInterval(() => {
      const now = initial + (performance.now() - start) * Math.max(1, total / 12000)
      if (now >= total) {
        setPlaying(false)
        offset.current = 0
        setElapsed(null)
      } else {
        offset.current = now
        setElapsed(Math.floor(now))
      }
    }, 32)
    return () => window.clearInterval(timer)
  }, [playing, total])
  function stop() {
    setPlaying(false)
    offset.current = 0
    setElapsed(null)
  }
  return { elapsed, playing, toggle: () => setPlaying((p) => !p), stop }
}

function Workspace({
  trace,
  choices,
  choose,
  showSource,
}: {
  trace: Trace
  choices: Trace[]
  choose: (t: Trace) => void
  showSource: () => void
}) {
  const base = useMemo(() => schedule(trace), [trace])
  const [id, setId] = useState(base.rows.find((r) => r.critical && r.durationMs)?.id ?? base.rows[0].id)
  const original = base.rows.find((r) => r.id === id)!
  const [duration, setDuration] = useState(original.durationMs)
  const run = useMemo(() => schedule(trace, { id, durationMs: duration }), [trace, id, duration])
  const potential = useMemo(
    () => base.total - schedule(trace, { id, durationMs: 0 }).total,
    [trace, base, id],
  )
  const row = run.rows.find((r) => r.id === id)!
  const replay = useReplay(run.total)
  function edit(ms: number) {
    replay.stop()
    setDuration(ms)
  }
  function select(next: string) {
    if (next === id) return
    setId(next)
    edit(base.rows.find((r) => r.id === next)!.durationMs)
  }
  return (
    <>
      <div className="traceHead">
        <div>
          <div className="eyebrow">
            {samples.includes(trace) ? 'Sample trace' : 'Local file'} · {run.rows.length}{' '}
            {run.rows.length === 1 ? 'operation' : 'operations'}
          </div>
          <label className="picker title">
            <h1>{trace.name}</h1>
            <ChevronDown />
            <select
              aria-label="Trace"
              value={choices.indexOf(trace)}
              onChange={(e) => choose(choices[Number(e.target.value)])}
            >
              {choices.map((t, i) => (
                <option key={i} value={i}>
                  {t.name}
                  {i >= samples.length ? ' (local)' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button className="primary" onClick={replay.toggle} disabled={!run.total}>
          {replay.playing ? <Pause /> : <Play />}
          {replay.playing ? 'Pause' : replay.elapsed !== null ? 'Resume' : 'Replay'}
        </button>
      </div>
      <Summary run={run} base={base} />
      <Waterfall
        run={run}
        baseline={base.total}
        selected={id}
        select={select}
        source={showSource}
        elapsed={replay.elapsed}
      />
      <section className="panel simulator" aria-label="What-if simulator">
        <div className="panelHead">
          <h2>
            <SlidersHorizontal />
            What-if simulator
          </h2>
          <button
            className="plain reset"
            disabled={duration === original.durationMs}
            onClick={() => edit(original.durationMs)}
          >
            <RotateCcw />
            Reset
          </button>
        </div>
        <div className="controls">
          <div className="operation">
            <span>Operation</span>
            <label className="picker choice">
              <span>
                {id}
                {row.name !== id ? ' · ' + row.name : ''}
              </span>
              <ChevronDown />
              <select aria-label="Operation" value={id} onChange={(e) => select(e.target.value)}>
                {base.rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.id} · {r.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="muted">Blocked by: {row.dependsOn.join(', ') || 'None'}</div>
          </div>
          <div className="slider">
            <div>
              <label htmlFor="duration">Duration</label>
              <output htmlFor="duration">{time(duration)}</output>
              {potential > 0 && potential < original.durationMs && (
                <button
                  title="Match the next longest path"
                  onClick={() => edit(original.durationMs - potential)}
                >
                  Tie
                </button>
              )}
              <button
                onClick={() => edit(Math.round(original.durationMs / 2))}
                disabled={original.durationMs < 2}
              >
                Halve
              </button>
            </div>
            <input
              id="duration"
              type="range"
              min={0}
              max={original.durationMs}
              step={1}
              disabled={!original.durationMs}
              value={duration}
              aria-valuetext={time(duration)}
              style={{ backgroundSize: percent(duration, original.durationMs) + '% 5px, 100% 5px' }}
              onChange={(e) => edit(Number(e.target.value))}
            />
            <div className="muted">
              <span>0 s</span>
              <span>{time(original.durationMs)} original</span>
            </div>
          </div>
          <Insight original={original} row={row} base={base} run={run} potential={potential} />
        </div>
      </section>
      <footer>Fixed dependencies · Unlimited parallel capacity · One edit at a time</footer>
    </>
  )
}

export function App() {
  const [trace, setTrace] = useState(samples[0])
  const [local, setLocal] = useState<Trace | null>(null)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<'guide' | 'source' | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const [revision, setRevision] = useState(0)
  async function load(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target.files?.[0]
    if (!input) return
    event.target.value = ''
    setLoading(true)
    try {
      if (input.size > MAX_BYTES) throw Error('File is larger than 1 MiB.')
      const next = parseTrace(await input.text())
      setError('')
      setRevision((n) => n + 1)
      setLocal(next)
      setTrace(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read this file.')
    } finally {
      setLoading(false)
    }
  }
  const choices = local ? [...samples, local] : samples
  return (
    <>
      <header>
        <nav>
          <div className="brand">
            <Timer />
            ForkClock
          </div>
          <span>Agent trace profiler</span>
          <button
            className="plain guideButton"
            onClick={() => setModal('guide')}
            aria-label="How it works"
          >
            <BookOpen />
            <span>How it works</span>
          </button>
          <button onClick={() => file.current?.click()} disabled={loading}>
            <FileUp />
            Import JSON
          </button>
          <input
            type="file"
            hidden
            ref={file}
            accept=".json,application/json"
            aria-label="Local JSON file"
            onChange={load}
          />
        </nav>
      </header>
      <main>
        {error && (
          <div role="alert">
            Import failed: {error}
            <button className="plain" aria-label="Dismiss error" onClick={() => setError('')}>
              <X />
            </button>
          </div>
        )}
        <Workspace
          key={choices.indexOf(trace) + ':' + revision}
          trace={trace}
          choices={choices}
          choose={(t) => {
            setTrace(t)
            setError('')
          }}
          showSource={() => setModal('source')}
        />
      </main>
      {modal && (
        <Modal
          title={modal === 'guide' ? 'How it works' : 'Baseline JSON (normalized)'}
          close={() => setModal(null)}
        >
          {modal === 'guide' ? <Guide /> : <pre>{JSON.stringify(trace, null, 2)}</pre>}
        </Modal>
      )}
    </>
  )
}
