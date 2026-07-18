import { max } from 'd3-array'
import { format } from 'd3-format'
import { scaleBand, scaleLinear } from 'd3-scale'
import { area, curveMonotoneX, line } from 'd3-shape'
import { useId, useLayoutEffect, useState } from 'react'

export interface FootballChartDatum {
  key: string
  label: string
  context?: string
  values: Record<string, number>
}

export interface FootballChartSeries {
  key: string
  label: string
  color: string
  suffix?: string
}

interface ChartFrameProps {
  eyebrow: string
  title: string
  note: string
  series: FootballChartSeries[]
  children: React.ReactNode
  stageRef: (node: HTMLDivElement | null) => void
}

interface FootballChartProps {
  data: FootballChartDatum[]
  series: FootballChartSeries[]
  eyebrow: string
  title: string
  note: string
  yLabel?: string
  onSelect?: (key: string) => void
}

interface FootballBarChartProps extends FootballChartProps {
  stacked?: boolean
}

const HEIGHT = 250
const MARGIN = { top: 20, right: 18, bottom: 38, left: 52 }
const compactNumber = format('~s')

function formatValue(value: number, suffix = ''): string {
  const body = Number.isInteger(value)
    ? value.toLocaleString()
    : value.toLocaleString(undefined, { maximumFractionDigits: 1 })
  return `${body}${suffix}`
}

function formatAxisValue(value: number): string {
  if (Math.abs(value) < 1_000) {
    return value.toLocaleString(undefined, { maximumFractionDigits: 1 })
  }
  return compactNumber(value)
}

function labelIndexes(length: number): Set<number> {
  const interval = Math.max(1, Math.ceil(length / 9))
  const indexes = new Set<number>()
  for (let index = 0; index < length; index += interval) indexes.add(index)
  if (length > 0) indexes.add(length - 1)
  return indexes
}

