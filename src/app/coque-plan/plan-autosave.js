import { useEffect, useLayoutEffect, useRef, useState } from "react";

// Plans (Coque, entrée, juges, points de contrôle) : enregistrement automatique et flèche
// « revenir en arrière » (Margot, 10/12/2026).
// - Chaque modification est enregistrée ~1 s après la dernière ; en quittant l'onglet (ou la page),
//   ce qui n'est pas encore parti est enregistré tout de suite.
// - L'historique est gardé par plan tant que la page est ouverte : on peut changer d'onglet et
//   revenir en arrière ensuite. Les frappes rapprochées (texte, curseurs) comptent pour un pas.

const HISTORY_LIMIT = 60;
const COALESCE_MS = 700;
const AUTOSAVE_MS = 1000;
const histories = new Map();

function historyFor(key) {
  if (!histories.has(key)) histories.set(key, []);
  return histories.get(key);
}

const isTyping = (target) =>
  Boolean(target?.closest?.("input, textarea, select, [contenteditable='true']"));

// snapshot : l'état du plan (objet mémoïsé : ne change que si l'état change).
// restore(snapshot) remet un état ; setDirty marque « à enregistrer » ; save() enregistre.
export function usePlanAutosave({ key, snapshot, restore, dirty, setDirty, save, saving, enabled = true }) {
  const past = historyFor(key);
  const [, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);
  const prevRef = useRef(snapshot);
  const lastPushRef = useRef(0);
  const skipRef = useRef(false);
  const versionRef = useRef(0);
  const [blocked, setBlocked] = useState(null);

  // Dernières valeurs, pour les écouteurs et le démontage
  const live = useRef({});
  useLayoutEffect(() => {
    live.current = { save, dirty, enabled, restore, setDirty };
  });

  // Historique : l'état d'avant chaque modification (pas les mises à jour venues de l'enregistrement)
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = snapshot;
    if (prev === snapshot) return;
    if (dirty) versionRef.current += 1;
    if (skipRef.current) {
      skipRef.current = false;
      return;
    }
    if (!dirty) return;
    const now = Date.now();
    if (!past.length || now - lastPushRef.current > COALESCE_MS) {
      past.push(prev);
      if (past.length > HISTORY_LIMIT) past.shift();
      // La flèche doit s'activer dès le premier pas d'historique (gardé hors de React, par plan)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      refresh();
    }
    lastPushRef.current = now;
  }, [snapshot, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  // Enregistrement automatique, pas en boucle après une erreur (on réessaie à la modification suivante)
  useEffect(() => {
    if (!enabled || !dirty || saving || blocked === snapshot) return undefined;
    const timer = setTimeout(() => live.current.save(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [snapshot, dirty, saving, enabled, blocked]);

  // Onglet quitté (démontage) ou page fermée : on enregistre tout de suite
  useEffect(() => {
    const flush = () => {
      if (live.current.enabled && live.current.dirty) live.current.save();
    };
    const onBeforeUnload = (event) => {
      if (!live.current.enabled || !live.current.dirty) return;
      flush();
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      flush();
    };
  }, []);

  function undo() {
    const prev = past.pop();
    if (!prev) return;
    skipRef.current = true;
    lastPushRef.current = 0;
    live.current.restore(prev);
    live.current.setDirty(true);
    refresh();
  }

  // Ctrl+Z / Cmd+Z hors des champs de texte (dans un champ, le navigateur annule la frappe)
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // l'historique change à chaque rendu : on garde la dernière version d'undo

  return {
    canUndo: past.length > 0,
    undo,
    // À appeler dans save() : avant l'écriture (begin), puis après (done) ; un changement fait
    // pendant l'écriture garde le plan « à enregistrer ».
    begin: () => versionRef.current,
    isCurrent: (version) => version === versionRef.current,
    failed: () => setBlocked(snapshot),
  };
}
