/**
 * Indoor records from the « List of … records in athletics » pages of the
 * English Wikipedia (CC BY-SA), read through its public API. Pure parsing, no
 * fetch, so tests run on saved wikitext.
 *
 * World and area records come from World Athletics first (wa-core.mjs); these
 * pages fill what WA does not list, U23 and national records.
 */
import { RECORD_NATIONS, findNation, normalizeNoc } from "../../../src/app/record-nations.js";
import { isBetterMark, isFieldKey, recordEventKey, recordValue } from "../../../src/app/record-sets.js";

const WORLD_PAGES = [
  { id: "world-senior", kind: "world", category: "senior", title: "List of world records in athletics" },
  { id: "world-u23", kind: "world", category: "u23", title: "List of world under-23 bests in athletics" },
  { id: "world-u20", kind: "world", category: "u20", title: "List of world under-20 records in athletics" },
  { id: "world-u18", kind: "world", category: "u18", title: "List of world under-18 bests in athletics" },
];
const AREA_PAGES = [
  ["europe", "List of European records in athletics"],
  ["africa", "List of African records in athletics"],
  ["asia", "List of Asian records in athletics"],
  ["nacac", "List of North, Central American and Caribbean records in athletics"],
  ["southamerica", "List of South American records in athletics"],
  ["oceania", "List of Oceanian records in athletics"],
].map(([area, title]) => ({ id: `area-${area}`, kind: "area", category: "senior", area, title }));

/** « world », « areas » or a nation code → the pages to read. */
export function pagesForScope(scope) {
  if (scope === "world") return WORLD_PAGES;
  if (scope === "areas") return AREA_PAGES;
  const nation = findNation(scope);
  return nation ? [{ id: `nation-${nation.code}-senior`, kind: "nation", category: "senior", nation: nation.code, title: nation.wikiTitle }] : [];
}

// ─── Wikitext → text ────────────────────────────────────────────────────────

const NAME_TO_CODE = new Map(RECORD_NATIONS.map((nation) => [nation.name.toLowerCase(), nation.code]));
[["east germany", "GDR"], ["west germany", "FRG"], ["soviet union", "URS"], ["czechoslovakia", "TCH"], ["yugoslavia", "YUG"], ["united kingdom", "GBR"], ["great britain & n.i.", "GBR"], ["russian federation", "RUS"], ["authorised neutral athletes", "ANA"], ["the bahamas", "BAH"], ["the gambia", "GAM"], ["czechia", "CZE"], ["people's republic of china", "CHN"], ["côte d'ivoire", "CIV"]].forEach(([name, code]) => NAME_TO_CODE.set(name, code));

function resolveTemplate(body) {
  const parts = body.split("|").map((part) => part.trim());
  const name = parts[0].toLowerCase();
  const args = parts.slice(1).filter((part) => !/^[a-z_ -]+\s*=/i.test(part));
  if (name === "athabbr") return ` ‹${args[0] || ""}› `;
  if (/^(efn|refn|ref|cite|ayd|age in|age|citation|dead link|webarchive|cn|r|sfn|note|snd)\b/.test(name)) return "";
  if (/^#invoke:\s*sort/.test(name)) return args[0] === "name" ? args.slice(1, 3).join(" ") : args[args.length - 1] || "";
  if (/^#invoke:\s*flag/.test(name)) return ` ${args.filter(Boolean).pop() || ""} `;
  if (/^#invoke:\s*dts/.test(name)) return args[args.length - 1] || "";
  if (name === "sortname") return args.slice(0, 2).join(" ");
  if (/^(dts|start date|date)$/.test(name)) return args.join(" ");
  if (/^[a-z]{3}\d?$/.test(name) && !args.length) return ` ${name.slice(0, 3).toUpperCase()} `; // {{GDR}}, {{GBR2}}
  return args[0] || "";
}

export function cleanWikitext(text) {
  let out = String(text)
    .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, "")
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, "$1");
  for (let i = 0; i < 12 && /\{\{[^{}]*\}\}/.test(out); i += 1) out = out.replace(/\{\{([^{}]*)\}\}/g, (_, body) => resolveTemplate(body));
  return out
    .replace(/\[https?:\S+\s*([^\]]*)\]/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/'{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripNoise(wikitext) {
  return String(wikitext)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "");
}

// ─── Tables ─────────────────────────────────────────────────────────────────

