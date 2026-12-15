import { useEffect, useState } from "react";
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
} from "firebase/firestore";
import { db } from "../services/firebase";
import { cleanSurveyAnswers, INTERVIEWER_QUESTION_IDS } from "./spectator-survey-questions";
import { FEEDBACK_MAX_LENGTH, isBlockedFeedback } from "./live-feedback-words";

// Données du questionnaire spectateurs et du feedback live (règles :
// firestore.rules, « Questionnaire spectateurs »).
//  - spectatorSurveys/{auto} : une réponse (en ligne ou enquêteur), anonyme.
//  - liveFeedback/{auto}     : une réponse à la question de l'écran TV.
//  - appSettings/spectatorSurvey : ouverture, mots interdits ajoutés, mots
//    masqués du nuage, « Vider l'écran ».

export const SURVEY_COL = "spectatorSurveys";
export const FEEDBACK_COL = "liveFeedback";
const SETTINGS_PATH = ["appSettings", "spectatorSurvey"];

// En dev sans émulateurs, le site parle à la base de production : comme pour
// le quiz, on n'y enregistre pas les réponses de test des pages publiques.
export const PUBLIC_WRITES_ENABLED = import.meta.env.PROD || import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true";

const DEFAULT_SETTINGS = { open: true, extraBlockedWords: [], hiddenWords: [], clearedAt: null };

function normalizeSettings(data = {}) {
  return {
    open: data.open !== false,
    extraBlockedWords: Array.isArray(data.extraBlockedWords) ? data.extraBlockedWords.filter(Boolean) : [],
    hiddenWords: Array.isArray(data.hiddenWords) ? data.hiddenWords.filter(Boolean) : [],
    clearedAt: data.clearedAt?.toDate ? data.clearedAt.toDate() : null,
  };
}

export function useSurveySettings() {
  const [state, setState] = useState({ settings: DEFAULT_SETTINGS, loading: true });
  useEffect(() => onSnapshot(
    doc(db, ...SETTINGS_PATH),
    (snapshot) => setState({ settings: normalizeSettings(snapshot.exists() ? snapshot.data() : {}), loading: false }),
    () => setState({ settings: DEFAULT_SETTINGS, loading: false }),
  ), []);
  return state;
}

