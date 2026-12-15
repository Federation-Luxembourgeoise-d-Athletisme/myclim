import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useActiveEdition } from "./edition";
import { useTr } from "./use-tr";
import { buildAppUrl } from "../services/app-url";
import {
  INTERVIEWER_MOMENTS, INTERVIEWER_PLACES, SURVEY_QUESTIONS, SURVEY_SECTIONS, allQuestionOptions, pickText, surveyKpis, tallySurvey,
} from "../site/spectator-survey-questions";
import {
  clearFeedbackScreen, deleteFeedback, deleteSurveyResponse, setFeedbackHidden, updateSurveySettings,
  useAllFeedback, useSurveyResponses, useSurveySettings,
} from "../site/spectator-survey-data";
import { BLOCKED_WORDS, countFeedbackWords, isBlockedFeedback, normalizeWord } from "../site/live-feedback-words";
import "./sustainability.css";

// Page Durabilité (admin + gestionnaire) : résultats du questionnaire
// spectateurs (en ligne + enquêteurs), feedback live de l'écran TV et sa
// modération. Plan : design/spectator-survey/PLAN.md.

const fmtTime = (date) => (date ? date.toLocaleTimeString("fr-LU", { hour: "2-digit", minute: "2-digit" }) : "—");
const fmtDateTime = (date) => (date ? date.toLocaleString("fr-LU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);
const labelOf = (list, value) => list.find((item) => item.value === value)?.report || value || "";

function answerText(question, value) {
  if (value == null || value === "") return "";
  if (question.type === "text" || question.type === "textarea" || question.type === "scale") return String(value);
  const options = allQuestionOptions(question);
  const label = (item) => pickText(options.find((option) => option.value === item)?.label, "fr") || item;
  return Array.isArray(value) ? value.map(label).join(", ") : label(value);
}

async function exportWorkbook({ responses, feedback, editionId, tr }) {
  const ExcelJSModule = await import("exceljs");
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const workbook = new ExcelJS.Workbook();

  const kpis = surveyKpis(responses);
  const summary = workbook.addWorksheet(tr("Chiffres clés", "Key figures"));
  summary.columns = [{ header: tr("Indicateur", "Indicator"), key: "k", width: 44 }, { header: tr("Valeur", "Value"), key: "v", width: 16 }];
  [
    [tr("Réponses", "Responses"), kpis.total],
    [tr("dont enquêteurs", "of which interviewers"), kpis.interviews],
    [tr("dont en ligne", "of which online"), kpis.online],
    [tr("Mobilité douce (%)", "Soft mobility (%)"), kpis.softMobility ?? ""],
    [tr("Base de la mobilité douce", "Soft mobility base"), kpis.softMobilityBase === "interviewer" ? tr("réponses enquêteurs", "interviewer answers") : tr("toutes les réponses", "all answers")],
    [tr("Personnes par voiture (moyenne)", "People per car (average)"), kpis.carOccupancy ?? ""],
    [tr("Connaissaient nos engagements (%)", "Knew our commitments (%)"), kpis.knew ?? ""],
    [tr("Ont vu l'info qualité de l'air (%)", "Saw air-quality info (%)"), kpis.air ?? ""],
    [tr("Feedbacks live", "Live feedback"), feedback.length],
  ].forEach(([k, v]) => summary.addRow({ k, v }));
  summary.getRow(1).font = { bold: true };

  const results = workbook.addWorksheet(tr("Résultats", "Results"));
  results.columns = [
    { header: tr("Partie", "Part"), key: "section", width: 22 },
    { header: "Question", key: "question", width: 46 },
    { header: tr("Réponse", "Answer"), key: "answer", width: 38 },
    { header: tr("Nombre", "Count"), key: "count", width: 10 },
    { header: "%", key: "share", width: 8 },
    { header: tr("Répondants", "Respondents"), key: "total", width: 12 },
  ];
  results.getRow(1).font = { bold: true };
  for (const row of tallySurvey(responses)) {
    const section = SURVEY_SECTIONS.find((item) => item.id === row.question.sectionId);
    for (const option of row.rows) {
      results.addRow({ section: section?.report, question: row.question.report, answer: pickText(option.label, "fr"), count: option.count, share: pct(option.count, row.total), total: row.total });
    }
  }

  const raw = workbook.addWorksheet(tr("Réponses", "Responses"));
  raw.columns = [
    { header: "Date", key: "date", width: 16 },
    { header: tr("Format", "Format"), key: "source", width: 12 },
    { header: tr("Enquêteur", "Interviewer"), key: "interviewer", width: 20 },
    { header: tr("Moment", "Moment"), key: "moment", width: 18 },
    { header: tr("Lieu", "Place"), key: "place", width: 14 },
    { header: tr("Langue", "Language"), key: "lang", width: 8 },
    ...SURVEY_QUESTIONS.map((question) => ({ header: question.report, key: question.id, width: 22 })),
  ];
  raw.getRow(1).font = { bold: true };
  [...responses].sort((a, b) => (a.createdAt?.getTime() || 0) - (b.createdAt?.getTime() || 0)).forEach((response) => {
    const row = {
      date: fmtDateTime(response.createdAt),
      source: response.source === "interviewer" ? tr("Enquêteur", "Interviewer") : tr("En ligne", "Online"),
      interviewer: response.interviewerName || "",
      moment: labelOf(INTERVIEWER_MOMENTS, response.moment),
      place: labelOf(INTERVIEWER_PLACES, response.place),
      lang: (response.lang || "").toUpperCase(),
    };
    for (const question of SURVEY_QUESTIONS) row[question.id] = answerText(question, response.answers?.[question.id]);
    raw.addRow(row);
  });

  const live = workbook.addWorksheet(tr("Feedback live", "Live feedback"));
  live.columns = [
    { header: "Date", key: "date", width: 16 },
    { header: tr("Langue", "Language"), key: "lang", width: 8 },
    { header: tr("Réponse", "Answer"), key: "text", width: 60 },
    { header: tr("Statut", "Status"), key: "status", width: 18 },
  ];
  live.getRow(1).font = { bold: true };
  [...feedback].reverse().forEach((item) => live.addRow({
    date: fmtDateTime(item.createdAt),
    lang: (item.lang || "").toUpperCase(),
    text: item.text,
    status: item.autoBlocked ? tr("bloquée auto", "auto-blocked") : item.hidden ? tr("masquée", "hidden") : tr("affichée", "shown"),
  }));

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `questionnaire-spectateurs-${editionId}.xlsx`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function downloadQr(path, fileName) {
  const QRCode = (await import("qrcode")).default;
  const dataUrl = await QRCode.toDataURL(buildAppUrl(path), { margin: 2, width: 1200 });
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = fileName;
  link.click();
}

function Bar({ count, total, top }) {
  const share = pct(count, total);
  return (
    <div className={`sus-bar${top ? " is-top" : ""}`}>
      <i style={{ width: `${Math.max(2, share * 1.4)}px` }} />
      <span>{share} % · {count}</span>
    </div>
  );
}

function SurveyTab({ responses, onDelete }) {
  const tr = useTr();
  const [source, setSource] = useState("all");
  const filtered = useMemo(
    () => (source === "all" ? responses : responses.filter((response) => (source === "interviewer" ? response.source === "interviewer" : response.source !== "interviewer"))),
    [responses, source],
  );
  const tally = useMemo(() => tallySurvey(filtered), [filtered]);
  const byInterviewer = useMemo(() => {
    const map = new Map();
    for (const response of responses) {
      if (response.source !== "interviewer") continue;
      const key = response.interviewerUid || response.interviewerName;
      const entry = map.get(key) || { name: response.interviewerName || "—", count: 0, places: new Set(), last: null };
      entry.count += 1;
      if (response.place) entry.places.add(labelOf(INTERVIEWER_PLACES, response.place));
      if (!entry.last || (response.createdAt && response.createdAt > entry.last)) entry.last = response.createdAt;
      map.set(key, entry);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [responses]);
  const texts = useMemo(() => filtered
    .flatMap((response) => ["idea", "easeHow"].filter((id) => response.answers?.[id]).map((id) => ({ id: response.id, key: id, text: response.answers[id], at: response.createdAt })))
    .sort((a, b) => (b.at?.getTime() || 0) - (a.at?.getTime() || 0)), [filtered]);
  const interviews = responses.filter((response) => response.source === "interviewer").length;
  const lang = tr("fr", "en");

  return (
    <>
      <div className="sus-toolbar">
        <div className="sus-seg" role="group">
          {[["all", tr("Tous", "All")], ["interviewer", tr("Enquêteurs", "Interviewers")], ["online", tr("En ligne", "Online")]].map(([key, label]) => (
            <button key={key} type="button" className={source === key ? "is-on" : ""} onClick={() => setSource(key)}>{label}</button>
          ))}
        </div>
        <span className="sus-muted">{tr("Confort, accueil, athlétisme et idées : questions posées en ligne seulement.", "Comfort, welcome, athletics and ideas: online questions only.")}</span>
      </div>
      {filtered.length === 0 ? <p className="sus-empty">{tr("Pas encore de réponse.", "No responses yet.")}</p> : (
        <div className="sus-cols">
          <table className="sus-table">
            <thead><tr><th>Question</th><th>{tr("Réponse", "Answer")}</th><th>{tr("Résultat", "Result")}</th></tr></thead>
            <tbody>
              {SURVEY_SECTIONS.map((section) => {
                const rows = tally.filter((row) => row.question.sectionId === section.id && row.total > 0);
                if (!rows.length) return null;
                return [
                  <tr key={section.id} className="sus-group"><td colSpan={3}>{section.report}</td></tr>,
                  ...rows.flatMap((row) => {
                    const max = Math.max(...row.rows.map((item) => item.count));
                    return row.rows.map((item, index) => (
                      <tr key={`${row.question.id}-${item.value}`}>
                        {index === 0 ? <td className="sus-q" rowSpan={row.rows.length}>{row.question.report}<small>{row.total} {tr("rép.", "ans.")}</small></td> : null}
                        <td>{pickText(item.label, lang)}</td>
                        <td><Bar count={item.count} total={row.total} top={item.count === max && max > 0} /></td>
                      </tr>
                    ));
                  }),
                ];
              })}
            </tbody>
          </table>
          <div className="sus-side">
            <section className="sus-box">
              <h3>{tr("Par enquêteur", "By interviewer")}</h3>
              {byInterviewer.length ? (
                <table className="sus-table sus-table--small">
                  <thead><tr><th>{tr("Enquêteur", "Interviewer")}</th><th>{tr("Rép.", "Ans.")}</th><th>{tr("Lieux", "Places")}</th><th>{tr("Dernière", "Last")}</th></tr></thead>
                  <tbody>{byInterviewer.map((entry) => (
                    <tr key={entry.name}><td>{entry.name}</td><td className="sus-num">{entry.count}</td><td className="sus-muted">{[...entry.places].join(", ")}</td><td className="sus-num">{fmtTime(entry.last)}</td></tr>
                  ))}</tbody>
                </table>
              ) : <p className="sus-muted">{tr("Aucune interview pour l'instant.", "No interviews yet.")}</p>}
              <p className="sus-muted sus-goal">
                {tr("Objectif 150–200 interviews", "Target 150–200 interviews")} : <b className={interviews >= 150 ? "is-ok" : ""}>{interviews}</b>
              </p>
            </section>
            <section className="sus-box">
              <h3>{tr("Textes libres", "Free text")} ({texts.length})</h3>
              {texts.length ? (
                <ul className="sus-list">{texts.map((item) => (
                  <li key={`${item.id}-${item.key}`}>
                    <span className="sus-text">{item.text}</span>
                    <span className="sus-tag">{item.key === "idea" ? tr("idée", "idea") : tr("orientation", "wayfinding")}</span>
                    <button type="button" className="sus-icon" title={tr("Supprimer cette réponse (test)", "Delete this response (test)")} onClick={() => onDelete(item.id)}>×</button>
                  </li>
                ))}</ul>
              ) : <p className="sus-muted">—</p>}
            </section>
          </div>
        </div>
      )}
    </>
  );
}

function FeedbackTab({ items, settings }) {
  const tr = useTr();
  const shown = items.filter((item) => !item.hidden && !isBlockedFeedback(item.text, settings.extraBlockedWords));
  const words = countFeedbackWords(shown, settings.hiddenWords).slice(0, 40);
  return (
    <div className="sus-cols">
      <section className="sus-box">
        <h3>{tr("Toutes les réponses", "All answers")} ({items.length})</h3>
        {items.length ? (
          <ul className="sus-list">{items.map((item) => (
            <li key={item.id} className={item.hidden ? "is-hidden" : ""}>
              <span className="sus-text">{item.text}</span>
              <span className="sus-muted sus-num">{(item.lang || "").toUpperCase()} · {fmtTime(item.createdAt)}</span>
              {item.hidden ? <span className={`sus-tag ${item.autoBlocked ? "is-warn" : ""}`}>{item.autoBlocked ? tr("bloquée auto", "auto-blocked") : tr("masquée", "hidden")}</span> : null}
            </li>
          ))}</ul>
        ) : <p className="sus-muted">{tr("Pas encore de feedback.", "No feedback yet.")}</p>}
      </section>
      <section className="sus-box">
        <h3>{tr("Mots les plus cités", "Most cited words")}</h3>
        <div className="sus-chips">{words.map(([word, count]) => <span key={word} className="sus-chip">{word}<b>{count}</b></span>)}</div>
        <p className="sus-muted" style={{ marginTop: 12 }}>
          {tr("Ces réponses remplacent Mentimeter : elles sont dans l'export Excel pour le rapport ABW.", "These answers replace Mentimeter: they are in the Excel export for the ABW report.")}
        </p>
      </section>
    </div>
  );
}

function WordListEditor({ title, hint, words, onChange, mask }) {
  const tr = useTr();
  const [draft, setDraft] = useState("");
  const add = () => {
    const word = normalizeWord(draft);
    if (word && !words.includes(word)) onChange([...words, word]);
    setDraft("");
  };
  return (
    <section className="sus-box">
      <h3>{title}</h3>
      <p className="sus-muted">{hint}</p>
      <div className="sus-chips">
        {words.map((word) => (
          <span key={word} className="sus-chip">
            {mask ? `${word.slice(0, 2)}${"•".repeat(Math.max(0, word.length - 2))}` : word}
            <button type="button" className="sus-icon" onClick={() => onChange(words.filter((item) => item !== word))} title={tr("Retirer", "Remove")}>×</button>
          </span>
        ))}
        {words.length === 0 ? <span className="sus-muted">—</span> : null}
      </div>
      <div className="sus-add">
        <input value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") add(); }} placeholder={tr("Mot…", "Word…")} />
        <button type="button" className="sus-btn" onClick={add}>{tr("Ajouter", "Add")}</button>
      </div>
    </section>
  );
}

function ModerationTab({ items, settings }) {
  const tr = useTr();
  const [busy, setBusy] = useState("");
  const run = async (key, action) => {
    setBusy(key);
    try { await action(); } finally { setBusy(""); }
  };
  const onScreen = (item) => !item.hidden && !isBlockedFeedback(item.text, settings.extraBlockedWords)
    && (!settings.clearedAt || (item.createdAt && item.createdAt > settings.clearedAt));

  return (
    <>
      <div className="sus-toolbar">
        <span className="sus-pill is-ok">{tr("Mode auto", "Auto mode")}</span>
        <span className="sus-muted">
          {tr(
            `Les réponses avec un mot interdit (${BLOCKED_WORDS.length} mots de base + vos ajouts) ne s'affichent pas. « Masquer » retire une réponse de la TV en direct.`,
            `Answers with a blocked word (${BLOCKED_WORDS.length} base words + your additions) are never shown. “Hide” removes an answer from the TV live.`,
          )}
        </span>
        <span className="sus-spacer" />
        {settings.clearedAt ? <span className="sus-muted">{tr("Écran vidé à", "Screen cleared at")} {fmtTime(settings.clearedAt)}</span> : null}
        <button
          type="button"
          className="sus-btn is-danger"
          disabled={busy === "clear"}
          onClick={() => {
            if (window.confirm(tr("Vider l'écran TV ? Les réponses restent dans la liste et dans l'export.", "Clear the TV screen? Answers stay in the list and the export."))) run("clear", clearFeedbackScreen);
          }}
        >
          {tr("Vider l'écran", "Clear screen")}
        </button>
      </div>
      <div className="sus-cols">
        <section className="sus-box">
          <h3>{tr("Flux en direct", "Live feed")} ({items.length})</h3>
          {items.length ? (
            <ul className="sus-list">{items.map((item) => (
              <li key={item.id} className={item.hidden ? "is-hidden" : ""}>
                <span className="sus-text">{item.text}</span>
                <span className="sus-muted sus-num">{fmtTime(item.createdAt)}</span>
                {item.autoBlocked ? <span className="sus-tag is-warn">{tr("bloquée auto", "auto-blocked")}</span> : null}
                {!item.hidden && !onScreen(item) ? <span className="sus-tag">{tr("pas à l'écran", "not on screen")}</span> : null}
                {item.hidden
                  ? <button type="button" className="sus-btn" disabled={busy === item.id} onClick={() => run(item.id, () => setFeedbackHidden(item.id, false))}>{item.autoBlocked ? tr("Afficher", "Show") : tr("Rétablir", "Restore")}</button>
                  : <button type="button" className="sus-btn" disabled={busy === item.id} onClick={() => run(item.id, () => setFeedbackHidden(item.id, true))}>{tr("Masquer", "Hide")}</button>}
                <button type="button" className="sus-icon" title={tr("Supprimer", "Delete")} onClick={() => { if (window.confirm(tr("Supprimer définitivement cette réponse ?", "Delete this answer permanently?"))) run(item.id, () => deleteFeedback(item.id)); }}>×</button>
              </li>
            ))}</ul>
          ) : <p className="sus-muted">{tr("Pas encore de feedback.", "No feedback yet.")}</p>}
        </section>
        <div className="sus-side">
          <WordListEditor
            title={tr("Mots interdits ajoutés", "Added blocked words")}
            hint={tr("En plus de la liste de base (EN / FR / DE / LU). Une réponse qui contient un de ces mots disparaît de la TV.", "On top of the base list (EN / FR / DE / LU). An answer containing one of these words leaves the TV.")}
            words={settings.extraBlockedWords}
            mask
            onChange={(list) => updateSurveySettings({ extraBlockedWords: list })}
          />
          <WordListEditor
            title={tr("Mots retirés du nuage", "Words removed from the cloud")}
            hint={tr("Le mot n'apparaît plus dans le nuage, mais la réponse reste dans le bandeau.", "The word leaves the cloud, but the answer stays in the ticker.")}
            words={settings.hiddenWords}
            onChange={(list) => updateSurveySettings({ hiddenWords: list })}
          />
        </div>
      </div>
    </>
  );
}

export function SustainabilityPage() {
  const tr = useTr();
  const { activeEditionId, activeEditionLabel } = useActiveEdition();
  const { responses, loading, error } = useSurveyResponses(activeEditionId);
  const { items: feedback } = useAllFeedback(activeEditionId);
  const { settings } = useSurveySettings();
  const [tab, setTab] = useState("survey");
  const [exporting, setExporting] = useState(false);
  const kpis = useMemo(() => surveyKpis(responses), [responses]);
  const onScreen = feedback.filter((item) => !item.hidden && !isBlockedFeedback(item.text, settings.extraBlockedWords)).length;
  const blocked = feedback.filter((item) => item.autoBlocked).length;
  const value = (number, suffix = "") => (number == null ? "—" : `${String(number).replace(".", ",")}${suffix}`);

  const removeResponse = async (id) => {
    if (window.confirm(tr("Supprimer définitivement cette réponse au questionnaire ?", "Delete this survey response permanently?"))) await deleteSurveyResponse(id);
  };

  return (
    <div className="sus">
      <div className="sus-actions">
        <button type="button" className={`sus-switch${settings.open ? " is-on" : ""}`} onClick={() => updateSurveySettings({ open: !settings.open })} aria-pressed={settings.open}>
          <i />{settings.open ? tr("Questionnaire ouvert", "Survey open") : tr("Questionnaire fermé", "Survey closed")}
        </button>
        <span className="sus-muted">{activeEditionLabel}</span>
        <span className="sus-spacer" />
        <Link className="sus-btn" to="/app/enquete">{tr("Mode enquêteur", "Interviewer mode")}</Link>
        <a className="sus-btn" href="/feedback/tv" target="_blank" rel="noreferrer">{tr("Écran TV", "TV screen")} ↗</a>
        <a className="sus-btn" href="/survey" target="_blank" rel="noreferrer">/survey ↗</a>
        <button type="button" className="sus-btn" onClick={() => downloadQr("/survey", "qr-questionnaire-survey.png")}>QR /survey</button>
        <button type="button" className="sus-btn" onClick={() => downloadQr("/feedback", "qr-feedback-tv.png")}>QR /feedback</button>
        <button
          type="button"
          className="sus-btn is-dark"
          disabled={exporting}
          onClick={async () => { setExporting(true); try { await exportWorkbook({ responses, feedback, editionId: activeEditionId, tr }); } finally { setExporting(false); } }}
        >
          {exporting ? tr("Export…", "Exporting…") : tr("Export Excel", "Excel export")}
        </button>
      </div>

      <div className="sus-kpis">
        <div><span>{tr("Réponses", "Responses")}</span><b>{kpis.total}</b><small>{kpis.interviews} {tr("enquêteurs", "interviewers")} · {kpis.online} {tr("en ligne", "online")}</small></div>
        <div className="is-key"><span>{tr("Mobilité douce", "Soft mobility")}</span><b>{value(kpis.softMobility, " %")}</b><small>{kpis.softMobilityBase === "interviewer" ? tr("sur les réponses enquêteurs", "on interviewer answers") : tr("sur toutes les réponses", "on all answers")}</small></div>
        <div><span>{tr("Pers. / voiture", "People / car")}</span><b>{value(kpis.carOccupancy)}</b><small>{tr("moyenne", "average")}</small></div>
        <div><span>{tr("Connaissaient", "Knew")}</span><b>{value(kpis.knew, " %")}</b><small>{tr("nos engagements", "our commitments")}</small></div>
        <div><span>{tr("Qualité de l'air", "Air quality")}</span><b>{value(kpis.air, " %")}</b><small>{tr("ont vu l'info", "saw the info")}</small></div>
        <div><span>{tr("Feedback live", "Live feedback")}</span><b>{feedback.length}</b><small>{onScreen} {tr("à l'écran", "on screen")}</small></div>
      </div>

      <nav className="sus-tabs">
        {[["survey", tr("Questionnaire", "Survey"), kpis.total], ["feedback", tr("Feedback live", "Live feedback"), feedback.length], ["moderation", tr("Modération", "Moderation"), blocked]].map(([key, label, count]) => (
          <button key={key} type="button" className={tab === key ? "is-on" : ""} onClick={() => setTab(key)}>{label}<em>{count}</em></button>
        ))}
      </nav>

      {error ? <p className="sus-error">{tr("Lecture impossible :", "Cannot read:")} {error}</p> : null}
      {loading ? <p className="sus-muted">{tr("Chargement…", "Loading…")}</p> : null}
      {!loading && tab === "survey" ? <SurveyTab responses={responses} onDelete={removeResponse} /> : null}
      {tab === "feedback" ? <FeedbackTab items={feedback} settings={settings} /> : null}
      {tab === "moderation" ? <ModerationTab items={feedback} settings={settings} /> : null}
    </div>
  );
}
