import { ArrowRight, ChevronDown, LoaderCircle, Scale, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { evaluateTrade, fetchTradePicks } from '../api'
import type { Player, TradeFormat, TradePick, TradeResult } from '../types'
import { usePlayers } from '../usePlayers'
import './tradelab.css'

type TradeAssetChoice =
  | { kind: 'player'; player: Player }
  | { kind: 'pick'; pick: TradePick }

const FORMAT_OPTIONS: { value: TradeFormat; label: string }[] = [
  { value: 'redraft', label: 'Redraft (rank proxy)' },
  { value: 'redraft-superflex', label: 'Redraft SF (rank proxy)' },
  { value: 'dynasty', label: 'Dynasty 1QB' },
  { value: 'dynasty-superflex', label: 'Dynasty SF' },
]

function assetId(asset: TradeAssetChoice): string {
  return asset.kind === 'player' ? asset.player.id : asset.pick.id
}

// Mirrors the backend redraft proxy curve: value = round(10500 * exp(-rank / 26)).
function proxyValue(rank: number): number {
  return Math.round(10500 * Math.exp(-rank / 26))
}

const MAX_ASSETS_PER_SIDE = 8
const TRADE_WORKSPACE_KEY = 'hb:trade:workspace'

interface StoredTradeWorkspace {
  format: TradeFormat
  send: TradeAssetChoice[]
  receive: TradeAssetChoice[]
}

function isTradeAssetChoice(value: unknown): value is TradeAssetChoice {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false
  if (value.kind === 'player' && 'player' in value && value.player && typeof value.player === 'object') {
    return (
      'id' in value.player &&
      typeof value.player.id === 'string' &&
      'name' in value.player &&
      typeof value.player.name === 'string'
    )
  }
  if (value.kind === 'pick' && 'pick' in value && value.pick && typeof value.pick === 'object') {
    return (
      'id' in value.pick &&
      typeof value.pick.id === 'string' &&
      'name' in value.pick &&
      typeof value.pick.name === 'string'
    )
  }
  return false
}

function loadTradeWorkspace(): StoredTradeWorkspace | null {
  try {
    const raw = window.sessionStorage.getItem(TRADE_WORKSPACE_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<StoredTradeWorkspace>
    if (!FORMAT_OPTIONS.some((option) => option.value === value.format)) return null
    return {
      format: value.format as TradeFormat,
      send: Array.isArray(value.send) ? value.send.filter(isTradeAssetChoice).slice(0, MAX_ASSETS_PER_SIDE) : [],
      receive: Array.isArray(value.receive)
        ? value.receive.filter(isTradeAssetChoice).slice(0, MAX_ASSETS_PER_SIDE)
        : [],
    }
  } catch {
    return null
  }
}

function saveTradeWorkspace(workspace: StoredTradeWorkspace): void {
  try {
    window.sessionStorage.setItem(TRADE_WORKSPACE_KEY, JSON.stringify(workspace))
  } catch {
    // The workbench remains usable when browser storage is unavailable.
  }
}

interface SideProps {
  label: string
  hint: string
  assets: TradeAssetChoice[]
  isDynasty: boolean
  active: boolean
  onActivate: () => void
  onRemove: (id: string) => void
}

function TradeSide({ label, hint, assets, isDynasty, active, onActivate, onRemove }: SideProps) {
  return (
    <div className={`trade-side ${active ? 'active' : ''}`}>
      <button type="button" className="trade-side-heading" onClick={onActivate}>
        <span>{label}</span>
        <small>{active ? 'Adding here' : hint}</small>
      </button>
      <div className="trade-assets">
        {assets.length === 0 ? (
          <button type="button" className="asset-empty" onClick={onActivate}>
            Select this side, then add assets below.
          </button>
        ) : (
          assets.map((asset) => {
            const id = assetId(asset)
            if (asset.kind === 'pick') {
              return (
                <div className="trade-asset" key={id}>
                  <span className="position-tag position-pick">PICK</span>
                  <span>
                    <strong>{asset.pick.name}</strong>
                    <small>Draft pick · {asset.pick.value.toLocaleString()} pts</small>
                  </span>
                  <button type="button" onClick={() => onRemove(id)} aria-label={`Remove ${asset.pick.name}`}>
                    <X size={14} />
                  </button>
                </div>
              )
            }
            const { player } = asset
            return (
              <div className="trade-asset" key={id}>
                <span className={`position-tag position-${player.position.toLowerCase()}`}>
                  {player.position}
                </span>
                <span>
                  <strong>{player.name}</strong>
                  <small>
                    {player.team ?? 'FA'} ·{' '}
                    {(isDynasty ? player.market_value : proxyValue(player.rank))?.toLocaleString()} pts
                  </small>
                </span>
                <button type="button" onClick={() => onRemove(id)} aria-label={`Remove ${player.name}`}>
                  <X size={14} />
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

export function TradeLab() {
  const [initialWorkspace] = useState(loadTradeWorkspace)
  const [format, setFormat] = useState<TradeFormat>(
    initialWorkspace?.format ?? 'dynasty-superflex',
  )
  const [activeSide, setActiveSide] = useState<'send' | 'receive'>('send')
  const [send, setSend] = useState<TradeAssetChoice[]>(initialWorkspace?.send ?? [])
  const [receive, setReceive] = useState<TradeAssetChoice[]>(initialWorkspace?.receive ?? [])
  const [search, setSearch] = useState('')
  const [picks, setPicks] = useState<TradePick[]>([])
  const [picksOpen, setPicksOpen] = useState(false)
  const [result, setResult] = useState<TradeResult | null>(null)
  const [tradeError, setTradeError] = useState<string | null>(null)
  const [selectionError, setSelectionError] = useState<string | null>(null)
  const [evaluating, setEvaluating] = useState(false)
  const isDynasty = format === 'dynasty' || format === 'dynasty-superflex'
  const { data, error, loading } = usePlayers({
    format,
    search,
    sort: isDynasty ? 'value' : 'rank',
    limit: 48,
  })

  useEffect(() => {
    saveTradeWorkspace({ format, send, receive })
  }, [format, send, receive])

  useEffect(() => {
    if (format !== 'dynasty' && format !== 'dynasty-superflex') {
      setPicks([])
      return
    }
    const controller = new AbortController()
    fetchTradePicks(format, controller.signal)
      .then((page) => setPicks(page.items))
      .catch(() => {
        if (!controller.signal.aborted) setPicks([])
      })
    return () => controller.abort()
  }, [format])

  useEffect(() => {
    if (!send.length || !receive.length) {
      setResult(null)
      setTradeError(null)
      setEvaluating(false)
      return
    }
    const controller = new AbortController()
    setEvaluating(true)
    setTradeError(null)
    evaluateTrade(
      format,
      send.map(assetId),
      receive.map(assetId),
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
    () => new Set([...send, ...receive].map(assetId)),
    [send, receive],
  )
  const candidates = useMemo(
    () => (data?.items ?? []).filter((player) => !selectedIds.has(player.id)),
    [data, selectedIds],
  )
  const activeAssets = activeSide === 'send' ? send : receive
  const activeSideFull = activeAssets.length >= MAX_ASSETS_PER_SIDE

  const addAsset = (asset: TradeAssetChoice, side: 'send' | 'receive') => {
    const sideAssets = side === 'send' ? send : receive
    if (sideAssets.length >= MAX_ASSETS_PER_SIDE) {
      setSelectionError(`Each side can contain up to ${MAX_ASSETS_PER_SIDE} assets.`)
      return
    }
    setSelectionError(null)
    if (side === 'send') setSend((current) => [...current, asset])
    else setReceive((current) => [...current, asset])
  }

  const changeFormat = (nextFormat: TradeFormat) => {
    if (nextFormat === format) return
    setFormat(nextFormat)
    setSend([])
    setReceive([])
    setResult(null)
    setSelectionError(null)
  }

  return (
    <section className="view-stack" aria-labelledby="trade-title">
      <div className="view-heading">
        <div>
          <span className="eyebrow">Trade market</span>
          <h1 id="trade-title">Trade lab</h1>
          <p>Compare both sides against the current open market, not a static gut check.</p>
        </div>
        <div className="format-switch trade-format-switch">
          {FORMAT_OPTIONS.map((option) => (
            <button
              type="button"
              key={option.value}
              className={format === option.value ? 'active' : ''}
              onClick={() => changeFormat(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="trade-workbench">
        <div className="trade-sides">
          <TradeSide
            label="You send"
            hint="Click to add"
            assets={send}
            isDynasty={isDynasty}
            active={activeSide === 'send'}
            onActivate={() => setActiveSide('send')}
            onRemove={(id) => {
              setSelectionError(null)
              setSend((current) => current.filter((asset) => assetId(asset) !== id))
            }}
          />
          <div className="trade-arrow" aria-hidden="true"><ArrowRight size={20} /></div>
          <TradeSide
            label="You receive"
            hint="Click to add"
            assets={receive}
            isDynasty={isDynasty}
            active={activeSide === 'receive'}
            onActivate={() => setActiveSide('receive')}
            onRemove={(id) => {
              setSelectionError(null)
              setReceive((current) => current.filter((asset) => assetId(asset) !== id))
            }}
          />
        </div>

        {isDynasty && (
          <div className="picks-panel">
            <button
              type="button"
              className="picks-toggle"
              aria-expanded={picksOpen}
              onClick={() => setPicksOpen((open) => !open)}
            >
              <ChevronDown size={16} className={picksOpen ? 'open' : ''} aria-hidden="true" />
              <strong>Add picks</strong>
              <small>{picks.length} draft picks on the market</small>
            </button>
            {picksOpen && (
              <div className="picks-list">
                {picks.length === 0 ? (
                  <div className="empty-state">No pick values available right now.</div>
                ) : (
                  picks.map((pick) => {
                    const taken = selectedIds.has(pick.id)
                    return (
                      <div className="pick-row" key={pick.id}>
                        <span className="position-tag position-pick">PICK</span>
                        <span className="pick-name">
                          <strong>{pick.name}</strong>
                          <small>{pick.value.toLocaleString()} pts</small>
                        </span>
                        <span className="pick-actions">
                          <button
                            type="button"
                            disabled={taken || send.length >= MAX_ASSETS_PER_SIDE}
                            onClick={() => addAsset({ kind: 'pick', pick }, 'send')}
                          >
                            Send
                          </button>
                          <button
                            type="button"
                            disabled={taken || receive.length >= MAX_ASSETS_PER_SIDE}
                            onClick={() => addAsset({ kind: 'pick', pick }, 'receive')}
                          >
                            Receive
                          </button>
                        </span>
                      </div>
                    )
                  })
                )}
              </div>
            )}
          </div>
        )}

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
                {result.basis === 'rank-proxy' && (
                  <span className="basis-note">
                    Values are a rank-based proxy from consensus ranks, not market prices.
                  </span>
                )}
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
        {(error || selectionError || tradeError) && (
          <div className="error-banner">{error ?? selectionError ?? tradeError}</div>
        )}
      </div>

      <div className="candidate-panel">
        <div className="candidate-toolbar">
          <div>
            <span className="panel-kicker">Player market</span>
            <strong>
              Adding to: {activeSide === 'send' ? 'You send' : 'You receive'} ·{' '}
              {activeAssets.length}/{MAX_ASSETS_PER_SIDE}
            </strong>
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
        {loading && !data ? (
          <div className="loading-candidates">Loading market values…</div>
        ) : (
          <div className="candidate-grid">
            {candidates.slice(0, 24).map((player) => (
              <button
                type="button"
                key={player.id}
                disabled={activeSideFull}
                onClick={() => addAsset({ kind: 'player', player }, activeSide)}
              >
                <span className={`position-tag position-${player.position.toLowerCase()}`}>
                  {player.position}
                </span>
                <span>
                  <strong>{player.name}</strong>
                  <small>{player.team ?? 'FA'} · ECR {player.rank.toFixed(1)}</small>
                </span>
                <b>{(isDynasty ? player.market_value : proxyValue(player.rank))?.toLocaleString()}</b>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
