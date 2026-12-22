import { useEffect, useMemo, useState } from "react";
import { useTr } from "./use-tr";
import "./toplists.css";
import { useAthletes } from "./athlete-portal-hooks";
import { getEditionLabel, useActiveEdition } from "./edition";
import { TOPLIST_EVENTS, TOPLIST_ZONES, eventKey, toplistApiUrl } from "./wa-toplist-config";
import { annotateToplist, buildRosterIndex, enteredNotListed } from "./wa-toplist-roster";

/**
 * Statistiques › Toplists : top N d'une liste mondiale World Athletics
 * (épreuve, sexe, catégorie, saison, zone, salle uniquement) + export Excel,
 * pour une épreuve ou pour toutes les épreuves en salle d'un coup.
 * « Athlètes du meeting » : on lit les 200 premiers de la liste et on ne garde
 * que les inscrits de l'édition active (wa-toplist-roster.js) ; en « Toute la
 * liste », les inscrits sont signalés dans le classement.
 * Données : /api/wa/toplist (netlify/functions/wa-toplist.mjs).
 */

const LIMITS = [10, 20, 30, 50, 100];
const MEETING_DEPTH = 200;
const AGES = [
  { value: "senior", label: "Seniors", labelEn: "Senior" },
  { value: "u20", label: "U20", labelEn: "U20" },
  { value: "u18", label: "U18", labelEn: "U18" },
];

async function loadToplist(filters, signal) {
  const response = await fetch(toplistApiUrl(filters), { signal });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || payload.error || `HTTP ${response.status}`);
  return payload;
}

function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

function sheetName(text) {
  return text.replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
}

function meetingEvents(row) {
  return [...new Set((row.meeting || []).map((entry) => entry.eventLabel).filter(Boolean))].join(", ");
}