/** Splits on a separator, ignoring what sits inside [[…]] and {{…}}. */
function splitTop(text, separator) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const two = text.slice(i, i + 2);
    if (two === "[[" || two === "{{") { depth += 1; i += 1; } else if (two === "]]" || two === "}}") { depth -= 1; i += 1; } else if (depth <= 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(start, i));
      i += separator.length - 1;
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function readCell(raw, header) {
  const parts = splitTop(raw, "|");
  const hasAttributes = parts.length > 1 && /=/.test(parts[0]);
  const attributes = hasAttributes ? parts[0] : "";
  const span = (name) => Math.min(Math.max(Number(attributes.match(new RegExp(`${name}\\s*=\\s*"?\\s*(\\d+)`, "i"))?.[1]) || 1, 1), 60);
  return { header, attributes, text: hasAttributes ? parts.slice(1).join("|") : raw, rowspan: span("rowspan"), colspan: span("colspan") };
}

/** Every table of a section as rows of cells, rowspans and colspans filled in. */
export function parseWikiTables(section) {
  const tables = [];
  let table = null;
  let row = null;
  let depth = 0;
  for (const line of section.split("\n")) {
    const trimmed = line.trim();
    const open = depth > 0; // inside a template that runs over several lines
    if (!open && trimmed.startsWith("{|")) { row = null; table = []; tables.push(table); continue; }
    if (!table) continue;
    if (!open && trimmed.startsWith("|}")) { table = null; continue; }
    if (!open && trimmed.startsWith("|-")) { row = { attributes: trimmed.slice(2), cells: [] }; table.push(row); continue; }
    if (!open && trimmed.startsWith("|+")) continue;
    if (!open && /^[|!]/.test(trimmed)) {
      if (!row) { row = { attributes: "", cells: [] }; table.push(row); }
      const header = trimmed[0] === "!";
      const pieces = splitTop(trimmed.slice(1), "||").flatMap((piece) => (header ? splitTop(piece, "!!") : [piece]));
      pieces.forEach((piece) => row.cells.push({ raw: piece, header }));
    } else if (row?.cells.length) {
      row.cells[row.cells.length - 1].raw += `\n${line}`;
    }
    depth += (line.match(/\{\{/g) || []).length - (line.match(/\}\}/g) || []).length;
    if (depth < 0) depth = 0;
  }

  return tables.map((rows) => {
    const pending = [];
    return rows.filter((r) => r.cells.length).map((r) => {
      const cells = r.cells.map((cell) => readCell(cell.raw, cell.header));
      const grid = [];
      let column = 0;
      const fillPending = () => {
        while (pending[column]?.left > 0) { grid[column] = pending[column].cell; pending[column].left -= 1; column += 1; }
      };
      for (const cell of cells) {
        fillPending();
        for (let i = 0; i < cell.colspan; i += 1) {
          grid[column] = cell;
          pending[column] = { cell, left: cell.rowspan - 1 };
          column += 1;
        }
      }
      fillPending();
      return { attributes: r.attributes, cells: grid, headerRow: cells.every((cell) => cell.header) };
    });
  });
}

/** [{ level2, level3, text }] for each part of the page under a heading. */
function splitSections(wikitext) {
  const sections = [];
  let level2 = "";
  let level3 = "";
  let lines = [];
  const push = () => { if (lines.length) sections.push({ level2, level3, text: lines.join("\n") }); lines = []; };
  for (const line of wikitext.split("\n")) {
    const heading = line.match(/^(={2,5})\s*(.*?)\s*\1\s*$/);
    if (!heading) { lines.push(line); continue; }
    push();
    const title = cleanWikitext(heading[2]);
    if (heading[1].length === 2) { level2 = title; level3 = ""; } else if (/^(wo)?men|^boys|^girls|mixed|male|indoor|outdoor/i.test(title)) level3 = title;
  }
  push();
  return sections;
}

function genderOf(title) {
  if (/women|girls|\bfemale/i.test(title)) return "W";
  if (/\bmen|boys|\bmale/i.test(title)) return "M";
  return "";
}

// ─── Records ────────────────────────────────────────────────────────────────

// Meeting athletes use the senior hurdles and shot: when a youth page lists
// several heights or weights, that row wins over a better mark with lighter gear.
const SENIOR_GEAR = { "60mhurdles|M": 106.7, "60mhurdles|W": 84, "shotput|M": 7.26, "shotput|W": 4 };

function gearOf(eventText) {
  return eventText.match(/\(([\d./]+)\s*(cm|kg)\)/)?.slice(1, 3) || null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function parseRecordDate(text) {
  const s = String(text || "");
  let m = s.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/);
  if (!m) { const us = s.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/); if (us) m = [us[0], us[2], us[1], us[3]]; }
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0;
  if (month) return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return s.match(/\d{4}-\d{2}-\d{2}/)?.[0] || s.match(/\b(18|19|20)\d{2}\b/)?.[0] || "";
}

function nationCode(text) {
  const clean = text.replace(/‹[^›]*›/g, "").trim();
  if (/^[A-Z]{3}$/.test(clean)) return normalizeNoc(clean);
  return NAME_TO_CODE.get(clean.toLowerCase()) || clean;
}

