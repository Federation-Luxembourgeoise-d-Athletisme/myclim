import { useState } from "react";
import { isGuideItemVisible, isGuideLink, normalizeVolunteerGuide, VOLUNTEER_GUIDE_SECTIONS } from "../site/volunteer-guide-config";
import { saveVolunteerGuide, useVolunteerGuide } from "../site/volunteer-guide-hooks";
import { useUnsavedChangesGuard } from "./unsaved-changes-guard";
import { useTr } from "./use-tr";
import "./bar-menu-admin.css";
import "./volunteer-guide-admin.css";

// Éditeur du guide des bénévoles (page publique /volunteer-roadbook).

function VolunteerGuideAdminPage(props) {
  const { Panel } = props;
  const tr = useTr();
  const { guide, loading, error } = useVolunteerGuide();
  // null : pas de modification en cours, l'écran suit la version en ligne.
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const shown = draft || guide;
  const published = guide.status === "published";
  const title = tr("Guide des bénévoles", "Volunteer guide");

  useUnsavedChangesGuard(Boolean(draft), tr("Le guide n'est pas enregistré. Quitter la page ?", "The guide is not saved. Leave the page?"));

  if (loading || error) {
    return (
      <Panel title={title}>
        <p className={error ? "form-error" : "panel-note"}>
          {error ? tr("Guide impossible à charger. Recharge la page.", "The guide could not be loaded. Reload the page.") : tr("Chargement…", "Loading…")}
        </p>
      </Panel>
    );
  }

  function changeSection(key, updater) {
    setMessage(null);
    setDraft((current) => {
      const base = current || guide;
      return { ...base, sections: { ...base.sections, [key]: updater(base.sections[key]) } };
    });
  }

  const update = (key, id, patch) => changeSection(key, (items) => items.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));

  function move(key, index, offset) {
    changeSection(key, (items) => {
      const next = [...items];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
  }

  function add(key) {
    const id = `item-${Date.now().toString(36)}`;
    changeSection(key, (items) => [...items, { id, icon: "ℹ️", time: "", link: "", title: { fr: "", en: "" }, text: { fr: "", en: "" } }]);
  }

  async function save(status) {
    const badLink = VOLUNTEER_GUIDE_SECTIONS.flatMap(({ key }) => shown.sections[key]).find((entry) => entry.link.trim() && !isGuideLink(entry.link));
    if (badLink) {
      setMessage({ type: "error", text: tr(`Lien à corriger : ${badLink.title.fr || badLink.title.en}.`, `Link to fix: ${badLink.title.en || badLink.title.fr}.`) });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await saveVolunteerGuide(normalizeVolunteerGuide({ ...shown, status }));
      setDraft(null);
      setMessage({
        type: "ok",
        text: status === "published" ? tr("Enregistré, en ligne.", "Saved, online.") : tr("Enregistré en brouillon.", "Saved as a draft."),
      });
    } catch (saveError) {
      console.error("Volunteer guide save failed", saveError);
      setMessage({ type: "error", text: tr("Enregistrement impossible. Vérifie ta connexion et tes droits.", "Could not save. Check your connection and access rights.") });
    } finally {
      setSaving(false);
    }
  }

  function renderRow(section, entry, index, count) {
    const name = entry.title.fr || entry.title.en || tr("nouvelle ligne", "new line");
    const field = (language, kind) => {
      const label = kind === "title" ? tr("Titre", "Title") : tr("Texte", "Text");
      return {
        value: entry[kind][language],
        placeholder: `${label} ${language.toUpperCase()}`,
        "aria-label": `${name}, ${label} ${language.toUpperCase()}`,
        onChange: (event) => update(section.key, entry.id, { [kind]: { ...entry[kind], [language]: event.target.value } }),
      };
    };
    const sideKey = section.timed ? "time" : "icon";
    return (
      <div key={entry.id} className="vga-row">
        <input
          aria-label={`${name}, ${section.timed ? tr("heure", "time") : tr("icône", "icon")}`}
          value={entry[sideKey]}
          onChange={(event) => update(section.key, entry.id, { [sideKey]: event.target.value })}
        />
        {["fr", "en"].map((language) => (
          <div key={language} className="vga-row__text">
            <input {...field(language, "title")} />
            <textarea rows={Math.max(2, entry.text[language].split("\n").length)} {...field(language, "text")} />
          </div>
        ))}
        <div className="vga-row__end">
          <input
            aria-label={`${name}, ${tr("lien", "link")}`}
            placeholder={tr("Lien (facultatif)", "Link (optional)")}
            value={entry.link}
            onChange={(event) => update(section.key, entry.id, { link: event.target.value })}
          />
          <span>
            <button type="button" className="bma-remove" disabled={index === 0} aria-label={`${tr("Monter", "Move up")} ${name}`} onClick={() => move(section.key, index, -1)}>↑</button>
            <button type="button" className="bma-remove" disabled={index === count - 1} aria-label={`${tr("Descendre", "Move down")} ${name}`} onClick={() => move(section.key, index, 1)}>↓</button>
            <button
              type="button"
              className="bma-remove"
              aria-label={`${tr("Supprimer", "Delete")} ${name}`}
              onClick={() => changeSection(section.key, (list) => list.filter((other) => other.id !== entry.id))}
            >
              ×
            </button>
          </span>
          {isGuideItemVisible(section, entry) ? null : <em>{tr("À compléter : pas affiché", "To complete: not shown")}</em>}
        </div>
      </div>
    );
  }

  return (
    <div className="vga">
      <Panel
        title={title}
        subtitle={tr(
          "La page ouverte par le QR « Volunteer roadbook » des badges. Elle est publique : pas de nom ni de numéro privé. L'équipe et le poste de chacun restent dans « Mes affectations ».",
          "The page opened by the “Volunteer roadbook” badge QR. It is public: no names or private numbers. Each person's team and position stay in “My assignments”.",
        )}
        actions={
          <a className="button button--secondary button--small" href="/volunteer-roadbook?preview=1" target="_blank" rel="noreferrer">
            {tr("Voir la version enregistrée", "View saved version")}
          </a>
        }
      >
        <div className="bma-bar vga-bar">
          <b>{published ? tr("En ligne", "Online") : tr("Brouillon : les bénévoles ne le voient pas encore", "Draft: volunteers can't see it yet")}</b>
          {message ? <span role="status" className={message.type === "ok" ? "bma-ok" : "bma-error"}>{message.text}</span> : null}
          <span className="bma-bar__actions">
            {draft ? (
              <button type="button" className="bma-btn" disabled={saving} onClick={() => { setDraft(null); setMessage(null); }}>
                {tr("Annuler", "Cancel")}
              </button>
            ) : null}
            <button type="button" className="bma-btn" disabled={saving} onClick={() => save(published ? "draft" : "published")}>
              {published ? tr("Dépublier", "Unpublish") : tr("Enregistrer et publier", "Save and publish")}
            </button>
            <button type="button" className="bma-btn bma-btn--primary" disabled={!draft || saving} onClick={() => save(guide.status)}>
              {saving ? tr("Enregistrement…", "Saving…") : tr("Enregistrer", "Save")}
            </button>
          </span>
        </div>

        {VOLUNTEER_GUIDE_SECTIONS.map((section) => {
          const items = shown.sections[section.key];
          return (
            <section key={section.key} className="vga-section">
              <h3>
                {tr(section.title.fr, section.title.en)}
                <button type="button" onClick={() => add(section.key)}>+ {tr("Ajouter", "Add")}</button>
              </h3>
              {items.map((entry, index) => renderRow(section, entry, index, items.length))}
            </section>
          );
        })}
      </Panel>
    </div>
  );
}

export { VolunteerGuideAdminPage };
