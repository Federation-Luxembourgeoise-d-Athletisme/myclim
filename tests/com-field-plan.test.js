import test from "node:test";
import assert from "node:assert/strict";
import raw from "../src/data/communicationPlan2027.json" with { type: "json" };
import {
  buildFieldTimeline,
  findFieldConflicts,
  groupForPlanning,
  importFieldPlan,
  normalizeFieldTask,
  summarizeByPerson,
} from "../src/app/communication/com-field-plan.js";

test("import merges per-person rows and applies the Sunday decisions", () => {
  const { tasks, ideas, fixes } = importFieldPlan(raw, { editionYear: 2027 });
  assert.ok(tasks.length < raw.plan.length);
  assert.equal(ideas.length, raw.ideas.length);
  const arrival = tasks.find((task) => task.day === "sunday" && /^team arrival/i.test(task.title));
  assert.equal(arrival.start, "08:00");
  const edit = tasks.find((task) => task.day === "sunday" && /^edit and post the remaining/i.test(task.title));
  assert.equal(edit.end, "09:45");
  assert.ok(tasks.every((task) => !task.end || task.end > task.start));
  assert.ok(fixes.length >= 3);
  assert.ok(tasks.some((task) => task.people.includes("Mathias Spick")));
  assert.equal(new Set(tasks.map((task) => task.importId)).size, tasks.length);
});

test("conflicts ignore Everyone and catch double bookings", () => {
  const a = normalizeFieldTask({ id: "a", day: "friday", start: "10:00", end: "11:00", title: "A", people: ["Salma", "Everyone"] });
  const b = normalizeFieldTask({ id: "b", day: "friday", start: "10:30", end: "12:00", title: "B", people: ["Salma"] });
  const c = normalizeFieldTask({ id: "c", day: "friday", start: "10:30", end: "12:00", title: "C", people: ["Everyone"] });
  const conflicts = findFieldConflicts([a, b, c]);
  assert.deepEqual(conflicts.get("a")[0].people, ["Salma"]);
  assert.equal(conflicts.has("c"), false);
  const timeline = buildFieldTimeline([a, b, c], "friday");
  assert.ok(timeline.conflicts.has("Salma|630"));
  assert.equal(timeline.people.at(-1), "Everyone");
  assert.equal(summarizeByPerson([a, b]).find((row) => row.name === "Salma").minutes, 150);
});

test("planning blocks group tasks sharing a slot", () => {
  const tasks = ["X: one", "X: two"].map((title, index) =>
    normalizeFieldTask({ id: String(index), day: "saturday", start: "16:30", end: "18:30", title, people: ["Louis"] }),
  );
  const blocks = groupForPlanning(tasks, "saturday");
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].title, "X · 2 tâches");
});
