import { useMemo, useState } from "react";
import TICKET_SALES from "../data/ticketSales.json";
import { useSiteEditionYear } from "./edition";
import { useTr } from "./use-tr";
import { useTicketing } from "../site/use-ticketing";
import "./ticket-sales.css";

// Ventes de billets (Ticket Regional). Chaque « Schnell-Statistik » reçue est un
// relevé cumulé ajouté à src/data/ticketSales.json : la page en tire la courbe,
// le rythme, la projection et la répartition par canal.

const DAY = 86400000;
const CHANNELS = [
  { key: "internet", fr: "Internet", en: "Online" },
  { key: "outlets", fr: "Points de vente", en: "Box offices" },
  { key: "organiser", fr: "Organisateur", en: "Organiser" },
];

function num(value) {
  return Math.round(Number(value || 0)).toLocaleString("fr-LU");
}
function pct(part, whole) {
  return whole ? `${Math.round((part / whole) * 100)} %` : "—";
}
function dateLabel(date, withTime = false) {
  return date.toLocaleString("fr-LU", {
    timeZone: "Europe/Luxembourg",
    day: "2-digit",
    month: "2-digit",
    year: withTime ? "numeric" : undefined,
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}
function shortDay(date) {
  return date.toLocaleDateString("fr-LU", { timeZone: "Europe/Luxembourg", day: "numeric", month: "short" });
}
function niceMax(value) {
  if (value <= 10) return 10;
  const step = 10 ** Math.floor(Math.log10(value));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= value) return m * step;
  return 10 * step;
}

function csvCell(value) {
  const text = String(value ?? "");
  return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function downloadCsv(filename, rows) {
  const blob = new Blob([`${String.fromCharCode(0xfeff)}${rows.map((row) => row.map(csvCell).join(";")).join("\n")}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// Édition suivie : celle du site si elle a des relevés, sinon la plus récente
// qui en a. Les éditions passées n'ont souvent que leur bilan final (« final »).
function pickYear(siteEditionYear) {
  const years = Object.keys(TICKET_SALES).filter((year) => TICKET_SALES[year].snapshots?.length).sort();
  return TICKET_SALES[String(siteEditionYear)]?.snapshots?.length ? String(siteEditionYear) : years[years.length - 1];
}

function money(value) {
  return value == null ? "—" : `${Math.round(Number(value || 0)).toLocaleString("fr-LU")} €`;
}

const PRICE_KIND_LABELS = {
  earlyBird: { fr: "Early-bird", en: "Early-bird" },
  regular: { fr: "Plein tarif", en: "Full price" },
  reduced: { fr: "Réduit", en: "Reduced" },
  vipEarlyBird: { fr: "VIP early-bird", en: "VIP early-bird" },
  vip: { fr: "VIP", en: "VIP" },
  under18: { fr: "Moins de 18 ans", en: "Under 18" },
};

// Billets à 0 € (invitations, billets imprimés par la Coque) : émis, pas vendus.
function isFreeLine(line) {
  return line.kind === "free" || line.price === 0;
}

// Bilan d'une édition passée : payants / gratuits à partir des lignes par tarif.
function summariseFinal(final) {
  const lines = final.byPrice || [];
  const paid = lines.filter((l) => !isFreeLine(l)).reduce((sum, l) => sum + (l.tickets || 0), 0);
  const free = lines.filter(isFreeLine).reduce((sum, l) => sum + (l.tickets || 0), 0);
  // Lignes dont on ne sait pas si elles ont été vendues (billets Coque ?) : fourchette basse.
  const uncertain = lines.filter((l) => l.uncertain && !isFreeLine(l)).reduce((sum, l) => sum + (l.tickets || 0), 0);
  return { ...final, paid, free, uncertain, paidLow: paid - uncertain };
}

// Éditions précédentes : prévente payante, gratuits, recette, spectateurs.
function PreviousEditions({ editions, currentYear, currentSold, tr }) {
  if (!editions.length) return null;
  return (
    <div className="ts-card ts-card--flush">
      <div className="ts-card__head ts-card__head--pad">
        <strong>{tr("Éditions précédentes", "Previous editions")}</strong>
        <span className="ts-muted">{tr("prévente Ticket Regional (hors caisse le jour J) · gratuits = billets à 0 €, non comptés comme vendus", "Ticket Regional presale (excluding door sales) · free = 0 € tickets, not counted as sold")}</span>
      </div>
      <div className="ts-tablewrap">
        <table className="ts-table">
          <thead>
            <tr>
              <th>{tr("Édition", "Edition")}</th>
              <th>{tr("Relevé", "Report")}</th>
              <th className="ts-num">{tr("Vendus", "Sold")}</th>
              <th className="ts-num">{tr("Gratuits", "Free")}</th>
              <th className="ts-num">{tr("Recette", "Revenue")}</th>
              <th className="ts-num">{tr("Commandes", "Orders")}</th>
              <th>{tr("Par tarif", "By price")}</th>
              <th className="ts-num">{tr("Entrées jour J", "Day-of entries")}</th>
              <th className="ts-num">{currentYear} vs</th>
            </tr>
          </thead>
          <tbody>
            {editions.map(({ year, data }) => {
              const f = summariseFinal(data.final);
              const diff = f.paid ? Math.round(((currentSold - f.paid) / f.paid) * 100) : null;
              return (
                <tr key={year}>
                  <td className="ts-nowrap"><strong>{year}</strong> <span className="ts-muted">{dateLabel(new Date(data.eventStart))}</span></td>
                  <td className="ts-muted">{f.at ? `${dateLabel(new Date(f.at))} · ` : ""}{f.label}</td>
                  <td className="ts-num" title={f.uncertain ? `${tr("Dont", "Including")} ${num(f.uncertain)} ${tr("billets peut-être imprimés par la Coque (non confirmé) : entre", "tickets possibly printed by the Coque (unconfirmed): between")} ${num(f.paidLow)} ${tr("et", "and")} ${num(f.paid)}` : undefined}>
                    <strong>{num(f.paid)}</strong>{f.uncertain ? <span className="ts-muted"> ({tr("min.", "min.")} {num(f.paidLow)})</span> : null}
                  </td>
                  <td className="ts-num">{f.free ? num(f.free) : "—"}</td>
                  <td className="ts-num" title={f.netToOrganiser ? `${tr("Net organisateur", "Net to organiser")} : ${money(f.netToOrganiser)}` : undefined}>{money(f.revenue)}</td>
                  <td className="ts-num">{f.orders == null ? "—" : num(f.orders)}</td>
                  <td>
                    <div className="ts-prices">
                      {(f.byPrice || []).map((p) => (
                        <span key={p.label} className={`ts-price${isFreeLine(p) ? " ts-price--free" : ""}${p.uncertain ? " ts-price--uncertain" : ""}`} title={`${p.label}${p.amount != null ? ` · ${money(p.amount)}` : ""}${p.uncertain ? ` · ${p.uncertain}` : ""}`}>
                          {tr(PRICE_KIND_LABELS[p.kind]?.fr || p.label, PRICE_KIND_LABELS[p.kind]?.en || p.label)}{p.price ? ` ${money(p.price)}` : ""} <strong>×{num(p.tickets)}</strong>{p.uncertain ? " ?" : ""}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="ts-num" title={f.dayOf ? `${num(f.dayOf.scannedTickets)} ${tr("billets scannés", "tickets scanned")} + ${num(f.dayOf.accredited)} ${tr("accrédités", "accredited")} (${f.dayOf.note})` : undefined}>
                    {f.spectators ? num(f.spectators) : f.dayOf ? <>{num(f.dayOf.scannedTickets + f.dayOf.accredited)} <span className="ts-muted">({num(f.dayOf.scannedTickets)} {tr("scannés", "scanned")} + {num(f.dayOf.accredited)} {tr("accr.", "accr.")})</span></> : "—"}
                  </td>
                  <td className={`ts-num ${diff >= 0 ? "ts-up" : "ts-down"}`}>{diff == null ? "—" : `${diff >= 0 ? "+" : ""}${diff} %`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub, tone }) {
  return (
    <div className={`ts-kpi${tone ? ` ts-kpi--${tone}` : ""}`}>
      <span className="ts-kpi__label">{label}</span>
      <strong className="ts-kpi__value">{value}</strong>
      {sub ? <span className="ts-kpi__sub">{sub}</span> : null}
    </div>
  );
}

// Courbe cumulée : un point par relevé, projection en pointillés jusqu'au meeting.
function SalesChart({ points, start, end, earlyBirdEnd, now, projection, target, tr }) {
  const [hover, setHover] = useState(null);
  const W = 760;
  const H = 250;
  const M = { top: 16, right: 64, bottom: 28, left: 44 };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const yMax = niceMax(Math.max(10, ...points.map((p) => p.total), projection || 0, target || 0) * 1.08);
  const x = (date) => M.left + ((date - start) / (end - start)) * iw;
  const y = (value) => M.top + ih - (value / yMax) * ih;
  const ticks = Array.from({ length: 5 }, (_, i) => (yMax / 4) * i);

  const xTicks = [];
  const first = new Date(start);
  first.setHours(12, 0, 0, 0);
  for (let d = new Date(first); d <= end; d = new Date(d.getTime() + 7 * DAY)) xTicks.push(d);

  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.total).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const area = `${path} L${x(last.date).toFixed(1)},${y(0)} L${x(points[0].date).toFixed(1)},${y(0)} Z`;

  function onMove(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * W;
    let best = null;
    points.forEach((p, i) => {
      const d = Math.abs(x(p.date) - px);
      if (!best || d < best.d) best = { d, i };
    });
    setHover(best && best.d < 60 ? best.i : null);
  }

  const markers = [
    earlyBirdEnd && earlyBirdEnd > start && earlyBirdEnd < end ? { date: earlyBirdEnd, label: tr("Fin early-bird", "Early-bird ends") } : null,
    now > start && now < end ? { date: now, label: tr("Aujourd'hui", "Today") } : null,
  ].filter(Boolean);
  const hp = hover != null ? points[hover] : null;

  return (
    <div className="ts-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={tr("Billets vendus cumulés", "Cumulative tickets sold")} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="ts-grid" />
            <text x={M.left - 8} y={y(t) + 4} className="ts-axis" textAnchor="end">{num(t)}</text>
          </g>
        ))}
        {xTicks.map((d) => (
          <text key={d.getTime()} x={x(d)} y={H - 8} className="ts-axis" textAnchor="middle">{shortDay(d)}</text>
        ))}
        {markers.map((m) => (
          <g key={m.label}>
            <line x1={x(m.date)} x2={x(m.date)} y1={M.top} y2={M.top + ih} className="ts-marker" />
            <text x={x(m.date) + 4} y={M.top + 10} className="ts-marker-label">{m.label}</text>
          </g>
        ))}
        {target ? (
          <g>
            <line x1={M.left} x2={W - M.right} y1={y(target)} y2={y(target)} className="ts-target" />
            <text x={W - M.right + 6} y={y(target) + 4} className="ts-axis">{tr("Objectif", "Target")}</text>
          </g>
        ) : null}
        <path d={area} className="ts-area" />
        {projection != null && last.date < end ? (
          <g>
            <line x1={x(last.date)} y1={y(last.total)} x2={x(end)} y2={y(projection)} className="ts-proj" />
            <circle cx={x(end)} cy={y(projection)} r="4" className="ts-proj-dot" />
            <text x={x(end) + 8} y={y(projection) + 4} className="ts-axis">≈ {num(projection)}</text>
          </g>
        ) : null}
        <path d={path} className="ts-line" />
        {points.map((p, i) => (p.isOrigin ? null : (
          <circle key={i} cx={x(p.date)} cy={y(p.total)} r={hover === i ? 5.5 : 4} className="ts-dot" />
        )))}
        <text x={x(last.date) + 8} y={y(last.total) - 8} className="ts-value">{num(last.total)}</text>
        {hp ? <line x1={x(hp.date)} x2={x(hp.date)} y1={M.top} y2={M.top + ih} className="ts-cross" /> : null}
      </svg>
      {hp ? (
        <div className="ts-tip" style={{ left: `${(x(hp.date) / W) * 100}%` }}>
          <div className="ts-tip__date">{hp.isOrigin ? tr("Ouverture de la vente", "Sale opens") : dateLabel(hp.date, true)}</div>
          <div><strong>{num(hp.total)}</strong> {tr("billets", "tickets")}</div>
          {hp.delta != null ? <div className="ts-muted">+{num(hp.delta)} {tr("depuis le relevé précédent", "since previous report")}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

export function TicketSalesPage() {
  const tr = useTr();
  const { siteEditionYear } = useSiteEditionYear();
  const { pricing, now } = useTicketing();
  const year = pickYear(siteEditionYear);
  const data = TICKET_SALES[year];

  const view = useMemo(() => {
    const snapshots = [...(data?.snapshots || [])]
      // total = billets vendus (payants) ; issued = tout ce que Ticket Regional a émis,
      // gratuits compris (billets imprimés par la Coque, invitations à 0 €).
      .map((s) => ({ ...s, date: new Date(s.at), issued: s.total, free: s.free || 0, total: s.total - (s.free || 0) }))
      .sort((a, b) => a.date - b.date)
      .map((s, i, list) => {
        const prev = list[i - 1];
        const days = prev ? (s.date - prev.date) / DAY : null;
        return { ...s, delta: prev ? s.total - prev.total : null, perDay: prev && days > 0 ? (s.total - prev.total) / days : null };
      });
    if (!snapshots.length) return null;
    const saleOpens = new Date(pricing.saleOpensAt);
    const earlyBirdEnd = new Date(pricing.earlyBirdEndsAt);
    const eventStart = new Date(data.eventStart);
    const latest = snapshots[snapshots.length - 1];
    const previous = snapshots[snapshots.length - 2] || null;
    const daysOpen = Math.max(1, (latest.date - saleOpens) / DAY);
    const avgPerDay = latest.total / daysOpen;
    const recentPerDay = latest.perDay ?? avgPerDay;
    const daysToEvent = Math.max(0, (eventStart - latest.date) / DAY);
    const projection = Math.round(latest.total + recentPerDay * daysToEvent);
    const points = [{ date: saleOpens, total: 0, isOrigin: true }, ...snapshots];
    return { snapshots, saleOpens, earlyBirdEnd, eventStart, latest, previous, daysOpen, avgPerDay, recentPerDay, daysToEvent, projection, points };
  }, [data, pricing.saleOpensAt, pricing.earlyBirdEndsAt]);

  if (!data || !view) {
    return <section className="ts"><div className="ts-card ts-muted">{tr("Aucun relevé de ventes pour cette édition.", "No sales report for this edition yet.")}</div></section>;
  }

  const { latest, previous, snapshots } = view;
  const unpaid = latest.issued - latest.paid;
  const daysLeft = Math.ceil((view.eventStart - now) / DAY);
  const maxChannel = Math.max(1, ...CHANNELS.map((c) => latest[c.key] || 0));
  const previousEditions = Object.keys(TICKET_SALES)
    .filter((y) => y < year && TICKET_SALES[y].final)
    .sort((a, b) => b.localeCompare(a))
    .map((y) => ({ year: y, data: TICKET_SALES[y] }));
  // Référence : l'édition précédente la plus récente qui a des ventes payantes.
  const reference = previousEditions.map((e) => ({ ...e, final: summariseFinal(e.data.final) })).find((e) => e.final.paid) || null;
  const referenceDiff = reference ? Math.round(((latest.total - reference.final.paid) / reference.final.paid) * 100) : null;
  const referenceDiffLow = reference?.final.uncertain ? Math.round(((latest.total - reference.final.paidLow) / reference.final.paidLow) * 100) : null;

  function exportCsv() {
    downloadCsv(`ventes-billets-${year}.csv`, [
      [data.event, data.provider],
      [],
      [tr("Relevé", "Report"), tr("Vendus", "Sold"), tr("Gratuits", "Free"), tr("Émis", "Issued"), tr("Évolution", "Change"), tr("Par jour", "Per day"), ...CHANNELS.map((c) => tr(c.fr, c.en)), tr("Encaissés", "Collected")],
      ...snapshots.map((s) => [dateLabel(s.date, true), s.total, s.free, s.issued, s.delta ?? "", s.perDay != null ? s.perDay.toFixed(1) : "", ...CHANNELS.map((c) => s[c.key]), s.paid]),
    ]);
  }

  return (
    <section className="ts">
      <div className="ts-head">
        <div>
          <strong>{data.event}</strong>
          <span className="ts-muted"> · {dateLabel(view.eventStart, true)} · {data.venue}</span>
        </div>
        <div className="ts-head__right">
          <span className="ts-badge">{data.provider}</span>
          <span className="ts-muted">{tr("Dernier relevé", "Latest report")} : {dateLabel(latest.date, true)}</span>
          <button className="ts-btn" type="button" onClick={exportCsv}>{tr("Exporter CSV", "Export CSV")}</button>
        </div>
      </div>

      <div className="ts-kpis">
        <Kpi
          label={tr("Billets vendus", "Tickets sold")}
          value={num(latest.total)}
          sub={`${previous ? `${latest.delta >= 0 ? "+" : ""}${num(latest.delta)} ${tr("depuis le", "since")} ${dateLabel(previous.date)}` : tr("premier relevé", "first report")}${unpaid > 0 ? ` · ${num(unpaid)} ${tr("non encaissés", "not collected")}` : ` · ${tr("tous encaissés", "all collected")}`}`}
          tone="main"
        />
        <Kpi
          label={tr("Gratuits (0 €)", "Free (0 €)")}
          value={num(latest.free)}
          sub={latest.free ? `${num(latest.issued)} ${tr("billets émis au total", "tickets issued in total")}` : tr("billets Coque, invitations : exclus des ventes", "Coque prints, invitations: not counted as sold")}
        />
        <Kpi label={tr("Rythme moyen", "Average pace")} value={`${view.avgPerDay.toFixed(1).replace(".", ",")} / ${tr("j", "day")}`} sub={`${Math.round(view.daysOpen)} ${tr("jours de vente", "days on sale")}`} />
        <Kpi
          label={tr("Projection au meeting", "Projection at meeting")}
          value={`≈ ${num(view.projection)}`}
          sub={previous ? tr("au rythme du dernier intervalle", "at the latest interval's pace") : tr("au rythme moyen actuel", "at the current average pace")}
        />
        <Kpi
          label={data.target ? tr("Objectif", "Target") : tr("Avant le meeting", "Until the meeting")}
          value={data.target ? pct(latest.total, data.target) : `J-${Math.max(0, daysLeft)}`}
          sub={data.target ? `${num(latest.total)} / ${num(data.target)}` : `${tr("fin early-bird", "early-bird ends")} ${shortDay(view.earlyBirdEnd)}`}
        />
        {reference ? (
          <Kpi
            label={`${tr("Vs prévente", "Vs presale")} ${reference.year}`}
            value={`${referenceDiff >= 0 ? "+" : ""}${referenceDiff} %`}
            sub={reference.final.uncertain
              ? `${tr("ou", "or")} ${referenceDiffLow >= 0 ? "+" : ""}${referenceDiffLow} % ${tr("si les", "if the")} ${num(reference.final.uncertain)} « Normalpreis. » ${tr("étaient des billets Coque", "were Coque prints")} · ${num(reference.final.paid)} ${tr("vendus au", "sold on")} ${dateLabel(new Date(reference.final.at))}`
              : `${num(reference.final.paid)} ${tr("vendus", "sold")}${reference.final.at ? ` ${tr("au", "on")} ${dateLabel(new Date(reference.final.at))}` : ""} (${reference.final.label})`}
            tone={referenceDiff >= 0 ? "up" : "down"}
          />
        ) : null}
      </div>

      <div className="ts-row">
        <div className="ts-card ts-card--grow">
          <div className="ts-card__head">
            <strong>{tr("Billets vendus cumulés", "Cumulative tickets sold")}</strong>
            <span className="ts-muted">{tr("depuis l'ouverture le", "since opening on")} {shortDay(view.saleOpens)} · {tr("pointillés : projection", "dashed: projection")}</span>
          </div>
          <SalesChart
            points={view.points}
            start={view.saleOpens}
            end={view.eventStart}
            earlyBirdEnd={view.earlyBirdEnd}
            now={now}
            projection={view.projection}
            target={data.target}
            tr={tr}
          />
        </div>

        <div className="ts-card ts-card--side">
          <div className="ts-card__head"><strong>{tr("Par canal de vente", "By sales channel")}</strong></div>
          <div className="ts-channels">
            {CHANNELS.map((c) => {
              const value = latest[c.key] || 0;
              return (
                <div key={c.key} className="ts-channel" title={`${tr(c.fr, c.en)} : ${num(value)}`}>
                  <div className="ts-channel__top">
                    <span>{tr(c.fr, c.en)}</span>
                    <span><strong>{num(value)}</strong> <span className="ts-muted">{pct(value, latest.issued)}</span></span>
                  </div>
                  <div className="ts-bar"><div className="ts-bar__fill" style={{ width: `${(value / maxChannel) * 100}%` }} /></div>
                </div>
              );
            })}
          </div>
          <div className="ts-note ts-muted">
            {tr("Points de vente : prévente Ticket Regional. Organisateur : billets saisis par nos soins.", "Box offices: Ticket Regional outlets. Organiser: tickets booked by us.")}
          </div>
        </div>
      </div>

      <PreviousEditions editions={previousEditions} currentYear={year} currentSold={latest.total} tr={tr} />

      <div className="ts-card ts-card--flush">
        <div className="ts-card__head ts-card__head--pad">
          <strong>{tr("Relevés", "Reports")}</strong>
          <span className="ts-muted">{snapshots.length} · {tr("Schnell-Statistik Ticket Regional", "Ticket Regional quick statistics")}</span>
        </div>
        <div className="ts-tablewrap">
          <table className="ts-table">
            <thead>
              <tr>
                <th>{tr("Relevé", "Report")}</th>
                <th className="ts-num">{tr("Vendus", "Sold")}</th>
                <th className="ts-num">{tr("Gratuits", "Free")}</th>
                <th className="ts-num">{tr("Évolution", "Change")}</th>
                <th className="ts-num">{tr("Par jour", "Per day")}</th>
                {CHANNELS.map((c) => <th key={c.key} className="ts-num">{tr(c.fr, c.en)}</th>)}
                <th className="ts-num">{tr("Encaissés", "Collected")}</th>
              </tr>
            </thead>
            <tbody>
              {[...snapshots].reverse().map((s) => (
                <tr key={s.at}>
                  <td className="ts-nowrap">{dateLabel(s.date, true)}</td>
                  <td className="ts-num"><strong>{num(s.total)}</strong></td>
                  <td className="ts-num">{s.free ? num(s.free) : "—"}</td>
                  <td className="ts-num">{s.delta == null ? "—" : `${s.delta >= 0 ? "+" : ""}${num(s.delta)}`}</td>
                  <td className="ts-num">{s.perDay == null ? "—" : s.perDay.toFixed(1).replace(".", ",")}</td>
                  {CHANNELS.map((c) => <td key={c.key} className="ts-num">{num(s[c.key])}</td>)}
                  <td className="ts-num">{num(s.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
