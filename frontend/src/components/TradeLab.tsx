import { ArrowRight, LoaderCircle, Scale, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { evaluateTrade } from '../api'
import type { Player, TradeFormat, TradeResult } from '../types'
import { usePlayers } from '../usePlayers'

interface SideProps {
  label: string
  hint: string
  players: Player[]
  active: boolean
  onActivate: () => void
  onRemove: (id: string) => void
}

function TradeSide({ label, hint, players, active, onActivate, onRemove }: SideProps) {
  return (
    <div className={`trade-side ${active ? 'active' : ''}`}>
      <button type="button" className="trade-side-heading" onClick={onActivate}>
        <span>{label}</span>
        <small>{active ? 'Adding here' : hint}</small>
      </button>
      <div className="trade-assets">
        {players.length === 0 ? (
          <button type="button" className="asset-empty" onClick={onActivate}>
            Select this side, then add players below.
          </button>
        ) : (
          players.map((player) => (
            <div className="trade-asset" key={player.id}>
              <span className={`position-tag position-${player.position.toLowerCase()}`}>
                {player.position}
              </span>
              <span>
                <strong>{player.name}</strong>
                <small>{player.team ?? 'FA'} · {player.market_value?.toLocaleString()} pts</small>
              </span>
              <button
                type="button"
                onClick={() => onRemove(player.id)}
                aria-label={`Remove ${player.name}`}
              >
                <X size={14} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

export function TradeLab() {
  const [format, setFormat] = useState<TradeFormat>('dynasty-superflex')
  const [activeSide, setActiveSide] = useState<'send' | 'receive'>('send')
  const [send, setSend] = useState<Player[]>([])
  const [receive, setReceive] = useState<Player[]>([])
  const [search, setSearch] = useState('')
  const [result, setResult] = useState<TradeResult | null>(null)
  const [tradeError, setTradeError] = useState<string | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const { data, error, loading } = usePlayers({
    format,
    sort: 'value',
    limit: 160,
  })

  useEffect(() => {
    setSend([])
    setReceive([])
    setResult(null)
  }, [format])

  useEffect(() => {
    if (!send.length || !receive.length) {
      setResult(null)
      setTradeError(null)
      return
    }
    const controller = new AbortController()
    setEvaluating(true)
    setTradeError(null)
    evaluateTrade(
      format,
      send.map((player) => player.id),
      receive.map((player) => player.id),
      controller.signal,
    )
      .then(setResult)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setTradeError(reason instanceof Error ? reason.message : 'Trade could not be evaluated.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setEvaluating(false)
      })
    return () => controller.abort()
  }, [format, send, receive])

  const selectedIds = useMemo(
    () => new Set([...send, ...receive].map((player) => player.id)),
    [send, receive],
  )
  const candidates = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return (data?.items ?? []).filter(
      (player) =>
        !selectedIds.has(player.id) &&
        (!needle || player.name.toLowerCase().includes(needle)),
    )
  }, [data, search, selectedIds])

  return (
    <section className="view-stack" aria-labelledby="trade-title">
      <div className="view-heading">
        <div>
          <span className="eyebrow">Dynasty market</span>
          <h1 id="trade-title">Trade lab</h1>
          <p>Compare both sides against the current open market, not a static gut check.</p>
        </div>
        <div className="format-switch">
          <button
            type="button"
            className={format === 'dynasty' ? 'active' : ''}
            onClick={() => setFormat('dynasty')}
          >
            1QB
          </button>
          <button
            type="button"
            className={format === 'dynasty-superflex' ? 'active' : ''}
            onClick={() => setFormat('dynasty-superflex')}
          >
            Superflex
          </button>
        </div>
      </div>

      <div className="trade-workbench">
        <div className="trade-sides">
          <TradeSide
            label="You send"
            hint="Click to add"
            players={send}
            active={activeSide === 'send'}
            onActivate={() => setActiveSide('send')}
            onRemove={(id) => setSend((current) => current.filter((player) => player.id !== id))}
          />
          <div className="trade-arrow" aria-hidden="true"><ArrowRight size={20} /></div>
          <TradeSide
            label="You receive"
            hint="Click to add"
            players={receive}
            active={activeSide === 'receive'}
            onActivate={() => setActiveSide('receive')}
            onRemove={(id) => setReceive((current) => current.filter((player) => player.id !== id))}
          />
        </div>

        <div className="trade-readout" aria-live="polite">
          <div className="readout-icon"><Scale size={20} /></div>
          {evaluating ? (
            <div className="readout-copy">
              <strong><LoaderCircle className="spin" size={16} /> Recalculating market</strong>
              <span>Checking both asset groups.</span>
            </div>
          ) : result ? (
            <>
              <div className="readout-copy">
                <strong>{result.verdict}</strong>
                <span>Market balance {result.balance_percent}% · Updated {result.updated_at}</span>
              </div>
              <div className="trade-totals">
                <span>{result.send.total.toLocaleString()}</span>
                <i><b style={{ width: `${result.balance_percent}%` }} /></i>
                <span>{result.receive.total.toLocaleString()}</span>
              </div>
            </>
          ) : (
            <div className="readout-copy">
              <strong>Build both sides</strong>
              <span>The market comparison updates automatically.</span>
            </div>
          )}
        </div>
        {(error || tradeError) && <div className="error-banner">{error ?? tradeError}</div>}
      </div>

      <div className="candidate-panel">
        <div className="candidate-toolbar">
          <div>
            <span className="panel-kicker">Player market</span>
            <strong>Adding to: {activeSide === 'send' ? 'You send' : 'You receive'}</strong>
          </div>
          <label className="search-field">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Search market</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search the market"
            />
          </label>
        </div>
        {loading ? (
          <div className="loading-candidates">Loading market values…</div>
        ) : (
          <div className="candidate-grid">
            {candidates.slice(0, 24).map((player) => (
              <button
                type="button"
                key={player.id}
                onClick={() => {
                  if (activeSide === 'send') setSend((current) => [...current, player])
                  else setReceive((current) => [...current, player])
                }}
              >
                <span className={`position-tag position-${player.position.toLowerCase()}`}>
                  {player.position}
                </span>
                <span>
                  <strong>{player.name}</strong>
                  <small>{player.team ?? 'FA'} · ECR {player.rank.toFixed(1)}</small>
                </span>
                <b>{player.market_value?.toLocaleString()}</b>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
