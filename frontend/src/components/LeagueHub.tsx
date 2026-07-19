import { Link2, Unplug, Users } from 'lucide-react'
import { useState } from 'react'

import { useLeague } from '../useLeague'

import './league.css'


function scoringNotes(scoring: Record<string, number>): string[] {
  const notes: string[] = []
  const rec = scoring['rec'] ?? 0
  if (rec === 1) notes.push('Full PPR')
  else if (rec > 0) notes.push(`${rec} PPR`)
  else notes.push('Standard scoring')
  const tePremium = scoring['bonus_rec_te'] ?? 0
  if (tePremium > 0) notes.push(`TE premium +${tePremium}`)
  const passTd = scoring['pass_td']
  if (typeof passTd === 'number') notes.push(`${passTd}pt pass TD`)
  return notes
}

export function LeagueHub() {
  const [draftId, setDraftId] = useState('')
  const {
    leagueId,
    summary,
    rosters,
    loading,
    error,
    connect: connectLeague,
    disconnect,
  } = useLeague()

  const connect = () => {
    const trimmed = draftId.trim()
    if (!trimmed || !connectLeague(trimmed)) return
    setDraftId('')
  }

  return (
    <section className="view-stack" aria-labelledby="league-title">
      <div className="view-heading">
        <div>
          <span className="eyebrow">Sleeper Sync</span>
          <h1 id="league-title">League Hub</h1>
          <p>
            Connect a Sleeper league to pull rosters, records, and scoring straight into
            HuddleBoard. Rostered players are badged on the draft board.
          </p>
        </div>
      </div>

      <div className="league-connect">
        {leagueId ? (
          <>
            <span className="league-connect-status">
              <Link2 size={14} aria-hidden />
              Connected to league <strong>{leagueId}</strong>
            </span>
            <button type="button" className="league-button league-button-ghost" onClick={disconnect}>
              <Unplug size={14} aria-hidden />
              Disconnect
            </button>
          </>
        ) : (
          <>
            <label className="search-field league-id-field">
              <input
                value={draftId}
                onChange={(event) => setDraftId(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') connect()
                }}
                placeholder="Sleeper league ID"
                aria-label="Sleeper league ID"
              />
            </label>
            <button
              type="button"
              className="league-button"
              onClick={connect}
              disabled={!draftId.trim()}
            >
              <Link2 size={14} aria-hidden />
              Connect
            </button>
          </>
        )}
      </div>

      {error && <div className="error-banner">{error}</div>}

      {!leagueId && (
        <div className="data-panel">
          <div className="empty-state">
            <div>
              <strong>No league connected</strong>
              <br />
              <span>
                Paste your Sleeper league ID above to sync rosters. Rostered players are
                badged on the draft board.
              </span>
            </div>
          </div>
        </div>
      )}

      {leagueId && summary && (
        <div className="data-panel league-summary-panel">
          <div className="panel-label">
            <span>{summary.name}</span>
            <span>
              {summary.season} season · {summary.total_rosters} teams
            </span>
          </div>
          <div className="league-summary-body">
            <div className="league-scoring-notes">
              {scoringNotes(summary.scoring).map((note) => (
                <span key={note} className="league-scoring-note">
                  {note}
                </span>
              ))}
            </div>
            <p className="league-hint">Rostered players are badged on the draft board.</p>
          </div>
        </div>
      )}

      {leagueId && (
        <div className={`league-roster-grid ${loading ? 'is-loading' : ''}`}>
          {rosters.map((roster) => (
            <article key={roster.roster_id} className="data-panel league-roster-card">
              <div className="panel-label">
                <span className="league-owner">
                  <Users size={13} aria-hidden />
                  {roster.owner_name}
                </span>
                <span>
                  {roster.wins}-{roster.losses} · {roster.points_for.toFixed(1)} PF
                </span>
              </div>
              <ul className="league-player-list">
                {roster.players.map((player) => (
                  <li
                    key={player.sleeper_id}
                    className={`league-player ${player.name ? '' : 'league-player-unmapped'}`}
                  >
                    <span
                      className={`position-tag position-${(player.position ?? 'na').toLowerCase()}`}
                    >
                      {player.position ?? '??'}
                    </span>
                    <span className="league-player-name">
                      {player.name ?? `Sleeper #${player.sleeper_id}`}
                    </span>
                    <span className="league-player-team">{player.team ?? ''}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
