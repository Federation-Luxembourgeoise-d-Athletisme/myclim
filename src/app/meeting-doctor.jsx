import { useEffect, useState } from "react";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useTr } from "./use-tr";
import "./meeting-doctor.css";

// Numéro du médecin du meeting, pour les chefs d'équipe : un gros bouton
// « Appeler » (lien tel:). Saisi par l'organisation (admin / gestionnaire) ;
// lisible seulement par l'organisation et les chefs d'équipe (firestore.rules).
const MEETING_DOCTOR_DOC_PATH = ["appSettings", "meetingDoctor"];

function useMeetingDoctor(enabled = true) {
  const [doctor, setDoctor] = useState({ name: "", phone: "" });
  const [loading, setLoading] = useState(Boolean(enabled));
  useEffect(() => {
    if (!enabled) return undefined;
    return onSnapshot(
      doc(db, ...MEETING_DOCTOR_DOC_PATH),
      (snapshot) => {
        const data = snapshot.exists() ? snapshot.data() : {};
        setDoctor({ name: String(data.name || "").trim(), phone: String(data.phone || "").trim() });
        setLoading(false);
      },
      () => setLoading(false),
    );
  }, [enabled]);
  return { ...doctor, loading };
}

function telHref(phone) {
  return `tel:${String(phone).replace(/[^\d+]/g, "")}`;
}

function MeetingDoctorButton({ canEdit = false, compact = false }) {
  const tr = useTr();
  const { name, phone, loading } = useMeetingDoctor(true);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function startEditing() {
    setForm({ name, phone });
    setError("");
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await setDoc(
        doc(db, ...MEETING_DOCTOR_DOC_PATH),
        { name: form.name.trim(), phone: form.phone.trim(), updatedAt: serverTimestamp() },
        { merge: true },
      );
      setEditing(false);
    } catch {
      setError(tr("Enregistrement impossible. Réessayez.", "Could not save. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return null;

  if (editing) {
    return (
      <form className="doctor-call doctor-call--edit" onSubmit={save}>
        <span className="doctor-call__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3Z" /></svg>
        </span>
        <input
          value={form.name}
          onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
          placeholder={tr("Nom du médecin (facultatif)", "Doctor's name (optional)")}
          aria-label={tr("Nom du médecin", "Doctor's name")}
        />
        <input
          type="tel"
          value={form.phone}
          onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
          placeholder="+352 …"
          aria-label={tr("Téléphone du médecin", "Doctor's phone")}
        />
        <button type="button" className="doctor-call__ghost" onClick={() => setEditing(false)} disabled={saving}>
          {tr("Annuler", "Cancel")}
        </button>
        <button type="submit" className="doctor-call__save" disabled={saving}>
          {saving ? tr("Enregistrement…", "Saving…") : tr("Enregistrer", "Save")}
        </button>
        {error ? <span className="doctor-call__error">{error}</span> : null}
      </form>
    );
  }

  if (!phone) {
    return canEdit ? (
      <div className="doctor-call doctor-call--empty">
        <span>{tr("Numéro du médecin du meeting pas encore renseigné pour les chefs d'équipe.", "Meeting doctor's number not set yet for team leads.")}</span>
        <button type="button" className="doctor-call__ghost" onClick={startEditing}>{tr("Renseigner", "Add it")}</button>
      </div>
    ) : null;
  }

  return (
    <div className={`doctor-call${compact ? " doctor-call--compact" : ""}`}>
      <a className="doctor-call__button" href={telHref(phone)}>
        <span className="doctor-call__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7V3Z" /></svg>
        </span>
        <span className="doctor-call__text">
          <strong>{tr("Appeler le médecin du meeting", "Call the meeting doctor")}</strong>
          <span>{[name, phone].filter(Boolean).join(" · ")}</span>
        </span>
      </a>
      {canEdit ? (
        <button type="button" className="doctor-call__ghost" onClick={startEditing}>{tr("Modifier", "Edit")}</button>
      ) : null}
    </div>
  );
}

export { MeetingDoctorButton };
