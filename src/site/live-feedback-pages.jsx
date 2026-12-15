import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { useActiveEdition } from "../app/edition";
import { buildAppUrl } from "../services/app-url";
import meetingLogo from "../assets/meeting-logo-principal.svg";
import { FEEDBACK_QUESTION, FEEDBACK_UI, detectSurveyLang, pickText, SURVEY_UI } from "./spectator-survey-questions";
import {
  FEEDBACK_MAX_PER_PHONE, feedbackSentCount, saveLiveFeedback, useSurveySettings, useVisibleFeedback,
} from "./spectator-survey-data";
import {
  FEEDBACK_MAX_LENGTH, countFeedbackWords, isBlockedFeedback, layoutWordCloud, tokenizeFeedback, wordColorIndex,
} from "./live-feedback-words";
import { SurveyHeader } from "./spectator-survey-page";
import "./spectator-survey.css";
import "./live-feedback-tv.css";

// Feedback live : on scanne le QR de la TV du hall (/feedback/tv), on répond
// en quelques mots sur /feedback, et les mots apparaissent dans le nuage.
// Remplace Mentimeter (point « constructive feedback » du dossier ABW).

export function LiveFeedbackPage() {
  const [lang, setLang] = useState(() => detectSurveyLang(typeof navigator === "undefined" ? [] : navigator.languages || [navigator.language]));
  const { activeEditionId, loading } = useActiveEdition();
  const { settings, loading: settingsLoading } = useSurveySettings();
  const [text, setText] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [count, setCount] = useState(0);
  const tx = (value) => pickText(value, lang);

  useEffect(() => { document.documentElement.lang = lang; document.title = `${tx(FEEDBACK_UI.title)} · CMCM Luxembourg Indoor Meeting`; });
  useEffect(() => { if (!loading) setCount(feedbackSentCount(activeEditionId)); }, [loading, activeEditionId]);

  async function send() {
    setSending(true);
    setError("");
    try {
      await saveLiveFeedback({ editionId: activeEditionId, text, lang, extraBlockedWords: settings.extraBlockedWords });
      setText("");
      setSent(true);
      setCount(feedbackSentCount(activeEditionId));
    } catch {
      setError(tx(SURVEY_UI.error));
    } finally {
      setSending(false);
    }
  }

  let body;
  let foot = null;
  if (loading || settingsLoading) {
    body = <div className="ss-message"><p>{tx(SURVEY_UI.loading)}</p></div>;
  } else if (!settings.open) {
    body = <div className="ss-message"><div className="ss-emoji">🙏</div><h2>{tx(SURVEY_UI.thanks)}</h2><p>{tx(SURVEY_UI.closed)}</p><a href="/">{tx(SURVEY_UI.website)} →</a></div>;
  } else if (sent || count >= FEEDBACK_MAX_PER_PHONE) {
    body = (
      <div className="ss-message">
        <div className="ss-emoji">📺</div>
        <h2>{tx(count >= FEEDBACK_MAX_PER_PHONE && !sent ? FEEDBACK_UI.limit : FEEDBACK_UI.done)}</h2>
        <a href="/survey">{tx(FEEDBACK_UI.more)}</a>
        <br />
        {count < FEEDBACK_MAX_PER_PHONE ? <button type="button" className="ss-link-button" onClick={() => setSent(false)}>{tx(FEEDBACK_UI.again)}</button> : null}
      </div>
    );
  } else {
    body = (
      <div className="ss-feedback">
        {error ? <p className="ss-error" role="alert">{error}</p> : null}
        <h2>{tx(FEEDBACK_QUESTION)}</h2>
        <p className="ss-hint">{tx(FEEDBACK_UI.hint)}</p>
        <textarea
          className="ss-input"
          rows={3}
          maxLength={FEEDBACK_MAX_LENGTH}
          value={text}
          placeholder={tx(FEEDBACK_UI.placeholder)}
          onChange={(event) => setText(event.target.value)}
          aria-label={tx(FEEDBACK_QUESTION)}
        />
        <div className="ss-count">{text.length}/{FEEDBACK_MAX_LENGTH}</div>
      </div>
    );
    foot = (
      <button type="button" className="ss-btn ss-btn--primary" onClick={send} disabled={sending || !text.trim()}>
        {tx(sending ? FEEDBACK_UI.sending : FEEDBACK_UI.send)}
      </button>
    );
  }

  return (
    <div className="ss">
      <div className="ss-shell">
        <SurveyHeader lang={lang} onLang={setLang} />
        <main className="ss-body">{body}</main>
        {foot ? <div className="ss-foot">{foot}</div> : null}
      </div>
    </div>
  );
}

// ── Écran TV ────────────────────────────────────────────────────────────────

