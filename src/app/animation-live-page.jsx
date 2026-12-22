import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/auth-context";
import { useLanguage } from "./language-context";
import { clearLiveResults, deleteLiveResult, liveResultKey, saveLiveResult, useLiveResults } from "./live-results-hooks";
import { editionDateYmd } from "./meeting-edition-utils";
import { getActiveRoles } from "./navigation";
import { nationName } from "./record-sets";
import { normalizeNoc } from "./record-nations";
import { useReferenceRecords } from "./record-hooks";
import { athleteTargets, currentSheetKey, eventThreats, gapText, liveHighlights, markReference, parseTypedMark, resultVerdict, typedResults } from "./record-live";
import { buildPost } from "./record-post";
import { formatPersonName } from "./statistics-compute";
import { formatMark } from "./statistics-levels";
import { SEASON_ZONES, entryRank, listRanks, ordinal, resultRanks, seasonSets, toplistEventOf } from "./season-marks";
import { useSeasonLists } from "./season-marks-hooks";
import { useSpeakerData } from "./statistics-levels-hooks";
import { NoEntries } from "./statistics-levels-page";
import { useTr } from "./use-tr";
import "./live.css";

/**
 * Animation › En direct (speaker et community manager, pendant la course) :
 * l'épreuve suit le programme horaire le jour du meeting ; en haut ce qui peut
 * tomber, dessous les engagés ; un appui sur un athlète donne ses records, et le
 * résultat tapé dit ce qui est battu. Repères de la saison en salle : listes World Athletics.
 * Résultats partagés en temps réel (liveResults).
 */

const pbOf = (athlete) => athlete.pbIndoor || athlete.pb || athlete.waPbIndoor || "";
const sbOf = (athlete) => athlete.sb || athlete.waIndoorSbCurrent || athlete.waIndoorSb || "";

