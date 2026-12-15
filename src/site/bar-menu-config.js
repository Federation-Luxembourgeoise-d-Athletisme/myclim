// Menu de la buvette (/menu, lié à la page liens /links).
// Réglages éditables dans siteContent/barMenu (admin : Accès & jour J → Menu buvette).
// Le contenu par défaut reprend les 8 affiches A0 2027 de la buvette (14/12/2026).
// Logique pure, testée dans tests/bar-menu-config.test.js.

const BAR_MENU_DOC_ID = "barMenu";

function L(en, fr) {
  return { en, fr };
}

const BAR_MENU_CATEGORIES = [
  { key: "hot", group: "food", label: L("Hot snacks", "Snacks chauds") },
  { key: "salads", group: "food", label: L("Salads", "Salades") },
  { key: "savoury", group: "food", label: L("Savoury", "Salé") },
  { key: "sweet", group: "food", label: L("Sweet", "Sucré") },
  { key: "softs", group: "drinks", label: L("Soft drinks", "Softs") },
  { key: "water", group: "drinks", label: L("Water", "Eaux") },
  { key: "juice", group: "drinks", label: L("Fruit juice", "Jus de fruits") },
  { key: "coffee", group: "drinks", label: L("Coffee", "Café") },
  { key: "alcohol", group: "drinks", label: L("Beer & crémant", "Bière et crémant") },
  { key: "deposit", group: "drinks", label: L("Deposit on cups", "Consigne des verres") },
];

const BAR_MENU_GROUPS = [
  { key: "food", label: L("Food", "À manger") },
  { key: "drinks", label: L("Drinks", "À boire") },
];

// Numéros du règlement (UE) n° 1169/2011, comme sur les affiches.
const ALLERGENS = {
  1: L("gluten", "gluten"),
  2: L("crustaceans", "crustacés"),
  3: L("eggs", "œufs"),
  4: L("fish", "poisson"),
  5: L("peanuts", "arachides"),
  6: L("soya", "soja"),
  7: L("milk", "lait"),
  8: L("nuts", "fruits à coque"),
  9: L("celery", "céleri"),
  10: L("mustard", "moutarde"),
  11: L("sesame", "sésame"),
  12: L("sulphites", "sulfites"),
  13: L("lupin", "lupin"),
  14: L("molluscs", "mollusques"),
};

// Allergènes non communiqués par le fournisseur : la page invite à demander au stand.
const ASK_ALLERGENS = "?";

const BAR_MENU_STATUSES = ["available", "soldOut", "hidden"];
const BAR_MENU_DIETS = ["", "vegetarian", "vegan"];

// Produits luxembourgeois : les chips portent le drapeau « 100% luxembourgeois »
// sur la carte de la Coque ; eaux, jus de pomme et crémant d'après leur origine ; bières : Diekirch (Margot, 15/12/2026).
const LOCAL_ITEM_IDS = ["chips-salt", "chips-paprika", "viva", "rosport", "apple-juice", "beer", "beer-free", "cremant"];

function item(id, category, en, fr, price, allergens = "", diet = "") {
  return { id, category, name: L(en, fr), price, allergens, diet, local: LOCAL_ITEM_IDS.includes(id), status: "available" };
}

const DEFAULT_BAR_MENU = {
  note: L("", ""),
  items: [
    item("hot-dog", "hot", "Hot dog", "Hot-dog", 4.5, "1, 6, 10"),
    item("pizza-mozzarella", "hot", "Pizza mozzarella", "Pizza mozzarella", 4.5, "1, 7", "vegetarian"),
    item("pizza-salami", "hot", "Pizza salami", "Pizza salami", 4.5, "1, 3, 6, 7, 8, 10, 11"),
    item("pizza-ham-cheese", "hot", "Pizza ham / cheese", "Pizza jambon / fromage", 4.5, "1, 6, 7, 10"),
    item("salad-feta", "salads", "Feta & lentil salad", "Salade feta et lentilles", 11, ASK_ALLERGENS, "vegetarian"),
    item("veggie-bowl", "salads", "Veggie bowl", "Veggie bowl", 11, ASK_ALLERGENS, "vegan"),
    item("salad-caesar", "salads", "Caesar salad", "Salade Caesar", 11, ASK_ALLERGENS),
    item("chips-salt", "savoury", "Let'z Chips salt", "Let'z Chips sel", 2),
    item("chips-paprika", "savoury", "Let'z Chips paprika", "Let'z Chips paprika", 2),
    item("bretzel", "savoury", "Large pretzel", "Grand bretzel", 2.5, "1, 3, 6, 7, 8"),
    item("muffin", "sweet", "Chocolate muffin", "Muffin au chocolat", 2, "1, 3, 6, 7"),
    item("donut", "sweet", "Donut", "Donut", 2, "1, 6, 7, 8"),
    item("chocolate-milk", "sweet", "Double milk chocolate", "Chocolat double lait", 2, "6, 7"),
    item("chocolate-hazelnut", "sweet", "Hazelnut chocolate", "Chocolat aux noisettes", 2, "6, 7, 8"),
    item("fruit-salad", "sweet", "Fruit salad", "Salade de fruits", 2.5),
    item("coca-cola", "softs", "Coca-Cola", "Coca-Cola", 3.5),
    item("coca-cola-zero", "softs", "Coca-Cola Zero", "Coca-Cola Zero", 3.5),
    item("fanta", "softs", "Fanta", "Fanta", 3.5),
    item("sprite", "softs", "Sprite", "Sprite", 3.5),
    item("aquarius-orange", "softs", "Aquarius Orange", "Aquarius Orange", 4),
    item("aquarius-citron", "softs", "Aquarius Lemon", "Aquarius Citron", 4),
    item("aquarius-red-peach", "softs", "Aquarius Red Peach", "Aquarius Red Peach", 4),
    item("aquarius-blue-berry", "softs", "Aquarius Blue Berry", "Aquarius Blue Berry", 4),
    item("viva", "water", "Viva water", "Eau Viva", 2.5),
    item("rosport", "water", "Rosport water", "Eau Rosport", 2.5),
    item("orange-juice", "juice", "Orange juice", "Jus d'orange", 3.5),
    item("multivitamin-juice", "juice", "Multivitamin juice", "Jus multivitamines", 3.5),
    item("apple-juice", "juice", "Luxembourgish apple juice", "Jus de pomme luxembourgeois", 3.5),
    item("coffee", "coffee", "Lavazza coffee", "Café Lavazza", 2),
    item("beer", "alcohol", "Diekirch beer", "Bière Diekirch", 4, ASK_ALLERGENS),
    item("beer-free", "alcohol", "Diekirch alcohol-free beer", "Bière Diekirch sans alcool", 4, ASK_ALLERGENS),
    item("cremant", "alcohol", "Crémant Spirit of Schengen", "Crémant Spirit of Schengen", 4.5, "12"),
    item("deposit-cup", "deposit", "Cup", "Gobelet", 1),
    item("deposit-flute", "deposit", "Champagne flute", "Flûte", 2),
  ],
};