const TV_WIDTH = 1280;
const TV_HEIGHT = 720;
const CLOUD_WIDTH = TV_WIDTH - 330 - 60;
const CLOUD_HEIGHT = TV_HEIGHT - 30 - 92;
const COLORS = ["#ffffff", "#ff4d5e", "#8fc1ff", "#ffd166", "#b8f2c9", "#ffb4bd", "#c9d6ea"];

let measureContext = null;
function measureWord(word, size) {
  if (!measureContext) measureContext = document.createElement("canvas").getContext("2d");
  measureContext.font = `800 ${size}px "Segoe UI", Arial, sans-serif`;
  return measureContext.measureText(word).width;
}

function useTvScale() {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const update = () => setScale(Math.min(window.innerWidth / TV_WIDTH, window.innerHeight / TV_HEIGHT));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return scale;
}

// Garde l'écran allumé (si le navigateur le permet).
function useWakeLock() {
  useEffect(() => {
    let lock = null;
    const request = async () => {
      try { lock = await navigator.wakeLock?.request("screen"); } catch { /* refusé : tant pis */ }
    };
    request();
    const onVisible = () => { if (document.visibilityState === "visible") request(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { document.removeEventListener("visibilitychange", onVisible); lock?.release?.(); };
  }, []);
}

export function LiveFeedbackTvPage() {
  const { activeEditionId } = useActiveEdition();
  const { settings } = useSurveySettings();
  const items = useVisibleFeedback(activeEditionId);
  const scale = useTvScale();
  const [qr, setQr] = useState("");
  const [startedAt] = useState(() => Date.now());
  useWakeLock();

  useEffect(() => { document.title = "Feedback live · TV"; }, []);
  useEffect(() => {
    QRCode.toDataURL(buildAppUrl("/feedback"), { margin: 1, width: 600, color: { dark: "#111111", light: "#ffffff" } }).then(setQr).catch(() => setQr(""));
  }, []);

  // Réponses affichables : après « Vider l'écran », sans mot interdit ajouté.
  const shown = useMemo(() => items.filter((item) => (
    (!settings.clearedAt || (item.createdAt && item.createdAt > settings.clearedAt))
    && !isBlockedFeedback(item.text, settings.extraBlockedWords)
  )), [items, settings.clearedAt, settings.extraBlockedWords]);

  const layout = useMemo(
    () => layoutWordCloud(countFeedbackWords(shown, settings.hiddenWords), { width: CLOUD_WIDTH, height: CLOUD_HEIGHT, measure: measureWord }),
    [shown, settings.hiddenWords],
  );

  // Animation d'arrivée : seulement pour les mots d'une réponse reçue après
  // l'ouverture de l'écran (pas pour tout le nuage au chargement).
  const latestByWord = useMemo(() => {
    const map = new Map();
    for (const item of shown) {
      const time = item.createdAt?.getTime() || 0;
      for (const word of tokenizeFeedback(item.text)) if (time > (map.get(word) || 0)) map.set(word, time);
    }
    return map;
  }, [shown]);
  const isNew = (word) => (latestByWord.get(word) || 0) > startedAt;

  const ticker = shown.slice(-10).reverse();

  return (
    <div className="lf-tv-page">
      <div className="lf-tv" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <aside className="lf-tv__side">
          <div className="lf-tv__logo"><img src={meetingLogo} alt="" />CMCM Luxembourg<br />Indoor Meeting</div>
          <p className="lf-tv__question">{FEEDBACK_QUESTION.en}</p>
          <p className="lf-tv__question2">{FEEDBACK_QUESTION.fr}<br />{FEEDBACK_QUESTION.de}</p>
          <div className="lf-tv__qr">
            {qr ? <img src={qr} alt="QR code" /> : null}
            <p>Scan &amp; tell us!</p>
          </div>
        </aside>
        <main className="lf-tv__main">
          <div className="lf-tv__count"><b>{shown.length}</b> {shown.length === 1 ? "answer" : "answers"}</div>
          <div className="lf-tv__cloud">
            {layout.length === 0 ? <p className="lf-tv__empty">Be the first! 📱</p> : null}
            {layout.map((item) => (
              <span
                key={item.word}
                className={`lf-tv__word${isNew(item.word) ? " is-new" : ""}`}
                style={{ left: item.x, top: item.y, fontSize: item.size, color: COLORS[wordColorIndex(item.word, COLORS.length)] }}
              >
                {item.word}
              </span>
            ))}
          </div>
          <div className="lf-tv__ticker">
            <span className="lf-tv__live">LIVE</span>
            {ticker.length ? (
              <div className="lf-tv__track" style={{ animationDuration: `${Math.max(20, ticker.length * 5)}s` }}>
                {[...ticker, ...ticker].map((item, index) => <span key={`${item.id}-${index}`}>{item.text}</span>)}
              </div>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
}
