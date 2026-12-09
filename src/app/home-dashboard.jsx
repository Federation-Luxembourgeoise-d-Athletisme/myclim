import { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../services/firebase";
import { useTr } from "./use-tr";
import { useLanguage } from "./language-context";
import "./home-dashboard.css";

import photoKids from "../assets/site-gallery/preprog-kids-1.jpg";
import photoVolunteers from "../assets/site-gallery/gallery-volunteers.jpg";
import photoAmbiance from "../assets/site-gallery/ambiance-1.jpg";
import photoCoque from "../assets/site-gallery/Coque2026-2.jpg";
import photoKids2 from "../assets/site-gallery/preprog-kids-2.jpg";
import photoWinner from "../assets/site-gallery/gallery-winner.jpg";
import photoTicketAmbiance from "../assets/site-gallery/ticket-ambiance-2.jpg";

// Accueil MyCLIM : bandeau photo + compte à rebours, bloc propre au rôle,
// échéances, infos pratiques (modifiables par rôle), contact, raccourcis,
// galerie. Maquette validée : design/accueil/index.html (2026-12-08).

const HOME_PRACTICAL_INFO_DOC_PATH = ["appSettings", "homePracticalInfo"];
const CONTACT_EMAIL = "events@fla.lu";

const HERO_PHOTOS = {
  parent: photoKids,
  volunteer: photoVolunteers,
  teamLead: photoVolunteers,
  staff: photoAmbiance,
  other: photoAmbiance,
};

const GALLERY_PHOTOS = [photoAmbiance, photoKids2, photoWinner, photoTicketAmbiance];

const ICON_PATHS = {
  cal: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></>,
  kid: <><circle cx="12" cy="7" r="3.5" /><path d="M5 21a7 7 0 0 1 14 0" /></>,
  doc: <><path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M14 3v5h5" /></>,
  team: <><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20a6 6 0 0 1 12 0M15 20a4.5 4.5 0 0 1 6.5-4" /></>,
  check: <path d="m5 12 4 4 10-10" />,
  euro: <path d="M17 6a7 7 0 1 0 0 12M4 10h9M4 14h9" />,
  badge: <><rect x="5" y="3" width="14" height="18" rx="2" /><circle cx="12" cy="10" r="3" /><path d="M8 17h8" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2ZM10 21h4" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>,
  chat: <><path d="M4 5h16v11H9l-5 4V5Z" /><path d="M8 10h8M8 13h5" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  food: <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2 6 0 8v10" />,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4V8Z" /><circle cx="12" cy="13" r="3.5" /></>,
  pin: <><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></>,
  door: <path d="M6 21V4h10v17M4 21h16M13 12h.5" />,
  bag: <><path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
  ticket: <><path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4V7Z" /><path d="M14 7v10" /></>,
  car: <><path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2" /><circle cx="8" cy="13" r=".8" /><circle cx="16" cy="13" r=".8" /></>,
  shirt: <path d="M8 4 4 7l2 3 2-1v11h8V9l2 1 2-3-4-3a4 4 0 0 1-8 0Z" />,
  radio: <><rect x="6" y="8" width="12" height="13" rx="2" /><path d="M9 8 15 3M10 13h4M10 16h4" /></>,
  run: <><circle cx="14" cy="4.5" r="2" /><path d="M8 21l3-6 3 3 1 3M6 12l3-3 4 1 2 3h3M11 15l1-5" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13 7l4 4" />,
  map: <><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z" /><path d="M9 4v14M15 6v14" /></>,
};

// Icônes proposées dans l'éditeur des infos pratiques.
const PRACTICAL_ICON_LABELS = {
  pin: ["Lieu", "Place"], door: ["Entrée", "Entrance"], clock: ["Horaire", "Time"], mic: ["Briefing", "Briefing"],
  food: ["Repas", "Meal"], bag: ["À prévoir", "To bring"], shirt: ["Tenue", "Outfit"], car: ["Parking", "Parking"],
  ticket: ["Billet", "Ticket"], badge: ["Badge", "Badge"], radio: ["Radio", "Radio"], run: ["Course", "Race"], info: ["Info", "Info"],
};
const PRACTICAL_ICON_CHOICES = ["pin", "door", "clock", "mic", "food", "bag", "shirt", "car", "ticket", "badge", "radio", "run", "info"];

function HomeIcon({ name, tone = "" }) {
  return (
    <span className={`home-ic${tone ? ` home-ic--${tone}` : ""}`} aria-hidden="true">
      <svg viewBox="0 0 24 24">{ICON_PATHS[name] || ICON_PATHS.info}</svg>
    </span>
  );
}

function HomeCard({ icon, tone, title, subtitle, action, className = "", children }) {
  return (
    <section className={`home-card ${className}`}>
      <div className="home-card__head">
        <h2>{icon ? <HomeIcon name={icon} tone={tone} /> : null}{title}</h2>
        {action || null}
      </div>
      {subtitle ? <p className="home-card__sub">{subtitle}</p> : null}
      {children}
    </section>
  );
}

function daysUntil(date) {
  if (!date) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / 86400000);
}

