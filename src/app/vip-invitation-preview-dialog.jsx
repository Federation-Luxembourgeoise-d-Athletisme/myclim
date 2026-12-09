import { useMemo, useState } from "react";
import { useTr } from "./use-tr";
import { buildVipFullName } from "./vip-helpers";
import "./vip-invitation-preview.css";

// Invitations VIP : aperçu avant l'envoi (Margot, 09/12/2026). À gauche les
// destinataires, à droite l'e-mail exact tel qu'il partira (objet, formule
// d'appel, langue, lien) pour la personne choisie. Chaque invité reçoit son
// propre e-mail, seul en « À » : personne ne voit les adresses des autres.

export function VipInvitationPreviewDialog({ invitations, buildMail, sending, onCancel, onSend }) {
  const tr = useTr();
  const [previewId, setPreviewId] = useState(invitations[0]?.id || "");
  const withEmail = invitations.filter((invitation) => String(invitation.email || "").trim());
  const withoutEmail = invitations.filter((invitation) => !String(invitation.email || "").trim());
  const alreadySent = withEmail.filter((invitation) => invitation.invitationMailStatus === "sent");

  const current = invitations.find((invitation) => invitation.id === previewId) || invitations[0];
  const mail = useMemo(() => (current ? buildMail(current) : null), [current, buildMail]);

  const nameOf = (invitation) => buildVipFullName(invitation) || invitation.organization || invitation.email || "—";

  return (
    <div className="vip-mail-modal" role="dialog" aria-modal="true" aria-label={tr("Aperçu de l'invitation VIP", "VIP invitation preview")}>
      <div className="vip-mail-modal__box">
        <div className="vip-mail-modal__head">
          <h2>{tr("Aperçu de l'invitation VIP", "VIP invitation preview")}</h2>
          <span className="vip-mail-count">{tr(`${withEmail.length} e-mail(s) à envoyer`, `${withEmail.length} e-mail(s) to send`)}</span>
          <button className="vip-mail-x" type="button" aria-label={tr("Fermer", "Close")} onClick={onCancel} disabled={sending}>×</button>
        </div>

        <p className="vip-mail-privacy">
          {tr(
            "Envoi individuel : chaque invité reçoit son propre e-mail, avec sa seule adresse en « À ». Aucune copie, personne ne voit les adresses des autres.",
            "Sent one by one: each guest gets their own e-mail with only their address in \"To\". No copies, nobody sees the other addresses.",
          )}
        </p>

        <div className="vip-mail-modal__body">
          <aside className="vip-mail-list">
            {invitations.map((invitation) => {
              const hasEmail = Boolean(String(invitation.email || "").trim());
              return (
                <button
                  key={invitation.id}
                  type="button"
                  className={`vip-mail-list__row${invitation.id === current?.id ? " is-active" : ""}${hasEmail ? "" : " is-off"}`}
                  onClick={() => setPreviewId(invitation.id)}
                >
                  <span className="vip-mail-list__name">
                    {nameOf(invitation)}
                    <span className="vip-mail-tag">{invitation.invitationMailLanguage === "en" ? "EN" : "FR"}</span>
                    {invitation.invitationMailStatus === "sent" ? (
                      <span className="vip-mail-tag vip-mail-tag--sent">{tr("déjà envoyé", "already sent")}</span>
                    ) : null}
                  </span>
                  <span className="vip-mail-list__mail">{hasEmail ? invitation.email : tr("pas d'e-mail — ignoré", "no e-mail — skipped")}</span>
                </button>
              );
            })}
          </aside>

          <section className="vip-mail-preview">
            {mail ? (
              <>
                <dl className="vip-mail-meta">
                  <dt>{tr("De", "From")}</dt>
                  <dd>CMCM Luxembourg Indoor Meeting</dd>
                  <dt>{tr("À", "To")}</dt>
                  <dd>{mail.to || <em>{tr("pas d'e-mail — rien ne part", "no e-mail — nothing is sent")}</em>}</dd>
                  <dt>{tr("Objet", "Subject")}</dt>
                  <dd><strong>{mail.subject}</strong></dd>
                  <dt>{tr("Langue", "Language")}</dt>
                  <dd>{current.invitationMailLanguage === "en" ? tr("Anglais", "English") : tr("Français", "French")}</dd>
                  <dt>{tr("Catégorie", "Category")}</dt>
                  <dd>{current.category || "—"}{current.organization ? ` · ${current.organization}` : ""}</dd>
                  <dt>{tr("Formule", "Greeting")}</dt>
                  <dd>
                    {mail.greeting}
                    {current.mailGreetingLabel ? null : <span className="vip-mail-dim"> {tr("(automatique)", "(automatic)")}</span>}
                  </dd>
                </dl>
                <iframe className="vip-mail-frame" title={tr("Contenu de l'e-mail", "E-mail content")} srcDoc={mail.html} sandbox="allow-same-origin" />
              </>
            ) : null}
          </section>
        </div>

        <div className="vip-mail-modal__foot">
          {withoutEmail.length ? (
            <span className="vip-mail-warn">
              {tr(`${withoutEmail.length} sans e-mail, non envoyé(s)`, `${withoutEmail.length} without e-mail, not sent`)}
            </span>
          ) : null}
          {alreadySent.length ? (
            <span className="vip-mail-warn">
              {tr(`${alreadySent.length} déjà invité(s) : l'e-mail repartira`, `${alreadySent.length} already invited: the e-mail will go again`)}
            </span>
          ) : null}
          <span className="vip-mail-grow" />
          <button className="button button--secondary" type="button" onClick={onCancel} disabled={sending}>
            {tr("Annuler", "Cancel")}
          </button>
          <button className="button button--primary" type="button" disabled={!withEmail.length || sending} onClick={onSend}>
            {sending ? tr("Envoi…", "Sending…") : tr(`Envoyer (${withEmail.length})`, `Send (${withEmail.length})`)}
          </button>
        </div>
      </div>
    </div>
  );
}
