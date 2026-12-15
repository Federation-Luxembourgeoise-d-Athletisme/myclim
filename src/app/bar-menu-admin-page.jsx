import { useEffect, useState } from "react";
import { ASK_ALLERGENS, BAR_MENU_CATEGORIES, normalizeBarMenu, parseAllergens, parsePrice } from "../site/bar-menu-config";
import { saveBarMenu, setBarMenuItemStatus, useBarMenu } from "../site/site-hooks";
import { useUnsavedChangesGuard } from "./unsaved-changes-guard";
import { useTr } from "./use-tr";
import "./bar-menu-admin.css";

// Menu de la buvette (page publique /menu). Les prix et les noms passent par
// « Enregistrer » ; la disponibilité (Épuisé) est en ligne dès le clic.

function toDraft(menu) {
  return { ...menu, items: menu.items.map((entry) => ({ ...entry, price: entry.price === null ? "" : entry.price.toFixed(2) })) };
}

function BarMenuAdminPage({ Panel }) {
  const tr = useTr();
  const { menu, loading, error } = useBarMenu();
  // null : pas de modification en cours, l'écran suit la version en ligne.
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const shown = draft || toDraft(menu);
  const liveStatus = new Map(menu.items.map((entry) => [entry.id, entry.status]));
  const soldOutCount = menu.items.filter((entry) => entry.status === "soldOut").length;

  useUnsavedChangesGuard(
    Boolean(draft),
    tr("Le menu de la buvette n'est pas enregistré. Quitter la page ?", "The bar menu is not saved. Leave the page?"),
  );

  useEffect(() => {
    if (message?.type !== "ok") return undefined;
    const timer = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  if (loading || error) {
    return (
      <Panel title={tr("Menu buvette", "Bar menu")}>
        <p className={error ? "form-error" : "panel-note"}>
          {error ? tr("Menu impossible à charger. Recharge la page.", "The menu could not be loaded. Reload the page.") : tr("Chargement…", "Loading…")}
        </p>
      </Panel>
    );
  }

  function change(updater) {
    setMessage(null);
    setDraft((current) => updater(current || toDraft(menu)));
  }

  function updateItem(id, patch) {
    change((current) => ({ ...current, items: current.items.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)) }));
  }

  function updateNote(language, value) {
    change((current) => ({ ...current, note: { ...current.note, [language]: value } }));
  }

  function addItem(category) {
    const id = `item-${Date.now().toString(36)}`;
    change((current) => ({
      ...current,
      items: [...current.items, { id, category, name: { fr: "", en: "" }, price: "", allergens: "", diet: "", local: false, status: "available" }],
    }));
  }

  function removeItem(id) {
    change((current) => ({ ...current, items: current.items.filter((entry) => entry.id !== id) }));
  }

  async function handleStatus(id, status) {
    // Ligne ajoutée, pas encore enregistrée : rien à changer en ligne.
    if (!liveStatus.has(id)) {
      updateItem(id, { status });
      return;
    }
    setMessage(null);
    try {
      await setBarMenuItemStatus(id, status);
    } catch (statusError) {
      console.error("Bar menu status failed", statusError);
      setMessage({ type: "error", text: tr("Changement impossible. Vérifie ta connexion.", "Change failed. Check your connection.") });
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    if (!draft) return;
    const invalid = draft.items.find((entry) => !(entry.name.fr.trim() || entry.name.en.trim()) || parsePrice(entry.price) === null);
    if (invalid) {
      const name = invalid.name.fr || invalid.name.en || tr("une ligne sans nom", "a line with no name");
      setMessage({ type: "error", text: tr(`Nom ou prix manquant : ${name}.`, `Missing name or price: ${name}.`) });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await saveBarMenu(normalizeBarMenu(draft));
      setDraft(null);
      setMessage({ type: "ok", text: tr("Menu enregistré, il est en ligne.", "Menu saved, it is online.") });
    } catch (saveError) {
      console.error("Bar menu save failed", saveError);
      setMessage({
        type: "error",
        text: tr("Enregistrement impossible. Vérifie ta connexion et tes droits.", "Could not save. Check your connection and access rights."),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="bar-menu-admin">
      <Panel
        title={tr("Menu buvette", "Bar menu")}
        subtitle={tr(
          "La page publique /menu, liée à la page liens. La disponibilité change en ligne dès le clic, le reste avec « Enregistrer ».",
          "The public /menu page, linked from the links page. Availability goes live on click, everything else with “Save”.",
        )}
        actions={
          <a className="button button--secondary button--small" href="/menu" target="_blank" rel="noreferrer">
            {tr("Voir la page", "View page")}
          </a>
        }
      >
        <div className="bma-bar">
          <span>
            <b>{menu.items.length}</b> {tr("articles", "items")}, <b>{soldOutCount}</b> {tr("épuisé(s)", "sold out")}
          </span>
          {message ? <span role="status" className={message.type === "ok" ? "bma-ok" : "bma-error"}>{message.text}</span> : null}
          <span className="bma-bar__actions">
            {draft ? (
              <button type="button" className="bma-btn" disabled={saving} onClick={() => { setDraft(null); setMessage(null); }}>
                {tr("Annuler", "Cancel")}
              </button>
            ) : null}
            <button type="submit" className="bma-btn bma-btn--primary" disabled={!draft || saving}>
              {saving ? tr("Enregistrement…", "Saving…") : tr("Enregistrer", "Save")}
            </button>
          </span>
        </div>

        <div className="bma-note">
          <label>
            {tr("Message en haut du menu (FR)", "Message above the menu (FR)")}
            <input value={shown.note.fr} onChange={(event) => updateNote("fr", event.target.value)} />
          </label>
          <label>
            {tr("Message en haut du menu (EN)", "Message above the menu (EN)")}
            <input value={shown.note.en} onChange={(event) => updateNote("en", event.target.value)} />
          </label>
        </div>

        <div className="bma-scroll">
          <table>
            <thead>
              <tr>
                <th>{tr("Nom (FR)", "Name (FR)")}</th>
                <th>{tr("Nom (EN)", "Name (EN)")}</th>
                <th>{tr("Prix (€)", "Price (€)")}</th>
                <th title={tr("Numéros 1 à 14, ou ? pour « demande au stand »", "Numbers 1 to 14, or ? for “please ask at the bar”")}>
                  {tr("Allergènes (n° ou ?)", "Allergens (no. or ?)")}
                </th>
                <th>{tr("Régime", "Diet")}</th>
                <th title={tr("Produit luxembourgeois", "Made in Luxembourg")}>Local</th>
                <th>{tr("Disponibilité", "Availability")}</th>
                <th />
              </tr>
            </thead>
            {BAR_MENU_CATEGORIES.map((category) => (
              <tbody key={category.key}>
                <tr className="bma-category">
                  <th colSpan={8} scope="rowgroup">
                    {tr(category.label.fr, category.label.en)}
                    <button type="button" onClick={() => addItem(category.key)}>+ {tr("Ajouter", "Add")}</button>
                  </th>
                </tr>
                {shown.items.filter((entry) => entry.category === category.key).map((entry) => {
                  const status = liveStatus.get(entry.id) || entry.status;
                  const label = entry.name.fr || entry.name.en || tr("nouvel article", "new item");
                  const allergens = entry.allergens.trim();
                  const badAllergens = Boolean(allergens) && allergens !== ASK_ALLERGENS && !parseAllergens(allergens).length;
                  return (
                    <tr key={entry.id} className={`is-${status}`}>
                      <td>
                        <input aria-label={`${label}, FR`} value={entry.name.fr} onChange={(event) => updateItem(entry.id, { name: { ...entry.name, fr: event.target.value } })} />
                      </td>
                      <td>
                        <input aria-label={`${label}, EN`} value={entry.name.en} onChange={(event) => updateItem(entry.id, { name: { ...entry.name, en: event.target.value } })} />
                      </td>
                      <td>
                        <input className="bma-price" inputMode="decimal" aria-label={`${label}, ${tr("prix", "price")}`} value={entry.price} onChange={(event) => updateItem(entry.id, { price: event.target.value })} />
                      </td>
                      <td>
                        <input className="bma-allergens" aria-invalid={badAllergens} aria-label={`${label}, ${tr("allergènes", "allergens")}`} value={entry.allergens} onChange={(event) => updateItem(entry.id, { allergens: event.target.value })} />
                      </td>
                      <td>
                        <select aria-label={`${label}, ${tr("régime", "diet")}`} value={entry.diet} onChange={(event) => updateItem(entry.id, { diet: event.target.value })}>
                          <option value="">–</option>
                          <option value="vegetarian">{tr("Végétarien", "Vegetarian")}</option>
                          <option value="vegan">Vegan</option>
                        </select>
                      </td>
                      <td>
                        <input type="checkbox" aria-label={`${label}, local`} checked={entry.local} onChange={(event) => updateItem(entry.id, { local: event.target.checked })} />
                      </td>
                      <td>
                        <select className="bma-status" aria-label={`${label}, ${tr("disponibilité", "availability")}`} value={status} onChange={(event) => handleStatus(entry.id, event.target.value)}>
                          <option value="available">{tr("En vente", "On sale")}</option>
                          <option value="soldOut">{tr("Épuisé", "Sold out")}</option>
                          <option value="hidden">{tr("Masqué", "Hidden")}</option>
                        </select>
                      </td>
                      <td>
                        <button type="button" className="bma-remove" aria-label={`${tr("Supprimer", "Delete")} ${label}`} onClick={() => removeItem(entry.id)}>
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      </Panel>
    </form>
  );
}

export { BarMenuAdminPage };
