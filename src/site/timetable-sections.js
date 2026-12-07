// Splits an edition timetable into sections (one per header row) and, where
// asked, merges consecutive heats of the same race into one row:
//   "60m U12 F, Heat 1" 14:45 + "60m U12 F, Heat 2" 14:48 → "60m U12 F" · 2 heats · 14:45–14:48

const HEAT_RE = /,?\s*heat\s*\d+\s*$/i;

// A row can be hidden from the public site while staying in the timetable
// (for the planning). `hidden` set in Programme horaire wins; otherwise
// sponsor video spots are hidden by default.
export function isHiddenTimetableEntry(entry) {
  if (!entry || entry.type === "header") return false;
  if (typeof entry.hidden === "boolean") return entry.hidden;
  return entry.type === "info" && /^spot\s+video\b/i.test(String(entry.label || "").trim());
}

export function isPublicTimetableEntry(entry) {
  return !isHiddenTimetableEntry(entry);
}

function heatBase(entry) {
  if (entry.type === "info") {
    const label = String(entry.label || "");
    return HEAT_RE.test(label) ? `${entry.gender || ""}|${label.replace(HEAT_RE, "").trim()}` : null;
  }
  if (entry.type === "event" && /^heat\s*\d+$/i.test(String(entry.round || "").trim())) {
    return `${entry.gender || ""}|${entry.event}`;
  }
  return null;
}

function heatNumber(entry) {
  const text = entry.type === "info" ? String(entry.label || "") : String(entry.round || "");
  const match = text.match(/heat\s*(\d+)\s*$/i);
  return match ? Number(match[1]) : null;
}

function mergeHeats(entries) {
  const out = [];
  entries.forEach((entry) => {
    const base = heatBase(entry);
    const number = heatNumber(entry);
    const last = out[out.length - 1];
    // Same race and the next heat number: "Heat 1" then "Heat 2" merge, while
    // women's "Heat 1" then men's "Heat 1" stay apart.
    if (base && last && last.heatBase === base && number === last.lastHeat + 1) {
      last.heatCount += 1;
      last.lastHeat = number;
      last.endTime = entry.time || last.endTime;
      return;
    }
    if (base) {
      out.push({
        ...entry,
        heatBase: base,
        lastHeat: number,
        heatCount: 1,
        endTime: entry.time,
        label: entry.type === "info" ? String(entry.label).replace(HEAT_RE, "").trim() : entry.label,
      });
    } else {
      out.push(entry);
    }
  });
  return out.map((entry) => {
    if (!entry.heatBase) return entry;
    if (entry.heatCount === 1) {
      // A lone heat keeps its original wording.
      const original = entries.find((e) => e.id === entry.id) || entry;
      return original;
    }
    return { ...entry, round: `${entry.heatCount} heats` };
  });
}

// mergeHeatsIn: header labels whose heats are merged (e.g. ["PRE-PROGRAM"]).
export function buildTimetableSections(timetable, { mergeHeatsIn = [] } = {}) {
  const sections = [];
  let current = { key: "start", label: null, entries: [] };
  (timetable || []).filter(isPublicTimetableEntry).forEach((entry, i) => {
    if (entry.type === "header") {
      if (current.label || current.entries.length) sections.push(current);
      current = { key: entry.id || `h${i}`, label: entry.label, entries: [] };
    } else {
      current.entries.push(entry);
    }
  });
  if (current.label || current.entries.length) sections.push(current);

  return sections.map((section) => {
    const rows = mergeHeatsIn.includes(section.label) ? mergeHeats(section.entries) : section.entries;
    const times = section.entries.map((e) => e.time).filter(Boolean);
    return {
      ...section,
      rows,
      firstTime: times[0] || "",
      lastTime: times[times.length - 1] || "",
    };
  });
}