function useClock(ms = 30000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

const clockText = (date, language) => {
  if (!date) return "";
  const options = { timeZone: "Europe/Luxembourg" };
  const day = (value) => value.toLocaleDateString("sv-SE", options);
  const locale = language === "fr" ? "fr-FR" : "en-GB";
  const time = date.toLocaleTimeString(locale, { ...options, hour: "2-digit", minute: "2-digit" });
  return day(date) === day(new Date()) ? time : `${date.toLocaleDateString(locale, { ...options, day: "numeric", month: "short" })} ${time}`;
};

/** Temps forts de toutes les épreuves, visibles par tous dès qu'un résultat est tapé. */
function Highlights({ rows, onOpen }) {
  const tr = useTr();
  const { language } = useLanguage();
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  return (
    <section className="live-feed" aria-live="polite">
      <h3>{tr("Records, meilleures perfs de l'année et minima", "Records, season leads and standards")}</h3>
      <ul>
        {(all ? rows : rows.slice(0, 3)).map((row) => (
          <li key={`${row.sheet.key}|${row.entry.athlete.id}`}>
            <button type="button" onClick={() => onOpen(row.sheet.key, row.entry.athlete.id)}>
              <small>{[clockText(row.at, language), row.sheet.label].filter(Boolean).join(" · ")}</small>
              <span><b>{formatPersonName(row.entry.athlete)}</b> <strong>{formatMark(row.value, row.sheet.field)}</strong></span>
              <em>{row.hits.map((hit) => (hit.outcome === "equalled" && hit.kind !== "standard" ? `${hit.label} (${equalledWord(hit, tr)})` : hit.label)).join(", ")}</em>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > 3 ? <button type="button" className="live-more" onClick={() => setAll(!all)}>{all ? tr("Voir moins", "Show less") : tr(`Tout voir (${rows.length})`, `Show all (${rows.length})`)}</button> : null}
    </section>
  );
}

/** « égalé » (un record) ou « égalée » (une perf). */
const equalledWord = (target, tr) => (target.kind === "season" ? tr("égalée", "equalled") : tr("égalé", "equalled"));

function OutcomeText({ target, field }) {
  const tr = useTr();
  const { language } = useLanguage();
  const text = gapText(target.margin, field, language);
  if (target.outcome === "missed") return <span className="live-gap">{tr(`manqué de ${text}`, `missed by ${text}`)}</span>;
  if (target.outcome === "surpassed") {
    const who = `${formatMark(target.better.value, field)} (${formatPersonName(target.better.entry.athlete)})`;
    return <span className="live-gap">{tr(`mieux : ${who}`, `better: ${who}`)}</span>;
  }
  if (target.kind === "standard") return <span className="live-gap live-gap--better">{tr("Réussi", "Achieved")}</span>;
  if (target.outcome === "equalled") return <span className="live-gap live-gap--better">{target.kind === "season" ? tr("Égalée", "Equalled") : tr("Égalé", "Equalled")}</span>;
  return <span className="live-gap live-gap--better">{target.kind === "season" ? tr(`Battue de ${text}`, `Beaten by ${text}`) : tr(`Battu de ${text}`, `Beaten by ${text}`)}</span>;
}

function Verdict({ verdict, field, ranks }) {
  const tr = useTr();
  const { language } = useLanguage();
  const lines = verdict.targets.filter((target) => ["beaten", "equalled"].includes(target.outcome)).map((target) => ({
    id: target.id,
    text: target.kind === "season"
      ? `${target.label}${target.outcome === "equalled" ? ` ${equalledWord(target, tr)}` : ""}`
      : target.kind === "standard" ? tr(`${target.label} : réussi`, `${target.label}: achieved`)
      : target.outcome === "equalled" ? tr(`${target.label} égalé`, `${target.label} equalled`) : tr(`${target.label} battu`, `${target.label} beaten`),
  }));
  const { pb, sb } = verdict;
  let personal = "";
  if (pb > 0) personal = tr(`Nouveau PB, amélioré de ${gapText(pb, field, language)}`, `New PB, improved by ${gapText(pb, field, language)}`);
  else if (pb === 0) personal = tr("PB égalé", "PB equalled");
  else if (sb > 0) personal = tr("Meilleure marque de sa saison", "Season's best");
  else if (pb != null) personal = tr(`À ${gapText(pb, field, language)} de son PB`, `${gapText(pb, field, language)} off PB`);
  const hasRecord = verdict.targets.some((target) => target.kind !== "standard" && ["beaten", "equalled"].includes(target.outcome));
  const hit = lines.length || ranks.length;
  return (
    <div className={`live-verdict${hit ? " live-verdict--hit" : ""}`} role="status">
      {lines.length ? lines.map((line) => <strong key={line.id}>{line.text}</strong>) : hit ? null : <strong>{tr("Aucun record ni minima", "No record or standard")}</strong>}
      {ranks.map(({ zone, rank }) => <span key={zone.id}>{tr(`${ordinal(rank)} perf ${zone.title.fr} de l'année en salle`, `${ordinal(rank, "en")} on this year's ${zone.title.en} indoor list`)}</span>)}
      {personal ? <span>{personal}</span> : null}
      {hasRecord ? <small>{tr("À confirmer avec le résultat officiel.", "To be confirmed with the official result.")}</small> : null}
    </div>
  );
}

/** Post prêt à copier (CM) : retouchable avant de copier, refait si le résultat change. */
function PostBox({ verdict, entry, sheet, sets, ranks }) {
  const tr = useTr();
  const { language } = useLanguage();
  const [postLanguage, setPostLanguage] = useState(language === "fr" ? "fr" : "en");
  const [copied, setCopied] = useState("");
  const area = useRef(null);
  const post = buildPost(verdict, entry, sheet, sets, postLanguage, ranks);
  if (!post) return null;
  async function copy() {
    try {
      await navigator.clipboard.writeText(area.current.value);
      setCopied(post);
    } catch {
      // Copie refusée par le téléphone : le texte est sélectionné, reste à appuyer sur « Copier ».
      area.current.focus();
      area.current.select();
    }
  }
  return (
    <details className="live-post">
      <summary>{tr("Post prêt à copier", "Post ready to copy")}</summary>
      <div className="live-post__bar">
        {[["fr", "Français"], ["en", "English"]].map(([value, label]) => (
          <button key={value} type="button" aria-pressed={postLanguage === value} onClick={() => setPostLanguage(value)}>{label}</button>
        ))}
        <button type="button" className="live-post__copy" onClick={copy}>{copied === post ? tr("Copié", "Copied") : tr("Copier", "Copy")}</button>
      </div>
      <textarea key={post} ref={area} defaultValue={post} rows={post.split("\n").length + 5} aria-label={tr("Texte du post", "Post text")} onChange={() => setCopied("")} />
    </details>
  );
}

function TargetGap({ target, field }) {
  const tr = useTr();
  const { language } = useLanguage();
  if (target.status === "holder") return <span className="live-gap live-gap--close">{target.kind === "season" ? tr("C'est sa perf", "Holds it") : tr("C'est son record", "Holds it")}</span>;
  if (target.status === "unknown") return <span className="live-gap">—</span>;
  if (target.gap === 0) return <span className="live-gap live-gap--better">{tr("PB égal", "PB equal")}</span>;
  const text = gapText(target.gap, field, language);
  if (target.status === "better") return <span className="live-gap live-gap--better">{tr(`PB meilleur de ${text}`, `PB better by ${text}`)}</span>;
  return <span className={`live-gap${target.status === "close" ? " live-gap--close" : ""}`}>{tr(`à ${text}`, `${text} away`)}</span>;
}

/** Meilleures marques en salle de l'année pour l'épreuve : monde, Europe, Luxembourg. */
function SeasonBox({ sheetKey, zones, previous, status, year }) {
  const tr = useTr();
  const { language } = useLanguage();
  const event = toplistEventOf(sheetKey);
  if (!event) return null;
  const current = SEASON_ZONES.some((zone) => zones?.[zone.id]?.length);
  const shown = current ? zones : previous;
  const rows = SEASON_ZONES.map((zone) => ({ zone, list: shown?.[zone.id] || [] })).filter(({ list }) => list.length);
  const shownYear = current || !rows.length ? year : year - 1;
  return (
    <section className="live-season">
      <h3>{tr(`Meilleures perfs ${shownYear} en salle`, `${shownYear} indoor leads`)}</h3>
      {rows.map(({ zone, list }) => (
        <div key={zone.id}>
          <span>{tr(zone.rank.fr, zone.rank.en)}</span>
          <strong>{list[0].mark}</strong>
          <small>{list[0].name} ({list[0].country}){zone.min > 1 && list.length >= 10 ? tr(` · 10e : ${list[9].mark}`, ` · 10th: ${list[9].mark}`) : ""}</small>
        </div>
      ))}
      {event.missing ? <p>{tr("World Athletics ne propose pas encore cette épreuve dans ses nouvelles listes.", "World Athletics does not offer this event in its new lists yet.")}</p> : null}
      {status?.loading ? <p>{tr("Lecture des listes World Athletics…", "Reading the World Athletics lists…")}</p> : null}
      {!event.missing && !status?.loading && !current && !status?.error ? <p>{tr(`Aucune marque ${year} dans les listes pour l'instant.`, `No ${year} mark in the lists yet.`)}</p> : null}
      {status?.error ? <p>{status.at ? tr("World Athletics ne répond pas : dernière lecture gardée.", "World Athletics is not responding: last copy kept.") : tr("Listes World Athletics indisponibles pour l'instant.", "World Athletics lists unavailable for now.")}</p> : null}
      {status?.at ? <p>{tr(`World Athletics, lu à ${clockText(new Date(status.at), language)}`, `World Athletics, read at ${clockText(new Date(status.at), language)}`)}</p> : null}
    </section>
  );
}

/** « 2027 : 3e monde (7.05), 1re Europe » + place par SB parmi les engagés. */
function SeasonPlaces({ entry, sheet, zones, previous, year }) {
  const tr = useTr();
  const { language } = useLanguage();
  const text = (ranks) => ranks.map(({ zone, rank }) => `${ordinal(rank, language)} ${tr(zone.rank.fr, zone.rank.en)}`).join(" · ");
  const lines = [[year, zones], [year - 1, previous]].map(([season, lists]) => {
    const ranks = listRanks(entry.athlete, lists);
    return ranks.length ? { season, mark: ranks[0].mark, text: text(ranks) } : null;
  }).filter(Boolean);
  const among = entryRank(entry, sheet);
  if (!lines.length && !among) return null;
  return (
    <ul className="live-places">
      {lines.map((line) => <li key={line.season}><b>{tr(`Salle ${line.season}`, `Indoor ${line.season}`)}</b> {line.mark} · {line.text}</li>)}
      {among ? <li><b>{tr("Engagés", "Entries")}</b> {tr(`${ordinal(among.rank)} SB sur ${among.total}`, `${ordinal(among.rank, "en")} SB of ${among.total}`)}</li> : null}
    </ul>
  );
}

function AthleteCard({ entry, sheet, sets, year, row, others, zones, previous, day, onSave, onClear }) {
  const tr = useTr();
  const { language } = useLanguage();
  const { athlete, history } = entry;
  const noc = normalizeNoc(athlete.nationality);
  // Brouillon : seule une marque complète part chez les autres.
  const [draft, setDraft] = useState(null);
  const text = draft ?? row?.mark ?? "";
  const goals = athleteTargets(entry, sheet, sets, year, language);
  const value = text ? parseTypedMark(text, markReference(entry, sheet, goals)) : null;
  const verdict = value == null ? null : resultVerdict(value, entry, sheet, sets, year, language, others);
  const targets = verdict ? verdict.targets : goals;
  // Une 1re place mondiale dit déjà tout ; sinon, la place dans chaque liste où l'athlète ne mène pas.
  const leads = new Set((verdict?.targets || []).filter((target) => target.kind === "season" && ["beaten", "equalled"].includes(target.outcome)).map((target) => target.id));
  const ranks = value == null ? [] : resultRanks(value, athlete, sheet.field, zones, day, others).filter(({ zone }) => !leads.has(`season-${zone.id}`));
  const onType = (next) => {
    setDraft(next);
    if (!next.trim()) {
      if (row) onClear();
    } else if (next.trim() !== row?.mark && parseTypedMark(next, markReference(entry, sheet, goals)) != null) onSave(next.trim());
  };
  // Fini de taper : on suit de nouveau la valeur partagée (corrigée par un autre, par exemple).
  const onBlur = () => {
    if (!text.trim() || value != null) setDraft(null);
  };
  const example = pbOf(athlete) || sheet.record?.mark || (sheet.field ? "5.60" : "7.05");
  const age = Number(athlete.birthYear) > 1900 ? Number(year) - Number(athlete.birthYear) : null;
  const hasNational = targets.some((target) => target.kind === "nation");
  return (
    <section className="live-card" aria-live="polite">
      <header>
        <div>
          <h2>{formatPersonName(athlete)}</h2>
          <p>{[noc ? `${nationName(noc, language)} (${noc})` : "", age ? tr(`${age} ans en ${year}`, `${age} in ${year}`) : "", athlete.club].filter(Boolean).join(" · ")}</p>
        </div>
        <dl>
          <div><dt>PB</dt><dd>{pbOf(athlete) || "—"}</dd></div>
          <div><dt>SB</dt><dd>{sbOf(athlete) || "—"}</dd></div>
        </dl>
      </header>
      <SeasonPlaces entry={entry} sheet={sheet} zones={zones} previous={previous} year={year} />
      <div className="live-type">
        <label htmlFor="live-result">{tr("Résultat", "Result")}</label>
        <input id="live-result" inputMode="decimal" autoComplete="off" placeholder={example} value={text} onChange={(e) => onType(e.target.value)} onBlur={onBlur} />
        {text ? <button type="button" onClick={() => { onType(""); setDraft(null); }}>{tr("Effacer", "Clear")}</button> : null}
      </div>
      {verdict ? <Verdict verdict={verdict} field={sheet.field} ranks={ranks} /> : null}
      {verdict ? <PostBox verdict={verdict} entry={entry} sheet={sheet} sets={sets} ranks={ranks} /> : null}
      {verdict && row ? <p className="stats-muted stats-small">{row.pending ? tr("Envoi en cours…", "Sending…") : tr(`Partagé · ${row.by}, ${clockText(row.at, language)}`, `Shared · ${row.by}, ${clockText(row.at, language)}`)}</p> : null}
      {text && !verdict ? <p className="stats-muted stats-small">{tr(`Marque incomplète ou à vérifier, pas encore partagée. Exemple : ${example}`, `Incomplete mark, or one to check: not shared yet. Example: ${example}`)}</p> : null}
      <ul className="live-targets">
        {targets.map((target) => (
          <li key={target.id} className={`is-${target.outcome || target.status}`}>
            <span className="live-targets__label">{target.label}{target.holder ? <small>{target.holder}{target.noc ? ` (${target.noc})` : ""}{target.when ? ` · ${target.when}` : ""}</small> : null}</span>
            <strong>{target.mark}</strong>
            {verdict ? <OutcomeText target={target} field={sheet.field} /> : <TargetGap target={target} field={sheet.field} />}
          </li>
        ))}
      </ul>
      {!hasNational && noc ? <p className="stats-muted stats-small">{tr(`Record national (${noc}) pas encore renseigné : voir l'onglet Records.`, `National record (${noc}) not filled in yet: see the Records tab.`)}</p> : null}
      <p className="live-card__history">
        {history.years.length
          ? [
            tr(`Déjà venu·e : ${history.years.join(", ")}`, `Came before: ${history.years.join(", ")}`),
            history.winYears.length ? tr(`victoire ${history.winYears.join(", ")}`, `won ${history.winYears.join(", ")}`) : "",
            history.best ? tr(`meilleure perf ici ${history.best.mark} (${history.best.year})`, `best here ${history.best.mark} (${history.best.year})`) : "",
          ].filter(Boolean).join(" · ")
          : tr("Première fois au meeting", "First time at the meeting")}
      </p>
    </section>
  );
}

function AnimationLivePage() {
  const tr = useTr();
  const { language } = useLanguage();
  const { currentUser, userProfile } = useAuth();
  const { year, data, loading, error, editions, isExample } = useSpeakerData();
  const { sets: recordSets, saved, loading: recordsLoading, error: recordsError } = useReferenceRecords();
  const now = useClock();
  const [pickedKey, setPickedKey] = useState("");
  const [athleteId, setAthleteId] = useState("");
  const [saveError, setSaveError] = useState("");
  const scope = isExample ? "exemple" : String(year);
  const { rows, error: rowsError } = useLiveResults(scope);

  const sheets = data?.sheets || [];
  const day = editionDateYmd(editions.find((e) => Number(e.year ?? e.id) === Number(year))?.date);
  const currentKey = currentSheetKey(sheets, day, now);
  const index = Math.max(sheets.findIndex((s) => s.key === (pickedKey || currentKey)), 0);
  const sheet = sheets[index] || null;
  // Listes de l'épreuve affichée (cette année et la précédente) et des épreuves déjà courues.
  const season = Number(year);
  const typedKeys = sheets.filter((s) => Object.keys(rows).some((key) => key.startsWith(`${s.key}|`))).map((s) => ({ key: s.key, season }));
  const { lists, status } = useSeasonLists(sheet ? [{ key: sheet.key, season }, { key: sheet.key, season: season - 1 }, ...typedKeys] : []);

  if (error) return <div className="notice-card notice-card--warn"><strong>{tr("Erreur de chargement", "Loading error")}</strong><p>{error}</p></div>;
  if (loading || !data || recordsLoading) return <p className="panel-note">{tr("Chargement…", "Loading…")}</p>;
  if (!data.sheets.length) return <NoEntries year={year} />;

  const sets = [...recordSets, ...seasonSets(lists[season] || {}, season, day)];
  const zones = lists[season]?.[sheet.key];
  const previous = lists[season - 1]?.[sheet.key];
  const threats = eventThreats(sheet, sets, year, language);
  const entry = sheet.entries.find((e) => e.athlete.id === athleteId) || null;

  const typed = typedResults(sheet, sets, year, rows);
  const highlights = liveHighlights(data.sheets, sets, year, rows, language);
  const canClear = getActiveRoles(userProfile).some((role) => ["admin", "gestionnaire"].includes(role));
  const typedCount = Object.keys(rows).length;
  const user = {
    uid: currentUser?.uid || "",
    label: [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(" ") || currentUser?.email || "",
  };

  const typedMark = (e) => {
    const row = typed.find((r) => r.entry.athlete.id === e.athlete.id);
    return row ? formatMark(row.value, sheet.field) : "";
  };

  const send = (promise) => {
    setSaveError("");
    promise.catch((err) => setSaveError(err.message));
  };

  function clearAll() {
    if (window.confirm(tr(`Effacer tous les résultats tapés (${typedCount}), pour tout le monde ? C'est définitif.`, `Delete all typed results (${typedCount}), for everyone? This cannot be undone.`))) send(clearLiveResults(scope, Object.keys(rows)));
  }

  function openEvent(key) {
    // Revenir à l'épreuve en cours = suivre de nouveau le programme horaire.
    setPickedKey(key === currentKey ? "" : key);
    setAthleteId("");
  }

  return (
    <div className="live">
      <div className="live-bar">
        <button type="button" disabled={!index} onClick={() => openEvent(data.sheets[index - 1].key)} aria-label={tr("Épreuve précédente", "Previous event")}>‹</button>
        <select value={sheet.key} onChange={(e) => openEvent(e.target.value)} aria-label={tr("Épreuve", "Event")}>
          {data.sheets.map((s) => <option key={s.key} value={s.key}>{s.slots[0] ? `${s.slots.map((slot) => slot.time).join(" / ")} · ` : ""}{s.label}</option>)}
        </select>
        <button type="button" disabled={index >= data.sheets.length - 1} onClick={() => openEvent(data.sheets[index + 1].key)} aria-label={tr("Épreuve suivante", "Next event")}>›</button>
        {currentKey && sheet.key === currentKey ? <span className="live-now">{tr("En cours", "Now")}</span> : null}
        {currentKey && sheet.key !== currentKey ? <button type="button" className="live-back" onClick={() => openEvent(currentKey)}>{tr("Épreuve en cours", "Current event")}</button> : null}
      </div>
      {rowsError || saveError ? <p className="notice-card notice-card--warn">{tr("Résultats non partagés : ", "Results not shared: ")}{rowsError || saveError}</p> : null}
      {recordsError ? <p className="notice-card notice-card--warn">{tr("Records indisponibles : ", "Records unavailable: ")}{recordsError}</p> : null}
      {!saved.length && !recordsError ? <p className="stats-muted stats-small">{tr("Les records ne sont pas encore remplis (onglet Records) : seuls le record du meeting et les minima s'affichent.", "Records not filled in yet (Records tab): only the meeting record and entry standards are shown.")}</p> : null}

      <Highlights rows={highlights} onOpen={(key, id) => { openEvent(key); setAthleteId(id); }} />

      <div className="live-cols">
        <div>
          <section className="live-threats">
            <h3>{tr("Ce qui peut tomber", "What could fall")}</h3>
            {threats.length ? threats.map((threat) => (
              <div key={threat.id} className={`live-threat live-threat--${threat.kind}`}>
                <div className="live-threat__mark"><span>{threat.label}</span><strong>{threat.mark}</strong></div>
                <div className="live-threat__who">
                  {threat.athletes.slice(0, 4).map(({ entry: who, gap, status }) => (
                    <button key={who.athlete.id} type="button" onClick={() => setAthleteId(who.athlete.id)}>
                      {formatPersonName(who.athlete)} <small>{status === "holder" ? tr("détient", "holder") : gap <= 0 ? `PB ${pbOf(who.athlete)}` : `+${gapText(gap, sheet.field, language)}`}</small>
                    </button>
                  ))}
                  {threat.athletes.length > 4 ? <small className="stats-muted">+{threat.athletes.length - 4}</small> : null}
                </div>
              </div>
            )) : <p className="stats-muted stats-small">{tr("Aucun engagé n'a un PB assez proche d'un record.", "No entry has a PB close enough to a record.")}</p>}
          </section>
          <SeasonBox sheetKey={sheet.key} zones={zones} previous={previous} status={status[season]?.[sheet.key]} year={season} />
          <h3 className="live-h">{tr("Engagés", "Entries")} <small>{tr("touche un athlète", "tap an athlete")}</small></h3>
          <div className="live-athletes">
            {sheet.entries.map((e) => (
              <button key={e.athlete.id} type="button" aria-pressed={e.athlete.id === athleteId} onClick={() => setAthleteId(e.athlete.id)}>
                <b>{normalizeNoc(e.athlete.nationality) || "—"}</b>
                <span>{formatPersonName(e.athlete)}{e.pacer ? <small> {tr("lièvre", "pacer")}</small> : null}</span>
                <em>{typedMark(e) ? <strong>{typedMark(e)}</strong> : pbOf(e.athlete)}</em>
              </button>
            ))}
          </div>
        </div>
        <div className={`live-detail${entry ? " is-open" : ""}`}>
          {entry ? (
            <>
              <button type="button" className="live-close" onClick={() => setAthleteId("")}>{tr("← Tous les engagés", "← All entries")}</button>
              <AthleteCard key={`${sheet.key}|${entry.athlete.id}`} entry={entry} sheet={sheet} sets={sets} year={year} row={rows[liveResultKey(sheet.key, entry.athlete.id)]} others={typed} zones={zones} previous={previous} day={day} onSave={(mark) => send(saveLiveResult(scope, sheet.key, entry.athlete.id, mark, user))} onClear={() => send(deleteLiveResult(scope, sheet.key, entry.athlete.id))} />
            </>
          ) : <p className="live-empty">{tr("Choisis un athlète : ses records s'affichent ici.", "Pick an athlete: their records show here.")}</p>}
        </div>
      </div>
      <p className="stats-muted stats-small">{tr("« Peut tomber » : PB meilleur que la marque, ou à moins de 1 % (courses) ou 2 % (concours).", "“Could fall”: PB better than the mark, or within 1% (track) or 2% (field).")} {tr("Les résultats tapés sont visibles par toutes les personnes qui ont accès à Animation.", "Typed results are visible to everyone with access to Animation.")}</p>
      {canClear && typedCount ? <button type="button" className="live-more" onClick={clearAll}>{tr(`Effacer tous les résultats tapés (${typedCount})`, `Delete all typed results (${typedCount})`)}</button> : null}
    </div>
  );
}

export { AnimationLivePage };
