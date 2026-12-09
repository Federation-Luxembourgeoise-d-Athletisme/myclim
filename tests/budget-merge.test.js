import test from "node:test";
import assert from "node:assert/strict";
import { buildHistoryChanges, mergeBudgetDraft } from "../src/app/budget-merge.js";

function row(id, extra = {}) {
  return { id, rowNumber: 0, section: "Divers", label: id, side: "expense", currentForecast: 100, currentActual: null, comment: "", ...extra };
}

function budget(expenses, revenues = []) {
  const number = (rows) => rows.map((item, index) => ({ ...item, rowNumber: index + 1 }));
  return { editionId: "2027", title: "Budget 2027", expenses: number(expenses), revenues: number(revenues) };
}

test("a stale draft no longer erases an amount saved elsewhere", () => {
  // Cas du 09/12/2026 : réalisé EuroDNS saisi ailleurs, puis une ligne ajoutée
  // depuis un onglet ouvert avant.
  const base = budget([row("a"), row("domain")]);
  const latest = budget([row("a"), row("domain", { currentActual: 45.63 })]);
  const draft = budget([row("a"), row("essentiel", { section: "Communication", currentForecast: 3000 }), row("domain")]);

  const merged = mergeBudgetDraft(base, draft, latest);

  assert.deepEqual(merged.expenses.map((item) => item.id), ["a", "essentiel", "domain"]);
  assert.equal(merged.expenses.find((item) => item.id === "domain").currentActual, 45.63);
  assert.equal(merged.expenses.find((item) => item.id === "essentiel").currentForecast, 3000);
  assert.deepEqual(merged.expenses.map((item) => item.rowNumber), [1, 2, 3]);
});

test("own field changes win, untouched fields keep the latest value", () => {
  const base = budget([row("a", { comment: "old" })]);
  const latest = budget([row("a", { comment: "old", currentActual: 10 })]);
  const draft = budget([row("a", { comment: "new" })]);

  const [merged] = mergeBudgetDraft(base, draft, latest).expenses;
  assert.equal(merged.comment, "new");
  assert.equal(merged.currentActual, 10);
});

test("rows deleted by the user stay deleted, rows added elsewhere are kept in place", () => {
  const base = budget([row("a"), row("b"), row("c")]);
  const latest = budget([row("a"), row("x"), row("b"), row("c")]);
  const draft = budget([row("a"), row("c")]);

  assert.deepEqual(mergeBudgetDraft(base, draft, latest).expenses.map((item) => item.id), ["a", "x", "c"]);
});

test("history drops automatic renumbering and flags only the moved row", () => {
  const before = budget([row("a"), row("b"), row("c"), row("d")]);
  const after = budget([row("a"), row("c"), row("d"), row("b")]);
  const changes = [
    { rowId: "b", field: "rowNumber", before: 2, after: 4 },
    { rowId: "c", field: "rowNumber", before: 3, after: 2 },
    { rowId: "d", field: "rowNumber", before: 4, after: 3 },
  ];

  const history = buildHistoryChanges(before, after, changes);
  assert.deepEqual(history.map((change) => [change.rowId, change.field]), [["b", "moved"]]);
});

test("an inserted row produces no renumbering noise", () => {
  const before = budget([row("a"), row("b")]);
  const after = budget([row("a"), row("new"), row("b")]);
  const changes = [
    { rowId: "new", field: "created", before: null, after: "new" },
    { rowId: "b", field: "rowNumber", before: 2, after: 3 },
  ];

  assert.deepEqual(buildHistoryChanges(before, after, changes).map((change) => change.field), ["created"]);
});
