import { useEffect, useState } from "react";
import { useTr } from "./use-tr";
import "./toplists.css";
import { TOPLIST_EVENTS, TOPLIST_ZONES, eventKey, toplistApiUrl } from "./wa-toplist-config";

/**
 * Statistiques › Toplists : top N d'une liste mondiale World Athletics
 * (épreuve, sexe, catégorie, saison, zone, salle uniquement) + export Excel,
 * pour une épreuve ou pour toutes les épreuves en salle d'un coup.
 * Données : /api/wa/toplist (netlify/functions/wa-toplist.mjs).
 */

const LIMITS = [10, 20, 30, 50, 100];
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

async function downloadWorkbook(lists, fileName, tr) {
  const ExcelJSModule = await import("exceljs");
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const workbook = new ExcelJS.Workbook();
  lists.forEach(({ title, rows }) => {
    const sheet = workbook.addWorksheet(sheetName(title));
    sheet.columns = [
      { header: tr("Rang", "Rank"), key: "rank", width: 6 },
      { header: tr("Perf", "Mark"), key: "mark", width: 9 },
      { header: tr("Vent", "Wind"), key: "wind", width: 7 },
      { header: tr("Prénom", "First name"), key: "firstName", width: 16 },
      { header: tr("Nom", "Last name"), key: "lastName", width: 20 },
      { header: tr("Pays", "Country"), key: "country", width: 7 },
      { header: tr("Naissance", "Born"), key: "birthDate", width: 11 },
      { header: tr("Place", "Place"), key: "place", width: 7 },
      { header: tr("Lieu", "Venue"), key: "venue", width: 44 },
      { header: "Date", key: "date", width: 11 },
      { header: tr("Score WA", "WA score"), key: "resultScore", width: 9 },
      { header: "WA ID", key: "waid", width: 11 },
      { header: tr("Profil WA", "WA profile"), key: "waUrl", width: 40 },
    ];
    sheet.getRow(1).font = { bold: true };
    rows.forEach((row) => sheet.addRow({ ...row, birthDate: formatDate(row.birthDate) || row.birthYear || "", date: formatDate(row.date) }));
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
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [bulk, setBulk] = useState({ running: false, done: 0, total: 0, error: "" });

  const event = TOPLIST_EVENTS.find((e) => eventKey(e) === eventId) || TOPLIST_EVENTS[0];
  const eventLabel = (e) => tr(e.label, e.labelEn || e.label);
  const zoneDef = TOPLIST_ZONES.find((z) => z.value === zone) || TOPLIST_ZONES[0];
  const sexLabel = (s) => (s === "men" ? tr("Hommes", "Men") : tr("Femmes", "Women"));
  const ageLabel = age === "senior" ? "" : ` ${age.toUpperCase()}`;
  const filters = { event, sex, age, season, zone, indoorOnly, limit };

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: "" }));
    loadToplist({ event, sex, age, season, zone, indoorOnly, limit }, controller.signal)
      .then((data) => setState({ loading: false, error: "", data }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState({ loading: false, error: err.message, data: null });
      });
    return () => controller.abort();
    // event est dérivé de eventId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, sex, age, season, zone, indoorOnly, limit]);

  const rows = state.data?.rows || [];
  const hasWind = rows.some((r) => r.wind);
  const title = `${eventLabel(event)} ${sexLabel(sex)}${ageLabel}`;
  const fileSuffix = `${season}-${zone}${indoorOnly ? "-salle" : ""}-top${limit}`;

  async function exportCurrent() {
    await downloadWorkbook([{ title, rows }], `toplist-${event.discipline}-${sex}-${fileSuffix}.xlsx`, tr);
  }

  async function exportAll() {
    const jobs = TOPLIST_EVENTS.flatMap((e) => ["men", "women"].map((s) => ({ e, s })));
    setBulk({ running: true, done: 0, total: jobs.length, error: "" });
    const lists = [];
    const failed = [];
    for (const job of jobs) {
      const label = `${eventLabel(job.e)} ${job.s === "men" ? "H" : "F"}`;
      try {
        const data = await loadToplist({ ...filters, event: job.e, sex: job.s });
        lists.push({ title: label, rows: data.rows });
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
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} aria-label={tr("Nombre", "Count")}>
          {LIMITS.map((n) => <option key={n} value={n}>Top {n}</option>)}
        </select>
        <label className="toplists__check">
          <input type="checkbox" checked={indoorOnly} onChange={(e) => setIndoorOnly(e.target.checked)} />
          {tr("Salle uniquement", "Indoor only")}
        </label>
        <span className="toplists__spacer" />
        <button type="button" className="button button--secondary button--small" disabled={!rows.length || state.loading} onClick={exportCurrent}>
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
          <h2>{title} · {season} · {tr(zoneDef.label, zoneDef.labelEn)}{indoorOnly ? tr(" · salle", " · indoor") : ""}</h2>
          {state.data?.source ? <a href={state.data.source} target="_blank" rel="noreferrer">{tr("Voir sur World Athletics ↗", "View on World Athletics ↗")}</a> : null}
        </div>
        {state.loading ? <p className="stats-muted">{tr("Lecture de la toplist World Athletics…", "Reading the World Athletics toplist…")}</p> : null}
        {state.error ? <p className="notice-card notice-card--warn">{tr("Toplist indisponible : ", "Toplist unavailable: ")}{state.error}</p> : null}
        {!state.loading && !state.error && !rows.length ? (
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
                  <th>{tr("Pl.", "Pos")}</th>
                  <th>{tr("Lieu", "Venue")}</th>
                  <th>Date</th>
                  <th>{tr("Score", "Score")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.waid || row.competitor}-${index}`}>
                    <td className="toplists__num">{row.rank}</td>
                    <td className="toplists__mark">{row.mark}</td>
                    {hasWind ? <td className="toplists__num">{row.wind}</td> : null}
                    <td className="sheet-nowrap">
                      {row.waUrl ? <a href={row.waUrl} target="_blank" rel="noreferrer">{row.firstName} <strong>{row.lastName.toUpperCase()}</strong></a> : row.competitor}
                    </td>
                    <td>{row.country}</td>
                    <td className="toplists__num">{row.birthYear || ""}</td>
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
        <p className="stats-muted stats-small toplists__note">
          {tr(
            "Source : toplists publiques de worldathletics.org, une perf par athlète. « Salle uniquement » garde les perfs marquées (i) et renumérote le classement.",
            "Source: public worldathletics.org toplists, one mark per athlete. “Indoor only” keeps marks flagged (i) and re-ranks them.",
          )}
        </p>
      </section>
    </div>
  );
}

export { StatisticsToplistsPage };