function text(value) {
  return String(value ?? "").trim();
}

function localized(value) {
  return { en: text(value?.en), fr: text(value?.fr) };
}

// « 4,50 », « 4.5 » ou 4.5 → 4.5 ; null si le prix est vide ou illisible.
function parsePrice(value) {
  const raw = text(value).replace(",", ".");
  if (!raw) return null;
  const price = Number(raw);
  return Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : null;
}

// « 1A, 1B, 7, 6 » → [1, 6, 7]. Les sous-numéros (1a, 7b) du fournisseur
// n'ont pas de légende : on garde l'allergène principal.
function parseAllergens(value) {
  const codes = (text(value).match(/\d+/g) || []).map(Number).filter((code) => ALLERGENS[code]);
  return [...new Set(codes)].sort((left, right) => left - right);
}

function normalizeBarMenu(stored) {
  const source = stored && typeof stored === "object" ? stored : {};
  const items = Array.isArray(source.items) ? source.items : DEFAULT_BAR_MENU.items;
  return {
    note: localized(source.note),
    items: items
      .filter((entry) => entry && text(entry.id))
      .map((entry) => ({
        id: text(entry.id),
        category: BAR_MENU_CATEGORIES.some((category) => category.key === entry.category) ? entry.category : "savoury",
        name: localized(entry.name),
        price: parsePrice(entry.price),
        allergens: text(entry.allergens),
        diet: BAR_MENU_DIETS.includes(entry.diet) ? entry.diet : "",
        local: entry.local === true,
        status: BAR_MENU_STATUSES.includes(entry.status) ? entry.status : "available",
      })),
  };
}

// Menu tel qu'affiché au public : groupes → catégories → articles, sans les
// articles masqués, sans nom ou sans prix.
function buildPublicMenu(menu) {
  const visible = menu.items.filter((entry) => entry.status !== "hidden" && entry.price !== null && (entry.name.en || entry.name.fr));
  return BAR_MENU_GROUPS.map((group) => ({
    ...group,
    categories: BAR_MENU_CATEGORIES.filter((category) => category.group === group.key)
      .map((category) => ({ ...category, items: visible.filter((entry) => entry.category === category.key) }))
      .filter((category) => category.items.length),
  })).filter((group) => group.categories.length);
}

// Enregistrement du brouillon : la disponibilité vient toujours de la version
// en ligne, pour ne pas annuler un « Épuisé » cliqué entre-temps par quelqu'un d'autre.
function mergeLiveStatuses(draft, live) {
  const statuses = new Map(live.items.map((entry) => [entry.id, entry.status]));
  return { ...draft, items: draft.items.map((entry) => ({ ...entry, status: statuses.get(entry.id) || entry.status })) };
}

function formatPrice(price, language) {
  return new Intl.NumberFormat(language === "fr" ? "fr-FR" : "en-IE", { style: "currency", currency: "EUR" }).format(price);
}

export {
  ALLERGENS,
  ASK_ALLERGENS,
  BAR_MENU_CATEGORIES,
  BAR_MENU_DOC_ID,
  DEFAULT_BAR_MENU,
  buildPublicMenu,
  formatPrice,
  mergeLiveStatuses,
  normalizeBarMenu,
  parseAllergens,
  parsePrice,
};
