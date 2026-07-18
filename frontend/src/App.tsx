import {
  ArrowLeftRight,
  ClipboardList,
  ChartNoAxesCombined,
  Database,
  Radio,
  UserRoundSearch,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { getMeta } from './api'
import './App.css'
import { DraftBoard } from './components/DraftBoard'
import { PlayerFinder } from './components/PlayerFinder'
import { StatsExplorer } from './components/StatsExplorer'
import { TradeLab } from './components/TradeLab'
import type { MetaResponse } from './types'

type View = 'draft' | 'trade' | 'finder' | 'stats'

const navigation: {
  id: View
  label: string
  note: string
  icon: typeof ClipboardList
}[] = [
  { id: 'draft', label: 'Draft board', note: 'Rank and queue', icon: ClipboardList },
  { id: 'trade', label: 'Trade lab', note: 'Compare assets', icon: ArrowLeftRight },
  { id: 'finder', label: 'Player finder', note: 'Search the field', icon: UserRoundSearch },
  { id: 'stats', label: 'Stats room', note: 'Ten-year archive', icon: ChartNoAxesCombined },
]

function App() {
  const [view, setView] = useState<View>('draft')
  const [meta, setMeta] = useState<MetaResponse | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    getMeta(controller.signal)
      .then(setMeta)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setMetaError(reason instanceof Error ? reason.message : 'Data sources are offline.')
        }
      })
    return () => controller.abort()
  }, [])

  return (
    <div className="app-shell">
      <aside className="rail">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span>H</span>
            <i />
          </div>
          <div>
            <strong>Huddleboard</strong>
            <span>Fantasy command</span>
          </div>
        </div>

        <nav className="primary-nav" aria-label="Command centre">
          {navigation.map((item) => {
            const Icon = item.icon
            return (
              <button
                type="button"
                key={item.id}
                className={view === item.id ? 'active' : ''}
                onClick={() => setView(item.id)}
                aria-current={view === item.id ? 'page' : undefined}
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.note}</small>
                </span>
              </button>
            )
          })}
        </nav>

        <div className="rail-sources">
          <div className="rail-source-heading">
            <Database size={14} />
            <span>Data feeds</span>
          </div>
          {meta?.sources.map((source) => (
            <a href={source.url} target="_blank" rel="noreferrer" key={source.name}>
              <i />
              <span>
                <strong>{source.name}</strong>
                <small>As of {source.as_of}</small>
              </span>
            </a>
          ))}
          {!meta && !metaError && <span className="source-loading">Opening feeds…</span>}
          {metaError && <span className="source-error">{metaError}</span>}
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div>
            <span className="season-badge">{meta?.season ?? '—'} season</span>
            <span className="topbar-divider" />
            <span className="topbar-context">
              {navigation.find((item) => item.id === view)?.label}
            </span>
          </div>
          <div className={`feed-status ${metaError ? 'offline' : ''}`}>
            <Radio size={14} />
            <span>{metaError ? 'Feed unavailable' : meta ? 'Sources current' : 'Connecting'}</span>
          </div>
        </header>

        <main>
          {view === 'draft' && <DraftBoard />}
          {view === 'trade' && <TradeLab />}
          {view === 'finder' && <PlayerFinder />}
          {view === 'stats' && <StatsExplorer />}
        </main>

        <footer className="app-footer">
          <span>Huddleboard // Decision support, not certainty.</span>
          <span>{meta ? `${meta.player_count.toLocaleString()} source records indexed` : 'Open-data pipeline'}</span>
        </footer>
      </div>
    </div>
  )
}

export default App
