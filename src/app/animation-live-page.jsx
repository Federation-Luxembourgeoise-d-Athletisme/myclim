import { useEffect, useState } from "react";
import { useLanguage } from "./language-context";
import { editionDateYmd } from "./meeting-edition-utils";
import { nationName } from "./record-sets";
import { normalizeNoc } from "./record-nations";
import { useReferenceRecords } from "./record-hooks";
import { athleteTargets, currentSheetKey, eventThreats, gapText } from "./record-live";
import { formatPersonName } from "./statistics-compute";
import { useSpeakerData } from "./statistics-levels-hooks";
import { NoEntries } from "./statistics-levels-page";
import { useTr } from "./use-tr";
import "./live.css";

/**
 * Animation › En direct (speaker et community manager, pendant la course) :
 * l'épreuve suit le programme horaire le jour du meeting ; en haut ce qui peut
 * tomber, dessous les engagés ; un appui sur un athlète donne ses records.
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

function TargetGap({ target, field }) {
  const tr = useTr();
  const { language } = useLanguage();
  if (target.status === "holder") return <span className="live-gap live-gap--close">{tr("C'est son record", "Holds it")}</span>;
  if (target.status === "unknown") return <span className="live-gap">—</span>;
  if (target.gap === 0) return <span className="live-gap live-gap--better">{tr("PB égal", "PB equal")}</span>;
  const text = gapText(target.gap, field, language);
  if (target.status === "better") return <span className="live-gap live-gap--better">{tr(`PB meilleur de ${text}`, `PB better by ${text}`)}</span>;
  return <span className={`live-gap${target.status === "close" ? " live-gap--close" : ""}`}>{tr(`à ${text}`, `${text} away`)}</span>;
}

function AthleteCard({ entry, sheet, sets, year }) {
  const tr = useTr();
  const { language } = useLanguage();
  const { athlete, history } = entry;
  const noc = normalizeNoc(athlete.nationality);
  const targets = athleteTargets(entry, sheet, sets, year, language);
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
      <ul className="live-targets">
        {targets.map((target) => (
          <li key={target.id} className={`is-${target.status}`}>
            <span className="live-targets__label">{target.label}{target.holder ? <small>{target.holder}{target.noc ? ` (${target.noc})` : ""}{target.when ? ` · ${target.when}` : ""}</small> : null}</span>
            <strong>{target.mark}</strong>
            <TargetGap target={target} field={sheet.field} />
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
  const { year, data, loading, error, editions } = useSpeakerData();
  const { sets, saved, loading: recordsLoading, error: recordsError } = useReferenceRecords();
  const now = useClock();
  const [pickedKey, setPickedKey] = useState("");
  const [athleteId, setAthleteId] = useState("");

  if (error) return <div className="notice-card notice-card--warn"><strong>{tr("Erreur de chargement", "Loading error")}</strong><p>{error}</p></div>;
  if (loading || !data || recordsLoading) return <p className="panel-note">{tr("Chargement…", "Loading…")}</p>;
  if (!data.sheets.length) return <NoEntries year={year} />;

  const edition = editions.find((e) => Number(e.year ?? e.id) === Number(year));
  const currentKey = currentSheetKey(data.sheets, editionDateYmd(edition?.date), now);
  const index = Math.max(data.sheets.findIndex((s) => s.key === (pickedKey || currentKey)), 0);
  const sheet = data.sheets[index];
  const threats = eventThreats(sheet, sets, year, language);
  const entry = sheet.entries.find((e) => e.athlete.id === athleteId) || null;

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
      {recordsError ? <p className="notice-card notice-card--warn">{tr("Records indisponibles : ", "Records unavailable: ")}{recordsError}</p> : null}
      {!saved.length && !recordsError ? <p className="stats-muted stats-small">{tr("Les records ne sont pas encore remplis (onglet Records) : seuls le record du meeting et les minima s'affichent.", "Records not filled in yet (Records tab): only the meeting record and entry standards are shown.")}</p> : null}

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
          <h3 className="live-h">{tr("Engagés", "Entries")} <small>{tr("touche un athlète", "tap an athlete")}</small></h3>
          <div className="live-athletes">
            {sheet.entries.map((e) => (
              <button key={e.athlete.id} type="button" aria-pressed={e.athlete.id === athleteId} onClick={() => setAthleteId(e.athlete.id)}>
                <b>{normalizeNoc(e.athlete.nationality) || "—"}</b>
                <span>{formatPersonName(e.athlete)}{e.pacer ? <small> {tr("lièvre", "pacer")}</small> : null}</span>
                <em>{pbOf(e.athlete)}</em>
              </button>
            ))}
          </div>
        </div>
        <div className={`live-detail${entry ? " is-open" : ""}`}>
          {entry ? (
            <>
              <button type="button" className="live-close" onClick={() => setAthleteId("")}>{tr("← Tous les engagés", "← All entries")}</button>
              <AthleteCard key={entry.athlete.id} entry={entry} sheet={sheet} sets={sets} year={year} />
            </>
          ) : <p className="live-empty">{tr("Choisis un athlète : ses records s'affichent ici.", "Pick an athlete: their records show here.")}</p>}
        </div>
      </div>
      <p className="stats-muted stats-small">{tr("« Peut tomber » : PB meilleur que la marque, ou à moins de 1 % (courses) ou 2 % (concours).", "“Could fall”: PB better than the mark, or within 1% (track) or 2% (field).")}</p>
    </div>
  );
}

export { AnimationLivePage };
