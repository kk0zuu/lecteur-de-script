import { useEffect, useMemo, useState } from 'react';
import {
  AGE_LABELS,
  GENDER_LABELS,
  STYLE_LABELS,
  filterVoices,
  suggestVoiceFilters,
  voiceModel,
  voicesForLanguage,
  type Gender,
  type VoiceAge,
  type VoiceFilters,
  type VoiceStyle,
} from '../lib/voices';
import type { PreviewProgress } from '../hooks/usePlayer';
import { CloseIcon } from './Icons';

interface Props {
  /** Nom affiché du locuteur (personnage ou narrateur). */
  title: string;
  lang: 'fr' | 'en';
  currentVoiceId: string;
  /** Genre du personnage : la galerie s'ouvre sur les voix de ce genre. */
  characterGender?: Gender;
  stored: Set<string>;
  onPick: (voiceId: string) => void;
  onPreview: (voiceId: string, onProgress?: (p: PreviewProgress) => void) => Promise<void>;
  onPreviewEnd: () => void;
  onClose: () => void;
}

interface ChipOption<T extends string> {
  value: T;
  label: string;
}

function FilterRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | 'all';
  options: ChipOption<T>[];
  onChange: (value: T | 'all') => void;
}) {
  return (
    <div className="vg-filter">
      <span className="vg-filter-label">{label}</span>
      <div className="vg-chips" role="group" aria-label={label}>
        <button
          type="button"
          className={`vg-chip${value === 'all' ? ' is-on' : ''}`}
          aria-pressed={value === 'all'}
          onClick={() => onChange('all')}
        >
          Tous
        </button>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`vg-chip${value === o.value ? ' is-on' : ''}`}
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const GENDER_OPTIONS: ChipOption<Gender>[] = [
  { value: 'f', label: GENDER_LABELS.f },
  { value: 'm', label: GENDER_LABELS.m },
];

const AGE_OPTIONS: ChipOption<VoiceAge>[] = [
  { value: 'young', label: AGE_LABELS.young },
  { value: 'adult', label: AGE_LABELS.adult },
  { value: 'old', label: AGE_LABELS.old },
];

const STYLE_OPTIONS: ChipOption<VoiceStyle>[] = [
  { value: 'veryNatural', label: STYLE_LABELS.veryNatural },
  { value: 'natural', label: STYLE_LABELS.natural },
  { value: 'robotic', label: STYLE_LABELS.robotic },
  { value: 'veryRobotic', label: STYLE_LABELS.veryRobotic },
];

const PREVIEW_TEXT: Record<'fr' | 'en', string> = {
  fr: 'Voici un exemple de cette voix.',
  en: 'This is a sample of this voice.',
};

export function VoiceGallery({
  title,
  lang,
  currentVoiceId,
  characterGender,
  stored,
  onPick,
  onPreview,
  onPreviewEnd,
  onClose,
}: Props) {
  const [filters, setFilters] = useState<VoiceFilters>(() => suggestVoiceFilters(characterGender));
  const [testing, setTesting] = useState<{ voiceId: string; pct: number | null } | null>(null);

  const pool = useMemo(() => voicesForLanguage(lang), [lang]);
  const voices = useMemo(() => filterVoices(pool, filters), [pool, filters]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  async function test(voiceId: string) {
    if (testing) return;
    setTesting({ voiceId, pct: null });
    try {
      await onPreview(voiceId, (p: PreviewProgress) => {
        const pct = p.total > 0 ? Math.min(100, Math.round((p.loaded / p.total) * 100)) : null;
        setTesting((cur) => (cur && cur.voiceId === voiceId ? { voiceId, pct } : cur));
      });
    } finally {
      setTesting(null);
      onPreviewEnd();
    }
  }

  return (
    <>
      <div className="vg-backdrop" onClick={onClose} />
      <section className="vg" role="dialog" aria-modal="true" aria-label={`Galerie des voix pour ${title}`}>
        <header className="vg-head">
          <div>
            <h2>Galerie des voix</h2>
            <p>
              Pour <strong>{title}</strong> · {voices.length} voix sur {pool.length}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer la galerie">
            <CloseIcon />
          </button>
        </header>

        <div className="vg-filters">
          <FilterRow
            label="Genre"
            value={filters.gender}
            options={GENDER_OPTIONS}
            onChange={(gender) => setFilters((f) => ({ ...f, gender }))}
          />
          <FilterRow
            label="Âge"
            value={filters.age}
            options={AGE_OPTIONS}
            onChange={(age) => setFilters((f) => ({ ...f, age }))}
          />
          <FilterRow
            label="Style"
            value={filters.style}
            options={STYLE_OPTIONS}
            onChange={(style) => setFilters((f) => ({ ...f, style }))}
          />
          {characterGender && filters.gender === characterGender && (
            <p className="vg-hint">
              Filtre pré-rempli selon le genre du personnage. Choisissez « Tous » pour voir les autres voix.
            </p>
          )}
        </div>

        {voices.length === 0 ? (
          <p className="vg-empty">
            Aucune voix ne correspond à ces critères. Élargissez les filtres, ou essayez « Tous ».
          </p>
        ) : (
          <ul className="vg-list">
            {voices.map((v) => {
              const isCurrent = v.id === currentVoiceId;
              const isTesting = testing?.voiceId === v.id;
              const ready = stored.has(voiceModel(v.id).modelId);
              return (
                <li key={v.id} className={`vg-card${isCurrent ? ' is-current' : ''}`}>
                  <button
                    type="button"
                    className="vg-pick"
                    onClick={() => onPick(v.id)}
                    aria-label={`Choisir la voix ${v.name}`}
                    title={isCurrent ? 'Voix actuelle' : `Choisir ${v.name}`}
                  >
                    <span className="vg-card-top">
                      <span className="vg-name">{v.name}</span>
                      {isCurrent && <span className="vg-now">Voix actuelle</span>}
                      <span className={`vg-state${ready ? ' is-ready' : ''}`}>
                        {ready ? 'Prête' : 'À télécharger'}
                      </span>
                    </span>
                    <span className="vg-tags">
                      <span className="vg-tag">{GENDER_LABELS[v.gender]}</span>
                      <span className="vg-tag">{AGE_LABELS[v.age]}</span>
                      <span className={`vg-tag vg-tag--${v.style}`}>{STYLE_LABELS[v.style]}</span>
                      <span className="vg-size">{v.size}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="vg-listen"
                    onClick={() => test(v.id)}
                    disabled={testing !== null && !isTesting}
                    title={`Écouter un extrait de ${v.name}`}
                  >
                    {isTesting
                      ? testing.pct !== null
                        ? `${testing.pct} %`
                        : 'Chargement…'
                      : 'Écouter'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <footer className="vg-foot">
          <p>
            {lang === 'fr'
              ? '« Très naturel » désigne une voix spontanée, proche d’une conversation. Chaque voix se télécharge une seule fois, puis reste disponible hors ligne.'
              : '“Very natural” is a spontaneous voice, close to a conversation. Each voice downloads once, then stays available offline.'}
          </p>
        </footer>
      </section>
    </>
  );
}

// Texte d'exemple utilisé pour l'écoute (exporté pour les tests éventuels).
export const VOICE_PREVIEW_TEXT = PREVIEW_TEXT;
