import { useMemo, useState } from "react";
import { useTr } from "./use-tr";

// Guichet des accréditations, le jour J (Margot, 12/11/2026 : une page à part,
// ouverte seulement depuis le bouton « Guichet » du module). On tape le nom de
// la personne, on voit la boîte où son badge est rangé, on clique « Remis ».
// Seuls les badges imprimés apparaissent ici. En français et en anglais : le
// guichet peut être tenu par des bénévoles qui ne parlent pas français.

// Types de badge (row.kind, en français) affichés dans la langue choisie.
const KIND_EN = { "Bénévole": "Volunteer", "Juge": "Judge", "Presse": "Press", "Course nationale": "National race" };

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const UNFILED = "__unfiled__";

// Boîtes du guichet : celles des réglages, plus une boîte encore utilisée par
// un badge mais supprimée des réglages (pour ne perdre aucun badge).
function listBoxes(rows, storageLocations) {
  const boxes = [...storageLocations];
  rows.forEach((row) => {
    if (row.location && !boxes.includes(row.location)) boxes.push(row.location);
  });
  return boxes;
}

const byName = (left, right) => left.name.localeCompare(right.name, "fr");

// Feuille de contrôle (Margot, 14/12/2026) : une page par boîte, la liste des
// badges qui doivent s'y trouver, avec une case à cocher pour vérifier la boîte
// à la main. Les badges pas encore rangés ont leur propre page, à la fin.
function buildBoxChecklistMarkup({ rows, boxes, tr, kindLabel }) {
  const printedAt = new Date().toLocaleString(tr("fr-LU", "en-GB"), { dateStyle: "short", timeStyle: "short" });
  const groups = [
    ...boxes.map((box) => ({ title: tr(`Boîte : ${box}`, `Box: ${box}`), rows: rows.filter((row) => row.location === box) })),
    { title: tr("Pas encore rangés dans une boîte", "Not filed in a box yet"), rows: rows.filter((row) => !row.location), unfiled: true },
  ].filter((group) => group.rows.length);

  const sections = groups
    .map(
      (group) => `
    <section>
      <h1>${escapeHtml(group.title)} <span>${group.rows.length} badge(s)</span></h1>
      ${group.unfiled ? `<p class="note">${escapeHtml(tr("À ranger avant le jour J : choisir leur boîte au guichet.", "File these before meeting day: pick their box at the desk."))}</p>` : ""}
      <table>
        <thead><tr><th class="cb">✓</th><th>${escapeHtml(tr("Nom", "Name"))}</th><th>${escapeHtml(tr("Type", "Type"))}</th><th>${escapeHtml(tr("Libellé", "Label"))}</th></tr></thead>
        <tbody>
          ${[...group.rows]
            .sort(byName)
            .map(
              (row) =>
                `<tr><td class="cb"><span class="box"></span></td><td class="name">${escapeHtml(row.name)}</td><td>${escapeHtml(kindLabel(row.kind))}</td><td>${escapeHtml(row.role)}</td></tr>`,
            )
            .join("")}
        </tbody>
      </table>
      <p class="foot">${escapeHtml(tr("Imprimé le", "Printed on"))} ${escapeHtml(printedAt)} · ${escapeHtml(tr("Compté : ____ / ", "Counted: ____ / "))}${group.rows.length}</p>
    </section>`,
    )
    .join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(tr("Contrôle des boîtes – badges", "Box check – badges"))}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 18px 22px; font: 12px/1.35 Arial, Helvetica, sans-serif; color: #12263a; }
  .bar { display: flex; gap: 10px; align-items: center; margin-bottom: 14px; }
  .bar button { padding: 6px 14px; border: 1px solid #17324a; border-radius: 6px; background: #17324a; color: #fff; font-weight: 600; cursor: pointer; }
  section { page-break-after: always; break-after: page; }
  section:last-child { page-break-after: auto; break-after: auto; }
  h1 { display: flex; justify-content: space-between; align-items: baseline; margin: 0 0 6px; padding-bottom: 6px; border-bottom: 2px solid #12263a; font-size: 18px; }
  h1 span { font-size: 12px; font-weight: 600; color: #5b6b7b; }
  .note { margin: 0 0 6px; color: #9a5b00; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; color: #5b6b7b; border-bottom: 1px solid #c9d3dd; padding: 4px 6px; }
  td { padding: 5px 6px; border-bottom: 1px solid #e3e8ee; vertical-align: middle; }
  tr { page-break-inside: avoid; }
  .cb { width: 26px; text-align: center; }
  .box { display: inline-block; width: 13px; height: 13px; border: 1.5px solid #12263a; border-radius: 2px; }
  .name { font-weight: 700; }
  .foot { margin: 8px 0 0; color: #5b6b7b; }
  @media print { .bar { display: none; } body { padding: 0; } @page { margin: 12mm; } }
</style></head><body>
<div class="bar"><button onclick="window.print()">${escapeHtml(tr("Imprimer", "Print"))}</button><span>${escapeHtml(tr("Une page par boîte.", "One page per box."))}</span></div>
${sections || `<p>${escapeHtml(tr("Aucun badge à contrôler.", "No badge to check."))}</p>`}
</body></html>`;
}

export function AccreditationDesk({ rows, storageLocations, onBack }) {
  const tr = useTr();
  const [search, setSearch] = useState("");
  const [showGiven, setShowGiven] = useState(false);
  const [boxFilter, setBoxFilter] = useState("");
  const needle = normalize(search.trim());
  const kindLabel = (kind) => tr(kind, KIND_EN[kind] || kind);
  const counts = useMemo(
    () => ({ done: rows.filter((row) => row.step === "done").length, given: rows.filter((row) => row.step === "given").length }),
    [rows],
  );
  // Les boîtes ne contiennent que les badges pas encore remis.
  const inBoxes = useMemo(() => rows.filter((row) => row.step === "done"), [rows]);
  const boxes = useMemo(() => listBoxes(inBoxes, storageLocations), [inBoxes, storageLocations]);
  const boxCount = (box) => inBoxes.filter((row) => (box === UNFILED ? !row.location : row.location === box)).length;
  const matchesBox = (row) => !boxFilter || (boxFilter === UNFILED ? !row.location : row.location === boxFilter);
  const shown = rows
    .filter((row) => (showGiven ? true : row.step === "done"))
    .filter(matchesBox)
    .filter((row) => !needle || normalize(`${row.name} ${row.role}`).includes(needle))
    .sort(byName);

  // Ouvre la feuille de contrôle (toutes les boîtes, ou la boîte filtrée).
  // window.open directement dans le clic : pas bloqué par le navigateur.
  function printChecklist() {
    const printBoxes = !boxFilter ? boxes : boxFilter === UNFILED ? [] : [boxFilter];
    const printRows = inBoxes.filter(matchesBox);
    const printWindow = window.open("", "_blank", "width=1000,height=900");
    if (!printWindow) {
      window.alert(tr("Le navigateur a bloqué la fenêtre. Autorisez les fenêtres pop-up pour ce site, puis recommencez.", "The browser blocked the window. Allow pop-ups for this site, then try again."));
      return;
    }
    printWindow.document.open();
    printWindow.document.write(buildBoxChecklistMarkup({ rows: printRows, boxes: printBoxes, tr, kindLabel }));
    printWindow.document.close();
  }

  const chip = (value, label, count, warn = false) => (
    <button
      key={value || "all"}
      aria-pressed={boxFilter === value}
      className={`acc-desk__chip${boxFilter === value ? " is-active" : ""}${warn && count ? " acc-desk__chip--warn" : ""}`}
      type="button"
      onClick={() => setBoxFilter(value)}
    >
      {label} <span>{count}</span>
    </button>
  );

  return (
    <section className="acc-desk">
      <div className="acc-desk__head">
        <button className="acc-desk__back" type="button" onClick={onBack}>
          {tr("← Module accréditations", "← Accreditations module")}
        </button>
        <h2>{tr("Guichet des accréditations", "Accreditation desk")}</h2>
        <span className="acc-desk__counts">
          <strong>{counts.done}</strong> {tr("à remettre", "to hand over")} · <strong>{counts.given}</strong> {tr("remis", "handed over")}
        </span>
      </div>
      <input
        aria-label={tr("Rechercher une personne", "Search for a person")}
        autoFocus
        className="acc-desk__search"
        placeholder={tr("Nom de la personne qui vient chercher son badge…", "Name of the person collecting their badge…")}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <label className="acc-desk__toggle">
        <input checked={showGiven} type="checkbox" onChange={(event) => setShowGiven(event.target.checked)} />
        {tr("Afficher aussi les badges déjà remis", "Also show badges already handed over")}
      </label>
      <div className="acc-desk__boxes">
        <div className="acc-desk__chips" role="group" aria-label={tr("Filtrer par boîte", "Filter by box")}>
          {chip("", tr("Toutes", "All"), inBoxes.length)}
          {chip(UNFILED, tr("À ranger", "To file"), boxCount(UNFILED), true)}
          {boxes.map((box) => chip(box, box, boxCount(box)))}
        </div>
        <button className="acc-desk__print" type="button" onClick={printChecklist} disabled={!inBoxes.filter(matchesBox).length}>
          {boxFilter && boxFilter !== UNFILED
            ? tr(`Imprimer la liste de « ${boxFilter} »`, `Print the "${boxFilter}" list`)
            : boxFilter === UNFILED
              ? tr("Imprimer la liste à ranger", "Print the to-file list")
              : tr("Imprimer le contrôle des boîtes", "Print the box check")}
        </button>
      </div>
      {!storageLocations.length ? (
        <p className="acc-desk__hint">
          {tr("Aucune boîte définie : créez-les dans Réglages › Boîtes du guichet.", "No box yet: create them in Settings › Desk boxes.")}
        </p>
      ) : null}
      <div className="acc-desk__list">
        {shown.length === 0 ? (
          <p className="acc-desk__empty">
            {needle
              ? tr(
                  "Aucun badge imprimé à ce nom. Vérifiez l'orthographe, ou s'il est encore « à imprimer » dans le module.",
                  "No printed badge under this name. Check the spelling, or whether it is still \"to print\" in the module.",
                )
              : boxFilter === UNFILED
                ? tr("Tous les badges imprimés sont rangés.", "All printed badges are filed.")
                : boxFilter
                  ? tr("Aucun badge dans cette boîte.", "No badge in this box.")
                  : tr("Aucun badge à remettre.", "No badge to hand over.")}
          </p>
        ) : null}
        {shown.map((row) => (
          <div key={row.key} className={`acc-desk__row${row.step === "given" ? " acc-desk__row--given" : ""}`}>
            <div className="acc-desk__who">
              <strong>{row.name}</strong>
              <span>
                {tr(row.kind, KIND_EN[row.kind] || row.kind)}
                {row.role ? ` · ${row.role}` : ""}
              </span>
            </div>
            <label className="acc-desk__box">
              <span>{tr("Boîte", "Box")}</span>
              <select value={row.location} onChange={(event) => row.setLocation(event.target.value)}>
                <option value="">{tr("À ranger…", "To file…")}</option>
                {listBoxes(rows, storageLocations).map((location) => (
                  <option key={location} value={location}>
                    {location}
                  </option>
                ))}
              </select>
            </label>
            {row.step === "done" ? (
              <button className="button button--primary" type="button" onClick={row.handOver}>
                {tr("Remis", "Handed over")}
              </button>
            ) : (
              <span className="acc-step acc-step--given">{tr("Remis", "Handed over")}</span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