function useChartWidth() {
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const [chartWidth, setChartWidth] = useState(620)

  useLayoutEffect(() => {
    if (!stage) return
    const updateWidth = () => setChartWidth(Math.max(320, Math.round(stage.getBoundingClientRect().width)))
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [stage])

  return { chartWidth, stageRef: setStage }
}

function ChartFrame({ eyebrow, title, note, series, children, stageRef }: ChartFrameProps) {
  return (
    <figure className="football-chart-card">
      <figcaption>
        <div>
          <span>{eyebrow}</span>
          <h3>{title}</h3>
          <p>{note}</p>
        </div>
        <div className="chart-legend" aria-label="Chart legend">
          {series.map((item) => (
            <span key={item.key} style={{ '--legend-color': item.color } as React.CSSProperties}>
              {item.label}
            </span>
          ))}
        </div>
      </figcaption>
      <div className="football-chart-stage" ref={stageRef}>{children}</div>
    </figure>
  )
}

function ChartEmpty({ label }: { label: string }) {
  return <div className="chart-empty">No {label.toLowerCase()} data for this selection.</div>
}

export function FootballLineChart({
  data,
  series,
  eyebrow,
  title,
  note,
  yLabel,
  onSelect,
}: FootballChartProps) {
  const gradientId = useId().replaceAll(':', '')
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const { chartWidth, stageRef } = useChartWidth()
  if (data.length === 0 || series.length === 0) {
    return (
      <ChartFrame eyebrow={eyebrow} title={title} note={note} series={series} stageRef={stageRef}>
        <ChartEmpty label={title} />
      </ChartFrame>
    )
  }

  const plotWidth = chartWidth - MARGIN.left - MARGIN.right
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
  const x = scaleBand<string>()
    .domain(data.map((datum) => datum.key))
    .range([MARGIN.left, chartWidth - MARGIN.right])
    .padding(0.18)
  const ceiling = max(data, (datum) => max(series, (item) => datum.values[item.key] ?? 0) ?? 0) ?? 0
  const y = scaleLinear()
    .domain([0, ceiling > 0 ? ceiling * 1.12 : 1])
    .nice(4)
    .range([HEIGHT - MARGIN.bottom, MARGIN.top])
  const areaPath = area<FootballChartDatum>()
    .x((datum) => (x(datum.key) ?? 0) + x.bandwidth() / 2)
    .y0(HEIGHT - MARGIN.bottom)
    .y1((datum) => y(datum.values[series[0].key] ?? 0))
    .curve(curveMonotoneX)
  const visibleLabels = labelIndexes(data.length)
  const active = data.find((datum) => datum.key === activeKey) ?? null
  const activeX = active ? (x(active.key) ?? 0) + x.bandwidth() / 2 : 0
  const tooltipX = activeX < chartWidth * 0.64 ? activeX + 12 : activeX - 178

  return (
    <ChartFrame eyebrow={eyebrow} title={title} note={note} series={series} stageRef={stageRef}>
      <svg viewBox={`0 0 ${chartWidth} ${HEIGHT}`} role="img" aria-label={`${title}. ${note}`}>
        <title>{title}</title>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={series[0].color} stopOpacity="0.26" />
            <stop offset="100%" stopColor={series[0].color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <g className="chart-grid">
          {y.ticks(4).map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={chartWidth - MARGIN.right} y1={y(tick)} y2={y(tick)} />
              <text x={MARGIN.left - 10} y={y(tick)} textAnchor="end" dominantBaseline="middle">
                {formatAxisValue(tick)}
              </text>
            </g>
          ))}
          <text className="chart-axis-label" x={15} y={MARGIN.top + plotHeight / 2} textAnchor="middle" transform={`rotate(-90 15 ${MARGIN.top + plotHeight / 2})`}>
            {yLabel ?? series[0].label}
          </text>
        </g>
        <path d={areaPath(data) ?? ''} fill={`url(#${gradientId})`} />
        {series.map((item, index) => {
          const path = line<FootballChartDatum>()
            .x((datum) => (x(datum.key) ?? 0) + x.bandwidth() / 2)
            .y((datum) => y(datum.values[item.key] ?? 0))
            .curve(curveMonotoneX)
          return <path key={item.key} className={`chart-line ${index > 0 ? 'chart-line-secondary' : ''}`} d={path(data) ?? ''} stroke={item.color} />
        })}
        {data.map((datum, index) => {
          const pointX = (x(datum.key) ?? 0) + x.bandwidth() / 2
          return (
            <g key={datum.key}>
              {visibleLabels.has(index) && (
                <text className="chart-x-label" x={pointX} y={HEIGHT - 15} textAnchor="middle">
                  {datum.label}
                </text>
              )}
              <rect
                className="chart-hit-target"
                x={x(datum.key)}
                y={MARGIN.top}
                width={x.bandwidth()}
                height={plotHeight}
                tabIndex={0}
                role={onSelect ? 'button' : undefined}
                aria-label={`${datum.label}${datum.context ? `, ${datum.context}` : ''}. ${series.map((item) => `${item.label} ${formatValue(datum.values[item.key] ?? 0, item.suffix)}`).join(', ')}`}
                onFocus={() => setActiveKey(datum.key)}
                onBlur={() => setActiveKey(null)}
                onMouseEnter={() => setActiveKey(datum.key)}
                onMouseLeave={() => setActiveKey(null)}
                onClick={() => onSelect?.(datum.key)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelect?.(datum.key)
                  }
                }}
              />
              {series.map((item) => (
                <circle
                  key={item.key}
                  className="chart-point"
                  cx={pointX}
                  cy={y(datum.values[item.key] ?? 0)}
                  r={activeKey === datum.key ? 5 : 3}
                  fill={item.color}
                />
              ))}
            </g>
          )
        })}
        {active && (
          <g className="chart-tooltip" pointerEvents="none">
            <line x1={activeX} x2={activeX} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} />
            <rect x={tooltipX} y={28} width={166} height={48 + series.length * 20} />
            <text className="chart-tooltip-title" x={tooltipX + 12} y={47}>{active.label}{active.context ? ` · ${active.context}` : ''}</text>
            {series.map((item, index) => (
              <g key={item.key}>
                <circle cx={tooltipX + 14} cy={66 + index * 20} r={3} fill={item.color} />
                <text x={tooltipX + 23} y={69 + index * 20}>{item.label}</text>
                <text x={tooltipX + 154} y={69 + index * 20} textAnchor="end">
                  {formatValue(active.values[item.key] ?? 0, item.suffix)}
                </text>
              </g>
            ))}
          </g>
        )}
        <rect className="chart-plot-border" x={MARGIN.left} y={MARGIN.top} width={plotWidth} height={plotHeight} />
      </svg>
      <ul className="sr-only">
        {data.map((datum) => <li key={datum.key}>{datum.label}: {series.map((item) => `${item.label} ${formatValue(datum.values[item.key] ?? 0, item.suffix)}`).join(', ')}</li>)}
      </ul>
    </ChartFrame>
  )
}

