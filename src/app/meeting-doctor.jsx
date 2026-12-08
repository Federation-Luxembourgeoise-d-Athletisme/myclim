import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useTr } from "./use-tr";
import "./meeting-doctor.css";

// Médecin du meeting, pour les chefs d'équipe : un gros bouton « Appeler »
// (lien tel:). Nom et numéro se saisissent dans Réglages › Contacts d'urgence
// (Margot, 08/12/2026 : tout au même endroit). Lisible seulement par
// l'organisation et les chefs d'équipe (firestore.rules).
const MEETING_DOCTOR_DOC_PATH = ["appSettings", "meetingDoctor"];
const SETTINGS_ROUTE = "/app/reglages/contacts-urgence";

function useMeetingDoctor() {
  const [doctor, setDoctor] = useState({ name: "", phone: "", loading: true });
  useEffect(
    () =>
      onSnapshot(
        doc(db, ...MEETING_DOCTOR_DOC_PATH),
        (snapshot) => {
          const data = snapshot.exists() ? snapshot.data() : {};
          setDoctor({ name: String(data.name || "").trim(), phone: String(data.phone || "").trim(), loading: false });
        },
        () => setDoctor((current) => ({ ...current, loading: false })),
      ),
    [],
  );
  return doctor;
}

function telHref(phone) {
  return `tel:${String(phone).replace(/[^\d+]/g, "")}`;
}

const CrossIcon = () => (
  <span className="doctor-call__icon" aria-hidden="true">
    <svg viewBox="0 0 24 24"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3Z" /></svg>
  </span>
);

// Bouton affiché aux chefs d'équipe. `isAdmin` : si rien n'est saisi, rappel
// avec un lien vers Réglages (les autres ne voient rien).
function MeetingDoctorButton({ isAdmin = false, compact = false }) {
  const tr = useTr();
  const { name, phone, loading } = useMeetingDoctor();
  if (loading) return null;

  if (!phone) {
    return isAdmin ? (
      <div className="doctor-call doctor-call--empty">
        <span>{tr("Numéro du médecin du meeting pas encore renseigné pour les chefs d'équipe.", "Meeting doctor's number not set yet for team leads.")}</span>
        <NavLink className="doctor-call__ghost" to={SETTINGS_ROUTE}>{tr("Renseigner dans Réglages", "Set it in Settings")}</NavLink>
      </div>
    ) : null;
  }

  return (
    <div className={`doctor-call${compact ? " doctor-call--compact" : ""}`}>
      <a className="doctor-call__button" href={telHref(phone)}>
        <CrossIcon />
        <span className="doctor-call__text">
          <strong>{tr("Appeler le médecin du meeting", "Call the meeting doctor")}</strong>
          <span>{[name, phone].filter(Boolean).join(" · ")}</span>
        </span>
      </a>
    </div>
  );
}

// Réglages › Contacts d'urgence.
function EmergencyContactsSettingsPage() {
  const tr = useTr();
  const doctor = useMeetingDoctor();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ tone: "", text: "" });
  const values = form || { name: doctor.name, phone: doctor.phone };
  const dirty = Boolean(form) && (form.name.trim() !== doctor.name || form.phone.trim() !== doctor.phone);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setMessage({ tone: "", text: "" });
    try {
      await setDoc(
        doc(db, ...MEETING_DOCTOR_DOC_PATH),
        { name: values.name.trim(), phone: values.phone.trim(), updatedAt: serverTimestamp() },
        { merge: true },
      );
      setForm(null);
      setMessage({ tone: "ok", text: tr("Enregistré. Les chefs d'équipe voient le bouton tout de suite.", "Saved. Team leads see the button right away.") });
    } catch {
      setMessage({ tone: "error", text: tr("Enregistrement impossible. Réessayez.", "Could not save. Please try again.") });
    } finally {
      setSaving(false);
    }
  }

  const update = (key) => (event) => setForm({ ...values, [key]: event.target.value });

  return (
    <section className="doctor-settings">
      <div className="doctor-settings__card">
        <div className="doctor-settings__head">
          <CrossIcon />
          <div>
            <h2>{tr("Médecin du meeting", "Meeting doctor")}</h2>
            <p>
              {tr(
                "Affiché aux chefs d'équipe sous forme de bouton « Appeler », sur Mon équipe et sur leur accueil. Ni les bénévoles ni les parents ne le voient.",
                "Shown to team leads as a “Call” button on My team and on their home page. Volunteers and parents don't see it.",
              )}
            </p>
          </div>
        </div>
        {doctor.loading ? (
          <p className="doctor-settings__note">{tr("Chargement…", "Loading…")}</p>
        ) : (
          <form className="doctor-settings__form" onSubmit={save}>
            <label>
              <span>{tr("Nom", "Name")}</span>
              <input value={values.name} onChange={update("name")} placeholder={tr("ex. Dr Dupont (facultatif)", "e.g. Dr Smith (optional)")} />
            </label>
            <label>
              <span>{tr("Téléphone", "Phone")}</span>
              <input type="tel" value={values.phone} onChange={update("phone")} placeholder="+352 …" />
            </label>
            <div className="doctor-settings__actions">
              {message.text ? <span className={`doctor-settings__msg doctor-settings__msg--${message.tone}`}>{message.text}</span> : null}
              {dirty ? (
                <button type="button" className="doctor-call__ghost" onClick={() => setForm(null)} disabled={saving}>
                  {tr("Annuler", "Cancel")}
                </button>
              ) : null}
              <button type="submit" className="doctor-call__save" disabled={saving || !dirty}>
                {saving ? tr("Enregistrement…", "Saving…") : tr("Enregistrer", "Save")}
              </button>
            </div>
          </form>
        )}
        {!doctor.loading && doctor.phone ? (
          <div className="doctor-settings__preview">
            <span>{tr("Aperçu pour les chefs d'équipe :", "Preview for team leads:")}</span>
            <MeetingDoctorButton compact />
          </div>
        ) : null}
      </div>
    </section>
  );
}

export { EmergencyContactsSettingsPage, MeetingDoctorButton };
