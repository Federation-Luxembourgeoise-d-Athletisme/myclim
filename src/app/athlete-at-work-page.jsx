import { useEffect, useMemo, useState } from "react";
import { collection, deleteDoc, deleteField, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../services/firebase";
import { useActiveEdition } from "./edition";
import { useMeetingEditions } from "./meeting-history-hooks";
import { useUnsavedChangesGuard } from "./unsaved-changes-guard";
import { useLanguage } from "./language-context";
import { useTr } from "./use-tr";
import {
  SPEAKER_ROLES,
  SPEAKER_STATUSES,
  WORK_CONFERENCE_COLLECTION,
  WORK_CONFERENCE_GUESTS_COLLECTION,
  cleanConferenceInfo,
  countGuests,
  fold,
  fridayBefore,
  isSameGuest,
  listSpeakers,
  normalizeConferenceInfo,
  normalizeGuest,
  normalizeSpeaker,
  parseRegistrationRows,
  pendingInitialSpeakers,
  INITIAL_INFO_BY_EDITION,
  SPOKEN_LANGUAGES,
  planGuestImport,
} from "./athlete-at-work";
import { InvitationsTab } from "./athlete-at-work-invitations";
import "./athlete-at-work.css";

// Conférence Athlete@Work du vendredi : participants (inscriptions en ligne,
// lunch, pointage à l'accueil), invitations, intervenants, infos et déroulé.

const EMPTY_GUEST = { firstName: "", lastName: "", company: "", email: "", lunch: false, cancelled: false, present: false, notes: "" };
const EMPTY_SPEAKER = { firstName: "", lastName: "", role: "athlete", status: "idea", title: "", titleEn: "", bio: "", bioEn: "", email: "", phone: "", notes: "" };
const BATCH_SIZE = 400;

const newId = () => doc(collection(db, WORK_CONFERENCE_GUESTS_COLLECTION)).id;
const byName = (a, b) => a.lastName.localeCompare(b.lastName, "fr") || a.firstName.localeCompare(b.firstName, "fr");

function Field({ label, size = "", children }) {
  return <label className={`aaw-field ${size}`}><span>{label}</span>{children}</label>;
}

function AthleteAtWorkPage({ loadMailQueueModule }) {
  const tr = useTr();
  const { activeEditionId, loading, error } = useActiveEdition();
  if (loading) return <p className="panel-note">{tr("Chargement…", "Loading…")}</p>;
  // Sans édition connue, on n'affiche rien : les saisies iraient dans la mauvaise édition.
  if (error) return <p className="form-error">{tr("Édition impossible à charger. Recharge la page.", "The edition could not be loaded. Reload the page.")}</p>;
  return <ConferenceWorkspace key={activeEditionId} editionId={activeEditionId} loadMailQueueModule={loadMailQueueModule} />;
}

function ConferenceWorkspace({ editionId, loadMailQueueModule }) {
  const tr = useTr();
  const { language } = useLanguage();
  const { editions } = useMeetingEditions();
  const [stored, setStored] = useState(null);
  const [guests, setGuests] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState("guests");
  const [infoDraft, setInfoDraft] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => onSnapshot(
    doc(db, WORK_CONFERENCE_COLLECTION, editionId),
    (snapshot) => setStored(snapshot.exists() ? snapshot.data() : {}),
    () => setLoadError(true),
  ), [editionId]);

  useEffect(() => onSnapshot(
    query(collection(db, WORK_CONFERENCE_GUESTS_COLLECTION), where("editionId", "==", editionId)),
    (snapshot) => setGuests(snapshot.docs.map((item) => ({ id: item.id, ...normalizeGuest(item.data()) })).sort(byName)),
    () => setLoadError(true),
  ), [editionId]);

  useEffect(() => {
    if (message?.type !== "ok") return undefined;
    const timer = window.setTimeout(() => setMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [message]);

  useUnsavedChangesGuard(
    Boolean(infoDraft),
    tr("Les infos de la conférence ne sont pas enregistrées. Quitter la page ?", "The conference info is not saved. Leave the page?"),
  );

  const meetingDate = editions.find((item) => String(item.year || item.id) === String(editionId))?.date;
  const info = useMemo(() => normalizeConferenceInfo(stored, { ...INITIAL_INFO_BY_EDITION[editionId], date: fridayBefore(meetingDate) }), [stored, meetingDate, editionId]);
  const initialSpeakers = pendingInitialSpeakers(stored, editionId);
  const speakers = listSpeakers({ ...initialSpeakers, ...stored?.speakers });

  if (loadError) return <p className="form-error">{tr("Conférence impossible à charger. Recharge la page.", "The conference could not be loaded. Reload the page.")}</p>;
  if (!stored || !guests) return <p className="panel-note">{tr("Chargement…", "Loading…")}</p>;

  // Enregistre et affiche le résultat ; renvoie true si c'est passé.
  async function run(action, okText) {
    try {
      await action();
      setMessage(okText ? { type: "ok", text: okText } : null);
      return true;
    } catch (failure) {
      console.error("Athlete@Work save failed", failure?.code || failure);
      setMessage({ type: "error", text: tr("Enregistrement impossible. Réessaie.", "Unable to save. Try again.") });
      return false;
    }
  }

  // Une entrée par intervenant : deux personnes peuvent saisir en même temps.
  const writeSpeaker = (id, value, okText) => run(
    () => setDoc(
      doc(db, WORK_CONFERENCE_COLLECTION, editionId),
      { editionId, speakersSaved: true, speakers: { ...initialSpeakers, [id]: value } },
      { merge: true },
    ),
    okText,
  );

  const counts = countGuests(guests);
  const confirmed = speakers.filter((speaker) => speaker.status === "confirmed").length;
  const dateLabel = info.date
    ? new Date(`${info.date}T12:00:00`).toLocaleDateString(language === "fr" ? "fr-FR" : "en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : tr("date à fixer", "date to be set");
  const full = info.capacity && counts.registered > info.capacity;
  const tabs = [
    ["guests", "Participants", counts.registered],
    ["invitations", "Invitations", null],
    ["speakers", tr("Intervenants", "Speakers"), speakers.length],
    ["info", tr("Infos & déroulé", "Info & programme"), null],
  ];

  return (
    <section className="aaw">
      <div className="aaw-strip">
        <div className="aaw-strip__main">
          <strong>{info.theme || tr("Thème à définir", "Theme to be defined")}</strong>
          <span className="aaw-muted">{dateLabel} · {info.start}–{info.end} · {info.room || tr("salle à définir", "room to be defined")}</span>
        </div>
        <dl className="aaw-kpis">
          <div className={full ? "is-over" : ""}><dt>{tr("Inscrits", "Registered")}</dt><dd>{counts.registered}{info.capacity ? <small> / {info.capacity}</small> : null}</dd></div>
          <div><dt>Lunch</dt><dd>{counts.lunch}</dd></div>
          <div><dt>{tr("Entreprises", "Companies")}</dt><dd>{counts.companies}</dd></div>
          <div><dt>{tr("Présents", "Present")}</dt><dd>{counts.present}</dd></div>
          <div><dt>{tr("Intervenants confirmés", "Speakers confirmed")}</dt><dd>{confirmed}<small> / {speakers.filter((speaker) => speaker.status !== "declined").length}</small></dd></div>
        </dl>
      </div>

      <div className="aaw-tabs">
        {tabs.map(([id, label, count]) => (
          <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>
            {label}{count === null ? "" : ` (${count})`}{id === "info" && infoDraft ? " •" : ""}
          </button>
        ))}
        {message ? <span role="status" className={message.type === "ok" ? "aaw-ok" : "aaw-error"}>{message.text}</span> : null}
      </div>

      {tab === "guests" ? <GuestsTab editionId={editionId} guests={guests} run={run} setMessage={setMessage} /> : null}
      {tab === "invitations" ? <InvitationsTab editionId={editionId} info={info} speakers={speakers} guests={guests} run={run} setMessage={setMessage} infoIsDraft={Boolean(infoDraft)} loadMailQueueModule={loadMailQueueModule} /> : null}
      {tab === "speakers" ? <SpeakersTab speakers={speakers} writeSpeaker={writeSpeaker} /> : null}
      {tab === "info" ? <InfoTab editionId={editionId} info={info} draft={infoDraft} setDraft={setInfoDraft} run={run} isNew={!stored.infoUpdatedAt} /> : null}
    </section>
  );
}

function GuestsTab({ editionId, guests, run, setMessage }) {
  const tr = useTr();
  const [form, setForm] = useState(null); // null : fermé ; { id?, ...champs }
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [pendingImport, setPendingImport] = useState(null);
  const [busy, setBusy] = useState(false);

  const needle = fold(search);
  const visible = guests.filter((guest) => {
    if (filter === "lunch" && (!guest.lunch || guest.cancelled)) return false;
    if (filter === "waiting" && (guest.present || guest.cancelled)) return false;
    if (filter === "cancelled" && !guest.cancelled) return false;
    return !needle || fold(`${guest.firstName} ${guest.lastName} ${guest.firstName} ${guest.company} ${guest.email}`).includes(needle);
  });

  const patch = (guest, changes) => run(() => updateDoc(doc(db, WORK_CONFERENCE_GUESTS_COLLECTION, guest.id), { ...changes, updatedAt: serverTimestamp() }));

  async function save(event) {
    event.preventDefault();
    const { id, ...fields } = form;
    const guest = normalizeGuest(fields);
    if (!guest.firstName || !guest.lastName) {
      setMessage({ type: "error", text: tr("Prénom et nom sont obligatoires.", "First and last name are required.") });
      return;
    }
    if (guests.some((other) => other.id !== id && isSameGuest(guest, other))
      && !window.confirm(tr("Cette personne est déjà dans la liste. L'enregistrer quand même ?", "This person is already on the list. Save anyway?"))) return;
    setBusy(true);
    const ok = await run(
      () => (id
        ? updateDoc(doc(db, WORK_CONFERENCE_GUESTS_COLLECTION, id), { ...guest, updatedAt: serverTimestamp() })
        : setDoc(doc(db, WORK_CONFERENCE_GUESTS_COLLECTION, newId()), { ...guest, editionId, source: "manual", createdAt: serverTimestamp() })),
      id ? tr("Participant mis à jour.", "Participant updated.") : tr("Participant ajouté.", "Participant added."),
    );
    setBusy(false);
    if (ok) setForm(id ? null : { ...EMPTY_GUEST });
  }

  async function readFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage(null);
    setPendingImport(null);
    try {
      const { read, utils } = await import("xlsx");
      const workbook = read(await file.arrayBuffer());
      const rows = utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: false, defval: "" });
      const parsed = parseRegistrationRows(rows);
      if (!parsed) {
        setMessage({ type: "error", text: tr("Colonnes « Nom » et « Prénom » introuvables dans ce fichier.", "No “Last name” and “First name” columns found in this file.") });
        return;
      }
      setPendingImport({ name: file.name, ...parsed });
    } catch (failure) {
      console.error("Athlete@Work import failed", failure);
      setMessage({ type: "error", text: tr("Fichier illisible. Il faut un Excel avec les colonnes Nom et Prénom.", "Unreadable file. Use an Excel file with Last name and First name columns.") });
    }
  }

  // Recalculé à chaque affichage : la liste a pu changer depuis la lecture du fichier.
  const plan = pendingImport ? planGuestImport(pendingImport.guests, guests) : null;

  async function confirmImport() {
    const { added } = plan;
    setBusy(true);
    const ok = await run(async () => {
      for (let start = 0; start < added.length; start += BATCH_SIZE) {
        const batch = writeBatch(db);
        added.slice(start, start + BATCH_SIZE).forEach((guest) => {
          batch.set(doc(db, WORK_CONFERENCE_GUESTS_COLLECTION, newId()), { ...guest, editionId, source: "import", createdAt: serverTimestamp() });
        });
        await batch.commit();
      }
    }, tr(`${added.length} participant(s) importé(s).`, `${added.length} participant(s) imported.`));
    setBusy(false);
    if (ok) setPendingImport(null);
  }

  async function exportExcel() {
    const { utils, writeFile } = await import("xlsx");
    const yes = (value) => (value ? tr("Oui", "Yes") : "");
    const sheet = utils.aoa_to_sheet([
      [tr("Nom", "Last name"), tr("Prénom", "First name"), tr("Entreprise", "Company"), "E-mail", "Lunch", tr("Présent", "Present"), tr("Annulé", "Cancelled"), tr("Remarque", "Note")],
      ...visible.map((guest) => [guest.lastName, guest.firstName, guest.company, guest.email, yes(guest.lunch), yes(guest.present), yes(guest.cancelled), guest.notes]),
    ]);
    sheet["!cols"] = [20, 18, 28, 32, 8, 9, 9, 30].map((wch) => ({ wch }));
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, sheet, "Participants");
    writeFile(workbook, `athlete-at-work-${editionId}.xlsx`);
  }

  const set = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="aaw-sheet">
      <div className="aaw-toolbar">
        <input type="search" className="aaw-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr("Nom, entreprise…", "Name, company…")} aria-label={tr("Rechercher", "Search")} />
        <select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label={tr("Filtrer", "Filter")}>
          <option value="all">{tr("Tous", "All")}</option>
          <option value="lunch">{tr("Avec lunch", "With lunch")}</option>
          <option value="waiting">{tr("Pas encore arrivés", "Not arrived yet")}</option>
          <option value="cancelled">{tr("Annulés", "Cancelled")}</option>
        </select>
        <span className="aaw-muted">{visible.length} / {guests.length}</span>
        <span className="aaw-spacer" />
        <label className="aaw-btn">
          {tr("Importer un Excel", "Import Excel")}
          <input type="file" accept=".xlsx,.xls,.csv" onChange={readFile} />
        </label>
        <button type="button" className="aaw-btn" disabled={!visible.length} onClick={exportExcel}>{tr("Exporter", "Export")}</button>
        <button type="button" className="aaw-btn aaw-btn--primary" onClick={() => setForm({ ...EMPTY_GUEST })}>+ {tr("Ajouter", "Add")}</button>
      </div>

      {plan ? (
        <div className="aaw-band">
          <span>
            <strong>{pendingImport.name}</strong> : {tr(
              `${plan.added.length} à ajouter, dont ${plan.added.filter((guest) => guest.lunch).length} avec lunch · ${plan.duplicates} déjà dans la liste · ${pendingImport.ignored} ligne(s) ignorée(s)`,
              `${plan.added.length} to add, ${plan.added.filter((guest) => guest.lunch).length} with lunch · ${plan.duplicates} already listed · ${pendingImport.ignored} row(s) ignored`,
            )}
          </span>
          <button type="button" className="aaw-btn aaw-btn--primary" disabled={busy || !plan.added.length} onClick={confirmImport}>{tr("Importer", "Import")}</button>
          <button type="button" className="aaw-btn" disabled={busy} onClick={() => setPendingImport(null)}>{tr("Annuler", "Cancel")}</button>
        </div>
      ) : null}

      {form ? (
        <form className="aaw-form" onSubmit={save} key={form.id || "new"}>
          <Field label={`${tr("Prénom", "First name")} *`}><input value={form.firstName} onChange={set("firstName")} autoFocus /></Field>
          <Field label={`${tr("Nom", "Last name")} *`}><input value={form.lastName} onChange={set("lastName")} /></Field>
          <Field label={tr("Entreprise", "Company")}><input value={form.company} onChange={set("company")} /></Field>
          <Field label="E-mail"><input type="email" value={form.email} onChange={set("email")} /></Field>
          <Field label={tr("Remarque", "Note")}><input value={form.notes} onChange={set("notes")} /></Field>
          <label className="aaw-check"><input type="checkbox" checked={form.lunch} onChange={set("lunch")} /> Lunch</label>
          <label className="aaw-check"><input type="checkbox" checked={form.present} onChange={set("present")} /> {tr("Présent", "Present")}</label>
          {form.id ? <label className="aaw-check"><input type="checkbox" checked={form.cancelled} onChange={set("cancelled")} /> {tr("Annulé", "Cancelled")}</label> : null}
          <button type="submit" className="aaw-btn aaw-btn--primary" disabled={busy}>{form.id ? tr("Enregistrer", "Save") : tr("Ajouter", "Add")}</button>
          <button type="button" className="aaw-btn" onClick={() => setForm(null)}>{tr("Fermer", "Close")}</button>
        </form>
      ) : null}

      <div className="aaw-scroll">
        <table>
          <thead><tr>
            <th>{tr("Présent", "Present")}</th><th>{tr("Nom", "Last name")}</th><th>{tr("Prénom", "First name")}</th><th>{tr("Entreprise", "Company")}</th><th>E-mail</th><th>Lunch</th><th>{tr("Remarque", "Note")}</th><th />
          </tr></thead>
          <tbody>
            {visible.map((guest) => (
              <tr key={guest.id} className={`${guest.cancelled ? "is-cancelled" : ""}${form?.id === guest.id ? " is-active" : ""}`}>
                <td><input type="checkbox" checked={guest.present} disabled={guest.cancelled} onChange={(event) => patch(guest, { present: event.target.checked })} aria-label={`${tr("Présent", "Present")} : ${guest.firstName} ${guest.lastName}`} /></td>
                <td className="aaw-name">{guest.lastName}</td>
                <td className="aaw-name">{guest.firstName}</td>
                <td>{guest.company || "—"}</td>
                <td>{guest.email ? <a className="aaw-link" href={`mailto:${guest.email}`}>{guest.email}</a> : "—"}</td>
                <td><input type="checkbox" checked={guest.lunch} disabled={guest.cancelled} onChange={(event) => patch(guest, { lunch: event.target.checked })} aria-label={`Lunch : ${guest.firstName} ${guest.lastName}`} /></td>
                <td className="aaw-muted">{[guest.cancelled && tr("Annulé", "Cancelled"), !guest.cancelled && guests.some((other) => other.id !== guest.id && !other.cancelled && isSameGuest(guest, other)) && tr("Doublon ?", "Duplicate?"), guest.notes].filter(Boolean).join(" · ")}</td>
                <td className="aaw-rowactions">
                  <button type="button" className="aaw-link" onClick={() => setForm(guest)}>{tr("Modifier", "Edit")}</button>
                  <button type="button" className="aaw-link aaw-link--danger" onClick={async () => {
                    if (!window.confirm(tr(`Supprimer ${guest.firstName} ${guest.lastName} de la liste ?`, `Delete ${guest.firstName} ${guest.lastName} from the list?`))) return;
                    if (await run(() => deleteDoc(doc(db, WORK_CONFERENCE_GUESTS_COLLECTION, guest.id))) && form?.id === guest.id) setForm(null);
                  }}>{tr("Supprimer", "Delete")}</button>
                </td>
              </tr>
            ))}
            {!visible.length ? <tr><td colSpan={8} className="aaw-muted">{guests.length ? tr("Personne ne correspond.", "No match.") : tr("Aucun participant. Les inscriptions de la page d'invitation arrivent ici.", "No participants yet. Registrations from the invitation page arrive here.")}</td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SpeakersTab({ speakers, writeSpeaker }) {
  const tr = useTr();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const options = (list) => list.map((item) => <option key={item.id} value={item.id}>{tr(item.fr, item.en)}</option>);
  const roleLabel = (id) => { const role = SPEAKER_ROLES.find((item) => item.id === id); return tr(role.fr, role.en); };

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    const ok = await writeSpeaker(
      form.id || newId(),
      { ...normalizeSpeaker(form), createdAt: form.createdAt || Date.now() },
      tr("Intervenant enregistré.", "Speaker saved."),
    );
    setBusy(false);
    if (ok) setForm(null);
  }

  return (
    <div className="aaw-sheet">
      <div className="aaw-toolbar">
        <span className="aaw-muted">{tr("Athlètes, experts, entreprises et animation.", "Athletes, experts, business guests and moderator.")}</span>
        <span className="aaw-spacer" />
        <button type="button" className="aaw-btn aaw-btn--primary" onClick={() => setForm({ ...EMPTY_SPEAKER })}>+ {tr("Ajouter", "Add")}</button>
      </div>
      {form ? (
        <form className="aaw-form" onSubmit={save} key={form.id || "new"}>
          <Field label={tr("Prénom", "First name")}><input value={form.firstName} onChange={set("firstName")} autoFocus /></Field>
          <Field label={tr("Nom", "Last name")}><input value={form.lastName} onChange={set("lastName")} /></Field>
          <Field label={tr("Rôle", "Role")} size="is-small"><select value={form.role} onChange={set("role")}>{options(SPEAKER_ROLES)}</select></Field>
          <Field label={tr("Statut", "Status")} size="is-small"><select value={form.status} onChange={set("status")}>{options(SPEAKER_STATUSES)}</select></Field>
          <Field label={tr("Présentation", "Introduction")} size="is-wide"><input value={form.title} onChange={set("title")} placeholder={tr("Fonction, palmarès…", "Position, achievements…")} /></Field>
          <Field label={tr("Présentation en anglais", "Introduction in English")} size="is-wide"><input value={form.titleEn} onChange={set("titleEn")} /></Field>
          <Field label={tr("Parcours et sujet (page et e-mail d'invitation)", "Background and topic (page and invitation e-mail)")} size="is-full"><textarea rows={3} value={form.bio} onChange={set("bio")} /></Field>
          <Field label={tr("Parcours et sujet en anglais", "Background and topic in English")} size="is-full"><textarea rows={3} value={form.bioEn} onChange={set("bioEn")} /></Field>
          <Field label="E-mail"><input type="email" value={form.email} onChange={set("email")} /></Field>
          <Field label={tr("Téléphone", "Phone")} size="is-small"><input type="tel" value={form.phone} onChange={set("phone")} /></Field>
          <Field label={tr("Remarque", "Note")} size="is-wide"><input value={form.notes} onChange={set("notes")} /></Field>
          <button type="submit" className="aaw-btn aaw-btn--primary" disabled={busy || !(form.firstName.trim() || form.lastName.trim())}>{tr("Enregistrer", "Save")}</button>
          <button type="button" className="aaw-btn" onClick={() => setForm(null)}>{tr("Fermer", "Close")}</button>
        </form>
      ) : null}
      <div className="aaw-scroll">
        <table>
          <thead><tr>
            <th>{tr("Nom", "Name")}</th><th>{tr("Rôle", "Role")}</th><th>{tr("Présentation", "Introduction")}</th><th>Contact</th><th>{tr("Remarque", "Note")}</th><th>{tr("Statut", "Status")}</th><th />
          </tr></thead>
          <tbody>
            {speakers.map((speaker) => (
              <tr key={speaker.id} className={form?.id === speaker.id ? "is-active" : ""}>
                <td className="aaw-name">{speaker.firstName} {speaker.lastName}</td>
                <td>{roleLabel(speaker.role)}</td>
                <td>{speaker.title || "—"}</td>
                <td>{speaker.email ? <a className="aaw-link" href={`mailto:${speaker.email}`}>{speaker.email}</a> : null}{speaker.email && speaker.phone ? " · " : ""}{speaker.phone}{!speaker.email && !speaker.phone ? "—" : ""}</td>
                <td className="aaw-muted">{speaker.notes}</td>
                <td>
                  <select className={`aaw-status is-${speaker.status}`} value={speaker.status} aria-label={`${tr("Statut", "Status")} : ${speaker.firstName} ${speaker.lastName}`} onChange={(event) => writeSpeaker(speaker.id, { ...normalizeSpeaker(speaker), status: event.target.value, createdAt: speaker.createdAt })}>
                    {options(SPEAKER_STATUSES)}
                  </select>
                </td>
                <td className="aaw-rowactions">
                  <button type="button" className="aaw-link" onClick={() => setForm(speaker)}>{tr("Modifier", "Edit")}</button>
                  <button type="button" className="aaw-link aaw-link--danger" onClick={async () => {
                    if (!window.confirm(tr(`Supprimer ${speaker.firstName} ${speaker.lastName} ?`, `Delete ${speaker.firstName} ${speaker.lastName}?`))) return;
                    if (await writeSpeaker(speaker.id, deleteField()) && form?.id === speaker.id) setForm(null);
                  }}>{tr("Supprimer", "Delete")}</button>
                </td>
              </tr>
            ))}
            {!speakers.length ? <tr><td colSpan={7} className="aaw-muted">{tr("Aucun intervenant pour l'instant.", "No speakers yet.")}</td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function InfoTab({ editionId, info, draft, setDraft, run, isNew }) {
  const tr = useTr();
  const [busy, setBusy] = useState(false);
  const shown = draft || { ...info, capacity: info.capacity ?? "" };
  const change = (changes) => setDraft({ ...shown, ...changes });
  const input = (key, props = {}) => <input value={shown[key]} onChange={(event) => change({ [key]: event.target.value })} {...props} />;
  const changeRow = (id, changes) => change({ programme: shown.programme.map((row) => (row.id === id ? { ...row, ...changes } : row)) });

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    const ok = await run(
      () => setDoc(doc(db, WORK_CONFERENCE_COLLECTION, editionId), { ...cleanConferenceInfo(shown), editionId, infoUpdatedAt: serverTimestamp() }, { merge: true }),
      tr("Infos enregistrées.", "Info saved."),
    );
    setBusy(false);
    if (ok) setDraft(null);
  }

  return (
    <form className="aaw-sheet" onSubmit={save}>
      {isNew ? <p className="aaw-band">{tr("Date, horaires et déroulé sont une proposition (accueil 10:45 comme en 2026, 11:00–12:30 comme dans le plan com) : à vérifier puis enregistrer.", "Date, times and programme are a suggestion (welcome 10:45 as in 2026, 11:00–12:30 as in the comms plan): check, then save.")}</p> : null}
      <div className="aaw-form">
        <Field label={tr("Thème", "Theme")} size="is-wide">{input("theme")}</Field>
        <Field label={tr("Thème en anglais", "Theme in English")} size="is-wide">{input("themeEn")}</Field>
        <Field label="Date" size="is-small">{input("date", { type: "date" })}</Field>
        <Field label={tr("Début", "Start")} size="is-time">{input("start", { type: "time" })}</Field>
        <Field label={tr("Fin", "End")} size="is-time">{input("end", { type: "time" })}</Field>
        <Field label={tr("Salle", "Room")}>{input("room")}</Field>
        <Field label={tr("Langue de la conférence", "Conference language")} size="is-small">
          <select value={shown.spokenLanguage} onChange={(event) => change({ spokenLanguage: event.target.value })}>
            {SPOKEN_LANGUAGES.map((item) => <option key={item.id} value={item.id}>{tr(item.fr, item.en)}</option>)}
          </select>
        </Field>
        <Field label={tr("Places", "Seats")} size="is-time">{input("capacity", { type: "number", min: 1 })}</Field>
        <label className="aaw-check"><input type="checkbox" checked={shown.lunchOffered} onChange={(event) => change({ lunchOffered: event.target.checked })} /> {tr("Lunch offert (demandé à l'inscription)", "Lunch offered (asked at registration)")}</label>
        <Field label={tr("Texte d'introduction (page et e-mail d'invitation)", "Introduction text (page and invitation e-mail)")} size="is-full">
          <textarea rows={3} value={shown.intro} onChange={(event) => change({ intro: event.target.value })} />
        </Field>
        <Field label={tr("Texte d'introduction en anglais", "Introduction text in English")} size="is-full">
          <textarea rows={3} value={shown.introEn} onChange={(event) => change({ introEn: event.target.value })} />
        </Field>
        <Field label={tr("Ce que le public va entendre (un sujet par ligne)", "What the audience will hear (one topic per line)")} size="is-full">
          <textarea rows={5} value={shown.topics} onChange={(event) => change({ topics: event.target.value })} />
        </Field>
        <Field label={tr("Ce que le public va entendre, en anglais", "What the audience will hear, in English")} size="is-full">
          <textarea rows={5} value={shown.topicsEn} onChange={(event) => change({ topicsEn: event.target.value })} />
        </Field>
        <Field label={tr("Notes internes (catering, technique…)", "Internal notes (catering, technical…)")} size="is-full">
          <textarea rows={3} value={shown.notes} onChange={(event) => change({ notes: event.target.value })} />
        </Field>
      </div>
      <div className="aaw-scroll">
        <table className="aaw-programme">
          <thead><tr><th>{tr("Heure", "Time")}</th><th>{tr("Déroulé", "Programme")}</th><th>{tr("En anglais", "In English")}</th><th>{tr("Qui (interne)", "Who (internal)")}</th><th /></tr></thead>
          <tbody>
            {shown.programme.map((row) => (
              <tr key={row.id}>
                <td><input type="time" value={row.time} aria-label={tr("Heure", "Time")} onChange={(event) => changeRow(row.id, { time: event.target.value })} /></td>
                <td><input value={row.title} aria-label={tr("Étape", "Item")} onChange={(event) => changeRow(row.id, { title: event.target.value })} /></td>
                <td><input value={row.titleEn} aria-label={tr("Étape en anglais", "Item in English")} onChange={(event) => changeRow(row.id, { titleEn: event.target.value })} /></td>
                <td><input value={row.who} aria-label={tr("Qui", "Who")} onChange={(event) => changeRow(row.id, { who: event.target.value })} /></td>
                <td className="aaw-rowactions"><button type="button" className="aaw-link aaw-link--danger" onClick={() => change({ programme: shown.programme.filter((item) => item.id !== row.id) })}>{tr("Retirer", "Remove")}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="aaw-toolbar aaw-toolbar--bottom">
        <button type="button" className="aaw-btn" onClick={() => change({ programme: [...shown.programme, { id: newId(), time: "", title: "", titleEn: "", who: "" }] })}>+ {tr("Ligne", "Row")}</button>
        <span className="aaw-spacer" />
        {draft ? <button type="button" className="aaw-btn" disabled={busy} onClick={() => setDraft(null)}>{tr("Annuler", "Cancel")}</button> : null}
        <button type="submit" className="aaw-btn aaw-btn--primary" disabled={busy || (!draft && !isNew)}>{tr("Enregistrer", "Save")}</button>
      </div>
    </form>
  );
}

export { AthleteAtWorkPage };