async function downloadWorkbook(lists, fileName, tr) {
  const ExcelJSModule = await import("exceljs");
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  lists.forEach(({ title, rows, notListed = [] }) => {
    const sheet = workbook.addWorksheet(sheetName(title));
    sheet.columns = [
      { header: tr("Rang", "Rank"), key: "rank", width: 6 },
      { header: tr("Perf", "Mark"), key: "mark", width: 9 },
      { header: tr("Vent", "Wind"), key: "wind", width: 7 },
      { header: tr("Prénom", "First name"), key: "firstName", width: 16 },
      { header: tr("Nom", "Last name"), key: "lastName", width: 20 },
      { header: tr("Pays", "Country"), key: "country", width: 7 },
      { header: tr("Naissance", "Born"), key: "birthDate", width: 11 },
      { header: tr("Inscrit au meeting", "Entered at the meeting"), key: "meeting", width: 18 },
      { header: tr("Place", "Place"), key: "place", width: 7 },
      { header: tr("Lieu", "Venue"), key: "venue", width: 44 },
      { header: "Date", key: "date", width: 11 },
      { header: tr("Score WA", "WA score"), key: "resultScore", width: 9 },
      { header: "WA ID", key: "waid", width: 11 },
      { header: tr("Profil WA", "WA profile"), key: "waUrl", width: 40 },
    ];
    sheet.getRow(1).font = { bold: true };
    rows.forEach((row) => {
      const added = sheet.addRow({ ...row, birthDate: formatDate(row.birthDate) || row.birthYear || "", date: formatDate(row.date), meeting: meetingEvents(row) });
      if (row.meeting?.length) added.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5F5EC" } };
    });
    if (notListed.length) {
      sheet.addRow({});
      sheet.addRow({ rank: tr(`Inscrits sans perf dans le top ${MEETING_DEPTH}`, `Entered, no mark in the top ${MEETING_DEPTH}`) }).font = { italic: true };
      notListed.forEach((entry) => sheet.addRow({
        firstName: entry.athlete.firstName,
        lastName: entry.athlete.lastName,
        country: entry.athlete.nationality,
        birthDate: entry.athlete.birthYear || "",
        meeting: entry.eventLabel,
        waid: entry.waid || "",
      }));
    }
    sheet.views = [{ state: "frozen", ySplit: 1 }];
  });
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function StatisticsToplistsPage() {
  const tr = useTr();
  const currentYear = new Date().getFullYear();
  const seasons = Array.from({ length: 11 }, (_, i) => currentYear + 1 - i);
  const [eventId, setEventId] = useState(eventKey(TOPLIST_EVENTS[0]));
  const [sex, setSex] = useState("men");
  const [age, setAge] = useState("senior");
  const [season, setSeason] = useState(currentYear);
  const [zone, setZone] = useState("world");
  const [indoorOnly, setIndoorOnly] = useState(true);
  const [limit, setLimit] = useState(30);
  const [scope, setScope] = useState("all");
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [bulk, setBulk] = useState({ running: false, done: 0, total: 0, error: "" });

  const { activeEditionId, loading: editionLoading } = useActiveEdition();
  // Inscrits de l'édition active par défaut ; « Exemple 2026 » (id test) sert à comparer.
  const [pickedRosterEdition, setRosterEdition] = useState("");
  const rosterEdition = pickedRosterEdition || activeEditionId;
  const rosterEditions = [...new Set([activeEditionId, "test"])];
  const { athletes, loading: athletesLoading } = useAthletes(!editionLoading, rosterEdition);
  const roster = useMemo(() => buildRosterIndex(athletes), [athletes]);

  const meetingOnly = scope === "meeting";
  const fetchLimit = meetingOnly ? MEETING_DEPTH : limit;
  const event = TOPLIST_EVENTS.find((e) => eventKey(e) === eventId) || TOPLIST_EVENTS[0];
  const eventLabel = (e) => tr(e.label, e.labelEn || e.label);
  const zoneDef = TOPLIST_ZONES.find((z) => z.value === zone) || TOPLIST_ZONES[0];
  const sexLabel = (s) => (s === "men" ? tr("Hommes", "Men") : tr("Femmes", "Women"));
  const ageLabel = age === "senior" ? "" : ` ${age.toUpperCase()}`;
  const filters = { event, sex, age, season, zone, indoorOnly, limit: fetchLimit };
  const editionLabel = getEditionLabel(rosterEdition).replace(/^édition /, "");

  useEffect(() => {
    const controller = new AbortController();
    if (event.missing) {
      setState({ loading: false, error: tr("World Athletics ne propose pas encore cette épreuve dans ses nouvelles listes.", "World Athletics does not offer this event in its new lists yet."), data: null });
      return undefined;
    }
    setState((s) => ({ ...s, loading: true, error: "" }));
    loadToplist({ event, sex, age, season, zone, indoorOnly, limit: fetchLimit }, controller.signal)
      .then((data) => setState({ loading: false, error: "", data }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ loading: false, error: err.message, data: null });
      });
    return () => controller.abort();
    // event est dérivé de eventId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, sex, age, season, zone, indoorOnly, fetchLimit]);

  // Toute la liste : les inscrits sont signalés ; Athlètes du meeting : on ne garde qu'eux.
  function shape(data, forEvent, forSex) {
    const annotated = annotateToplist(data?.rows || [], roster);
    if (!meetingOnly) return { rows: annotated, notListed: [] };
    return {
      rows: annotated.filter((row) => row.meeting.length),
      notListed: enteredNotListed(annotated, roster, forEvent.canonical, forSex === "men" ? "M" : "W"),
    };
  }

  const { rows, notListed } = useMemo(
    () => shape(state.data, event, sex),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.data, roster, meetingOnly, eventId, sex],
  );
  const hasWind = rows.some((r) => r.wind);
  const enteredInList = meetingOnly ? rows.length : rows.filter((r) => r.meeting.length).length;
  const title = `${eventLabel(event)} ${sexLabel(sex)}${ageLabel}`;
  const fileSuffix = `${season}-${zone}${indoorOnly ? "-salle" : ""}-${meetingOnly ? "meeting" : `top${limit}`}`;

  async function exportCurrent() {
    await downloadWorkbook([{ title, rows, notListed }], `toplist-${event.discipline}-${sex}-${fileSuffix}.xlsx`, tr);
  }

  async function exportAll() {
    const jobs = TOPLIST_EVENTS.filter((e) => !e.missing).flatMap((e) => ["men", "women"].map((s) => ({ e, s })));
    setBulk({ running: true, done: 0, total: jobs.length, error: "" });
    const lists = [];
    const failed = [];
    for (const job of jobs) {
      const label = `${eventLabel(job.e)} ${job.s === "men" ? "H" : "F"}`;
      try {
        const data = await loadToplist({ ...filters, event: job.e, sex: job.s });
        const shaped = shape(data, job.e, job.s);
        // En mode meeting, une épreuve sans inscrit ni perf n'a pas de feuille.
        if (!meetingOnly || shaped.rows.length || shaped.notListed.length) lists.push({ title: label, ...shaped });
      } catch {
        failed.push(label);
      }
      setBulk((b) => ({ ...b, done: b.done + 1 }));
    }
    if (lists.length) await downloadWorkbook(lists, `toplists-${fileSuffix}.xlsx`, tr);
    setBulk({ running: false, done: 0, total: 0, error: failed.length ? tr(`Non récupérées : ${failed.join(", ")}`, `Not fetched: ${failed.join(", ")}`) : "" });
  }

  return (
    <div className="toplists">
      <div className="toplists__bar">
        <div className="toplists__scope" role="group" aria-label={tr("Athlètes affichés", "Athletes shown")}>
          <button type="button" className={scope === "all" ? "is-active" : ""} onClick={() => setScope("all")}>
            {tr("Toute la liste", "Whole list")}
          </button>
          <button type="button" className={scope === "meeting" ? "is-active" : ""} onClick={() => setScope("meeting")}>
            {tr("Athlètes du meeting", "Meeting athletes")}
          </button>
        </div>
        <select value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label={tr("Épreuve", "Event")}>
          {TOPLIST_EVENTS.map((e) => <option key={eventKey(e)} value={eventKey(e)}>{eventLabel(e)}</option>)}
        </select>
        <select value={sex} onChange={(e) => setSex(e.target.value)} aria-label={tr("Sexe", "Sex")}>
          <option value="men">{tr("Hommes", "Men")}</option>
          <option value="women">{tr("Femmes", "Women")}</option>
        </select>
        <select value={age} onChange={(e) => setAge(e.target.value)} aria-label={tr("Catégorie", "Age group")}>
          {AGES.map((a) => <option key={a.value} value={a.value}>{tr(a.label, a.labelEn)}</option>)}
        </select>
        <select value={season} onChange={(e) => setSeason(Number(e.target.value))} aria-label={tr("Saison", "Season")}>
          {seasons.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select value={zone} onChange={(e) => setZone(e.target.value)} aria-label={tr("Zone", "Area")}>
          {TOPLIST_ZONES.map((z) => <option key={z.value} value={z.value}>{tr(z.label, z.labelEn)}</option>)}
        </select>
        <select value={rosterEdition} onChange={(e) => setRosterEdition(e.target.value)} aria-label={tr("Inscrits de l'édition", "Entries of edition")} title={tr("Inscrits de l'édition", "Entries of edition")}>
          {rosterEditions.map((id) => {
            const label = getEditionLabel(id).replace(/^édition /, "");
            return <option key={id} value={id}>{tr(`Inscrits ${label}`, `${label} entries`)}</option>;
          })}
        </select>
        {meetingOnly ? null : (
          <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label={tr("Nombre", "Count")}>
            {LIMITS.map((n) => <option key={n} value={n}>Top {n}</option>)}
          </select>
        )}
        <label className="toplists__check">
          <input type="checkbox" checked={indoorOnly} onChange={(e) => setIndoorOnly(e.target.checked)} />
          {tr("Salle uniquement", "Indoor only")}
        </label>
        <span className="toplists__spacer" />
        <button type="button" className="button button--secondary button--small" disabled={(!rows.length && !notListed.length) || state.loading} onClick={exportCurrent}>
          {tr("Excel", "Excel")}
        </button>
        <button
          type="button"
          className="button button--secondary button--small"
          disabled={bulk.running}
          onClick={exportAll}
          title={tr("Une feuille par épreuve et par sexe, avec les filtres choisis", "One sheet per event and sex, with the chosen filters")}
        >
          {bulk.running ? tr(`Export… ${bulk.done}/${bulk.total}`, `Exporting… ${bulk.done}/${bulk.total}`) : tr("Excel toutes épreuves", "Excel all events")}
        </button>
      </div>
      {bulk.error ? <p className="notice-card notice-card--warn">{bulk.error}</p> : null}

      <section className="stats-box">
        <div className="stats-box__head">
          <h2>
            {title} · {season} · {tr(zoneDef.label, zoneDef.labelEn)}{indoorOnly ? tr(" · salle", " · indoor") : ""}
            {meetingOnly ? tr(` · inscrits ${editionLabel}`, ` · ${editionLabel} entries`) : ""}
          </h2>
          {state.data?.source ? <a href={state.data.source} target="_blank" rel="noreferrer">{tr("Voir sur World Athletics ↗", "View on World Athletics ↗")}</a> : null}
        </div>
        {!state.loading && !state.error && !athletesLoading ? (
          <p className="stats-muted stats-small toplists__summary">
            {meetingOnly
              ? tr(
                `${rows.length} inscrit(s) ${editionLabel} dans les ${MEETING_DEPTH} premiers de cette liste.`,
                `${rows.length} ${editionLabel} entr${rows.length === 1 ? "y" : "ies"} in the first ${MEETING_DEPTH} of this list.`,
              )
              : tr(
                `${enteredInList} inscrit(s) ${editionLabel} dans ce top ${limit}, surlignés en vert.`,
                `${enteredInList} ${editionLabel} entr${enteredInList === 1 ? "y" : "ies"} in this top ${limit}, highlighted in green.`,
              )}
            {!roster.entries.length ? tr(` Aucun athlète inscrit pour l'édition ${editionLabel}.`, ` No athletes entered for ${editionLabel}.`) : ""}
          </p>
        ) : null}
        {state.loading ? <p className="stats-muted">{tr("Lecture de la toplist World Athletics…", "Reading the World Athletics toplist…")}</p> : null}
        {state.error ? <p className="notice-card notice-card--warn">{tr("Toplist indisponible : ", "Toplist unavailable: ")}{state.error}</p> : null}
        {!state.loading && !state.error && !rows.length && !meetingOnly ? (
          <p className="stats-muted">{tr("Aucune performance pour ces filtres (saison pas encore commencée ?).", "No marks for these filters (season not started yet?).")}</p>
        ) : null}
        {!state.loading && rows.length ? (
          <div className="table-wrap">
            <table className="data-table data-table--sheet toplists__table">
              <thead>
                <tr>
                  <th>{tr("Rg", "Rk")}</th>
                  <th>{tr("Perf", "Mark")}</th>
                  {hasWind ? <th>{tr("Vent", "Wind")}</th> : null}
                  <th>{tr("Athlète", "Athlete")}</th>
                  <th>{tr("Pays", "Nat")}</th>
                  <th>{tr("Né(e)", "Born")}</th>
                  <th>{tr("Meeting", "Meeting")}</th>
                  <th>{tr("Pl.", "Pos")}</th>
                  <th>{tr("Lieu", "Venue")}</th>
                  <th>Date</th>
                  <th>{tr("Score", "Score")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.waid || row.competitor}-${index}`} className={!meetingOnly && row.meeting.length ? "toplists__row--entered" : ""}>
                    <td className="toplists__num">{row.rank}</td>
                    <td className="toplists__mark">{row.mark}</td>
                    {hasWind ? <td className="toplists__num">{row.wind}</td> : null}
                    <td className="sheet-nowrap">
                      {row.waUrl ? <a href={row.waUrl} target="_blank" rel="noreferrer">{row.firstName} <strong>{row.lastName.toUpperCase()}</strong></a> : row.competitor}
                    </td>
                    <td>{row.country}</td>
                    <td className="toplists__num">{row.birthYear || ""}</td>
                    <td>{row.meeting.length ? <span className="toplists__chip">{meetingEvents(row) || tr("inscrit", "entered")}</span> : null}</td>
                    <td>{row.place}</td>
                    <td className="toplists__venue" title={row.venue}>{row.venue}</td>
                    <td className="toplists__num sheet-nowrap">{formatDate(row.date)}</td>
                    <td className="toplists__num">{row.resultScore || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {meetingOnly && !state.loading && notListed.length ? (
          <div className="toplists__missing">
            <strong>{tr(`Inscrits en ${title} sans perf dans le top ${MEETING_DEPTH}`, `${title} entries with no mark in the top ${MEETING_DEPTH}`)}</strong>
            <ul>
              {notListed.map((entry) => (
                <li key={entry.athlete.id}>
                  {entry.athlete.firstName} <strong>{String(entry.athlete.lastName || "").toUpperCase()}</strong>
                  {entry.athlete.nationality ? ` · ${entry.athlete.nationality}` : ""}
                  {entry.waid ? "" : <span className="stats-muted">{tr(" · pas de WAID", " · no WAID")}</span>}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="stats-muted stats-small toplists__note">
          {tr(
            "Source : toplists de World Athletics, une perf par athlète. « Salle uniquement » : liste « short track » du 200 m au 3000 m, perfs marquées (i) pour les autres épreuves. Décoché, du 200 m au 3000 m : plein air seulement. Les inscrits sont reconnus par leur WAID, sinon par prénom + nom + pays.",
            "Source: World Athletics toplists, one mark per athlete. “Indoor only”: short track list from 200 m to 3000 m, marks flagged (i) for the other events. Unticked, 200 m to 3000 m: outdoor only. Entries are matched by WAID, otherwise by first name + last name + country.",
          )}
        </p>
      </section>
    </div>
  );
}

export { StatisticsToplistsPage };