function columnsOf(rows) {
  const header = rows.find((row) => row.headerRow && row.cells.some((cell) => /^event/i.test(cleanWikitext(cell.text))));
  if (!header) return null;
  const names = header.cells.map((cell) => cleanWikitext(cell.text).toLowerCase());
  const at = (re) => names.findIndex((name) => re.test(name));
  const columns = {
    event: at(/^event/), mark: at(/^(record|perf|mark|time|result)/), athlete: at(/^(athlete|name)/), nation: at(/^nat/),
    date: at(/^date/), place: at(/^(place|location|venue)/), notes: at(/^(n|notes?)$/),
  };
  return columns.event >= 0 && columns.mark >= 0 && columns.athlete >= 0 ? columns : null;
}

function readRow(row, columns, { worldPage, nation }) {
  const raw = (name) => (columns[name] >= 0 ? row.cells[columns[name]]?.text || "" : "");
  const attributes = columns.mark >= 0 ? row.cells[columns.mark]?.attributes || "" : "";
  const eventText = cleanWikitext(raw("event"));
  const gear = gearOf(eventText);
  const key = recordEventKey(eventText.replace(/‹[^›]*›|\([\d./]+\s*(cm|kg)\)/g, ""));
  if (!key) return null;
  const markText = cleanWikitext(raw("mark"));
  const flags = [...`${markText} ${cleanWikitext(raw("notes"))}`.matchAll(/‹([^›]*)›/g)].map((m) => m[1]);
  // Pink rows: hand times, annulled marks, marks never ratified.
  if (/pink/i.test(`${row.attributes} ${attributes}`) || flags.some((flag) => ["h", "X", "OT", "ht"].includes(flag))) return null;
  // The world page mixes outdoor and indoor marks: keep the ones set indoors.
  if (worldPage && !flags.includes("i") && !flags.includes("sh") && !/‹sh›|\(indoor\)/i.test(eventText)) return null;
  const mark = markText.replace(/‹[^›]*›/g, "").replace(",", ".").trim().match(/^\d+(?::\d+)*(?:\.\d+)?/)?.[0] || "";
  if (recordValue(mark) == null) return null;
  const athlete = cleanWikitext(raw("athlete")).replace(/‹[^›]*›/g, "").replace(/\s*\((athlete|sprinter|runner|hurdler|jumper|[a-z ]*athlete|[a-z -]+er)\)$/i, "").trim();
  if (!athlete) return null;
  return {
    key,
    mark,
    athlete,
    nation: nation || nationCode(cleanWikitext(raw("nation"))),
    date: parseRecordDate(cleanWikitext(raw("date"))),
    place: cleanWikitext(raw("place")).replace(/‹[^›]*›/g, "").trim(),
    gear,
    note: [gear ? gear.join(" ") : "", flags.includes("A") ? "altitude" : "", flags.includes("#") ? "non ratifié" : ""].filter(Boolean).join(", "),
  };
}

/** { "60m|W": { mark, athlete, nation, date, place, note, others } } — best indoor mark per event. */
export function parseRecordPage(wikitext, page) {
  const worldPage = page.id === "world-senior";
  const records = {};
  const seniorGearKeys = new Set();
  for (const section of splitSections(stripNoise(wikitext))) {
    const heading = `${section.level2} ${section.level3}`;
    if (worldPage) { if (!/^world (records|best)/i.test(section.level2)) continue; } else if (!/indoor|short track/i.test(heading) || /non-standard|u20|junior|u23|u18|youth|masters|para/i.test(section.level2)) continue;
    const gender = genderOf(section.level3) || genderOf(section.level2);
    if (!gender) continue;
    for (const rows of parseWikiTables(section.text)) {
      const columns = columnsOf(rows);
      if (!columns) continue;
      for (const row of rows) {
        if (row.headerRow) continue;
        const found = readRow(row, columns, { worldPage, nation: page.nation });
        if (!found) continue;
        const { key: event, gear, ...record } = found;
        const key = `${event}|${gender}`;
        const best = records[key];
        const seniorGear = !gear || Number(gear[0]) === SENIOR_GEAR[key];
        const bestSeniorGear = best && seniorGearKeys.has(key);
        if (best && bestSeniorGear && !seniorGear) continue;
        if (seniorGear) seniorGearKeys.add(key);
        if (!best || (seniorGear && !bestSeniorGear) || isBetterMark(record.mark, best.mark, isFieldKey(key))) records[key] = record;
        else if (recordValue(best.mark) === recordValue(record.mark) && best.athlete !== record.athlete && !best.others?.includes(record.athlete)) best.others = [...(best.others || []), record.athlete];
      }
    }
  }
  return records;
}

export function wikiPageUrl(title) {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
}
