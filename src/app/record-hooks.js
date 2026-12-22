import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "../services/firebase";
import entryStandards from "../data/entryStandards.json";
import { sortSets } from "./record-sets";

const COLLECTION = "referenceRecords";
const SCOPES_PER_CALL = 18;

/** Tables de records enregistrées + minima fournis avec l'app (remplacés dès qu'on les corrige). */
export function useReferenceRecords() {
  const [state, setState] = useState({ saved: [], loading: true, error: "" });
  useEffect(() => onSnapshot(
    collection(db, COLLECTION),
    (snap) => setState({ saved: snap.docs.map((d) => ({ ...d.data(), id: d.id })), loading: false, error: "" }),
    (err) => setState({ saved: [], loading: false, error: err.message }),
  ), []);
  const sets = useMemo(() => {
    const known = new Set(state.saved.map((set) => set.id));
    return sortSets([...state.saved, ...entryStandards.filter((set) => !known.has(set.id))]);
  }, [state.saved]);
  return { ...state, sets };
}

/** Dernière recherche automatique du matin (functions/src/records-watch.js), pour admin et gestionnaires. */
export function useDailyLookup(enabled) {
  const [daily, setDaily] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    return onSnapshot(doc(db, "recordLookups", "daily"), (snap) => {
      const value = snap.data();
      setDaily(value ? { sets: JSON.parse(value.sets || "[]"), errors: value.errors || [], at: value.checkedAt?.toDate?.() || null } : null);
    }, () => setDaily(null));
  }, [enabled]);
  return daily;
}

export async function saveRecordSets(sets, userLabel = "") {
  const batch = writeBatch(db);
  sets.forEach(({ id, ...set }) => {
    // Firestore refuse les valeurs undefined.
    const clean = JSON.parse(JSON.stringify({ ...set, updatedAt: undefined }));
    batch.set(doc(db, COLLECTION, id), { ...clean, updatedBy: userLabel, updatedAt: serverTimestamp() });
  });
  await batch.commit();
}

/** Cherche monde + continents + pays, par paquets (Wikipédia limite les appels). */
export async function lookupRecordSets(nations, onProgress) {
  const scopes = ["world", "areas", ...nations];
  const sets = [];
  const errors = [];
  const empty = [];
  for (let i = 0; i < scopes.length; i += SCOPES_PER_CALL) {
    onProgress?.(i, scopes.length);
    const part = scopes.slice(i, i + SCOPES_PER_CALL);
    try {
      const response = await fetch(`/api/records?scopes=${part.join(",")}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      sets.push(...payload.sets);
      errors.push(...payload.errors);
      empty.push(...payload.empty);
    } catch (err) {
      errors.push(`${part.join(", ")} : ${err.message}`);
    }
  }
  return { sets, errors, empty };
}
