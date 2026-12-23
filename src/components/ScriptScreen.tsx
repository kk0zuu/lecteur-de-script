import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Cue, ScriptDoc } from '../lib/types';
import type { Player } from '../hooks/usePlayer';
import type { VoiceSlot } from '../lib/voices';
import { NARRATOR, NARRATOR_ACTIONS, isNarratorSpeaker } from '../lib/parse';
import { PlayerBar } from './PlayerBar';
import { CastPanel } from './CastPanel';
import { PencilIcon, VoiceIcon } from './Icons';

/** Couleurs de stylo pour repérer les personnages. Le narrateur reste à l'encre. */
const INK_COLORS = [
  '#1d4f91',
  '#a3261c',
  '#1f6f4a',
  '#7a4a12',
  '#5b3a86',
  '#0f6c7a',
  '#a0316b',
  '#4a5a1f',
  '#8a3b12',
  '#3a4f6b',
];

interface Props {
  doc: ScriptDoc;
  cues: Cue[];
  assignments: Record<string, VoiceSlot>;
  player: Player;
  onUpdateCue: (id: string, patch: Partial<Cue>) => void;
  onChangeSpeaker: (id: string, value: string) => void;
  onAssign: (speaker: string, patch: Partial<VoiceSlot>) => void;
  onRenameSpeaker: (oldName: string, newName: string) => void;
  onChangeLang: (lang: 'fr' | 'en') => void;
  onAutoAssign: () => void;
  onReset: () => void;
}

/** Volume d'une voix de double dialogue (0 à 1, 0,5 par défaut). */
function clampVolume(v: number | undefined): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return 0.5;
  return Math.min(1, Math.max(0, v));
}

/** Nom affiché dans la marge du script pour un locuteur. */
function sideLabel(speaker: string): string {
  if (speaker === NARRATOR) return 'Narrateur · indications';
  if (speaker === NARRATOR_ACTIONS) return 'Narrateur · actions';
  return speaker;
}

