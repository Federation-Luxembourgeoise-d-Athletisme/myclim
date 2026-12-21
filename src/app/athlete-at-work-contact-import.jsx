import { useMemo, useState } from "react";
import { arrayUnion, collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "../services/firebase";
import { useTr } from "./use-tr";
import { buildVipFullName } from "./vip-helpers";
import { buildConferenceContact, parseContactList, planContactImport } from "./conference-contacts";

// Ajout d'invités à la conférence dans le carnet VIP (onglet Invitations) :
// on colle une liste Outlook ou un tableau Excel, l'app montre ce qu'elle va
// faire (déjà là, à cocher, nouvelles fiches), puis écrit tout d'un coup.
// Les nouvelles fiches sont invitées à la conférence, pas au meeting en VIP.

function ContactImportPanel({ editionId, contacts, run, onClose }) {
  const tr = useTr();
  const [input, setInput] = useState("");
  const [year, setYear] = useState("");
  const [busy, setBusy] = useState(false);
  const years = useMemo(() => {
    const last = Number.parseInt(editionId, 10) - 1;
    return Number.isFinite(last) ? Array.from({ length: Math.max(0, last - 2024) }, (_, index) => String(last - index)) : [];
  }, [editionId]);

  const parsed = useMemo(() => parseContactList(input), [input]);
  const plan = useMemo(() => planContactImport(parsed.rows, contacts, editionId, year), [parsed, contacts, editionId, year]);
  const changes = plan.create.length + plan.update.length;

  async function readFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const { read, utils } = await import("xlsx");
      const workbook = read(await file.arrayBuffer());
      setInput(utils.sheet_to_csv(workbook.Sheets[workbook.SheetNames[0]], { FS: "\t", blankrows: false }));
    } catch (failure) {
      console.error("Contact file unreadable", failure);
      setInput("");
    }
  }

  async function apply() {
    setBusy(true);
    const ok = await run(async () => {
      const batch = writeBatch(db);
      plan.create.forEach((row) => {
        batch.set(doc(collection(db, "vipInvitations")), { ...buildConferenceContact(row, editionId), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      });
      plan.update.forEach(({ contact, visits, fill }) => {
        batch.update(doc(db, "vipInvitations", contact.id), {
          ...fill,
          [`conferenceByEdition.${editionId}`]: "oui",
          ...(visits.length ? { conferenceAttended: arrayUnion(...visits) } : {}),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }, tr(`${plan.create.length} contact(s) ajouté(s), ${plan.update.length} fiche(s) mise(s) à jour.`, `${plan.create.length} contact(s) added, ${plan.update.length} record(s) updated.`));
    setBusy(false);
    if (ok !== false) onClose();
  }

  const label = (row) => [[row.firstName, row.lastName].filter(Boolean).join(" "), row.email].filter(Boolean).join(" · ");
  const groups = [
    [tr("Nouvelles fiches (conférence seulement)", "New records (conference only)"), plan.create.map((row) => `${label(row)}${row.visits.length ? ` · ${tr("venu", "came")} ${row.visits.join(", ")}` : ""}`)],
    [tr("Déjà dans le carnet : on coche Conférence", "Already in the address book: Conference gets ticked"), plan.update.map(({ contact, visits }) => `${buildVipFullName(contact) || contact.email} · ${contact.email || ""}${visits.length ? ` · + ${visits.join(", ")}` : ""}`)],
    [tr("Déjà invités, rien à faire", "Already invited, nothing to do"), plan.already.map(({ contact }) => buildVipFullName(contact) || contact.email)],
    [tr("Fiches archivées, pas touchées", "Archived records, left alone"), plan.archived.map(({ contact }) => buildVipFullName(contact) || contact.email)],
    [tr("Sans e-mail valable, ignorés", "No valid e-mail, ignored"), parsed.skipped],
  ].filter(([, list]) => list.length);

  return (
    <div className="aaw-import">
      <div className="aaw-form">
        <label className="aaw-field is-full">
          <span>{tr("Colle une liste Outlook, des adresses, ou un tableau Excel copié (colonnes Nom, Prénom, Entreprise, Mail)", "Paste an Outlook list, addresses, or a copied Excel table (Last name, First name, Company, Mail columns)")}</span>
          <textarea rows={5} value={input} onChange={(event) => setInput(event.target.value)} placeholder={'"Prénom NOM" <prenom.nom@exemple.lu>; …'} />
        </label>
        <label className="aaw-btn">
          {tr("Ou un fichier Excel…", "Or an Excel file…")}
          <input type="file" accept=".xlsx,.xls,.csv" onChange={readFile} />
        </label>
        <label className="aaw-field is-small">
          <span>{tr("Venus à l'édition", "Came to the edition")}</span>
          <select value={year} onChange={(event) => setYear(event.target.value)}>
            <option value="">{tr("Pas précisé", "Not specified")}</option>
            {years.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <span className="aaw-spacer" />
        <button type="button" className="aaw-link" onClick={onClose}>{tr("Annuler", "Cancel")}</button>
        <button type="button" className="aaw-btn aaw-btn--primary" disabled={busy || !changes} onClick={apply}>
          {changes ? tr(`Ajouter ${plan.create.length} · cocher ${plan.update.length}`, `Add ${plan.create.length} · tick ${plan.update.length}`) : tr("Rien à ajouter", "Nothing to add")}
        </button>
      </div>
      {groups.length ? (
        <div className="aaw-import__plan">
          {groups.map(([title, list]) => (
            <details key={title} open={list.length <= 12}>
              <summary><strong>{list.length}</strong> {title}</summary>
              <ul>{list.map((item) => <li key={item}>{item}</li>)}</ul>
            </details>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export { ContactImportPanel };
