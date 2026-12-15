import { useEffect, useState } from "react";
import { useActiveEdition } from "../app/edition";
import meetingLogo from "../assets/meeting-logo-principal.svg";
import {
  SURVEY_SECTIONS, SURVEY_UI, detectSurveyLang, isQuestionVisible, pickText, toggleSurveyAnswer,
} from "./spectator-survey-questions";
import {
  forgetSurveyAnswered, hasAnsweredSurvey, markSurveyAnswered, saveOnlineSurvey, useSurveySettings,
} from "./spectator-survey-data";
import { LangSwitch, SurveyQuestion } from "./spectator-survey-ui";
import "./spectator-survey.css";

// Questionnaire spectateurs, page publique /survey (QR code sur les sièges,
// carte donnée par les enquêteurs, écran TV). Anonyme, 6 parties, tout est
// facultatif. Les réponses partent à la fin (« Send ») en une seule fois.

function useInitialLang() {
  const [lang, setLang] = useState(() => detectSurveyLang(typeof navigator === "undefined" ? [] : navigator.languages || [navigator.language]));
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return [lang, setLang];
}

export function SurveyHeader({ lang, onLang, children }) {
  return (
    <header className="ss-head">
      <div className="ss-top">
        <a className="ss-brand" href="/">
          <img src={meetingLogo} alt="" />
          <span>CMCM Luxembourg<br />Indoor Meeting</span>
        </a>
        {onLang ? <LangSwitch lang={lang} onChange={onLang} /> : null}
      </div>
      {children}
    </header>
  );
}

export function SpectatorSurveyPage() {
  const [lang, setLang] = useInitialLang();
  const { activeEditionId, loading: editionLoading } = useActiveEdition();
  const { settings, loading: settingsLoading } = useSurveySettings();
  const [step, setStep] = useState(0); // 0 accueil, 1..6 parties, 7 merci
  const [answers, setAnswers] = useState({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [again, setAgain] = useState(false);
  const tx = (text) => pickText(text, lang);
  const total = SURVEY_SECTIONS.length;

  useEffect(() => { document.title = `${tx(SURVEY_UI.brand)} · CMCM Luxembourg Indoor Meeting`; });
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  const loading = editionLoading || settingsLoading;
  const alreadyAnswered = !again && step === 0 && !loading && hasAnsweredSurvey(activeEditionId);

  const toggle = (question, value) => setAnswers((current) => toggleSurveyAnswer(current, question, value));
  const typeText = (question, value) => setAnswers((current) => ({ ...current, [question.id]: value }));

  async function send() {
    setSending(true);
    setError("");
    try {
      await saveOnlineSurvey({ editionId: activeEditionId, answers, lang });
      markSurveyAnswered(activeEditionId);
      setStep(total + 1);
    } catch {
      setError(tx(SURVEY_UI.error));
    } finally {
      setSending(false);
    }
  }

  let header = <SurveyHeader lang={lang} onLang={setLang}><h1 className="ss-title" style={{ marginTop: 12 }}>{tx(SURVEY_UI.brand)}</h1></SurveyHeader>;
  let body;
  let foot = null;

  if (loading) {
    body = <div className="ss-message"><p>{tx(SURVEY_UI.loading)}</p></div>;
  } else if (!settings.open && step <= total) {
    body = (
      <div className="ss-message">
        <div className="ss-emoji">🙏</div>
        <h2>{tx(SURVEY_UI.thanks)}</h2>
        <p>{tx(SURVEY_UI.closed)}</p>
        <a href="/">{tx(SURVEY_UI.website)} →</a>
      </div>
    );
  } else if (alreadyAnswered) {
    body = (
      <div className="ss-message">
        <div className="ss-emoji">✅</div>
        <h2>{tx(SURVEY_UI.thanks)}</h2>
        <p>{tx(SURVEY_UI.already)}</p>
        <button type="button" className="ss-link-button" onClick={() => { forgetSurveyAnswered(); setAgain(true); }}>{tx(SURVEY_UI.answerAgain)}</button>
      </div>
    );
  } else if (step === 0) {
    body = (
      <div className="ss-intro">
        <h2>{tx(SURVEY_UI.intro)}</h2>
        <p>{tx(SURVEY_UI.introText)}</p>
        <p style={{ fontSize: 13.5 }}>{tx(SURVEY_UI.optional)}</p>
        <ol>
          {SURVEY_SECTIONS.map((section, index) => <li key={section.id}><b>{index + 1}</b>{tx(section.title)}</li>)}
        </ol>
      </div>
    );
    foot = <button type="button" className="ss-btn ss-btn--primary" onClick={() => setStep(1)}>{tx(SURVEY_UI.start)}</button>;
  } else if (step <= total) {
    const section = SURVEY_SECTIONS[step - 1];
    header = (
      <SurveyHeader lang={lang} onLang={setLang}>
        <div className="ss-progress" aria-hidden="true">
          {SURVEY_SECTIONS.map((item, index) => <i key={item.id} className={index < step ? "is-done" : ""} />)}
        </div>
        <p className="ss-part">{tx(SURVEY_UI.part).replace("{n}", step).replace("{total}", total)}</p>
        <h1 className="ss-title">{tx(section.title)}</h1>
      </SurveyHeader>
    );
    body = (
      <>
        {error ? <p className="ss-error" role="alert">{error}</p> : null}
        {section.questions.filter((question) => isQuestionVisible(question, answers)).map((question) => (
          <SurveyQuestion key={question.id} question={question} answers={answers} lang={lang} onToggle={toggle} onText={typeText} />
        ))}
      </>
    );
    foot = (
      <>
        <button type="button" className="ss-btn ss-btn--ghost" onClick={() => setStep(step - 1)} disabled={sending}>{tx(SURVEY_UI.back)}</button>
        {step < total
          ? <button type="button" className="ss-btn ss-btn--primary" onClick={() => setStep(step + 1)}>{tx(SURVEY_UI.next)}</button>
          : <button type="button" className="ss-btn ss-btn--primary" onClick={send} disabled={sending}>{tx(sending ? SURVEY_UI.sending : SURVEY_UI.send)}</button>}
      </>
    );
  } else {
    body = (
      <div className="ss-message">
        <div className="ss-emoji">🎉</div>
        <h2>{tx(SURVEY_UI.thanks)}</h2>
        <p>{tx(SURVEY_UI.thanksText)}</p>
        <a href="/">{tx(SURVEY_UI.website)} →</a>
      </div>
    );
  }

  return (
    <div className="ss">
      <div className="ss-shell">
        {header}
        <main className="ss-body">{body}</main>
        {foot ? <div className="ss-foot">{foot}</div> : null}
      </div>
    </div>
  );
}
