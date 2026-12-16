import { useState } from "react";
import { createEmptyVipChild, formatVipChildLabel, getVipEntryChildren, normalizeVipChildren } from "./vip-helpers";
import { useTr } from "./use-tr";

// Enfants d'un inscrit VIP, côté organisation (VIP › Inscrits) : l'équipe en
// ajoute autant qu'il faut quand l'invité le demande (Margot, 16/12/2026).
// Le formulaire public /vip reste limité à VIP_MAX_CHILDREN.
function VipChildrenEditor({ registration, language, onSave }) {
  const tr = useTr();
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const children = getVipEntryChildren(registration);

  async function save(nextChildren) {
    setSaving(true);
    const saved = await onSave(registration, nextChildren);
    setSaving(false);
    return saved;
  }

  async function handleAdd(event) {
    event.preventDefault();
    const [child] = normalizeVipChildren([draft]);
    if (!child?.firstName || !child?.lastName) return;
    if (await save([...children, child])) setDraft(null);
  }

  function handleRemove(index) {
    const label = formatVipChildLabel(children[index], language);
    if (!window.confirm(tr(`Retirer ${label} de cette inscription ?`, `Remove ${label} from this registration?`))) return;
    save(children.filter((_, childIndex) => childIndex !== index));
  }

  const change = (event) => setDraft((current) => ({ ...current, [event.target.name]: event.target.value }));

  return (
    <>
      {children.map((child, index) => (
        <span className="vip-reg-extra" key={index}>
          🧒 {formatVipChildLabel(child, language)}
          <button
            type="button"
            className="vip-reg-child-remove"
            aria-label={tr(`Retirer ${formatVipChildLabel(child, language)}`, `Remove ${formatVipChildLabel(child, language)}`)}
            disabled={saving}
            onClick={() => handleRemove(index)}
          >
            ✕
          </button>
        </span>
      ))}
      {draft ? (
        <form className="vip-reg-child-form" onSubmit={handleAdd}>
          <input name="lastName" required aria-label={tr("Nom de l'enfant", "Child's last name")} placeholder={tr("Nom", "Last name")} value={draft.lastName} onChange={change} />
          <input name="firstName" required autoFocus aria-label={tr("Prénom de l'enfant", "Child's first name")} placeholder={tr("Prénom", "First name")} value={draft.firstName} onChange={change} />
          <input
            name="birthYear"
            className="vip-reg-child-year"
            inputMode="numeric"
            maxLength={4}
            pattern="(19|20)[0-9]{2}"
            aria-label={tr("Année de naissance (facultatif)", "Year of birth (optional)")}
            title={tr("Année de naissance (facultatif), ex. 2018", "Year of birth (optional), e.g. 2018")}
            placeholder={tr("Année", "Year")}
            value={draft.birthYear}
            onChange={change}
          />
          <button type="submit" className="vip-reg-child-btn vip-reg-child-btn--save" disabled={saving}>{tr("Ajouter", "Add")}</button>
          <button type="button" className="vip-reg-child-btn" disabled={saving} onClick={() => setDraft(null)}>{tr("Annuler", "Cancel")}</button>
        </form>
      ) : (
        <button
          type="button"
          className="vip-reg-child-add"
          onClick={() => setDraft({ ...createEmptyVipChild(), lastName: registration.lastName || "" })}
        >
          + {tr("Enfant", "Child")}
        </button>
      )}
    </>
  );
}

export { VipChildrenEditor };
