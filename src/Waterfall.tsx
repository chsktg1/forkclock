import { ChartGantt, CodeXml, Hourglass } from 'lucide-react'
import type { Schedule } from '../shared/schema'
import { percent, time } from './format'

type Props = {
  run: Schedule
  baseline: number
  selected: string
  select: (id: string) => void
  source: () => void
  elapsed: number | null
}

function axisLabel(ms: number) {
  if (ms >= 600_000) return +(ms / 60_000).toFixed(1) + 'm'
  return ms >= 1000 || !ms ? +(ms / 1000).toFixed(3) + 's' : +ms.toFixed(1) + 'ms'
}

export function Waterfall({ run, baseline, selected, select, source, elapsed }: Props) {
  const { rows, total } = run
  const scale = baseline || 1
  const index = new Map(rows.map((r, i) => [r.id, i]))
  const ticks = Array.from({ length: 6 }, (_, i) => i * 20)
  const x = (ms: number) => percent(ms, scale) * 10
  return (
    <section className="panel chart" aria-label="Trace waterfall">
      <div className="panelHead">
        <h2>
          <ChartGantt />
          Waterfall
        </h2>
        <div className="legend">
          <span>
            <i className="hot" />
            Critical path
          </span>
          <span>
            <i className="cool" />
            Non-critical
          </span>
          <span>
            <i className="hatch" />
            Slack
          </span>
        </div>
        <button
          className="plain source"
          onClick={source}
          aria-label="View baseline JSON"
          title="View baseline JSON"
        >
          <CodeXml />
        </button>
      </div>
      <div className="axis grid">
        <span>Operation</span>
        <div className="ticks">
          {baseline
            ? ticks.map((t) => (
                <span key={t} style={{ left: t + '%' }}>
                  {axisLabel((baseline * t) / 100)}
                </span>
              ))
            : '0s'}
        </div>
        <span>Duration</span>
        <span>Slack</span>
      </div>
      <div className="lanes">
        <div className="plot" aria-hidden="true">
          <svg
            viewBox={'0 0 1000 ' + rows.length * 64}
            width="100%"
            height="100%"
            preserveAspectRatio="none"
          >
            <defs>
              <pattern id="stripes" width="10" height="10" patternUnits="userSpaceOnUse">
                <path d="M-1 1L1 -1M0 10L10 0M9 11L11 9" stroke="currentColor" strokeWidth="2" />
              </pattern>
            </defs>
            {ticks.map((t) => (
              <line key={t} x1={t * 10} x2={t * 10} y1={0} y2="100%" className="gridline" />
            ))}
            {rows.map((r, i) =>
              r.criticalPredecessors.map((p) => {
                const prev = index.get(p)!
                const a = x(rows[prev].finish)
                // Offset the vertical stem slightly on top of the slack boundary.
                const stem = Math.min(998, a + 9)
                return (
                  <path
                    key={JSON.stringify([p, r.id])}
                    className="edge"
                    fill="none"
                    d={'M' + a + ' ' + (prev * 64 + 32) + ' H' + stem + ' V' + (i * 64 + 32) + ' H' + a}
                  />
                )
              }),
            )}
            {rows.map((r, i) => (
              <g key={r.id} data-operation={r.id} data-critical={r.critical}>
                {r.slack > 0 && (
                  <rect
                    x={x(r.finish)}
                    y={i * 64 + 20}
                    width={x(r.slack)}
                    height="24"
                    rx="4"
                    className="slack"
                    fill="url(#stripes)"
                  />
                )}
                <rect
                  className={'bar ' + (r.critical ? 'hot' : 'cool')}
                  x={x(r.start)}
                  y={i * 64 + 16}
                  width={x(r.durationMs)}
                  height="32"
                  rx="5"
                />
                {r.durationMs === 0 && (
                  <line
                    className="milestone"
                    x1={x(r.start)}
                    x2={x(r.start)}
                    y1={i * 64 + 16}
                    y2={i * 64 + 48}
                    stroke={r.critical ? 'var(--hot)' : 'var(--cool)'}
                  />
                )}
              </g>
            ))}
          </svg>
          <div className="overlay">
            {total < baseline && (
              <div className="finish" style={{ left: percent(total, scale) + '%' }} />
            )}
            {elapsed !== null && (
              <div className="future" style={{ left: percent(elapsed, scale) + '%' }} />
            )}
          </div>
        </div>
        {rows.map((r) => {
          const info =
            r.name +
            ' (' +
            r.id +
            '): ' +
            time(r.start) +
            ' to ' +
            time(r.finish) +
            ', duration ' +
            time(r.durationMs) +
            ', slack ' +
            time(r.slack) +
            (r.critical ? ', critical' : ', non-critical') +
            ', blocked by ' +
            (r.dependsOn.join(', ') || 'nothing')
          return (
            <button
              key={r.id}
              className="lane grid"
              title={info}
              aria-label={info}
              aria-pressed={selected === r.id}
              onClick={() => select(r.id)}
            >
              <span className="op">
                <b className={r.critical ? 'critical' : ''}>{r.id}</b>
                {r.kind === 'wait' && <Hourglass size={14} />}
                <span>{r.name}</span>
              </span>
              <span className="rail" />
              <span>{time(r.durationMs)}</span>
              <span className={r.critical ? 'accent' : ''}>{time(r.slack)}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
