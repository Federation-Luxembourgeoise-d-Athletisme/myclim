import { useMemo, useRef, useState } from "react";
import { useTr } from "./use-tr";
import {
  ASSIGNMENT_MAIL_FIELDS,
  DEFAULT_ASSIGNMENT_MAIL,
  fillAssignmentMail,
  normalizeAssignmentMail,
} from "./volunteer-assignment-mail";

// Équipes bénévoles › « Envoyer les e-mails » : fenêtre d'aperçu avant l'envoi
// (Margot, 09/12/2026). À gauche le texte modifiable (les champs entre
// accolades sont remplis pour chaque personne), à droite l'e-mail tel qu'il
// partira, bénévole par bénévole. Le texte peut être gardé pour les prochains
// envois (appSettings/volunteerAssignmentMail).

function sameTemplate(left, right) {
  return left.subject === right.subject && left.bodyFr === right.bodyFr && left.bodyEn === right.bodyEn;
}

export function AssignmentMailDialog({ volunteers, template, getMailData, nameOf, onCancel, onSend }) {
  const tr = useTr();
  const saved = normalizeAssignmentMail(template);
  const [draft, setDraft] = useState(saved);
  const [keepText, setKeepText] = useState(true);
  const [previewId, setPreviewId] = useState(volunteers[0]?.id || "");
  const lastField = useRef({ key: "bodyFr", element: null });

  const previewVolunteer = volunteers.find((volunteer) => volunteer.id === previewId) || volunteers[0];
  const preview = useMemo(
    () => (previewVolunteer ? fillAssignmentMail(draft, getMailData(previewVolunteer)) : null),
    [draft, previewVolunteer, getMailData],
  );
  const withoutEmail = volunteers.filter((volunteer) => !volunteer.email);
  const changed = !sameTemplate(draft, saved);
  const isDefault = sameTemplate(draft, DEFAULT_ASSIGNMENT_MAIL);

  function update(key, value) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  // Clic sur un champ ({prénom}…) : inséré là où était le curseur.
  function insertField(field) {
    const { key, element } = lastField.current;
    const current = draft[key];
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? current.length;
    update(key, `${current.slice(0, start)}${field}${current.slice(end)}`);
    window.requestAnimationFrame(() => {
      if (!element) return;
      element.focus();
      element.setSelectionRange(start + field.length, start + field.length);
    });
  }

  const remember = (key) => (event) => {
    lastField.current = { key, element: event.target };
  };

  return (
    <div className="tw-modal" role="dialog" aria-modal="true" aria-label={tr("E-mail d'affectation", "Assignment e-mail")}>
      <div className="tw-modal__box">
        <div className="tw-modal__head">
          <h2>{tr("E-mail d'affectation", "Assignment e-mail")}</h2>
          <span className="tw-count">
            {tr(`${volunteers.length} destinataire(s)`, `${volunteers.length} recipient(s)`)}
          </span>
          <button className="tw-x tw-modal__close" type="button" aria-label={tr("Fermer", "Close")} onClick={onCancel}>×</button>
        </div>

        <div className="tw-modal__body">
          <section className="tw-mail-edit">
            <label className="tw-field">
              <span>{tr("Objet", "Subject")}</span>
              <input className="tw-input" value={draft.subject} onChange={(event) => update("subject", event.target.value)} onFocus={remember("subject")} onSelect={remember("subject")} />
            </label>
            <label className="tw-field">
              <span>{tr("Texte français", "French text")}</span>
              <textarea className="tw-input" rows={12} value={draft.bodyFr} onChange={(event) => update("bodyFr", event.target.value)} onFocus={remember("bodyFr")} onSelect={remember("bodyFr")} />
            </label>
            <label className="tw-field">
              <span>{tr("Texte anglais (encadré « English »)", "English text (\"English\" box)")}</span>
              <textarea className="tw-input" rows={10} value={draft.bodyEn} onChange={(event) => update("bodyEn", event.target.value)} onFocus={remember("bodyEn")} onSelect={remember("bodyEn")} />
            </label>
            <div className="tw-mail-fields">
              <span>{tr("Champs remplis pour chaque personne :", "Filled in for each person:")}</span>
              {ASSIGNMENT_MAIL_FIELDS.map((field) => (
                <button key={field} className="tw-chip" type="button" onClick={() => insertField(field)}>{field}</button>
              ))}
              <small>
                {tr(
                  "Une ligne avec {autres équipes} disparaît pour qui n'a qu'une équipe. En anglais, la fonction est traduite (Team leader, Volunteer…).",
                  "A line with {autres équipes} is dropped for people in one team only. In English the role is translated (Team leader, Volunteer…).",
                )}
              </small>
            </div>
          </section>

          <section className="tw-mail-preview">
            <label className="tw-field">
              <span>{tr("Aperçu pour", "Preview for")}</span>
              <select className="tw-input" value={previewVolunteer?.id || ""} onChange={(event) => setPreviewId(event.target.value)}>
                {volunteers.map((volunteer) => (
                  <option key={volunteer.id} value={volunteer.id}>{nameOf(volunteer)}</option>
                ))}
              </select>
            </label>
            {preview ? (
              <div className="tw-mail-sheet">
                <p className="tw-mail-meta">
                  {tr("À", "To")} : {previewVolunteer.email || <em>{tr("pas d'e-mail — rien ne part", "no e-mail — nothing is sent")}</em>}
                </p>
                <p className="tw-mail-subject">{preview.subject}</p>
                <div className="tw-mail-text">{preview.bodyFr}</div>
                {preview.bodyEn ? (
                  <div className="tw-mail-en">
                    <small>English</small>
                    <div className="tw-mail-text">{preview.bodyEn}</div>
                  </div>
                ) : null}
              </div>
            ) : null}
            {withoutEmail.length ? (
              <p className="tw-mail-warn">
                {tr(
                  `Sans e-mail (marqués « Informé » sans envoi) : ${withoutEmail.map(nameOf).join(", ")}`,
                  `No e-mail (marked "Informed" without sending): ${withoutEmail.map(nameOf).join(", ")}`,
                )}
              </p>
            ) : null}
          </section>
        </div>

        <div className="tw-modal__foot">
          <label className="tw-mail-keep">
            <input checked={keepText} disabled={!changed} type="checkbox" onChange={(event) => setKeepText(event.target.checked)} />
            {tr("Garder ce texte pour les prochains envois", "Keep this text for the next sends")}
          </label>
          <button className="tw-btn tw-btn--sm" disabled={isDefault} type="button" onClick={() => setDraft({ ...DEFAULT_ASSIGNMENT_MAIL })}>
            {tr("Texte standard", "Standard text")}
          </button>
          <span className="tw-grow" />
          <button className="tw-btn" type="button" onClick={onCancel}>{tr("Annuler", "Cancel")}</button>
          <button
            className="tw-btn tw-btn--red"
            disabled={!draft.subject.trim() || !draft.bodyFr.trim()}
            type="button"
            onClick={() => onSend({ template: draft, saveTemplate: changed && keepText })}
          >
            {tr(`Envoyer (${volunteers.length})`, `Send (${volunteers.length})`)}
          </button>
        </div>
      </div>
    </div>
  );
}
