import { useState } from 'react';
import { ImportScreen, type LangChoice } from './components/ImportScreen';
import { ScriptScreen } from './components/ScriptScreen';
import { usePlayer } from './hooks/usePlayer';
import { extractPdf } from './lib/extractPdf';
import { NARRATOR, NARRATOR_ACTIONS, buildIntroCue, isNarratorSpeaker, parseScript } from './lib/parse';
import { detectLanguage } from './lib/language';
import { autoAssign, pickVoiceFor, type Gender, type VoiceSlot } from './lib/voices';
import { detectGender } from './lib/gender';
import type { Cue, ScriptDoc } from './lib/types';

/** Genre de chaque personnage : choix déjà fait par l'utilisateur, sinon détecté dans le script. */
function detectGenders(cues: Cue[], current: Record<string, VoiceSlot> = {}): Record<string, Gender | undefined> {
  const out: Record<string, Gender | undefined> = {};
  const seen = new Set<string>();
  for (const c of cues) {
    if (isNarratorSpeaker(c.speaker) || seen.has(c.speaker)) continue;
    seen.add(c.speaker);
    out[c.speaker] = current[c.speaker]?.gender ?? detectGender(c.speaker, cues);
  }
  return out;
}

/** Locuteurs pour l'attribution : narrateur d'abord, puis personnages du plus bavard au moins bavard. */
function orderedSpeakers(cues: Cue[]): string[] {
  const count = new Map<string, number>();
  for (const c of cues) {
    if (c.muted || !c.text.trim()) continue;
    count.set(c.speaker, (count.get(c.speaker) ?? 0) + 1);
  }
  const chars = [...count.keys()]
    .filter((k) => !isNarratorSpeaker(k))
    .sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
  const narrators = [NARRATOR, NARRATOR_ACTIONS].filter((n) => (count.get(n) ?? 0) > 0);
  return [...narrators, ...chars];
}

export default function App() {
  const [doc, setDoc] = useState<ScriptDoc | null>(null);
  const [cues, setCues] = useState<Cue[]>([]);
  const [assignments, setAssignments] = useState<Record<string, VoiceSlot>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const player = usePlayer({ cues, assignments, lang: doc?.language ?? 'fr' });

  async function handleImport(file: File, choice: LangChoice) {
    setError(null);
    setBusy(true);
    try {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
        throw new Error('Format non reconnu. Importez un PDF exporté depuis WriterDuet.');
      }
      const pages = await extractPdf(await file.arrayBuffer());
      const parsed = parseScript(pages);
      if (parsed.cues.length === 0) {
        throw new Error(
          "Aucun texte lisible dans ce PDF. S'il s'agit d'un PDF scanné (une image), l'app ne peut pas l'extraire.",
        );
      }

      const language = choice === 'auto' ? detectLanguage(parsed.cues) : choice;
      // Page de garde : le narrateur des actions annonce titre, auteur et autres infos,
      // puis marque une pause d'une seconde avant le script.
      const intro = parsed.titlePage ? buildIntroCue(parsed.titlePage, language) : null;
      const cues = intro ? [intro, ...parsed.cues] : parsed.cues;
      const fileTitle = file.name.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim();
      const title = parsed.titlePage?.title?.trim() || fileTitle;
      const newDoc: ScriptDoc = {
        title,
        fileName: file.name,
        language,
        cues,
        characters: parsed.characters,
      };

      player.stop();
      setAssignments(autoAssign(orderedSpeakers(cues), language, detectGenders(cues)));
      setCues(cues);
      setDoc(newDoc);
    } catch (e) {
      setDoc(null);
      setCues([]);
      setAssignments({});
      setError(
        e instanceof Error ? `Impossible de lire ce PDF : ${e.message}` : "Erreur pendant l'import du PDF.",
      );
    } finally {
      setBusy(false);
    }
  }

  function updateCue(id: string, patch: Partial<Cue>) {
    setCues((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function changeSpeaker(id: string, value: string) {
    if (value === '__muted__') {
      updateCue(id, { muted: true });
      return;
    }

    let speaker = value;
    if (value === '__new__') {
      const raw = window.prompt('Nom du nouveau personnage :');
      const name = raw?.trim();
      if (!name) return;
      speaker = name;
    }

    const isNarrator = isNarratorSpeaker(speaker);
    updateCue(id, {
      speaker,
      label: speaker,
      kind: isNarrator ? 'narration' : 'dialogue',
      muted: false,
    });

    if (!isNarrator) {
      setAssignments((prev) => {
        if (prev[speaker]) return prev;
        const gender = detectGender(speaker, cues);
        const voice = pickVoiceFor(doc?.language ?? 'fr', gender, speaker, prev);
        if (!voice) return prev;
        return { ...prev, [speaker]: gender ? { voiceId: voice.id, gender } : { voiceId: voice.id } };
      });
    }
  }

  function assign(speaker: string, patch: Partial<VoiceSlot>) {
    setAssignments((prev) => {
      const base: VoiceSlot = prev[speaker] ?? { voiceId: '' };
      let next: VoiceSlot = { ...base, ...patch };
      // Changement de genre : on propose une voix du même genre que le personnage.
      if (patch.gender && patch.gender !== base.gender && !('voiceId' in patch)) {
        const voice = pickVoiceFor(doc?.language ?? 'fr', patch.gender, speaker, prev);
        if (voice) next = { ...next, voiceId: voice.id };
      }
      return { ...prev, [speaker]: next };
    });
  }

  function renameSpeaker(oldName: string, newNameRaw: string) {
    const newName = newNameRaw.trim();
    if (!newName || newName === oldName || isNarratorSpeaker(newName)) return;

    setCues((list) =>
      list.map((c) =>
        c.speaker === oldName ? { ...c, speaker: newName, label: c.label.replace(oldName, newName) } : c,
      ),
    );
    setAssignments((prev) => {
      if (!prev[oldName]) return prev;
      const next = { ...prev };
      if (!next[newName]) next[newName] = next[oldName];
      delete next[oldName];
      return next;
    });
    setDoc((d) => (d ? { ...d, characters: d.characters.map((c) => (c === oldName ? newName : c)) } : d));
  }

  function changeLang(lang: 'fr' | 'en') {
    if (!doc || doc.language === lang) return;
    player.stop();
    setDoc({ ...doc, language: lang });
    setAssignments(autoAssign(orderedSpeakers(cues), lang, detectGenders(cues, assignments)));
  }

  function autoAssignAll() {
    if (!doc) return;
    setAssignments(autoAssign(orderedSpeakers(cues), doc.language, detectGenders(cues, assignments)));
  }

  function reset() {
    player.stop();
    setDoc(null);
    setCues([]);
    setAssignments({});
    setError(null);
  }

  if (!doc) {
    return <ImportScreen busy={busy} error={error} onImport={handleImport} />;
  }

  return (
    <ScriptScreen
      doc={doc}
      cues={cues}
      assignments={assignments}
      player={player}
      onUpdateCue={updateCue}
      onChangeSpeaker={changeSpeaker}
      onAssign={assign}
      onRenameSpeaker={renameSpeaker}
      onChangeLang={changeLang}
      onAutoAssign={autoAssignAll}
      onReset={reset}
    />
  );
}
