import { useEffect, useMemo, useState } from "react";
import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../services/firebase";

// Résultats tapés dans Animation › En direct, partagés en temps réel entre
// speaker et community manager : un document par athlète et par épreuve.
const COLLECTION = "liveResults";

export const liveResultKey = (sheetKey, athleteId) => `${sheetKey}|${athleteId}`;
const docRef = (scope, key) => doc(db, COLLECTION, `${scope}|${key}`);

/** scope = année de l'édition, ou « exemple » (jamais mêlé aux vrais résultats). */
export function useLiveResults(scope) {
  const [state, setState] = useState({ scope: "", rows: {}, error: "" });
  useEffect(() => onSnapshot(
    query(collection(db, COLLECTION), where("scope", "==", scope)),
    { includeMetadataChanges: true },
    (snap) => {
      const rows = {};
      snap.docs.forEach((d) => {
        const data = d.data({ serverTimestamps: "estimate" });
        rows[liveResultKey(data.sheetKey, data.athleteId)] = { mark: data.mark, by: data.by, at: data.at?.toDate?.() || null, pending: d.metadata.hasPendingWrites };
      });
      setState({ scope, rows, error: "" });
    },
    (err) => setState({ scope, rows: {}, error: err.message }),
  ), [scope]);
  return useMemo(() => (state.scope === scope ? state : { scope, rows: {}, error: "" }), [state, scope]);
}

export function saveLiveResult(scope, sheetKey, athleteId, mark, user) {
  return setDoc(docRef(scope, liveResultKey(sheetKey, athleteId)), {
    scope, sheetKey, athleteId, mark, by: user.label.slice(0, 80), byUid: user.uid, at: serverTimestamp(),
  });
}

export function deleteLiveResult(scope, sheetKey, athleteId) {
  return deleteDoc(docRef(scope, liveResultKey(sheetKey, athleteId)));
}

export async function clearLiveResults(scope, keys) {
  for (let i = 0; i < keys.length; i += 400) {
    const batch = writeBatch(db);
    keys.slice(i, i + 400).forEach((key) => batch.delete(docRef(scope, key)));
    await batch.commit();
  }
}