function SpeakerOptions({ characters }: { characters: string[] }) {
  return (
    <>
      <option value={NARRATOR}>Narrateur (indications)</option>
      <option value={NARRATOR_ACTIONS}>Narrateur (actions)</option>
      {characters.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
      <option value="__muted__">Muet</option>
      <option value="__new__">+ Nouveau personnage…</option>
    </>
  );
}

/**
 * Le locuteur s'affiche comme du texte de script ; le vrai <select> est
 * superposé de façon invisible pour garder toute l'accessibilité clavier.
 */
function SpeakerPick({
  variant,
  value,
  display,
  characters,
  onChange,
}: {
  variant: 'name' | 'side';
  value: string;
  display: string;
  characters: string[];
  onChange: (value: string) => void;
}) {
  return (
    <span className={`pick pick-${variant}`}>
      <span className={`pick-${variant}-text`} aria-hidden="true">
        {display}
      </span>
      <select
        className="pick-select"
        value={value}
        aria-label="Locuteur de cette réplique"
        title="Changer le locuteur"
        onChange={(e) => onChange(e.target.value)}
      >
        <SpeakerOptions characters={characters} />
      </select>
    </span>
  );
}

export function ScriptScreen({
  doc,
  cues,
  assignments,
  player,
  onUpdateCue,
  onChangeSpeaker,
  onAssign,
  onRenameSpeaker,
  onChangeLang,
  onAutoAssign,
  onReset,
}: Props) {
  const [castOpen, setCastOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  /** Délai du clic simple : annulé si un double-clic (édition) suit. */
  const clickTimer = useRef<number | null>(null);

  const characters = useMemo(() => {
    const out: string[] = [];
    for (const c of cues) {
      if (!isNarratorSpeaker(c.speaker) && c.text.trim() && !out.includes(c.speaker)) out.push(c.speaker);
    }
    return out;
  }, [cues]);

  const speakers = useMemo(() => [NARRATOR, NARRATOR_ACTIONS, ...characters], [characters]);

  const colorOf = useMemo(() => {
    const m = new Map<string, string>();
    m.set(NARRATOR, '#101010');
    m.set(NARRATOR_ACTIONS, '#101010');
    characters.forEach((c, i) => m.set(c, INK_COLORS[i % INK_COLORS.length]));
    return m;
  }, [characters]);

  // Raccourcis clavier : Espace = lecture/pause, flèches = réplique précédente/suivante.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      ) {
        return;
      }
      if (castOpen) return;
      if (e.code === 'Space') {
        if (t && t.tagName === 'BUTTON') return; // le bouton focus agit lui-même
        e.preventDefault();
        player.toggle();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        player.next();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        player.prev();
      } else if (e.code === 'Escape') {
        setEditingId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player, castOpen]);

  // Garder la réplique en cours visible.
  useEffect(() => {
    if (player.index === null) return;
    const cue = cues[player.index];
    if (!cue) return;
    const el = document.getElementById(`cue-${cue.id}`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [player.index, cues]);

  const cancelClickTimer = () => {
    if (clickTimer.current !== null) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
  };

  // Un clic sur un texte lance la lecture à cet endroit ; un double-clic édite.
  const seekToCue = (index: number) => {
    cancelClickTimer();
    clickTimer.current = window.setTimeout(() => {
      clickTimer.current = null;
      player.playFrom(index);
    }, 220);
  };

  useEffect(() => cancelClickTimer, []);

  const startEdit = (cue: Cue) => {
    cancelClickTimer();
    if (player.status !== 'idle') player.stop();
    setEditingId(cue.id);
    setDraft(cue.text);
  };

  const commitEdit = () => {
    if (editingId) {
      const text = draft.replace(/\s+/g, ' ').trim();
      onUpdateCue(editingId, { text });
    }
    setEditingId(null);
  };

  return (
    <div className="workspace">
      <header className="bar">
        <button type="button" className="bar-back" onClick={onReset} title="Importer un autre script">
          ← Nouveau script
        </button>

        <div className="bar-doc">
          <h1>{doc.title}</h1>
          <p>
            {characters.length} personnage{characters.length > 1 ? 's' : ''}, {player.total} réplique
            {player.total > 1 ? 's' : ''} lue{player.total > 1 ? 's' : ''}
          </p>
        </div>

        <div className="bar-actions">
          <div className="lang-switch" role="group" aria-label="Langue du script">
            <button
              type="button"
              className={doc.language === 'fr' ? 'is-on' : ''}
              aria-pressed={doc.language === 'fr'}
              onClick={() => onChangeLang('fr')}
              title="Voix françaises"
            >
              FR
            </button>
            <button
              type="button"
              className={doc.language === 'en' ? 'is-on' : ''}
              aria-pressed={doc.language === 'en'}
              onClick={() => onChangeLang('en')}
              title="Voix anglaises"
            >
              EN
            </button>
          </div>
          <button type="button" className="bar-voices" onClick={() => setCastOpen(true)}>
            <VoiceIcon width={17} height={17} />
            <span className="label-wide">Voix &amp; personnages</span>
            <span className="label-narrow">Voix</span>
          </button>
        </div>
      </header>

      <div className="desk">
        <main className="sheet sheet-script" aria-label={`Script : ${doc.title}`}>
          {characters.length === 0 && (
            <p className="sheet-note">
              Aucun personnage détecté : tout est lu par le narrateur. Survolez une réplique pour
              changer son locuteur.
            </p>
          )}

          {cues.map((cue, i) => {
            const active = player.index === i;
            const isMuted = cue.muted;
            const color = colorOf.get(cue.speaker) ?? '#101010';
            const suffix = cue.kind === 'dialogue' ? cue.label.replace(cue.speaker, '').trim() : '';
            const selected = isMuted ? '__muted__' : cue.speaker;
            const editing = editingId === cue.id;
            const isNamedDialogue = cue.kind === 'dialogue' && !isMuted;
            const cls = ['cue', `cue--${cue.kind}`, isMuted ? 'is-muted' : '', active ? 'is-active' : '']
              .filter(Boolean)
              .join(' ');

            const volume = clampVolume(cue.volume);
            const volumeControl =
              cue.overlapGroup && !isMuted ? (
                <label className="cue-volume" title={`Volume de ${cue.speaker} dans le double dialogue`}>
                  <span>Volume</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={Math.round(volume * 100)}
                    aria-label={`Volume de ${cue.speaker}`}
                    onChange={(e) => onUpdateCue(cue.id, { volume: Number(e.target.value) / 100 })}
                  />
                  <span className="cue-volume-val">{Math.round(volume * 100)} %</span>
                </label>
              ) : null;

            const body = editing ? (
              <div className="cue-editor">
                <textarea
                  autoFocus
                  value={draft}
                  rows={Math.max(2, Math.ceil(draft.length / 44))}
                  aria-label="Texte de la réplique"
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      commitEdit();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingId(null);
                    }
                  }}
                />
                <div className="cue-editor-actions">
                  <button
                    type="button"
                    className="btn btn-solid btn-small"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={commitEdit}
                  >
                    Enregistrer
                  </button>
                  <span>Entrée pour valider · Échap pour annuler</span>
                </div>
              </div>
            ) : (
              <p
                className="cue-text"
                onClick={() => seekToCue(i)}
                onDoubleClick={() => startEdit(cue)}
                title="Cliquer pour lire à partir d'ici · double-cliquer pour modifier"
              >
                {cue.text}
              </p>
            );

            return (
              <article
                key={cue.id}
                id={`cue-${cue.id}`}
                className={cls}
                style={{ ['--spk' as string]: color } as CSSProperties}
              >
                {isNamedDialogue ? (
                  <>
                    <div className="cue-name">
                      <SpeakerPick
                        variant="name"
                        value={cue.speaker}
                        display={cue.speaker}
                        characters={characters}
                        onChange={(v) => onChangeSpeaker(cue.id, v)}
                      />
                      {suffix && <span className="cue-suffix">{suffix}</span>}
                      {!editing && (
                        <button
                          type="button"
                          className="cue-edit"
                          onClick={() => startEdit(cue)}
                          title="Modifier le texte"
                          aria-label="Modifier le texte de cette réplique"
                        >
                          <PencilIcon width={14} height={14} />
                        </button>
                      )}
                    </div>
                    <div className="cue-body">
                      {body}
                      {volumeControl}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="cue-side">
                      <SpeakerPick
                        variant="side"
                        value={selected}
                        display={isMuted ? 'Muet' : sideLabel(cue.speaker)}
                        characters={characters}
                        onChange={(v) => onChangeSpeaker(cue.id, v)}
                      />
                      {isMuted && (cue.kind === 'dialogue' || cue.kind === 'narration') && (
                        <span className="cue-tag">muet</span>
                      )}
                      {!editing && (
                        <button
                          type="button"
                          className="cue-edit"
                          onClick={() => startEdit(cue)}
                          title="Modifier le texte"
                          aria-label="Modifier le texte de cette réplique"
                        >
                          <PencilIcon width={14} height={14} />
                        </button>
                      )}
                    </div>
                    <div className="cue-body">
                      {body}
                      {volumeControl}
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </main>
      </div>

      <PlayerBar player={player} title={doc.title} />

      {castOpen && (
        <>
          <div className="cast-backdrop" onClick={() => setCastOpen(false)} />
          <CastPanel
            speakers={speakers}
            colorOf={colorOf}
            assignments={assignments}
            lang={doc.language}
            onAssign={onAssign}
            onRename={onRenameSpeaker}
            onPreview={player.preview}
            onPreviewVoice={player.previewVoice}
            onAutoAssign={onAutoAssign}
            onClose={() => setCastOpen(false)}
          />
        </>
      )}
    </div>
  );
}