export function updateSurveySettings(patch) {
  return setDoc(doc(db, ...SETTINGS_PATH), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
}

export function clearFeedbackScreen() {
  return updateSurveySettings({ clearedAt: serverTimestamp() });
}

// ── Questionnaire ───────────────────────────────────────────────────────────

const ANSWERED_KEY = "myclim.spectatorSurvey.answered";

export function hasAnsweredSurvey(editionId) {
  try {
    return window.localStorage.getItem(ANSWERED_KEY) === String(editionId);
  } catch {
    return false;
  }
}

export function markSurveyAnswered(editionId) {
  try {
    window.localStorage.setItem(ANSWERED_KEY, String(editionId));
  } catch {
    // navigation privée : tant pis, le repère est seulement un confort
  }
}

export function forgetSurveyAnswered() {
  try {
    window.localStorage.removeItem(ANSWERED_KEY);
  } catch {
    // idem
  }
}

export async function saveOnlineSurvey({ editionId, answers, lang }) {
  if (!PUBLIC_WRITES_ENABLED) return null;
  return addDoc(collection(db, SURVEY_COL), {
    editionId: String(editionId),
    source: "online",
    answers: cleanSurveyAnswers(answers),
    lang,
    createdAt: serverTimestamp(),
  });
}

// Enquêteur : on ne l'attend pas (réseau de la Coque) ; le SDK garde la
// réponse tant que la page reste ouverte et l'envoie au retour du réseau.
// Renvoie la promesse de confirmation par le serveur.
export function saveInterviewerSurvey({ editionId, answers, interviewer, moment, place }) {
  return addDoc(collection(db, SURVEY_COL), {
    editionId: String(editionId),
    source: "interviewer",
    answers: cleanSurveyAnswers(answers, INTERVIEWER_QUESTION_IDS),
    lang: "en",
    interviewerUid: interviewer.uid,
    interviewerName: interviewer.name || "",
    moment,
    place,
    savedAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
  });
}

function toDate(value) {
  return value?.toDate ? value.toDate() : value ? new Date(value) : null;
}

function mapSurvey(snapshot) {
  const data = snapshot.data({ serverTimestamps: "estimate" });
  return { id: snapshot.id, ...data, createdAt: toDate(data.createdAt) || (data.savedAt ? new Date(data.savedAt) : null) };
}

// Toutes les réponses de l'édition (admin / gestionnaire).
export function useSurveyResponses(editionId) {
  const [state, setState] = useState({ responses: [], loading: true, error: "" });
  useEffect(() => {
    if (!editionId) return undefined;
    return onSnapshot(
      query(collection(db, SURVEY_COL), where("editionId", "==", String(editionId))),
      (snapshot) => setState({ responses: snapshot.docs.map(mapSurvey), loading: false, error: "" }),
      (error) => setState({ responses: [], loading: false, error: error?.message || "error" }),
    );
  }, [editionId]);
  return state;
}

// Réponses de l'enquêteur connecté (son compteur du jour).
export function useMyInterviews(editionId, uid) {
  const [responses, setResponses] = useState([]);
  useEffect(() => {
    if (!editionId || !uid) return undefined;
    return onSnapshot(
      query(collection(db, SURVEY_COL), where("editionId", "==", String(editionId)), where("interviewerUid", "==", uid)),
      { includeMetadataChanges: true },
      (snapshot) => setResponses(snapshot.docs.map((docSnap) => ({ ...mapSurvey(docSnap), pending: docSnap.metadata.hasPendingWrites }))),
      () => setResponses([]),
    );
  }, [editionId, uid]);
  return responses;
}

export function deleteSurveyResponse(id) {
  return deleteDoc(doc(db, SURVEY_COL, id));
}

// ── Feedback live ───────────────────────────────────────────────────────────

const FEEDBACK_COUNT_KEY = "myclim.liveFeedback.count";
export const FEEDBACK_MAX_PER_PHONE = 5;

export function feedbackSentCount(editionId) {
  try {
    const [edition, count] = String(window.localStorage.getItem(FEEDBACK_COUNT_KEY) || "").split(":");
    return edition === String(editionId) ? Number(count) || 0 : 0;
  } catch {
    return 0;
  }
}

function bumpFeedbackCount(editionId) {
  try {
    window.localStorage.setItem(FEEDBACK_COUNT_KEY, `${editionId}:${feedbackSentCount(editionId) + 1}`);
  } catch {
    // idem
  }
}

// Une réponse avec un mot interdit est enregistrée masquée (autoBlocked) :
// elle reste visible dans la modération et l'export, jamais sur la TV.
export async function saveLiveFeedback({ editionId, text, lang, extraBlockedWords = [] }) {
  const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, FEEDBACK_MAX_LENGTH);
  if (!clean) return null;
  const blocked = isBlockedFeedback(clean, extraBlockedWords);
  if (!PUBLIC_WRITES_ENABLED) {
    bumpFeedbackCount(editionId);
    return null;
  }
  const ref = await addDoc(collection(db, FEEDBACK_COL), {
    editionId: String(editionId),
    text: clean,
    lang,
    hidden: blocked,
    autoBlocked: blocked,
    createdAt: serverTimestamp(),
  });
  bumpFeedbackCount(editionId);
  return ref;
}

function mapFeedback(snapshot) {
  const data = snapshot.data({ serverTimestamps: "estimate" });
  return { id: snapshot.id, ...data, createdAt: toDate(data.createdAt) };
}

// Écran TV (public) : seulement les réponses affichables.
export function useVisibleFeedback(editionId) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!editionId) return undefined;
    return onSnapshot(
      query(collection(db, FEEDBACK_COL), where("editionId", "==", String(editionId)), where("hidden", "==", false)),
      (snapshot) => setItems(snapshot.docs.map(mapFeedback).sort((a, b) => (a.createdAt?.getTime() || 0) - (b.createdAt?.getTime() || 0))),
      () => setItems([]),
    );
  }, [editionId]);
  return items;
}

// Modération (admin / gestionnaire) : toutes les réponses, masquées comprises.
export function useAllFeedback(editionId) {
  const [state, setState] = useState({ items: [], loading: true });
  useEffect(() => {
    if (!editionId) return undefined;
    return onSnapshot(
      query(collection(db, FEEDBACK_COL), where("editionId", "==", String(editionId))),
      (snapshot) => setState({
        items: snapshot.docs.map(mapFeedback).sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0)),
        loading: false,
      }),
      () => setState({ items: [], loading: false }),
    );
  }, [editionId]);
  return state;
}

export function setFeedbackHidden(id, hidden) {
  return updateDoc(doc(db, FEEDBACK_COL, id), { hidden, ...(hidden ? {} : { autoBlocked: false }) });
}

export function deleteFeedback(id) {
  return deleteDoc(doc(db, FEEDBACK_COL, id));
}
