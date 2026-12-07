import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildPlanningWorkbook, layoutRows, slotRange } from "../src/app/planning-export.js";
import { buildGroupCatalogue } from "../src/app/planning-groups.js";

const activity = (id, start, end, extra = {}) => ({ id, title: id, start, end, category: "other", column: "c1", groups: null, allDay: false, ...extra });

test("slotRange maps times to quarter-hour rows and clamps to the grid", () => {
  assert.deepEqual(slotRange(activity("a", "08:00", "09:00")), { first: 0, last: 3 });
  assert.deepEqual(slotRange(activity("b", "10:10", "10:20")), { first: 8, last: 9 });
  assert.deepEqual(slotRange(activity("c", "07:00", "07:30")), { first: 0, last: 0 });
  assert.deepEqual(slotRange(activity("d", "19:45", "23:00")), { first: 47, last: 47 });
});

test("layoutRows puts activities sharing a quarter-hour row in separate lanes", () => {
  const { placed, laneCount } = layoutRows([activity("a", "10:00", "10:10"), activity("b", "10:10", "10:30"), activity("c", "11:00", "11:30")]);
  assert.equal(laneCount, 2);
  const lane = Object.fromEntries(placed.map((item) => [item.activity.id, item.lane]));
  assert.notEqual(lane.a, lane.b);
  assert.equal(lane.c, 0);
});

test("buildPlanningWorkbook writes a week list and one grid per day, filtered by Voir comme", async () => {
  const programme = {
    columns: [{ id: "c1", name: "Entrée", groups: null }],
    activities: [
      activity("Briefing", "09:00", "09:30", { groups: { all: ["vol", "org"], except: [], ids: [] } }),
      activity("Montage", "09:00", "10:00", { groups: { all: [], except: [], ids: ["v:x"] } }),
      activity("Accueil", "", "", { allDay: true, groups: { all: [], except: [], ids: ["v:y"] } }),
    ],
  };
  const days = [{ key: "sunday", title: "Dimanche 17 janv.", programme, trackEntries: [{ time: "14:00", label: "W 60m" }] }];
  const workbook = buildPlanningWorkbook(ExcelJS, { days, categories: undefined, catalogue: buildGroupCatalogue([], []), year: 2027 });
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ["Semaine", "Dimanche 17 janv."]);
  assert.equal(workbook.getWorksheet("Semaine").rowCount, 5); // titre + en-tête + 3 activités
  const grid = workbook.getWorksheet("Dimanche 17 janv.");
  assert.equal(grid.getCell(2, 2).value, "Programme piste");
  assert.equal(grid.getCell(2, 3).value, "Entrée");
  assert.match(String(grid.getCell(4 + 4, 3).value), /Briefing|Montage/);
  await workbook.xlsx.writeBuffer();

  const filtered = buildPlanningWorkbook(ExcelJS, { days, catalogue: buildGroupCatalogue([], []), viewAs: "v:x", viewLabel: "X", year: 2027 });
  assert.equal(filtered.getWorksheet("Semaine").rowCount, 4); // Briefing (tout le monde) + Montage
});
