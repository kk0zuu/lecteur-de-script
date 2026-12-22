import type { Player } from '../hooks/usePlayer';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, StopIcon } from './Icons';

interface Props {
  player: Player;
  title: string;
}

const RATE_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function rateLabel(rate: number): string {
  return `${rate.toFixed(2).replace(/\.00$/, '').replace(/0$/, '')}×`;
}

export function PlayerBar({ player, title }: Props) {
  const { status, position, total, rate, notice, error } = player;
  const loading = status === 'loading';
  const playing = status === 'playing';
  const paused = status === 'paused';
  const active = status !== 'idle';
  const pct = total > 0 && position > 0 ? Math.round((position / total) * 100) : 0;

  const stepRate = (dir: -1 | 1) => {
    const idx = RATE_STEPS.findIndex((r) => Math.abs(r - rate) < 0.01);
    const nextIdx = Math.min(RATE_STEPS.length - 1, Math.max(0, (idx === -1 ? 2 : idx) + dir));
    player.setRate(RATE_STEPS[nextIdx]);
  };

  const stateText = loading ? 'Chargement' : playing ? 'Lecture' : paused ? 'En pause' : 'Prêt';
  const message = error ?? notice ?? title;

  return (
    <footer className="player" aria-label="Lecteur">
      <div className="player-line" aria-hidden="true">
        <div className="player-line-fill" style={{ width: `${pct}%` }} />
      </div>

      <div className="player-in">
        <div className="player-meta">
          <span className={`player-state${loading ? ' is-loading' : ''}`}>{stateText}</span>
          <span
            className={`player-msg${error ? ' is-error' : notice ? ' is-notice' : ''}`}
            title={message}
            aria-live="polite"
          >
            {message}
          </span>
        </div>

        <div className="player-ctrls">
          <button
            type="button"
            className="ic"
            onClick={player.prev}
            title="Réplique précédente (←)"
            aria-label="Réplique précédente"
          >
            <PrevIcon />
          </button>
          <button
            type="button"
            className="ic ic-main"
            onClick={player.toggle}
            title={loading ? 'Arrêter' : playing ? 'Pause (Espace)' : 'Lecture (Espace)'}
            aria-label={loading ? 'Arrêter le chargement' : playing ? 'Pause' : 'Lecture'}
          >
            {loading ? (
              <span className="spinner spinner-light" aria-hidden="true" />
            ) : playing ? (
              <PauseIcon width={22} height={22} />
            ) : (
              <PlayIcon width={22} height={22} />
            )}
          </button>
          <button
            type="button"
            className="ic"
            onClick={player.next}
            title="Réplique suivante (→)"
            aria-label="Réplique suivante"
          >
            <NextIcon />
          </button>
          <button
            type="button"
            className="ic"
            onClick={player.stop}
            title="Arrêter"
            aria-label="Arrêter"
            disabled={!active}
          >
            <StopIcon />
          </button>
        </div>

        <div className="player-side">
          <span className="player-pos">
            {position > 0 ? `${position} / ${total}` : `${total} répliques`}
          </span>
          <div className="rate" role="group" aria-label="Vitesse de lecture">
            <button type="button" onClick={() => stepRate(-1)} aria-label="Ralentir">
              −
            </button>
            <span title="Vitesse de lecture">{rateLabel(rate)}</span>
            <button type="button" onClick={() => stepRate(1)} aria-label="Accélérer">
              +
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
