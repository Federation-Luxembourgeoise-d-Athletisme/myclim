import { useEffect, useMemo, useState } from "react";
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../context/auth-context";
import { useSiteEditionYear } from "./edition";
import { useMeetingEditions } from "./meeting-history-hooks";
import { useTr } from "./use-tr";
import {
  VISA_LETTERS_COLLECTION,
  VISA_LETTER_SETTINGS_DOC_PATH,
  buildVisaLettersHtml,
  formatShortDate,
  normalizeVisaLetter,
  normalizeVisaLetterSettings,
  todayIso,
  visaLetterErrors,
  visaLetterFullName,
} from "./visa-letters";
import meetingLogoUrl from "../assets/visa-letter/meeting-logo.png";
import flaLogoUrl from "../assets/visa-letter/fla-logo.png";
import signatureUrl from "../assets/visa-letter/signature.png";
import "./visa-letters.css";

const absolute = (url) => new URL(url, window.location.href).href;

function emptyForm() {
  return { gender: "F", firstName: "", lastName: "", nationality: "", birthDate: "", passportNumber: "", issuedOn: todayIso(), withHotel: true };
}

function editionDateIso(edition) {
  const date = edition?.date?.toDate?.() || (edition?.date ? new Date(edition.date) : null);
  if (!date || Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function openLettersPdf(letters, settings) {
  const html = buildVisaLettersHtml(letters, settings, {
    meetingLogo: absolute(meetingLogoUrl),
    flaLogo: absolute(flaLogoUrl),
    signature: absolute(signatureUrl),
  });
  const view = window.open("", "_blank", "width=900,height=1000");
  if (!view) return false;
  view.document.open();
  view.document.write(html);
  view.document.close();
  return true;
}

function createdAtMs(item) {
  return item.createdAt?.toMillis?.() ?? (item.createdAt ? new Date(item.createdAt).getTime() : Number.MAX_SAFE_INTEGER);
}

function VisaLettersPage() {
  const tr = useTr();
  const { currentUser, userProfile } = useAuth();
  const { siteEditionYear } = useSiteEditionYear();
  const { editions } = useMeetingEditions();
  const [letters, setLetters] = useState(null);
  const [storedSettings, setStoredSettings] = useState(undefined);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [search, setSearch] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => onSnapshot(
    collection(db, VISA_LETTERS_COLLECTION),
    (snapshot) => {
      setLetters(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => createdAtMs(b) - createdAtMs(a)));
    },
    () => {
      setLetters([]);
      setError(tr("Impossible de charger les lettres.", "Unable to load the letters."));
    },
  ), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => onSnapshot(
    doc(db, ...VISA_LETTER_SETTINGS_DOC_PATH),
    (snapshot) => setStoredSettings(snapshot.exists() ? snapshot.data() : {}),
    () => setStoredSettings({}),
  ), []);

  // Date du meeting : celle des réglages de la lettre, sinon celle de
  // l'édition affichée sur le site (Édition › Infos & lieu).
  const edition = useMemo(() => {
    const configured = siteEditionYear ? editions.find((item) => Number(item.year || item.id) === Number(siteEditionYear)) : null;
    return configured || editions[0] || null;
  }, [editions, siteEditionYear]);
  const settings = useMemo(
    () => normalizeVisaLetterSettings(storedSettings || {}, { meetingDate: editionDateIso(edition) }),
    [storedSettings, edition],
  );

  const visibleLetters = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!letters) return [];
    if (!needle) return letters;
    return letters.filter((item) =>
      [item.firstName, item.lastName, item.nationality, item.passportNumber].some((value) => String(value || "").toLowerCase().includes(needle)));
  }, [letters, search]);

  const setField = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };

  function flash(text) {
    setMessage(text);
    setError("");
    window.setTimeout(() => setMessage((current) => (current === text ? "" : current)), 4000);
  }

  async function saveLetter(event, { andPrint = false } = {}) {
    event?.preventDefault();
    const letter = normalizeVisaLetter(form);
    if (visaLetterErrors(letter).length) {
      setError(tr("Prénom et nom sont obligatoires.", "First and last name are required."));
      return;
    }
    if (andPrint && !openLettersPdf([letter], settings)) {
      setError(tr("Le navigateur a bloqué la fenêtre du PDF : autorisez les pop-ups.", "The browser blocked the PDF window: allow pop-ups."));
    }
    setBusy(true);
    try {
      if (editingId) {
        await updateDoc(doc(db, VISA_LETTERS_COLLECTION, editingId), { ...letter, updatedAt: serverTimestamp() });
        flash(tr("Lettre mise à jour.", "Letter updated."));
      } else {
        const by = [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(" ") || currentUser?.email || "";
        await addDoc(collection(db, VISA_LETTERS_COLLECTION), {
          ...letter,
          editionYear: settings.meetingDate ? Number(settings.meetingDate.slice(0, 4)) : null,
          createdAt: serverTimestamp(),
          createdBy: currentUser?.uid || "",
          createdByName: by,
        });
        flash(tr(`Lettre ajoutée : ${visaLetterFullName(letter)}.`, `Letter added: ${visaLetterFullName(letter)}.`));
      }
      setForm(emptyForm());
      setEditingId("");
    } catch (saveError) {
      console.error("Visa letter save failed", saveError);
      setError(tr("Enregistrement impossible.", "Unable to save."));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(item) {
    setEditingId(item.id);
    setForm(normalizeVisaLetter(item));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function removeLetter(item) {
    if (!window.confirm(tr(`Supprimer la lettre de ${visaLetterFullName(item)} ?`, `Delete the letter for ${visaLetterFullName(item)}?`))) return;
    try {
      await deleteDoc(doc(db, VISA_LETTERS_COLLECTION, item.id));
      setSelected((current) => { const next = new Set(current); next.delete(item.id); return next; });
      if (editingId === item.id) { setEditingId(""); setForm(emptyForm()); }
    } catch (deleteError) {
      console.error("Visa letter delete failed", deleteError);
      setError(tr("Suppression impossible.", "Unable to delete."));
    }
  }

  function exportPdf(items) {
    if (!items.length) return;
    if (!openLettersPdf(items, settings)) {
      setError(tr("Le navigateur a bloqué la fenêtre du PDF : autorisez les pop-ups.", "The browser blocked the PDF window: allow pop-ups."));
    }
  }

  async function saveSettings(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await setDoc(doc(db, ...VISA_LETTER_SETTINGS_DOC_PATH), { ...normalizeVisaLetterSettings(settingsDraft), updatedAt: serverTimestamp() });
      setShowSettings(false);
      flash(tr("Réglages de la lettre enregistrés.", "Letter settings saved."));
    } catch (saveError) {
      console.error("Visa letter settings save failed", saveError);
      setError(tr("Enregistrement impossible.", "Unable to save."));
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const allVisibleSelected = visibleLetters.length > 0 && visibleLetters.every((item) => selected.has(item.id));
  const toggleAll = () => setSelected(allVisibleSelected ? new Set() : new Set(visibleLetters.map((item) => item.id)));
  const selectedLetters = (letters || []).filter((item) => selected.has(item.id));

  return (
    <section className="vl">
      <form className="vl-form" onSubmit={(event) => saveLetter(event, { andPrint: !editingId })}>
        <div className="vl-form__head">
          <strong>{editingId ? tr("Modifier la lettre", "Edit letter") : tr("Nouvelle lettre", "New letter")}</strong>
          <span className="vl-muted">
            {settings.meetingName} · {settings.meetingDate ? formatShortDate(settings.meetingDate) : tr("date du meeting manquante", "meeting date missing")}
          </span>
          <button className="vl-link" type="button" onClick={() => { setSettingsDraft(settings); setShowSettings((value) => !value); }}>
            {tr("Réglages de la lettre", "Letter settings")}
          </button>
        </div>
        <div className="vl-grid">
          <label className="vl-field vl-field--xs">
            <span>{tr("Civilité", "Title")}</span>
            <select value={form.gender} onChange={setField("gender")}>
              <option value="F">Mrs (she)</option>
              <option value="M">Mr (he)</option>
            </select>
          </label>
          <label className="vl-field">
            <span>{tr("Prénom(s)", "First name(s)")} *</span>
            <input value={form.firstName} onChange={setField("firstName")} autoFocus />
          </label>
          <label className="vl-field">
            <span>{tr("Nom", "Last name")} *</span>
            <input value={form.lastName} onChange={setField("lastName")} />
          </label>
          <label className="vl-field">
            <span>{tr("Nationalité", "Nationality")}</span>
            <input value={form.nationality} onChange={setField("nationality")} placeholder="Kenyan" />
          </label>
          <label className="vl-field vl-field--sm">
            <span>{tr("Date de naissance", "Date of birth")}</span>
            <input type="date" value={form.birthDate} onChange={setField("birthDate")} />
          </label>
          <label className="vl-field vl-field--sm">
            <span>{tr("N° de passeport", "Passport no.")}</span>
            <input value={form.passportNumber} onChange={setField("passportNumber")} />
          </label>
          <label className="vl-field vl-field--sm">
            <span>{tr("Émise le", "Issued on")}</span>
            <input type="date" value={form.issuedOn} onChange={setField("issuedOn")} required />
          </label>
          <label className="vl-check">
            <input type="checkbox" checked={form.withHotel} onChange={setField("withHotel")} />
            <span>{tr("Mentionner l'hôtel", "Mention the hotel")}</span>
          </label>
        </div>
        <div className="vl-actions">
          <button className="vl-btn vl-btn--primary" type="submit" disabled={busy}>
            {editingId ? tr("Enregistrer", "Save") : tr("Ajouter + PDF", "Add + PDF")}
          </button>
          {editingId ? (
            <>
              <button className="vl-btn" type="button" disabled={busy} onClick={() => exportPdf([normalizeVisaLetter(form)])}>{tr("Aperçu PDF", "Preview PDF")}</button>
              <button className="vl-btn" type="button" onClick={() => { setEditingId(""); setForm(emptyForm()); }}>{tr("Annuler", "Cancel")}</button>
            </>
          ) : (
            <button className="vl-btn" type="button" disabled={busy} onClick={() => saveLetter(null)}>{tr("Ajouter sans PDF", "Add without PDF")}</button>
          )}
          {message ? <span className="vl-ok">{message}</span> : null}
          {error ? <span className="vl-error">{error}</span> : null}
        </div>
      </form>

      {showSettings && settingsDraft ? (
        <form className="vl-form vl-settings" onSubmit={saveSettings}>
          <p className="vl-muted">{tr(
            "Repris sur chaque lettre. La date vient par défaut de l'édition du site.",
            "Used on every letter. The date defaults to the website edition.",
          )}</p>
          <div className="vl-grid">
            {[
              ["meetingName", tr("Nom du meeting", "Meeting name"), "text"],
              ["meetingDate", tr("Date du meeting", "Meeting date"), "date"],
              ["venue", tr("Lieu", "Venue"), "text"],
              ["hotel", tr("Hôtel (nom et adresse)", "Hotel (name and address)"), "text"],
              ["signatoryName", tr("Signataire", "Signatory"), "text"],
              ["signatoryTitle", tr("Fonction du signataire", "Signatory title"), "text"],
            ].map(([key, label, type]) => (
              <label key={key} className={`vl-field${key === "hotel" ? " vl-field--wide" : ""}`}>
                <span>{label}</span>
                <input type={type} value={settingsDraft[key]} onChange={(event) => setSettingsDraft((current) => ({ ...current, [key]: event.target.value }))} />
              </label>
            ))}
          </div>
          <div className="vl-actions">
            <button className="vl-btn vl-btn--primary" type="submit" disabled={busy}>{tr("Enregistrer", "Save")}</button>
            <button className="vl-btn" type="button" onClick={() => setShowSettings(false)}>{tr("Fermer", "Close")}</button>
          </div>
        </form>
      ) : null}

      <div className="vl-sheet">
        <div className="vl-toolbar">
          <input className="vl-search" type="search" placeholder={tr("Rechercher…", "Search…")} value={search} onChange={(event) => setSearch(event.target.value)} />
          <span className="vl-spacer" />
          <span className="vl-muted">{letters ? `${visibleLetters.length} ${tr("lettre(s)", "letter(s)")}` : ""}</span>
          <button className="vl-btn vl-btn--primary" type="button" disabled={!selectedLetters.length} onClick={() => exportPdf(selectedLetters)}>
            {tr("PDF de la sélection", "PDF of selection")}{selectedLetters.length ? ` (${selectedLetters.length})` : ""}
          </button>
        </div>
        <div className="vl-tablewrap">
          <table className="vl-table">
            <thead>
              <tr>
                <th className="vl-cb"><input type="checkbox" checked={allVisibleSelected} onChange={toggleAll} aria-label={tr("Tout sélectionner", "Select all")} /></th>
                <th>{tr("Émise le", "Issued on")}</th>
                <th>{tr("Athlète", "Athlete")}</th>
                <th>{tr("Nationalité", "Nationality")}</th>
                <th>{tr("Naissance", "Born")}</th>
                <th>{tr("Passeport", "Passport")}</th>
                <th>{tr("Par", "By")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {letters === null ? (
                <tr><td colSpan={8} className="vl-muted">{tr("Chargement…", "Loading…")}</td></tr>
              ) : !visibleLetters.length ? (
                <tr><td colSpan={8} className="vl-muted">{tr("Aucune lettre pour l'instant.", "No letters yet.")}</td></tr>
              ) : visibleLetters.map((item) => {
                const letter = normalizeVisaLetter(item);
                return (
                  <tr key={item.id} className={editingId === item.id ? "vl-row--active" : ""}>
                    <td className="vl-cb"><input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} /></td>
                    <td className="vl-nowrap">{formatShortDate(letter.issuedOn)}</td>
                    <td className="vl-name">{letter.gender === "M" ? "Mr" : "Mrs"} {visaLetterFullName(letter)}</td>
                    <td>{letter.nationality || "—"}</td>
                    <td className="vl-nowrap">{formatShortDate(letter.birthDate) || "—"}</td>
                    <td className="vl-nowrap">{letter.passportNumber || "—"}</td>
                    <td className="vl-muted">{item.createdByName || "—"}</td>
                    <td className="vl-rowactions">
                      <button className="vl-link" type="button" onClick={() => exportPdf([item])}>PDF</button>
                      <button className="vl-link" type="button" onClick={() => startEdit(item)}>{tr("Modifier", "Edit")}</button>
                      <button className="vl-link vl-link--danger" type="button" onClick={() => removeLetter(item)}>{tr("Supprimer", "Delete")}</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export { VisaLettersPage };
