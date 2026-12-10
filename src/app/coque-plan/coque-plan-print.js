// Impression A4 (portrait ou paysage) d'un des plans de la Coque (Site internet, Bénévoles,
// Accréditations, Points de contrôle) : le plan choisi et sa légende. Margot, 10/12/2026.
import { PLAN_MAPS, PLAN_PRINT_CSS, planBoxHtml, planCtrlText, planDesc, planHasIcon, planLabel, planLegendItems, planMarkerHtml } from "./coque-plan-data";
import { printPageCss } from "./plan-print";

const esc = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MAP_LABELS_EN = { web: "Website", vol: "Volunteers", acc: "Accreditations", ctrl: "Checkpoints" };

// Clé de légende, mêmes dessins que la légende de l'éditeur (PlanLegend)
function legendKey(el, lang) {
  if (el.kind === "line") return `<span class="pl-line" style="border-color:${el.color}"></span>`;
  if (el.kind === "area" && el.shape && !planHasIcon(el)) return `<span class="pl-swatch" style="background:${el.bg === "piste" ? "#2f78c4" : `${el.color}55`}"></span>`;
  return planMarkerHtml({ ...el, showText: false }, undefined, lang);
}

function legendHtml(elements, mapKey, lang) {
  const en = lang === "en";
  return planLegendItems(elements, mapKey, lang)
    .map(({ key, el, where }) => {
      const desc = planDesc(el, lang);
      const named = el.kind === "zone" || planHasIcon(el) || el.kind === "area" || el.kind === "line";
      const ctrl = el.kind === "ctrl" && !desc ? planCtrlText(el, elements, lang) || (en ? "to complete" : "à compléter") : "";
      const text = [
        named ? `<b>${esc(planLabel(el, lang))}</b>` : "",
        ctrl ? esc(ctrl) : "",
        desc ? `${named ? " — " : ""}${esc(desc)}` : "",
        !desc && el.kind === "mark" && !planHasIcon(el) ? esc(planLabel(el, lang)) : "",
        where ? ` <small>${esc(where)}</small>` : "",
      ].join("");
      return `<div class="pl-row" data-key="${esc(key)}"><span class="pl-key">${legendKey(el, lang)}</span><p>${text}</p></div>`;
    })
    .join("");
}

export function coquePlanPrintHtml(elements, { mapKey = "web", lang = "fr", orientation = "portrait" } = {}) {
  const en = lang === "en";
  const t = (fr, enText) => (en ? enText : fr);
  const wide = orientation === "landscape";
  const map = PLAN_MAPS.find((m) => m.key === mapKey) || PLAN_MAPS[0];
  const mapName = en ? MAP_LABELS_EN[map.key] : map.label;
  const legend = legendHtml(elements, map.key, lang);
  const printedOn = new Date().toLocaleDateString(en ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" });
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(t(`Plan de la Coque · ${mapName}`, `Coque map · ${mapName}`))}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@500;700;800&family=Barlow+Condensed:wght@800&display=swap" />
<style>
  ${printPageCss(orientation, "10mm")}
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { font-family: Barlow, Arial, "Segoe UI Symbol", sans-serif; color: #0b1b2b; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .pl-sheet { width: ${wide ? "277mm" : "190mm"}; height: ${wide ? "190mm" : "277mm"}; display: grid; grid-template-rows: auto 1fr; gap: 3mm; margin: 0 auto; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: .5mm solid #0b1b2b; padding-bottom: 2mm; }
  header .tag { font: 800 9pt/1 "Barlow Condensed", Arial, sans-serif; letter-spacing: .12em; color: #c8102e; text-transform: uppercase; }
  h1 { margin: 1mm 0 0; font: 800 17pt/1 "Barlow Condensed", Arial, sans-serif; letter-spacing: .02em; text-transform: uppercase; }
  header p { margin: 1mm 0 0; font-size: 9pt; color: #4a5d6c; }
  header small { font-size: 8pt; color: #6c7f8d; }
  .pl-main { display: grid; grid-template-columns: ${wide ? "128mm 1fr" : "1fr"}; grid-template-rows: ${wide ? "1fr" : "190mm auto"}; gap: 4mm; min-height: 0; }
  .pl-plan { height: ${wide ? "100%" : "190mm"}; min-height: 0; border: .3mm solid #c9d3db; border-radius: 1.5mm; padding: 1mm; }
  .pl-legend { columns: ${wide ? 2 : 3}; column-gap: 4mm; align-content: start; }
  .pl-row { display: grid; grid-template-columns: 6mm 1fr; gap: 1.5mm; align-items: start; break-inside: avoid; margin-bottom: 1.3mm; }
  .pl-row p { margin: 0; font-size: 7.6pt; line-height: 1.3; color: #4a5d6c; }
  .pl-row b { color: #0b1b2b; }
  .pl-row small { color: #8a9aa7; }
  .pl-key { display: inline-flex; justify-content: center; }
  .pl-key .cp-pill { font-size: 5.6pt; }
  .pl-line { width: 5mm; margin-top: 1.6mm; border-top: .8mm solid; }
  .pl-swatch { width: 5mm; height: 3.4mm; border-radius: .6mm; }
  ${PLAN_PRINT_CSS}
  .pl-plan .cp-pill, .pl-plan .cp-area, .pl-plan .cp-area-label { font-size: 5.6pt; }
</style></head><body>
<div class="pl-sheet">
  <header>
    <div><div class="tag">CMCM Luxembourg Indoor Meeting</div><h1>${esc(t(`Plan de la Coque — ${mapName}`, `Coque map — ${mapName}`))}</h1><p>${esc(en ? "" : map.who)}</p></div>
    <small>${t("Imprimé le", "Printed on")} ${esc(printedOn)}</small>
  </header>
  <main class="pl-main">
    <div class="pl-plan">${planBoxHtml(elements, { mapKey: map.key, crop: false, lang })}</div>
    <div class="pl-legend">${legend || `<p>${t("Pas de légende.", "No legend.")}</p>`}</div>
  </main>
</div>
<script>window.addEventListener("load", () => setTimeout(() => window.print(), 400));</script>
</body></html>`;
}
