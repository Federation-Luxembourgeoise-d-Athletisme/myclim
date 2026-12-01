import { useEffect, useState } from "react";
import {
  addDoc, collection, getCountFromServer, onSnapshot, orderBy, query,
  serverTimestamp, where,
} from "firebase/firestore";
import { db } from "../services/firebase";

// Parties du quiz public /quiz (quizResults/{auto}) : anonymes, sans nom ni
// e-mail. Le site public les écrit et les relit (comptages) pour afficher
// « tu as fait mieux que X % des participants » ; la page admin
// /app/quiz les liste.
//
// themeKey = "<thème>:<pourcentage sur 3 chiffres>" (ex. "meeting:073") :
// une seule plage sur ce champ donne les parties du thème pas meilleures
// que la mienne, sans index composite.

export const QUIZ_RESULTS_COL = "quizResults";

// En dev sans émulateurs, le site parle à la base de production : on ne
// garde pas les parties de test.
const SAVING_ENABLED = import.meta.env.PROD || import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true";

const pad = (value) => String(value).padStart(3, "0");

export function quizPercent(score, total) {
  return total ? Math.round((score / total) * 100) : 0;
}

// Parties précédentes du même thème avec un score inférieur ou égal.
// Renvoie { others, beaten } ou null si la base ne répond pas.
export async function fetchQuizRanking(themeId, percent) {
  try {
    const col = collection(db, QUIZ_RESULTS_COL);
    const [allSnap, belowSnap] = await Promise.all([
      getCountFromServer(query(col, where("themeKey", ">=", `${themeId}:000`), where("themeKey", "<=", `${themeId}:100`))),
      getCountFromServer(query(col, where("themeKey", ">=", `${themeId}:000`), where("themeKey", "<=", `${themeId}:${pad(percent)}`))),
    ]);
    return { others: allSnap.data().count, beaten: belowSnap.data().count };
  } catch {
    return null;
  }
}

export async function saveQuizResult({ themeId, score, total, answers }) {
  if (!SAVING_ENABLED) return;
  const percent = quizPercent(score, total);
  await addDoc(collection(db, QUIZ_RESULTS_COL), {
    theme: themeId,
    themeKey: `${themeId}:${pad(percent)}`,
    score,
    total,
    percent,
    answers: answers.map(({ q, ok }) => ({ q: String(q).slice(0, 300), ok: Boolean(ok) })),
    createdAt: serverTimestamp(),
  }).catch(() => {});
}

export function useQuizResults() {
  const [state, setState] = useState({ results: [], loading: true, error: "" });
  useEffect(() => onSnapshot(
    query(collection(db, QUIZ_RESULTS_COL), orderBy("createdAt", "desc")),
    (snap) => setState({ results: snap.docs.map((d) => ({ id: d.id, ...d.data() })), loading: false, error: "" }),
    (error) => setState({ results: [], loading: false, error: error.message }),
  ), []);
  return state;
}
