import { PROGRAMME_END, PROGRAMME_START, PROGRAMME_STEP, getActivityGroups, getCategory, sortActivitiesForList, toMinutes, toTimeLabel } from "./meeting-day-programme.js";
import { assignmentIncludes, summarizeAssignment } from "./planning-groups.js";

// Export Excel du planning (Pilotage › Planning, demandé le 01/12/2026) :
// un onglet « Semaine » en liste, puis un onglet par jour en grille comme à
// l'écran (une ligne par quart d'heure, une colonne Excel par voie quand des
// activités se chevauchent). Avec « Voir comme », seulement ce que voit ce groupe.

const SLOT_COUNT = (PROGRAMME_END - PROGRAMME_START) / PROGRAMME_STEP;
const HEADER_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FF13213A" } };
const THIN = { style: "thin", color: { argb: "FFDFE6EE" } };

function argb(hex, fallback = "FF8391A3") {
  const match = String(hex || "").match(/^#?([0-9a-f]{6})$/i);
  return match ? `FF${match[1].toUpperCase()}` : fallback;
}

function columnName(column, catalogue) {
  if (column.name) return column.name;
  return summarizeAssignment(column.groups, catalogue)[0]?.text || "Colonne";
}

function forWhom(activity, columns, catalogue) {
  return summarizeAssignment(getActivityGroups(activity, columns), catalogue)
    .map((item) => item.text)
    .join(", ");
}

function activitiesForView(programme, viewAs) {
  const activities = programme?.activities || [];
  if (!viewAs) return activities;
  return activities.filter((activity) => assignmentIncludes(getActivityGroups(activity, programme.columns), viewAs));
}

// Lignes Excel (0 = premier quart d'heure) occupées par une activité.
function slotRange(activity) {
  const start = Math.min(Math.max(toMinutes(activity.start) ?? PROGRAMME_START, PROGRAMME_START), PROGRAMME_END - PROGRAMME_STEP);
  const end = Math.min(Math.max(toMinutes(activity.end) ?? start + PROGRAMME_STEP, start + 1), PROGRAMME_END);
  const first = Math.floor((start - PROGRAMME_START) / PROGRAMME_STEP);
  const last = Math.max(first, Math.ceil((end - PROGRAMME_START) / PROGRAMME_STEP) - 1);
  return { first, last };
}

// Voies d'une colonne calculées sur les lignes Excel (deux activités dans le
// même quart d'heure ne peuvent pas partager une cellule fusionnée).
function layoutRows(activities) {
  const lanes = [];
  const placed = [...activities]
    .map((activity) => ({ activity, ...slotRange(activity) }))
    .sort((left, right) => left.first - right.first || right.last - left.last)
    .map((item) => {
      let lane = lanes.findIndex((lastRow) => lastRow < item.first);
      if (lane < 0) {
        lane = lanes.length;
        lanes.push(-1);
      }
      lanes[lane] = item.last;
      return { ...item, lane };
    });
  return { placed, laneCount: Math.max(lanes.length, 1) };
}

function blockText(activity) {
  const details = [activity.owner, activity.people].filter(Boolean).join(" · ");
  return [activity.title, details, activity.place].filter(Boolean).join("\n");
}

function sheetName(title, used) {
  const base = String(title || "Jour").replace(/[*?:\\/[\]]/g, "").slice(0, 31) || "Jour";
  let name = base;
  let index = 2;
  while (used.has(name)) name = `${base.slice(0, 28)} ${index++}`;
  used.add(name);
  return name;
}

function addWeekSheet(workbook, { days, categories, catalogue, viewAs, title }) {
  const sheet = workbook.addWorksheet("Semaine", { views: [{ state: "frozen", ySplit: 2 }] });
  sheet.columns = [
    { key: "day", width: 18 },
    { key: "start", width: 8 },
    { key: "end", width: 8 },
    { key: "title", width: 38 },
    { key: "category", width: 20 },
    { key: "forWhom", width: 30 },
    { key: "owner", width: 20 },
    { key: "people", width: 22 },
    { key: "place", width: 18 },
    { key: "column", width: 20 },
    { key: "note", width: 40 },
  ];
  sheet.getCell("A1").value = title;
  sheet.getCell("A1").font = { bold: true, size: 13 };
  const header = sheet.getRow(2);
  header.values = ["Jour", "Début", "Fin", "Activité", "Catégorie", "Pour qui", "Responsable", "Personnes", "Lieu", "Colonne", "Note"];
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.eachCell((cell) => {
    cell.fill = HEADER_FILL;
  });
  sheet.autoFilter = { from: "A2", to: "K2" };

  days.forEach(({ title: dayTitle, programme }) => {
    sortActivitiesForList(activitiesForView(programme, viewAs)).forEach((activity) => {
      const category = getCategory(activity.category, categories);
      const column = programme.columns.find((item) => item.id === activity.column);
      const row = sheet.addRow({
        day: dayTitle,
        start: activity.allDay ? "Journée" : activity.start,
        end: activity.allDay ? "" : activity.end,
        title: activity.title,
        category: category.label,
        forWhom: forWhom(activity, programme.columns, catalogue),
        owner: activity.owner || "",
        people: activity.people || "",
        place: activity.place || "",
        column: column ? columnName(column, catalogue) : "",
        note: activity.note || "",
      });
      row.alignment = { vertical: "top", wrapText: true };
      row.getCell("title").border = { left: { style: "thick", color: { argb: argb(category.border) } } };
    });
  });
}

function addDaySheet(workbook, { day, categories, catalogue, viewAs, viewLabel, used }) {
  const { programme, title, trackEntries = [] } = day;
  const sheet = workbook.addWorksheet(sheetName(title, used), {
    views: [{ state: "frozen", xSplit: 1, ySplit: 2 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });
  const activities = activitiesForView(programme, viewAs);
  const hasTrack = trackEntries.length > 0;
  const columns = programme.columns.map((column) => {
    const own = activities.filter((activity) => activity.column === column.id);
    return { column, allDay: own.filter((activity) => activity.allDay), ...layoutRows(own.filter((activity) => !activity.allDay)) };
  });

  // Ligne 1 : titre ; ligne 2 : colonnes ; ligne 3 : « Journée » ; puis un quart d'heure par ligne.
  const FIRST_SLOT_ROW = 4;
  sheet.getCell(1, 1).value = `Planning · ${title}${viewLabel ? ` · vu par ${viewLabel}` : ""}`;
  sheet.getCell(1, 1).font = { bold: true, size: 13 };
  sheet.getColumn(1).width = 7;

  let nextColumn = 2;
  const header = (from, to, text) => {
    if (to > from) sheet.mergeCells(2, from, 2, to);
    const cell = sheet.getCell(2, from);
    cell.value = text;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = HEADER_FILL;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  };

  if (hasTrack) {
    header(nextColumn, nextColumn, "Programme piste");
    sheet.getColumn(nextColumn).width = 24;
    for (let slot = 0; slot < SLOT_COUNT; slot += 1) {
      const minute = PROGRAMME_START + slot * PROGRAMME_STEP;
      const entries = trackEntries.filter((entry) => toMinutes(entry.time) >= minute && toMinutes(entry.time) < minute + PROGRAMME_STEP);
      if (!entries.length) continue;
      const cell = sheet.getCell(FIRST_SLOT_ROW + slot, nextColumn);
      cell.value = entries.map((entry) => `${entry.time} ${entry.label}`).join("\n");
      cell.font = { size: 9 };
      cell.alignment = { vertical: "top", wrapText: true };
    }
    nextColumn += 1;
  }

  sheet.getCell(3, 1).value = "Journée";
  sheet.getCell(3, 1).font = { bold: true, size: 9 };

  columns.forEach(({ column, allDay, placed, laneCount }) => {
    const from = nextColumn;
    const to = nextColumn + laneCount - 1;
    header(from, to, columnName(column, catalogue));
    for (let index = from; index <= to; index += 1) sheet.getColumn(index).width = laneCount > 1 ? 18 : 24;

    if (allDay.length) {
      if (to > from) sheet.mergeCells(3, from, 3, to);
      const cell = sheet.getCell(3, from);
      cell.value = allDay.map(blockText).map((text) => text.replace(/\n/g, " · ")).join("\n");
      cell.font = { size: 9 };
      cell.alignment = { vertical: "top", wrapText: true };
    }

    placed.forEach(({ activity, first, last, lane }) => {
      const category = getCategory(activity.category, categories);
      const columnIndex = from + lane;
      if (last > first) sheet.mergeCells(FIRST_SLOT_ROW + first, columnIndex, FIRST_SLOT_ROW + last, columnIndex);
      const cell = sheet.getCell(FIRST_SLOT_ROW + first, columnIndex);
      cell.value = `${activity.start}–${activity.end}  ${blockText(activity)}`;
      cell.font = { size: 9 };
      cell.alignment = { vertical: "top", wrapText: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(category.background, "FFEEF1F5") } };
      cell.border = { left: { style: "thick", color: { argb: argb(category.border) } }, top: THIN, bottom: THIN, right: THIN };
    });
    nextColumn = to + 1;
  });

  const lastColumn = Math.max(nextColumn - 1, 2);
  sheet.getRow(2).height = 30;
  sheet.getRow(3).height = Math.min(15 + 12 * Math.max(0, ...columns.map((item) => item.allDay.length)), 120);
  for (let slot = 0; slot < SLOT_COUNT; slot += 1) {
    const minute = PROGRAMME_START + slot * PROGRAMME_STEP;
    const row = sheet.getRow(FIRST_SLOT_ROW + slot);
    row.height = 16;
    const timeCell = row.getCell(1);
    timeCell.value = minute % 30 === 0 ? toTimeLabel(minute) : "";
    timeCell.font = { size: 9, bold: minute % 60 === 0, color: { argb: "FF5B6B7C" } };
    timeCell.alignment = { vertical: "top" };
    // Trait de l'heure pleine, sans écraser la bordure des activités.
    if ((minute + PROGRAMME_STEP) % 60 === 0) {
      for (let index = 1; index <= lastColumn; index += 1) {
        const cell = row.getCell(index);
        if (!cell.fill) cell.border = { ...(cell.border || {}), bottom: THIN };
      }
    }
  }
}

// days : [{ key, title, programme, trackEntries? }] — seulement les jours qui existent.
function buildPlanningWorkbook(ExcelJS, { days, categories, catalogue, viewAs = "", viewLabel = "", year }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MyCLIM";
  const title = `Planning CLIM Week ${year || ""}${viewLabel ? ` · vu par ${viewLabel}` : ""}`.trim();
  addWeekSheet(workbook, { days, categories, catalogue, viewAs, title });
  const used = new Set(["Semaine"]);
  days.forEach((day) => addDaySheet(workbook, { day, categories, catalogue, viewAs, viewLabel, used }));
  return workbook;
}

async function downloadPlanningWorkbook(options) {
  const ExcelJSModule = await import("exceljs");
  const ExcelJS = ExcelJSModule.default ?? ExcelJSModule;
  const workbook = buildPlanningWorkbook(ExcelJS, options);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const suffix = options.viewLabel ? `-${options.viewLabel.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}` : "";
  link.href = url;
  link.download = `planning-${options.year || "edition"}${suffix}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export { buildPlanningWorkbook, downloadPlanningWorkbook, layoutRows, slotRange };
