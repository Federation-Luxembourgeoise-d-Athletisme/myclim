import { ALLERGENS, ASK_ALLERGENS, buildPublicMenu, formatPrice, parseAllergens } from "./bar-menu-config";
import { useLinksLanguage } from "./links-language";
import { useBarMenu } from "./site-hooks";
import "./site-links.css";
import "./site-bar-menu.css";

// Menu de la buvette pour le public (/menu), ouvert depuis la page liens.

const COPY = {
  fr: {
    title: "Buvette",
    subtitle: "Le menu du meeting",
    back: "‹ Page liens",
    soldOut: "Épuisé",
    allergens: "Allergènes :",
    ask: "demande au stand",
    local: "Local",
    localNote: "Local : produit luxembourgeois.",
    vegetarian: "Végétarien",
    vegan: "Vegan",
    allergensTitle: "Allergènes",
    allergensNote:
      "Nos préparations peuvent contenir involontairement des traces d'allergènes. Un article sans mention n'est pas garanti sans allergènes : en cas d'allergie, demande au stand.",
    allergensRule: "Numéros du règlement (UE) n° 1169/2011 :",
    empty: "Le menu arrive bientôt.",
  },
  en: {
    title: "Food & drinks",
    subtitle: "The meeting bar menu",
    back: "‹ Links page",
    soldOut: "Sold out",
    allergens: "Allergens:",
    ask: "please ask at the bar",
    local: "Local",
    localNote: "Local: made in Luxembourg.",
    vegetarian: "Vegetarian",
    vegan: "Vegan",
    allergensTitle: "Allergens",
    allergensNote:
      "Our food may unintentionally contain traces of allergens. An item with no allergen listed is not guaranteed to be allergen-free: if you have an allergy, please ask at the bar.",
    allergensRule: "Numbers from Regulation (EU) No 1169/2011:",
    empty: "The menu is coming soon.",
  },
};

function allergenText(value, language, copy) {
  const codes = parseAllergens(value);
  if (codes.length) return `${copy.allergens} ${codes.map((code) => `${ALLERGENS[code][language]}\u00a0(${code})`).join(", ")}`;
  return value === ASK_ALLERGENS ? `${copy.allergens} ${copy.ask}` : "";
}

export function SiteBarMenu() {
  const [language, setLanguage] = useLinksLanguage();
  const { menu, loading } = useBarMenu();
  const copy = COPY[language];
  const pick = (value) => value?.[language] || value?.fr || value?.en || "";
  const groups = loading ? [] : buildPublicMenu(menu);
  const note = pick(menu.note);
  const hasLocal = groups.some((group) => group.categories.some((category) => category.items.some((entry) => entry.local)));

  return (
    <div className="lk-page">
      <div className="lk-phone">
        <header className="lk-header bm-header">
          <div className="lk-header__top">
            <a className="bm-back" href="/links">{copy.back}</a>
            <div className="lk-lang" role="group" aria-label="Langue / Language">
              {["fr", "en"].map((code) => (
                <button
                  key={code}
                  type="button"
                  className={language === code ? "is-active" : ""}
                  aria-pressed={language === code}
                  onClick={() => setLanguage(code)}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div className="lk-brand">
            <h1>{copy.title}</h1>
            <p>{copy.subtitle}</p>
          </div>
        </header>

        <main className="lk-main">
          {note ? <p className="lk-card bm-note">{note}</p> : null}
          {groups.length > 1 ? (
            <nav className="bm-jump">
              {groups.map((group) => <a key={group.key} href={`#${group.key}`}>{pick(group.label)}</a>)}
            </nav>
          ) : null}
          {!loading && !groups.length ? <p className="lk-card bm-note">{copy.empty}</p> : null}

          {groups.map((group) => (
            <section key={group.key} id={group.key} className="bm-group">
              <h2>{pick(group.label)}</h2>
              {group.categories.map((category) => (
                <div key={category.key} className="lk-card bm-category">
                  <h3>{pick(category.label)}</h3>
                  <ul>
                    {category.items.map((entry) => {
                      const soldOut = entry.status === "soldOut";
                      const allergens = allergenText(entry.allergens, language, copy);
                      return (
                        <li key={entry.id} className={soldOut ? "is-sold-out" : ""}>
                          <span className="bm-item">
                            <b>{pick(entry.name)}</b>
                            {entry.local ? <em className="bm-local">{copy.local}</em> : null}
                            {entry.diet ? <em>{copy[entry.diet]}</em> : null}
                            {allergens ? <small>{allergens}</small> : null}
                          </span>
                          <span className="bm-price">
                            <span>{formatPrice(entry.price, language)}</span>
                            {soldOut ? <strong>{copy.soldOut}</strong> : null}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </section>
          ))}

          {hasLocal ? <p className="bm-legend">{copy.localNote}</p> : null}
          {groups.length ? (
            <section className="bm-allergens">
              <h2>{copy.allergensTitle}</h2>
              <p>{copy.allergensNote}</p>
              <p>
                {copy.allergensRule} {Object.entries(ALLERGENS).map(([code, name]) => `${code} ${name[language]}`).join(", ")}.
              </p>
            </section>
          ) : null}
        </main>
      </div>
    </div>
  );
}