function greetingFor(tr) {
  const hour = new Date().getHours();
  if (hour < 12) return tr("Bonjour", "Good morning");
  if (hour < 18) return tr("Bonjour", "Good afternoon");
  return tr("Bonsoir", "Good evening");
}

function HomeHero({ homeRole, eyebrow, firstName, intro, meetingDate, venue, levelLabel }) {
  const tr = useTr();
  const { language } = useLanguage();
  const remaining = daysUntil(meetingDate);
  const dateLabel = meetingDate
    ? meetingDate.toLocaleDateString(language === "fr" ? "fr-LU" : language === "de" ? "de-LU" : "en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  return (
    <section className="home-hero" style={{ "--home-photo": `url(${HERO_PHOTOS[homeRole] || photoAmbiance})` }}>
      <div className="home-hero__text">
        <p className="home-hero__eyebrow">{eyebrow}</p>
        <h1>
          {greetingFor(tr)}
          {firstName ? ` ${firstName}` : ""},
        </h1>
        <p className="home-hero__intro">{intro}</p>
        <div className="home-hero__meta">
          {dateLabel ? (
            <span><svg viewBox="0 0 24 24" aria-hidden="true">{ICON_PATHS.cal}</svg>{dateLabel}</span>
          ) : null}
          {venue ? (
            <span><svg viewBox="0 0 24 24" aria-hidden="true">{ICON_PATHS.pin}</svg>{venue}</span>
          ) : null}
          {levelLabel ? <span className="home-hero__tag">World Athletics Indoor Tour · {levelLabel}</span> : null}
        </div>
      </div>
      {remaining !== null && remaining >= 0 ? (
        <div className="home-hero__count">
          <b>{remaining === 0 ? tr("Jour J", "Today") : `J-${remaining}`}</b>
          <small>{remaining === 0 ? tr("c'est aujourd'hui !", "it's meeting day!") : tr("avant le meeting", "to the meeting")}</small>
        </div>
      ) : null}
    </section>
  );
}

function HomeKpis({ items }) {
  if (!items?.length) return null;
  return (
    <div className="home-kpis">
      {items.map((item) => {
        const body = (
          <>
            <HomeIcon name={item.icon} tone={item.tone === "warn" ? "red" : item.tone === "ok" ? "green" : ""} />
            <div>
              <b>{item.value}</b>
              <span>{item.label}</span>
            </div>
          </>
        );
        return item.to ? (
          <NavLink key={item.key} to={item.to} className={`home-kpi home-kpi--${item.tone || "plain"}`}>{body}</NavLink>
        ) : (
          <div key={item.key} className={`home-kpi home-kpi--${item.tone || "plain"}`}>{body}</div>
        );
      })}
    </div>
  );
}

function HomeTodoList({ items }) {
  return (
    <ul className="home-list">
      {items.map((item) => (
        <li key={item.key}>
          <span className={`home-pill home-pill--${item.tone || "info"}`}>{item.count}</span>
          <span className="home-list__grow">{item.label}</span>
          {item.to ? <NavLink className="home-link" to={item.to}>{item.actionLabel}</NavLink> : null}
        </li>
      ))}
    </ul>
  );
}

function HomeDeadlines({ deadlines, formatDate, emptyLabel, lateLabel }) {
  if (!deadlines.length) return <p className="home-card__sub">{emptyLabel}</p>;
  return (
    <ul className="home-list">
      {deadlines.map((deadline) => (
        <li key={deadline.id}>
          <span className={`home-list__date${deadline.late ? " home-list__date--late" : ""}`}>{formatDate(deadline.date)}</span>
          <span className="home-list__grow">
            {deadline.to ? <NavLink to={deadline.to}>{deadline.label}</NavLink> : deadline.label}
          </span>
          {deadline.late ? <span className="home-pill home-pill--wait">{lateLabel}</span> : null}
        </li>
      ))}
    </ul>
  );
}

// ─── Parent : un bloc par enfant avec sa progression ───────────────────────

