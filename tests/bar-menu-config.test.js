import test from "node:test";
import assert from "node:assert/strict";

import { buildPublicMenu, mergeLiveStatuses, normalizeBarMenu, parseAllergens, parsePrice } from "../src/site/bar-menu-config.js";

test("the default menu matches the 2027 posters", () => {
  const menu = normalizeBarMenu();
  const price = (id) => menu.items.find((entry) => entry.id === id).price;
  assert.equal(menu.items.length, 34);
  assert.equal(new Set(menu.items.map((entry) => entry.id)).size, 34);
  assert.equal(price("hot-dog"), 4.5);
  assert.equal(price("fruit-salad"), 2.5);
  assert.equal(price("chocolate-hazelnut"), 2);
  assert.equal(price("bretzel"), 2.5);
});

test("local products keep their label only when set", () => {
  const local = normalizeBarMenu().items.filter((entry) => entry.local).map((entry) => entry.id);
  assert.deepEqual(local, ["chips-salt", "chips-paprika", "viva", "rosport", "apple-juice", "beer", "beer-free", "cremant"]);
  assert.equal(normalizeBarMenu({ items: [{ id: "a", name: { fr: "A" }, price: 1 }] }).items[0].local, false);
});

test("an emptied menu stays empty instead of going back to the default", () => {
  assert.deepEqual(normalizeBarMenu({ items: [] }).items, []);
});

test("parsePrice reads commas and rejects junk", () => {
  assert.equal(parsePrice("4,50"), 4.5);
  assert.equal(parsePrice(0), 0);
  assert.equal(parsePrice(""), null);
  assert.equal(parsePrice("abc"), null);
  assert.equal(parsePrice("-2"), null);
});

test("parseAllergens merges sub-numbers, sorts and drops unknown codes", () => {
  assert.deepEqual(parseAllergens("1A, 1B, 7A, 7B, 6, 10"), [1, 6, 7, 10]);
  assert.deepEqual(parseAllergens("99"), []);
  assert.deepEqual(parseAllergens("?"), []);
});

test("buildPublicMenu keeps sold-out items and drops hidden or unpriced ones", () => {
  const menu = normalizeBarMenu({
    items: [
      { id: "a", category: "hot", name: { fr: "A" }, price: 1, status: "soldOut" },
      { id: "b", category: "hot", name: { fr: "B" }, price: 1, status: "hidden" },
      { id: "c", category: "softs", name: { fr: "C" }, price: "" },
    ],
  });
  const groups = buildPublicMenu(menu);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].categories[0].items.map((entry) => entry.id), ["a"]);
});

test("saving a draft does not undo a sold-out set meanwhile", () => {
  const draft = { items: [{ id: "a", status: "available", price: 2 }, { id: "new", status: "hidden" }] };
  const merged = mergeLiveStatuses(draft, { items: [{ id: "a", status: "soldOut", price: 1 }] });
  assert.deepEqual(merged.items, [{ id: "a", status: "soldOut", price: 2 }, { id: "new", status: "hidden" }]);
});
