// Feedback live (/feedback → écran TV /feedback/tv) : découpage des réponses
// en mots, petits mots ignorés, mots interdits (modération auto) et placement
// du nuage de mots. Fonctions pures, testées dans tests/live-feedback-words.test.js.

export const FEEDBACK_MAX_LENGTH = 60;

// Petits mots sans intérêt dans un nuage (EN / FR / DE / LU).
const STOP_WORDS = new Set(`
the a an and or but of to in on at for with is was were are be been being very really so too more less much many my our your we you it its this that these those than then there here have had has do did just also not no yes all from by as into about would could should will can please thank thanks near between get got make made some any lot lots im it's
les le la l des de du d un une et ou en à a au aux pour par avec est était étaient sont été très trop plus moins mais pas ne qui que quoi ce cet cette ces c il ils elle elles on nous vous je j y se sa son ses leur leurs mon ma mes ton ta tes dans sur sous comme tout tous toute toutes bien aussi fait faire être avoir merci svp peu
der die das den dem des ein eine einen einem einer und oder zu im in am an auf für mit ist war waren sind sehr mehr weniger aber nicht kein keine es wir ich sie er man auch noch nur so wie bei vom zum zur von aus dass als bitte danke
an den d' dat de déi en een eng ass war si mir ech och net vill méi ze fir mat um op
`.split(/\s+/).filter(Boolean));

// Mots interdits : une réponse qui en contient un ne s'affiche jamais sur la
// TV (mode auto). Liste de départ EN / FR / DE / LU : insultes et grossièretés
// seulement. Une critique (« nul », « bad », « schlecht ») reste affichée : c'est
// justement du feedback. On peut ajouter des mots depuis Durabilité › Modération.
export const BLOCKED_WORDS = [
  // EN
  "fuck", "fucking", "fucked", "shit", "shitty", "bullshit", "bitch", "bastard", "asshole", "dick", "cock", "pussy", "cunt", "whore", "slut", "wanker", "twat", "retard", "retarded", "nigger", "nigga", "faggot", "fag", "idiot", "idiots", "moron", "nazi", "hitler",
  // FR
  "merde", "merdique", "putain", "pute", "salope", "salaud", "connard", "connards", "connasse", "con", "conne", "enculé", "encule", "enculer", "bite", "couille", "couilles", "nique", "niquer", "fdp", "ntm", "pédé", "chier", "débile", "abruti", "abrutis", "crétin", "crétins", "negro", "bougnoule",
  // DE
  "scheiße", "scheisse", "scheiss", "scheiß", "arsch", "arschloch", "fotze", "hure", "wichser", "fick", "ficken", "schlampe", "missgeburt", "spast", "schwuchtel", "idioten", "kacke",
  // LU
  "schäiss", "schäissdreck", "dreckskäerl", "houerekand", "houer", "schlamp",
];

export function normalizeWord(word) {
  return String(word || "").toLowerCase().trim();
}

// Mots d'une réponse, en minuscules, sans ponctuation ni petits mots.
export function tokenizeFeedback(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/[\s']+/)
    .map((word) => word.replace(/^-+|-+$/g, ""))
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word) && !/^\d+$/.test(word));
}

function allWords(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/[\s'-]+/)
    .filter(Boolean);
}

export function isBlockedFeedback(text, extraWords = []) {
  const blocked = new Set([...BLOCKED_WORDS, ...extraWords.map(normalizeWord)].filter(Boolean));
  const words = allWords(text);
  if (words.some((word) => blocked.has(word))) return true;
  // Mots collés ou allongés (« merdeee », « fuuuck » non, mais « shitshow »
  // oui) : liste courte de mots qu'on ne trouve dans aucun mot normal, pour ne
  // pas bloquer « connexion » à cause de « conne ».
  const squashed = String(text || "").toLowerCase().replace(/[^\p{L}]/gu, "");
  return SUBSTRING_WORDS.some((word) => squashed.includes(word));
}

const SUBSTRING_WORDS = ["merde", "fuck", "shit", "putain", "connard", "salope", "enculé", "encule", "nigger", "scheiss", "scheiße", "arschloch", "fotze", "wichser", "schäiss"];

// Nombre de réponses qui contiennent chaque mot : [[mot, n], …], du plus cité
// au moins cité. Un mot répété dans la même réponse compte une fois.
export function countFeedbackWords(items = [], hiddenWords = []) {
  const hidden = new Set(hiddenWords.map(normalizeWord));
  const counts = new Map();
  for (const item of items) {
    for (const word of new Set(tokenizeFeedback(item?.text))) {
      if (hidden.has(word)) continue;
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function wordColorIndex(word, paletteSize) {
  let hash = 7;
  for (const char of String(word)) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash % paletteSize;
}

/**
 * Place les mots en spirale autour du centre, du plus cité au moins cité.
 * measure(word, fontSize) → largeur en px. Renvoie [{ word, count, x, y, size }]
 * (x, y = centre du mot). Les mots qui ne tiennent plus sont laissés de côté.
 */
export function layoutWordCloud(words, { width, height, measure, minSize = 20, maxSize = 84, maxWords = 70 }) {
  const list = words.slice(0, maxWords);
  const top = list[0]?.[1] || 1;
  const placed = [];
  const result = [];
  for (const [word, count] of list) {
    const size = Math.round(minSize + (count / top) ** 0.8 * (maxSize - minSize));
    const boxWidth = measure(word, size) + 14;
    const boxHeight = size * 1.05 + 6;
    let spot = null;
    for (let t = 0; t < 1000; t += 0.17) {
      const radius = 3.2 * t;
      const x = width / 2 + radius * Math.cos(t) * 1.55;
      const y = height / 2 + radius * Math.sin(t);
      if (radius > width) break;
      const box = { left: x - boxWidth / 2, right: x + boxWidth / 2, top: y - boxHeight / 2, bottom: y + boxHeight / 2 };
      if (box.left < 0 || box.right > width || box.top < 0 || box.bottom > height) continue;
      const overlaps = placed.some((other) => !(box.right < other.left || box.left > other.right || box.bottom < other.top || box.top > other.bottom));
      if (!overlaps) {
        spot = { x, y, box };
        break;
      }
    }
    if (!spot) continue;
    placed.push(spot.box);
    result.push({ word, count, x: spot.x, y: spot.y, size });
  }
  return result;
}
