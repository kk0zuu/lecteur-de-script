import { useRef, useState } from 'react';

export type LangChoice = 'fr' | 'en' | 'auto';

interface Props {
  busy: boolean;
  error: string | null;
  onImport: (file: File, lang: LangChoice) => void;
}

export function ImportScreen({ busy, error, onImport }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [lang, setLang] = useState<LangChoice>('fr');
  const [dragging, setDragging] = useState(false);

  const pick = (file: File | undefined | null) => {
    if (file && !busy) onImport(file, lang);
  };

  return (
    <div className="desk desk-import">
      <main className="sheet sheet-import" aria-label="Importer un script">
        <p className="import-kicker">Lecture de script</p>

        <h1 className="import-title">
          Votre script,
          <br />
          lu à voix haute.
        </h1>

        <p className="import-sub">
          Un PDF exporté depuis WriterDuet. Le narrateur lit les actions et les scènes, chaque
          personnage lit ses répliques avec sa propre voix.
        </p>

        <div
          className={`drop${dragging ? ' is-dragging' : ''}${busy ? ' is-busy' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pick(e.dataTransfer.files?.[0]);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {busy ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <p className="drop-title">Analyse du script…</p>
              <p className="drop-hint">Extraction du texte et détection des personnages.</p>
            </>
          ) : (
            <>
              <p className="drop-title">Déposez votre PDF ici</p>
              <button type="button" className="btn btn-solid" onClick={() => inputRef.current?.click()}>
                Choisir un PDF
              </button>
              <p className="drop-hint">PDF numérique WriterDuet · français ou anglais</p>
            </>
          )}
        </div>

        <div className="lang-row">
          <span id="lang-label" className="lang-label">
            Langue du script
          </span>
          <div className="lang-opts" role="radiogroup" aria-labelledby="lang-label">
            {(
              [
                ['fr', 'Français'],
                ['en', 'English'],
                ['auto', 'Détecter'],
              ] as [LangChoice, string][]
            ).map(([value, text]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={lang === value}
                className={lang === value ? 'is-on' : ''}
                onClick={() => setLang(value)}
              >
                {text}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <p className="import-error" role="alert">
            {error}
          </p>
        )}

        <p className="import-foot">
          Les noms des personnages ne sont jamais lus. Les voix sont générées dans votre navigateur,
          gratuitement. La première écoute d’une voix la télécharge une seule fois, puis elle reste
          disponible hors ligne.
        </p>
      </main>
    </div>
  );
}