function childSteps(row, tr) {
  const status = String(row.status || "");
  const selected = status === "Retenu" || status === "Validé";
  const confirmed = status === "Validé";
  const pending = status === "Demande enregistrée" || status === "Liste d'attente";
  return [
    { key: "registration", label: tr("Inscription", "Registration"), hint: tr("reçue", "received"), state: "done" },
    {
      key: "selection",
      label: tr("Sélection", "Selection"),
      hint: selected ? tr("confirmée", "confirmed") : status === "Liste d'attente" ? tr("liste d'attente", "waiting list") : tr("en cours", "in progress"),
      state: selected ? "done" : pending ? "now" : "todo",
    },
    {
      key: "confirmation",
      label: tr("Votre confirmation", "Your confirmation"),
      hint: confirmed ? tr("reçue", "received") : selected ? tr("à donner", "needed") : "",
      state: confirmed ? "done" : selected ? "now" : "todo",
    },
    { key: "day", label: tr("Jour J", "Meeting day"), hint: "", state: confirmed ? "now" : "todo" },
  ];
}

function childPillTone(status) {
  if (status === "Validé") return "ok";
  if (status === "Retenu") return "info";
  if (status === "Non retenue" || status === "Désisté") return "danger";
  return "wait";
}

function initialsOf(name) {
  return String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function ParentChildrenCard({ rows, loading, formatStatus, childrenRoute }) {
  const tr = useTr();
  return (
    <HomeCard
      icon="kid"
      title={tr("Mes enfants", "My children")}
      subtitle={tr("Inscriptions pour l'édition en cours.", "Registrations for this edition.")}
      action={<NavLink className="home-link" to={childrenRoute}>{tr("Gérer mes enfants →", "Manage my children →")}</NavLink>}
    >
      {loading ? <p className="home-card__sub">{tr("Chargement des inscriptions de vos enfants…", "Loading your children's registrations…")}</p> : null}
      {!loading && rows.length === 0 ? (
        <div className="home-empty">
          <p>{tr("Aucun enfant inscrit pour l'instant.", "No child registered yet.")}</p>
          <NavLink className="button button--primary button-link" to={childrenRoute}>{tr("Inscrire un enfant", "Register a child")}</NavLink>
        </div>
      ) : null}
      {!loading &&
        rows.map((row) => {
          const closed = row.status === "Non retenue" || row.status === "Désisté";
          const detail = [row.category, row.requestType === "porte_panier" ? tr("porte-panier", "basket carrier") : row.requestedEvent]
            .filter(Boolean)
            .join(" · ");
          return (
            <div key={row.id} className="home-child">
              <div className="home-child__row">
                <span className="home-avatar">{initialsOf(row.name)}</span>
                <div className="home-child__who">
                  <strong>{row.name}</strong>
                  <span>{detail || tr("Détails à confirmer", "Details to be confirmed")}</span>
                </div>
                <span className={`home-pill home-pill--${childPillTone(row.status)}`}>{formatStatus(row.status)}</span>
              </div>
              {!closed ? (
                <ol className="home-steps">
                  {childSteps(row, tr).map((step) => (
                    <li key={step.key} className={`home-steps__item home-steps__item--${step.state}`}>
                      <b>{step.label}</b>
                      {step.hint ? <span>{step.hint}</span> : null}
                    </li>
                  ))}
                </ol>
              ) : null}
              {row.practicalInfoText ? <p className="home-child__info">{row.practicalInfoText}</p> : null}
            </div>
          );
        })}
    </HomeCard>
  );
}

// ─── Infos pratiques, modifiables par rôle ─────────────────────────────────

const PRACTICAL_ROLE_KEYS = ["parent", "volunteer", "teamLead", "staff"];

function normalizePracticalItems(items) {
  return (Array.isArray(items) ? items : [])
    .map((item) => ({
      icon: ICON_PATHS[item?.icon] ? item.icon : "info",
      label: String(item?.label || "").trim(),
      value: String(item?.value || "").trim(),
    }))
    .filter((item) => item.label || item.value);
}

function useHomePracticalInfo() {
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(true);
  useEffect(
    () =>
      onSnapshot(
        doc(db, ...HOME_PRACTICAL_INFO_DOC_PATH),
        (snapshot) => {
          setData(snapshot.exists() ? snapshot.data() : {});
          setLoading(false);
        },
        () => {
          setData({});
          setLoading(false);
        },
      ),
    [],
  );
  const byRole = useMemo(
    () => Object.fromEntries(PRACTICAL_ROLE_KEYS.map((key) => [key, normalizePracticalItems(data?.[key])])),
    [data],
  );
  return { byRole, loading };
}

function PracticalInfoEditor({ byRole, onClose }) {
  const tr = useTr();
  const roleLabels = {
    parent: tr("Parents", "Parents"),
    volunteer: tr("Bénévoles", "Volunteers"),
    teamLead: tr("Chefs d'équipe", "Team leads"),
    staff: tr("Organisation", "Organisation"),
  };
  const [activeKey, setActiveKey] = useState("parent");
  const [draft, setDraft] = useState(() => Object.fromEntries(PRACTICAL_ROLE_KEYS.map((key) => [key, byRole[key].map((item) => ({ ...item }))])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const rows = draft[activeKey];

  const updateRow = (index, patch) =>
    setDraft((current) => ({ ...current, [activeKey]: current[activeKey].map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const removeRow = (index) => setDraft((current) => ({ ...current, [activeKey]: current[activeKey].filter((_, i) => i !== index) }));
  const moveRow = (index, step) =>
    setDraft((current) => {
      const list = [...current[activeKey]];
      const target = index + step;
      if (target < 0 || target >= list.length) return current;
      [list[index], list[target]] = [list[target], list[index]];
      return { ...current, [activeKey]: list };
    });
  const addRow = () => setDraft((current) => ({ ...current, [activeKey]: [...current[activeKey], { icon: "info", label: "", value: "" }] }));

  async function save() {
    setSaving(true);
    setError("");
    try {
      const payload = Object.fromEntries(PRACTICAL_ROLE_KEYS.map((key) => [key, normalizePracticalItems(draft[key])]));
      await setDoc(doc(db, ...HOME_PRACTICAL_INFO_DOC_PATH), { ...payload, updatedAt: serverTimestamp() }, { merge: true });
      onClose();
    } catch {
      setError(tr("Enregistrement impossible. Réessayez.", "Could not save. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="home-editor">
      <div className="home-editor__tabs" role="tablist">
        {PRACTICAL_ROLE_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeKey === key}
            className={activeKey === key ? "is-active" : ""}
            onClick={() => setActiveKey(key)}
          >
            {roleLabels[key]} <small>{draft[key].length}</small>
          </button>
        ))}
      </div>
      <p className="home-card__sub">
        {tr(
          "Ce que voit ce public sur son accueil. Le lieu de l'édition est ajouté automatiquement en premier.",
          "What this audience sees on its home page. The edition venue is added automatically at the top.",
        )}
      </p>
      {rows.map((row, index) => (
        <div key={index} className="home-editor__row">
          <select value={row.icon} onChange={(event) => updateRow(index, { icon: event.target.value })} aria-label={tr("Icône", "Icon")}>
            {PRACTICAL_ICON_CHOICES.map((name) => (
              <option key={name} value={name}>{tr(...PRACTICAL_ICON_LABELS[name])}</option>
            ))}
          </select>
          <HomeIcon name={row.icon} />
          <input value={row.label} placeholder={tr("Intitulé (ex. Arrivée)", "Label (e.g. Arrival)")} onChange={(event) => updateRow(index, { label: event.target.value })} />
          <input value={row.value} placeholder={tr("Information (ex. 12:30, entrée bénévoles)", "Detail (e.g. 12:30, volunteer entrance)")} onChange={(event) => updateRow(index, { value: event.target.value })} />
          <button type="button" className="home-editor__mini" onClick={() => moveRow(index, -1)} aria-label={tr("Monter", "Move up")}>↑</button>
          <button type="button" className="home-editor__mini" onClick={() => moveRow(index, 1)} aria-label={tr("Descendre", "Move down")}>↓</button>
          <button type="button" className="home-editor__mini home-editor__mini--danger" onClick={() => removeRow(index)} aria-label={tr("Supprimer", "Remove")}>×</button>
        </div>
      ))}
      <div className="home-editor__actions">
        <button type="button" className="home-btn" onClick={addRow}>{tr("+ Ajouter une ligne", "+ Add a line")}</button>
        <span className="home-editor__spacer" />
        {error ? <span className="home-editor__error">{error}</span> : null}
        <button type="button" className="home-btn" onClick={onClose} disabled={saving}>{tr("Annuler", "Cancel")}</button>
        <button type="button" className="home-btn home-btn--primary" onClick={save} disabled={saving}>
          {saving ? tr("Enregistrement…", "Saving…") : tr("Enregistrer", "Save")}
        </button>
      </div>
    </div>
  );
}

function PracticalInfoCard({ homeRole, venue, canEdit }) {
  const tr = useTr();
  const { byRole, loading } = useHomePracticalInfo();
  const [editing, setEditing] = useState(false);
  const items = [
    ...(venue ? [{ icon: "pin", label: tr("Lieu", "Venue"), value: venue }] : []),
    ...(byRole[homeRole] || []),
  ];

  return (
    <section className="home-card home-card--photo">
      <img src={photoCoque} alt={tr("La piste de la Coque", "The Coque track")} loading="lazy" />
      <div className="home-card__body">
        <div className="home-card__head">
          <h2><HomeIcon name="info" />{tr("Infos pratiques", "Practical info")}</h2>
          {canEdit && !editing ? (
            <button type="button" className="home-link home-link--button" onClick={() => setEditing(true)}>
              {tr("Modifier", "Edit")}
            </button>
          ) : null}
        </div>
        <p className="home-card__sub">{tr("Pour le jour du meeting.", "For meeting day.")}</p>
        {editing ? (
          <PracticalInfoEditor byRole={byRole} onClose={() => setEditing(false)} />
        ) : (
          <>
            {items.map((item, index) => (
              <div key={`${item.label}-${index}`} className="home-fact">
                <HomeIcon name={item.icon} />
                <div>
                  {item.label ? <small>{item.label}</small> : null}
                  <b>{item.value}</b>
                </div>
              </div>
            ))}
            {!loading && !(byRole[homeRole] || []).length ? (
              <p className="home-card__sub home-card__sub--soft">
                {canEdit
                  ? tr("Ajoutez les infos de chaque public (arrivée, entrée, tenue…) avec « Modifier ».", "Add each audience's info (arrival, entrance, outfit…) with “Edit”.")
                  : tr("Les détails pratiques seront publiés ici avant le meeting.", "Practical details will be posted here before the meeting.")}
              </p>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function ContactCard({ extra }) {
  const tr = useTr();
  return (
    <HomeCard icon="chat" tone="green" title={tr("Une question ?", "Any question?")} subtitle={tr("L'équipe d'organisation vous répond.", "The organising team is here to help.")}>
      <div className="home-contact">
        <span className="home-avatar home-avatar--small">FLA</span>
        <div>
          <strong>{tr("Équipe du meeting", "Meeting team")}</strong>
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          {extra ? <small>{extra}</small> : null}
        </div>
      </div>
    </HomeCard>
  );
}

function ShortcutsCard({ items }) {
  const tr = useTr();
  if (!items.length) return null;
  return (
    <HomeCard icon="grid" title={tr("Accès rapides", "Quick access")} subtitle={tr("Vos modules.", "Your modules.")}>
      <nav className="home-shortcuts">
        {items.map((item) => (
          <NavLink key={item.to} to={item.to}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{ICON_PATHS[item.icon] || ICON_PATHS.info}</svg>
            {item.label}
            {item.badge ? <span className="home-shortcuts__badge">{item.badge}</span> : null}
          </NavLink>
        ))}
      </nav>
    </HomeCard>
  );
}

function GalleryCard() {
  const tr = useTr();
  return (
    <HomeCard
      icon="camera"
      tone="red"
      title={tr("L'édition 2026 en images", "The 2026 edition in pictures")}
      action={<a className="home-link" href="/gallery" target="_blank" rel="noreferrer">{tr("Galerie →", "Gallery →")}</a>}
    >
      <div className="home-gallery">
        {GALLERY_PHOTOS.map((src) => (
          <img key={src} src={src} alt="" loading="lazy" />
        ))}
      </div>
    </HomeCard>
  );
}

function VolunteerInviteCard({ to }) {
  const tr = useTr();
  return (
    <section className="home-card home-invite">
      <img src={photoVolunteers} alt="" loading="lazy" />
      <div>
        <h2>{tr("Envie de vivre le meeting de l'intérieur ?", "Want to experience the meeting from the inside?")}</h2>
        <p className="home-card__sub">
          {tr(
            "Rejoignez les bénévoles qui font tourner la journée : il y a des missions pour tous les profils.",
            "Join the volunteers who make the day happen: there is a role for everyone.",
          )}
        </p>
        <NavLink className="button button--primary button-link" to={to}>{tr("Devenir bénévole", "Become a volunteer")}</NavLink>
      </div>
    </section>
  );
}

export {
  ContactCard,
  GalleryCard,
  HomeCard,
  HomeDeadlines,
  HomeHero,
  HomeIcon,
  HomeKpis,
  HomeTodoList,
  ParentChildrenCard,
  PracticalInfoCard,
  ShortcutsCard,
  VolunteerInviteCard,
};
