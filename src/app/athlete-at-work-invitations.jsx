import { useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useAuth } from "../context/auth-context";
import { buildAppUrl } from "../services/app-url";
import { useTr } from "./use-tr";
import { VipInvitationPreviewDialog } from "./vip-invitation-preview-dialog";
import { buildVipFullName, getInvitationCurrentEditionValue, isInvitationArchived } from "./vip-helpers";
import { getConferenceInviteValue, listConferenceVisits } from "./conference-contacts";
import { ContactImportPanel } from "./athlete-at-work-contact-import";
import { WORK_CONFERENCE_PUBLIC_DOC, buildPublicConferencePage, findInvitationGuest, fold, samePublicPage } from "./athlete-at-work";

// Onglet Invitations : mise en ligne de la page /athlete-at-work et envoi du
// lien aux invités de la conférence. Ils sont dans le carnet VIP (jamais
// recopié), colonne Conférence (vide = comme la colonne VIP) ; les anciens
// participants y sont ajoutés en « conférence seulement ». Le suivi des envois
// est gardé à part : conferenceInvitations.{édition}.

const PUBLIC_PATH = "/athlete-at-work";

function InvitationsTab({ editionId, info, speakers, guests, run, setMessage, infoIsDraft, loadMailQueueModule }) {
  const tr = useTr();
  const { userProfile } = useAuth();
  const [page, setPage] = useState(undefined);
  const [contacts, setContacts] = useState(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => onSnapshot(doc(db, ...WORK_CONFERENCE_PUBLIC_DOC), (snapshot) => setPage(snapshot.exists() ? snapshot.data() : null), () => setFailed(true)), []);
  useEffect(() => onSnapshot(
    collection(db, "vipInvitations"),
    (snapshot) => setContacts(snapshot.docs.map((item) => ({ ...item.data(), id: item.id }))),
    () => setFailed(true),
  ), []);

  const rows = useMemo(() => (contacts || [])
    .filter((contact) => !isInvitationArchived(contact) && getConferenceInviteValue(contact, editionId) === "oui")
    .map((contact) => {
      const sentAt = contact.conferenceInvitations?.[editionId]?.sentAt;
      return {
        ...contact,
        isVip: getInvitationCurrentEditionValue(contact, editionId) === "oui",
        visits: listConferenceVisits(contact),
        // Lu par l'aperçu : le statut de CET envoi, pas celui de l'invitation VIP.
        invitationMailStatus: contact.conferenceInvitations?.[editionId] ? "sent" : "not_sent",
        conferenceSentAt: sentAt?.toDate?.() || null,
        guest: findInvitationGuest(contact, guests),
      };
    })
    .sort((a, b) => String(a.lastName || a.organization || "").localeCompare(String(b.lastName || b.organization || ""), "fr")), [contacts, editionId, guests]);

  if (failed) return <p className="aaw-sheet aaw-band aaw-error">{tr("Invitations impossibles à charger. Recharge la page.", "Invitations could not be loaded. Reload the page.")}</p>;
  if (page === undefined || !contacts) return <p className="aaw-sheet aaw-band">{tr("Chargement…", "Loading…")}</p>;

  const online = page && page.editionId === editionId ? page : null;
  const next = buildPublicConferencePage({ editionId, info, speakers, open: online ? online.open : true });
  const outdated = online && !samePublicPage(online, next);
  const missing = [
    !info.theme && tr("thème", "theme"),
    !info.room && tr("salle", "room"),
    !next.speakers.length && tr("intervenant confirmé", "confirmed speaker"),
  ].filter(Boolean);
  const canSend = Boolean(online?.open) && !outdated;

  const publish = async (value, okText) => {
    setBusy(true);
    await run(() => setDoc(doc(db, ...WORK_CONFERENCE_PUBLIC_DOC), { ...value, updatedAt: serverTimestamp() }), okText);
    setBusy(false);
  };

  const needle = fold(search);
  const hasEmail = (row) => Boolean(String(row.email || "").trim());
  const isSent = (row) => row.invitationMailStatus === "sent";
  const visible = rows.filter((row) => {
    if (filter === "todo" && (isSent(row) || row.guest || !hasEmail(row))) return false;
    if (filter === "sent" && !isSent(row)) return false;
    if (filter === "registered" && !row.guest) return false;
    if (filter === "vip" && !row.isVip) return false;
    if (filter === "conference" && row.isVip) return false;
    if (filter === "came" && !row.visits.length) return false;
    if (filter === "silent" && (!isSent(row) || row.guest)) return false;
    return !needle || fold(`${buildVipFullName(row)} ${row.organization || ""} ${row.email || ""}`).includes(needle);
  });
  const selectable = visible.filter(hasEmail);
  // Seules les lignes visibles comptent : rien de coché ne part sans être à l'écran.
  const chosen = selectable.filter((row) => selected.has(row.id));
  const toggle = (id) => setSelected((current) => {
    const copy = new Set(current);
    if (!copy.delete(id)) copy.add(id);
    return copy;
  });

  async function openPreview(list) {
    try {
      const [mailQueue, mail] = await Promise.all([loadMailQueueModule(), import("../services/athlete-at-work-mail")]);
      const buildMail = (row) => mail.buildConferenceInvitationMail({
        page: online,
        invitation: row,
        url: buildAppUrl(`${PUBLIC_PATH}?lang=${row.invitationMailLanguage === "en" ? "en" : "fr"}`),
      });
      setPreview({ list, buildMail, send: mailQueue.enqueueTransactionalMail });
    } catch (failure) {
      console.error("Athlete@Work preview failed", failure);
      setMessage({ type: "error", text: tr("Aperçu impossible. Recharge la page.", "Preview failed. Reload the page.") });
    }
  }

  // Un e-mail par personne, marqué dès qu'il est parti : en cas de coupure, on sait où reprendre.
  async function sendAll() {
    const list = preview.list.filter(hasEmail);
    const sentBy = [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(" ").trim();
    let sent = 0;
    setBusy(true);
    try {
      for (const row of list) {
        await preview.send(preview.buildMail(row));
        sent += 1;
        await updateDoc(doc(db, "vipInvitations", row.id), {
          [`conferenceInvitations.${editionId}`]: { sentAt: serverTimestamp(), sentBy },
        });
      }
      setMessage({ type: "ok", text: tr(`${sent} invitation(s) envoyée(s).`, `${sent} invitation(s) sent.`) });
      setSelected(new Set());
    } catch (failure) {
      console.error("Athlete@Work invitation failed", failure?.message);
      setMessage({ type: "error", text: tr(`L'envoi s'est arrêté après ${sent} e-mail(s) sur ${list.length}. Les personnes déjà invitées sont marquées.`, `Sending stopped after ${sent} of ${list.length} e-mail(s). People already invited are marked.`) });
    } finally {
      setBusy(false);
      setPreview(null);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(buildAppUrl(PUBLIC_PATH));
      setMessage({ type: "ok", text: tr("Lien copié.", "Link copied.") });
    } catch {
      setMessage({ type: "error", text: buildAppUrl(PUBLIC_PATH) });
    }
  }

  const sentCount = rows.filter(isSent).length;
  const dateLabel = (date) => (date ? date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) : "");

  return (
    <div className="aaw-sheet">
      <div className="aaw-toolbar">
        <strong className={online?.open ? "aaw-ok" : ""}>
          {!online ? tr("Page d'invitation pas encore en ligne", "Invitation page not online yet")
            : online.open ? tr("Page en ligne, inscriptions ouvertes", "Page online, registration open")
              : tr("Page en ligne, inscriptions fermées", "Page online, registration closed")}
        </strong>
        {outdated ? <span className="aaw-error">{tr("Tes derniers changements n'y sont pas encore.", "Your latest changes are not on it yet.")}</span> : null}
        {missing.length ? <span className="aaw-muted">{tr("Manque encore :", "Still missing:")} {missing.join(", ")}</span> : null}
        <span className="aaw-spacer" />
        {online ? <a className="aaw-link" href={PUBLIC_PATH} target="_blank" rel="noreferrer">{tr("Voir la page ↗", "View page ↗")}</a> : null}
        {online ? <button type="button" className="aaw-link" onClick={copyLink}>{tr("Copier le lien", "Copy link")}</button> : null}
        {online ? (
          <button type="button" className="aaw-btn" disabled={busy} onClick={() => publish({ ...online, open: !online.open }, online.open ? tr("Inscriptions fermées.", "Registration closed.") : tr("Inscriptions ouvertes.", "Registration open."))}>
            {online.open ? tr("Fermer les inscriptions", "Close registration") : tr("Rouvrir les inscriptions", "Reopen registration")}
          </button>
        ) : null}
        {!online || outdated ? (
          <button type="button" className="aaw-btn aaw-btn--primary" disabled={busy || infoIsDraft || !info.date} onClick={() => publish(next, online ? tr("Page mise à jour.", "Page updated.") : tr("Page en ligne.", "Page online."))}>
            {online ? tr("Mettre la page à jour", "Update page") : tr("Mettre en ligne", "Put online")}
          </button>
        ) : null}
      </div>
      {infoIsDraft ? <p className="aaw-band">{tr("Enregistre d'abord l'onglet Infos & déroulé.", "Save the Info & programme tab first.")}</p> : null}

      <div className="aaw-toolbar aaw-toolbar--bottom">
        <input type="search" className="aaw-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr("Nom, organisation…", "Name, organisation…")} aria-label={tr("Rechercher", "Search")} />
        <select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label={tr("Filtrer", "Filter")}>
          <option value="all">{tr("Tous les invités", "All guests")}</option>
          <option value="vip">{tr("Invités VIP", "VIP guests")}</option>
          <option value="conference">{tr("Conférence seulement", "Conference only")}</option>
          <option value="came">{tr("Déjà venus", "Came before")}</option>
          <option value="todo">{tr("À inviter", "To invite")}</option>
          <option value="sent">{tr("Déjà invités", "Already invited")}</option>
          <option value="silent">{tr("Invités sans réponse", "Invited, no reply")}</option>
          <option value="registered">{tr("Inscrits", "Registered")}</option>
        </select>
        <span className="aaw-muted">{tr(`${visible.length} / ${rows.length} · ${sentCount} invité(s)`, `${visible.length} / ${rows.length} · ${sentCount} invited`)}</span>
        <span className="aaw-spacer" />
        <button type="button" className="aaw-btn" disabled={importing} onClick={() => setImporting(true)}>{tr("Ajouter des contacts", "Add contacts")}</button>
        {!canSend ? <span className="aaw-muted">{tr("L'envoi s'ouvre quand la page est en ligne et à jour.", "Sending opens once the page is online and up to date.")}</span> : null}
        <button type="button" className="aaw-btn aaw-btn--primary" disabled={!canSend || busy || !chosen.length} onClick={() => openPreview(chosen)}>
          {tr("Aperçu et envoi", "Preview and send")}{chosen.length ? ` (${chosen.length})` : ""}
        </button>
      </div>

      {importing ? <ContactImportPanel editionId={editionId} contacts={contacts} run={run} onClose={() => setImporting(false)} /> : null}

      <div className="aaw-scroll">
        <table>
          <thead><tr>
            <th><input type="checkbox" aria-label={tr("Tout cocher", "Select all")} disabled={!selectable.length} checked={selectable.length > 0 && chosen.length === selectable.length} onChange={(event) => setSelected(event.target.checked ? new Set(selectable.map((row) => row.id)) : new Set())} /></th>
            <th>{tr("Nom", "Name")}</th><th>{tr("Organisation", "Organisation")}</th><th>E-mail</th><th title={tr("VIP : invité au meeting aussi. Conférence : invité à la conférence seulement.", "VIP: also invited to the meeting. Conference: conference only.")}>{tr("Liste", "List")}</th><th>{tr("Déjà venu", "Came")}</th><th>{tr("Langue", "Language")}</th><th>{tr("Invitation", "Invitation")}</th><th>{tr("Réponse", "Reply")}</th>
          </tr></thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id}>
                <td><input type="checkbox" disabled={!hasEmail(row)} checked={hasEmail(row) && selected.has(row.id)} onChange={() => toggle(row.id)} aria-label={`${tr("Cocher", "Select")} ${buildVipFullName(row) || row.organization || ""}`} /></td>
                <td className="aaw-name">{buildVipFullName(row) || tr("Sans nom", "No name")}</td>
                <td>{row.organization || "—"}</td>
                <td>{hasEmail(row) ? row.email : <span className="aaw-muted">{tr("Pas d'e-mail", "No e-mail")}</span>}</td>
                <td>{row.isVip ? "VIP" : <span className="aaw-muted">{tr("Conférence", "Conference")}</span>}</td>
                <td>{row.visits.length ? row.visits.join(" · ") : <span className="aaw-muted">—</span>}</td>
                <td>{row.invitationMailLanguage === "en" ? "EN" : "FR"}</td>
                <td className={isSent(row) ? "aaw-ok" : "aaw-muted"}>{isSent(row) ? `${tr("Envoyée", "Sent")} ${dateLabel(row.conferenceSentAt)}` : tr("Pas envoyée", "Not sent")}</td>
                <td className={row.guest && !row.guest.cancelled ? "aaw-ok" : "aaw-muted"}>{row.guest ? (row.guest.cancelled ? tr("Annulé", "Cancelled") : `${tr("Inscrit", "Registered")}${row.guest.lunch ? " + lunch" : ""}`) : "—"}</td>
              </tr>
            ))}
            {!visible.length ? <tr><td colSpan={9} className="aaw-muted">{rows.length ? tr("Personne ne correspond.", "No match.") : tr("Aucun invité pour cette édition. Ajoute des contacts, ou coche Conférence dans VIP › Invitations.", "No guests for this edition. Add contacts, or tick Conference in VIP › Invitations.")}</td></tr> : null}
          </tbody>
        </table>
      </div>

      <p className="aaw-band aaw-muted">{tr("Pour retirer quelqu'un de cette liste : VIP › Invitations, colonne Conférence → Non. L'invitation au meeting en VIP part de la page VIP.", "To remove someone from this list: VIP › Invitations, Conference column → No. The VIP meeting invitation is sent from the VIP page.")}</p>

      {preview ? <VipInvitationPreviewDialog invitations={preview.list} buildMail={preview.buildMail} sending={busy} onCancel={() => setPreview(null)} onSend={sendAll} /> : null}
    </div>
  );
}

export { InvitationsTab };