export function FootballBarChart({
  data,
  series,
  eyebrow,
  title,
  note,
  yLabel,
  onSelect,
  stacked = false,
}: FootballBarChartProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const { chartWidth, stageRef } = useChartWidth()
  if (data.length === 0 || series.length === 0) {
    return (
      <ChartFrame eyebrow={eyebrow} title={title} note={note} series={series} stageRef={stageRef}>
        <ChartEmpty label={title} />
      </ChartFrame>
    )
  }

  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
  const x = scaleBand<string>()
    .domain(data.map((datum) => datum.key))
    .range([MARGIN.left, chartWidth - MARGIN.right])
    .padding(0.25)
  const groupedX = scaleBand<string>()
    .domain(series.map((item) => item.key))
    .range([0, x.bandwidth()])
    .padding(0.08)
  const ceiling = max(data, (datum) => stacked
    ? series.reduce((total, item) => total + (datum.values[item.key] ?? 0), 0)
    : max(series, (item) => datum.values[item.key] ?? 0) ?? 0) ?? 0
  const y = scaleLinear()
    .domain([0, ceiling > 0 ? ceiling * 1.1 : 1])
    .nice(4)
    .range([HEIGHT - MARGIN.bottom, MARGIN.top])
  const visibleLabels = labelIndexes(data.length)
  const active = data.find((datum) => datum.key === activeKey) ?? null
  const activeX = active ? (x(active.key) ?? 0) + x.bandwidth() / 2 : 0
  const tooltipX = activeX < chartWidth * 0.64 ? activeX + 12 : activeX - 178

  return (
    <ChartFrame eyebrow={eyebrow} title={title} note={note} series={series} stageRef={stageRef}>
      <svg viewBox={`0 0 ${chartWidth} ${HEIGHT}`} role="img" aria-label={`${title}. ${note}`}>
        <title>{title}</title>
        <g className="chart-grid">
          {y.ticks(4).map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={chartWidth - MARGIN.right} y1={y(tick)} y2={y(tick)} />
              <text x={MARGIN.left - 10} y={y(tick)} textAnchor="end" dominantBaseline="middle">{formatAxisValue(tick)}</text>
            </g>
          ))}
          <text className="chart-axis-label" x={15} y={MARGIN.top + plotHeight / 2} textAnchor="middle" transform={`rotate(-90 15 ${MARGIN.top + plotHeight / 2})`}>
            {yLabel ?? series[0].label}
          </text>
        </g>
        {data.map((datum, index) => {
          const datumX = x(datum.key) ?? 0
          let stackedTotal = 0
          return (
            <g key={datum.key}>
              {series.map((item) => {
                const value = datum.values[item.key] ?? 0
                const yTop = stacked ? y(stackedTotal + value) : y(value)
                const yBottom = stacked ? y(stackedTotal) : y(0)
                const bar = (
                  <rect
                    key={item.key}
                    className="chart-bar"
                    x={stacked ? datumX : datumX + (groupedX(item.key) ?? 0)}
                    y={yTop}
                    width={stacked ? x.bandwidth() : groupedX.bandwidth()}
                    height={Math.max(0, yBottom - yTop)}
                    fill={item.color}
                  />
                )
                stackedTotal += value
                return bar
              })}
              {visibleLabels.has(index) && (
                <text className="chart-x-label" x={datumX + x.bandwidth() / 2} y={HEIGHT - 15} textAnchor="middle">{datum.label}</text>
              )}
              <rect
                className="chart-hit-target"
                x={datumX}
                y={MARGIN.top}
                width={x.bandwidth()}
                height={plotHeight}
                tabIndex={0}
                role={onSelect ? 'button' : undefined}
                aria-label={`${datum.label}${datum.context ? `, ${datum.context}` : ''}. ${series.map((item) => `${item.label} ${formatValue(datum.values[item.key] ?? 0, item.suffix)}`).join(', ')}`}
                onFocus={() => setActiveKey(datum.key)}
                onBlur={() => setActiveKey(null)}
                onMouseEnter={() => setActiveKey(datum.key)}
                onMouseLeave={() => setActiveKey(null)}
                onClick={() => onSelect?.(datum.key)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelect?.(datum.key)
                  }
                }}
              />
            </g>
          )
        })}
        {active && (
          <g className="chart-tooltip" pointerEvents="none">
            <line x1={activeX} x2={activeX} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} />
            <rect x={tooltipX} y={28} width={166} height={48 + series.length * 20} />
            <text className="chart-tooltip-title" x={tooltipX + 12} y={47}>{active.label}{active.context ? ` · ${active.context}` : ''}</text>
            {series.map((item, seriesIndex) => (
              <g key={item.key}>
                <circle cx={tooltipX + 14} cy={66 + seriesIndex * 20} r={3} fill={item.color} />
                <text x={tooltipX + 23} y={69 + seriesIndex * 20}>{item.label}</text>
                <text x={tooltipX + 154} y={69 + seriesIndex * 20} textAnchor="end">
                  {formatValue(active.values[item.key] ?? 0, item.suffix)}
                </text>
              </g>
            ))}
          </g>
        )}
      </svg>
      <ul className="sr-only">
        {data.map((datum) => <li key={datum.key}>{datum.label}: {series.map((item) => `${item.label} ${formatValue(datum.values[item.key] ?? 0, item.suffix)}`).join(', ')}</li>)}
      </ul>
    </ChartFrame>
  )
}
