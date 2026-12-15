import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/auth-context";
import { useActiveEdition } from "./edition";
import {
  INTERVIEWER_MOMENTS, INTERVIEWER_PLACES, INTERVIEWER_QUESTION_IDS, INTERVIEWER_SCRIPT,
  getSurveyQuestion, isQuestionVisible, toggleSurveyAnswer,
} from "../site/spectator-survey-questions";
import { saveInterviewerSurvey, useMyInterviews, useSurveySettings } from "../site/spectator-survey-data";
import { SurveyQuestion } from "../site/spectator-survey-ui";
import "../site/spectator-survey.css";

// Mode enquêteur (/app/enquete) : version courte du questionnaire spectateurs,
// posée à voix haute par les étudiants LUNEX (gestionnaires) dans la Coque.
// Écran plein téléphone, hors du menu de l'app, en anglais (l'enquêteur
// traduit à l'oral). Moment et lieu restent sur le dernier choix.

const COLUMNS = { from: 3, mode: 2, carPeople: 5, bikePark: 3, info: 2, noticed: 2, age: 4 };
const CONTEXT_KEY = "myclim.interviewer.context";

function readContext() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(CONTEXT_KEY) || "{}");
    return { moment: saved.moment || "before", place: saved.place || "queue" };
  } catch {
    return { moment: "before", place: "queue" };
  }
}

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return online;
}

function isToday(date) {
  if (!date) return true;
  const now = new Date();
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
}

export function SurveyInterviewerPage() {
  const { currentUser, userProfile } = useAuth();
  const { activeEditionId } = useActiveEdition();
  const { settings } = useSurveySettings();
  const mine = useMyInterviews(activeEditionId, currentUser?.uid);
  const online = useOnline();
  const [answers, setAnswers] = useState({});
  const [context, setContext] = useState(readContext);
  const [toast, setToast] = useState("");

  const firstName = String(userProfile?.firstName || "").trim();
  const name = [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(" ").trim() || currentUser?.email || "";
  const today = useMemo(() => mine.filter((response) => isToday(response.createdAt)).length, [mine]);
  const pending = mine.filter((response) => response.pending).length;
  const questions = INTERVIEWER_QUESTION_IDS.map(getSurveyQuestion).filter((question) => isQuestionVisible(question, answers));

  useEffect(() => { document.title = "Interviewer · Spectator survey"; }, []);
  useEffect(() => {
    try { window.localStorage.setItem(CONTEXT_KEY, JSON.stringify(context)); } catch { /* navigation privée */ }
  }, [context]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(""), 2000);
    return () => clearTimeout(timer);
  }, [toast]);

  function save() {
    if (!Object.keys(answers).length) {
      setToast("Nothing to save yet");
      return;
    }
    // On n'attend pas le serveur : la réponse part dès que le réseau le permet.
    saveInterviewerSurvey({
      editionId: activeEditionId,
      answers,
      interviewer: { uid: currentUser.uid, name },
      moment: context.moment,
      place: context.place,
    }).catch(() => setToast("⚠️ Not saved — please try again"));
    setAnswers({});
    window.scrollTo(0, 0);
    setToast(online ? `Saved ✓ (${today + 1} today)` : "Saved on the phone, sent when back online");
  }

  return (
    <div className="ss ss--interviewer">
      <div className="ss-shell">
        <header className="ss-head">
          <div className="ss-top">
            <Link className="ss-brand" to="/app/durabilite" title="Back to MyCLIM">
              <span>Interviewer{firstName ? ` · ${firstName}` : ""}<small>{today} {today === 1 ? "answer" : "answers"} today</small></span>
            </Link>
            <span className={`ss-net${online && !pending ? "" : " is-off"}`}>
              <i />{online ? (pending ? `Sending ${pending}…` : "Online") : `Offline${pending ? ` · ${pending} waiting` : ""}`}
            </span>
          </div>
          <div className="ss-ctx">
            <select aria-label="Moment" value={context.moment} onChange={(event) => setContext({ ...context, moment: event.target.value })}>
              {INTERVIEWER_MOMENTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <select aria-label="Place" value={context.place} onChange={(event) => setContext({ ...context, place: event.target.value })}>
              {INTERVIEWER_PLACES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
        </header>
        <main className="ss-body">
          {!settings.open ? <p className="ss-error">The online survey is closed. Your interviews are still saved.</p> : null}
          <div className="ss-say">“{INTERVIEWER_SCRIPT.intro}”</div>
          {questions.map((question) => (
            <SurveyQuestion
              key={question.id}
              question={question}
              answers={answers}
              variant="short"
              columns={COLUMNS[question.id]}
              onToggle={(q, value) => setAnswers((current) => toggleSurveyAnswer(current, q, value))}
            />
          ))}
          <div className="ss-say">“{INTERVIEWER_SCRIPT.outro}” <b>→ {INTERVIEWER_SCRIPT.outroAction}</b></div>
        </main>
        <div className="ss-foot">
          <button type="button" className="ss-btn ss-btn--ghost" onClick={() => setAnswers({})}>Clear</button>
          <button type="button" className="ss-btn ss-btn--primary" onClick={save}>Save &amp; next</button>
        </div>
      </div>
      <div className={`ss-toast${toast ? " is-on" : ""}`} role="status">{toast}</div>
    </div>
  );
}
