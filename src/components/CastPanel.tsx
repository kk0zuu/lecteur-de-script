import { useEffect, useState } from 'react';
import type { Gender, VoiceSlot } from '../lib/voices';
import { STYLE_LABELS, voiceById, voiceModel, voicesForLanguage } from '../lib/voices';
import { piper } from '../lib/piperClient';
import { NARRATOR, NARRATOR_ACTIONS, isNarratorSpeaker } from '../lib/parse';
import { CloseIcon } from './Icons';
import { VoiceGallery } from './VoiceGallery';
import type { PreviewProgress } from '../hooks/usePlayer';

interface Props {
  speakers: string[];
  colorOf: Map<string, string>;
  assignments: Record<string, VoiceSlot>;
  lang: 'fr' | 'en';
  onAssign: (speaker: string, patch: Partial<VoiceSlot>) => void;
  onRename: (oldName: string, newName: string) => void;
  onPreview: (speaker: string, onProgress?: (p: PreviewProgress) => void) => Promise<void>;
  onPreviewVoice: (voiceId: string, onProgress?: (p: PreviewProgress) => void) => Promise<void>;
  onAutoAssign: () => void;
  onClose: () => void;
}

export function CastPanel({
  speakers,
  colorOf,
  assignments,
  lang,
  onAssign,
  onRename,
  onPreview,
  onPreviewVoice,
  onAutoAssign,
  onClose,
}: Props) {
  const pool = voicesForLanguage(lang);
  const [stored, setStored] = useState<Set<string>>(new Set());
  const [testing, setTesting] = useState<{ speaker: string; pct: number | null } | null>(null);
  const [gallerySpeaker, setGallerySpeaker] = useState<string | null>(null);

  const refreshStored = () => {
    piper
      .stored()
      .then((ids) => setStored(new Set(ids)))
      .catch(() => undefined);
  };

  useEffect(() => {
    refreshStored();
  }, []);

  // Fermeture avec Échap (la galerie gère elle-même Échap quand elle est ouverte).
  useEffect(() => {
    if (gallerySpeaker) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, gallerySpeaker]);

  async function test(speaker: string) {
    if (testing) return;
    setTesting({ speaker, pct: null });
    try {
      await onPreview(speaker, (p: PreviewProgress) => {
        const pct = p.total > 0 ? Math.min(100, Math.round((p.loaded / p.total) * 100)) : null;
        setTesting((cur) => (cur && cur.speaker === speaker ? { speaker, pct } : cur));
      });
    } finally {
      setTesting(null);
      refreshStored();
    }
  }

  return (
    <aside className="cast" aria-label="Voix et personnages">
      <header className="cast-head">
        <div>
          <h2>Voix &amp; personnages</h2>
          <p>Une voix par locuteur. Les noms ne sont jamais lus.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <CloseIcon />
        </button>
      </header>

      {speakers.length === 0 && <p className="cast-empty">Aucun locuteur pour le moment.</p>}

      <ul className="cast-list">
        {speakers.map((speaker) => {
          const isNarrator = isNarratorSpeaker(speaker);
          const narratorName =
            speaker === NARRATOR ? 'Narrateur · indications' : 'Narrateur · actions';
          const color = colorOf.get(speaker) ?? '#101010';
          const currentId = assignments[speaker]?.voiceId ?? '';
          const current = voiceById(currentId);
          const isTesting = testing?.speaker === speaker;
          const gender = assignments[speaker]?.gender ?? '';
          return (
            <li key={speaker} className="cast-row" style={{ ['--spk' as string]: color }}>
              <div className="cast-top">
                <span className="cast-mark" aria-hidden="true" />
                {isNarrator ? (
                  <span className="cast-name">{narratorName}</span>
                ) : (
                  <input
                    key={speaker}
                    className="cast-name-input"
                    defaultValue={speaker}
                    spellCheck={false}
                    aria-label={`Renommer ${speaker}`}
                    title="Renommer ce personnage"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    onBlur={(e) => {
                      const next = e.target.value.trim();
                      if (next && next !== speaker) onRename(speaker, next);
                      else e.target.value = speaker;
                    }}
                  />
                )}
                <button
                  type="button"
                  className="cast-test"
                  onClick={() => test(speaker)}
                  disabled={testing !== null && !isTesting}
                  title={isTesting ? 'Lecture en cours' : 'Écouter un extrait'}
                >
                  {isTesting
                    ? testing.pct !== null
                      ? `Téléchargement ${testing.pct} %`
                      : 'Chargement…'
                    : 'Écouter'}
                </button>
              </div>

              <div className="cast-row2">
                {!isNarrator && (
                  <select
                    className="cast-gender"
                    aria-label={`Genre de ${speaker}`}
                    title="Genre du personnage : la voix proposée suit ce choix"
                    value={gender}
                    onChange={(e) => {
                      const value = e.target.value as Gender | '';
                      onAssign(speaker, { gender: value === '' ? undefined : value });
                    }}
                  >
                    <option value="f">Femme</option>
                    <option value="m">Homme</option>
                    <option value="">—</option>
                  </select>
                )}
                <button
                  type="button"
                  className="cast-select cast-voice-btn"
                  aria-label={`Voix de ${isNarrator ? narratorName : speaker}`}
                  aria-haspopup="dialog"
                  title="Ouvrir la galerie des voix"
                  onClick={() => setGallerySpeaker(speaker)}
                >
                  <span className="cast-voice-text">
                    <span className="cast-voice-name">
                      {current && current.lang === lang ? current.name : 'Choisir une voix'}
                    </span>
                    {current && current.lang === lang && (
                      <span className="cast-voice-meta">
                        {current.gender === 'f' ? 'Femme' : 'Homme'} · {STYLE_LABELS[current.style]} ·{' '}
                        {stored.has(voiceModel(current.id).modelId) ? 'prête' : current.size}
                      </span>
                    )}
                  </span>
                  <span className="cast-voice-caret" aria-hidden="true">
                    ▾
                  </span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <footer className="cast-foot">
        <p>
          Le genre de chaque personnage est repéré dans le script et reste modifiable : la voix
          proposée suit ce choix. La première écoute d’une voix la télécharge, une seule fois. Elle
          reste ensuite disponible hors ligne.
        </p>
        <button type="button" className="cast-auto" onClick={onAutoAssign}>
          Réattribuer les voix
        </button>
      </footer>

      {gallerySpeaker && (
        <VoiceGallery
          key={gallerySpeaker}
          title={
            gallerySpeaker === NARRATOR
              ? 'Narrateur · indications'
              : gallerySpeaker === NARRATOR_ACTIONS
                ? 'Narrateur · actions'
                : gallerySpeaker
          }
          lang={lang}
          currentVoiceId={assignments[gallerySpeaker]?.voiceId ?? pool[0]?.id ?? ''}
          characterGender={assignments[gallerySpeaker]?.gender}
          stored={stored}
          onPick={(voiceId) => {
            onAssign(gallerySpeaker, { voiceId });
            setGallerySpeaker(null);
          }}
          onPreview={onPreviewVoice}
          onPreviewEnd={refreshStored}
          onClose={() => setGallerySpeaker(null)}
        />
      )}
    </aside>
  );
}
