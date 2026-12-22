import { useMemo, useState } from "react";
import { useAuth } from "../context/auth-context";
import { getActiveRoles } from "./navigation";
import { useLanguage } from "./language-context";
import { useSpeakerData } from "./statistics-levels-hooks";
import { lookupRecordSets, saveRecordSets, useDailyLookup, useReferenceRecords } from "./record-hooks";
import {
  RECORD_CATEGORIES, RECORD_EVENTS, applyRecordChanges, diffRecordSets, entryNations, nationName, recordValue, setLabel,
} from "./record-sets";
import { useTr } from "./use-tr";
import "./records.css";

/**
 * Animation › Records : records du monde (senior, U23, U20, U18), des
 * continents, des pays des engagés, du Luxembourg (avec MPN jeunes) et minima.
 * « Rechercher les mises à jour » lit World Athletics, la base de la FLA et Wikipédia ;
 * la même recherche tourne seule chaque matin (useDailyLookup).
 * (/api/records) ; rien n'est enregistré sans avoir été relu dans la liste.
 */

const KINDS = [
  { value: "", fr: "Tous les niveaux", en: "All levels" },
  { value: "world", fr: "Monde", en: "World" },
  { value: "area", fr: "Continents", en: "Continents" },
  { value: "nation", fr: "Pays des athlètes", en: "Athletes' countries" },
  { value: "lux", fr: "Luxembourg", en: "Luxembourg" },
  { value: "standard", fr: "Minima", en: "Entry standards" },
];

const plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function formatDate(iso) {
  const parts = String(iso || "").split("-");
  return parts.length === 3 ? parts.reverse().join(".") : iso || "";
}

function eventName(key, language) {
  const [event, gender] = key.split("|");
  const found = RECORD_EVENTS.find((e) => e.key === event);
  const fr = language === "fr";
  return `${found ? (fr ? found.fr : found.en) : event} ${gender === "W" ? (fr ? "femmes" : "women") : (fr ? "hommes" : "men")}`;
}

function setName(set, language) {
  return language !== "fr" && set.nameEn ? set.nameEn : setLabel(set, language);
}

function RecordReview({ changes, sets, onClose, userLabel }) {
  const tr = useTr();
  const { language } = useLanguage();
  const [checked, setChecked] = useState(() => new Set(changes.filter((c) => c.checked).map((c) => c.id)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const updates = changes.filter((c) => c.previous);
  const additions = changes.filter((c) => !c.previous);
  const [showNew, setShowNew] = useState(!updates.length && additions.length <= 60);

  function toggle(id) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  async function save() {
    setSaving(true);
    setError("");
    try {
      const accepted = changes.filter((c) => checked.has(c.id));
      const touched = [...new Map(accepted.map((c) => [c.set.id, c.set])).values()];
      await saveRecordSets(applyRecordChanges(sets, touched, accepted), userLabel);
      onClose(accepted.length);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }
  const row = (change) => (
    <tr key={change.id}>
      <td><input type="checkbox" checked={checked.has(change.id)} onChange={() => toggle(change.id)} aria-label={`${setName(change.set, language)} ${eventName(change.key, language)}`} /></td>
      <td>{setName(change.set, language)}</td>
      <td>{eventName(change.key, language)}</td>
      <td className="records__was">{change.previous ? `${change.previous.mark} ${change.previous.athlete || ""}` : "—"}</td>
      <td><strong className="records__mark">{change.next.mark}</strong> {change.next.athlete} <span className="stats-muted">{formatDate(change.next.date)}</span></td>
      <td>
        {change.manual ? <span className="stats-tag stats-tag--mr">{tr("corrigé à la main", "edited by hand")}</span> : null}
        {change.worse ? <span className="stats-tag stats-tag--mr">{tr("moins bon que l'actuel", "worse than current")}</span> : null}
      </td>
    </tr>
  );

  return (
    <section className="stats-box records__review">
      <header className="stats-box__head">
        <h2>{tr("À vérifier avant d'enregistrer", "Check before saving")}</h2>
        <span className="stats-box__note">{tr(`${updates.length} changement(s) · ${additions.length} nouvelle(s) ligne(s)`, `${updates.length} change(s) · ${additions.length} new row(s)`)}</span>
      </header>
      {updates.length || showNew ? <div className="table-wrap records__scroll">
        <table className="data-table data-table--sheet records__table">
          <thead><tr><th /><th>{tr("Niveau", "Level")}</th><th>{tr("Épreuve", "Event")}</th><th>{tr("Actuel", "Current")}</th><th>{tr("Trouvé", "Found")}</th><th /></tr></thead>
          <tbody>
            {updates.map(row)}
            {showNew ? additions.map(row) : null}
          </tbody>
        </table>
      </div> : null}
      {!showNew && additions.length ? (
        <button type="button" className="stats-copy" onClick={() => setShowNew(true)}>{tr(`Voir les ${additions.length} nouvelles lignes`, `Show the ${additions.length} new rows`)}</button>
      ) : null}
      {error ? <p className="notice-card notice-card--warn">{error}</p> : null}
      <div className="records__actions">
        <button type="button" className="button button--primary button--small" disabled={saving || !checked.size} onClick={save}>
          {saving ? tr("Enregistrement…", "Saving…") : tr(`Enregistrer ${checked.size} ligne(s)`, `Save ${checked.size} row(s)`)}
        </button>
        <button type="button" className="button button--secondary button--small" disabled={saving} onClick={() => onClose(0)}>{tr("Annuler", "Cancel")}</button>
      </div>
    </section>
  );
}

const EMPTY_RECORD = { mark: "", athlete: "", nation: "", date: "", place: "", note: "" };

function RecordForm({ set, recordKey, onClose, userLabel }) {
  const tr = useTr();
  const { language } = useLanguage();
  const [form, setForm] = useState({ ...EMPTY_RECORD, ...(set.records[recordKey] || {}) });
  const [error, setError] = useState("");
  const standard = set.kind === "standard";
  const fields = [
    ["mark", tr("Marque", "Mark"), "1:48.91"],
    ...(standard ? [] : [
      ["athlete", tr("Athlète", "Athlete"), ""], ["nation", tr("Pays", "Nation"), "LUX"],
      ["date", "Date", tr("AAAA-MM-JJ", "YYYY-MM-DD")], ["place", tr("Lieu", "Place"), ""],
    ]),
    ["note", tr("Note", "Note"), ""],
  ];
  async function submit(event) {
    event.preventDefault();
    if (recordValue(form.mark) == null) { setError(tr("Marque illisible (ex. 6.76, 1:47.44).", "Unreadable mark (e.g. 6.76, 1:47.44).")); return; }
    try {
      const record = Object.fromEntries(Object.keys(EMPTY_RECORD).map((key) => [key, String(form[key] || "").trim()]));
      await saveRecordSets([{ ...set, records: { ...set.records, [recordKey]: { ...record, manual: true } } }], userLabel);
      onClose();
    } catch (err) { setError(err.message); }
  }
  return (
    <form className="stats-box records__form" onSubmit={submit}>
      <strong>{setName(set, language)} · {eventName(recordKey, language)}</strong>
      <div className="records__fields">
        {fields.map(([key, label, placeholder]) => (
          <label key={key}>{label}<input value={form[key] || ""} placeholder={placeholder} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>
        ))}
      </div>
      {error ? <p className="notice-card notice-card--warn">{error}</p> : null}
      <div className="records__actions">
        <button type="submit" className="button button--primary button--small">{tr("Enregistrer", "Save")}</button>
        <button type="button" className="button button--secondary button--small" onClick={onClose}>{tr("Annuler", "Cancel")}</button>
      </div>
    </form>
  );
}

function StandardForm({ onClose, userLabel }) {
  const tr = useTr();
  const { language } = useLanguage();
  const [name, setName] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [marks, setMarks] = useState({});
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    const filled = Object.entries(marks).filter(([, mark]) => mark.trim());
    const wrong = filled.find(([, mark]) => recordValue(mark) == null);
    if (!name.trim() || !filled.length) { setError(tr("Donne un nom et au moins un minima.", "Give a name and at least one standard.")); return; }
    if (wrong) { setError(tr(`Marque illisible : ${wrong[1]}`, `Unreadable mark: ${wrong[1]}`)); return; }
    if (sourceUrl.trim() && !/^https?:\/\//i.test(sourceUrl.trim())) { setError(tr("Le lien doit commencer par https://", "The link must start with https://")); return; }
    try {
      await saveRecordSets([{
        id: `standard-${Date.now()}`, kind: "standard", category: "senior", name: name.trim(), source: tr("Saisi à la main", "Entered by hand"),
        sourceUrl: sourceUrl.trim(), sourceDate: new Date().toISOString().slice(0, 10),
        records: Object.fromEntries(filled.map(([key, mark]) => [key, { mark: mark.trim().replace(",", "."), manual: true }])),
      }], userLabel);
      onClose();
    } catch (err) { setError(err.message); }
  }
  return (
    <form className="stats-box records__form" onSubmit={submit}>
      <strong>{tr("Nouveaux minima", "New entry standards")}</strong>
      <div className="records__fields">
        <label>{tr("Nom de la compétition", "Competition")}<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>{tr("Lien vers le document", "Link to the document")}<input value={sourceUrl} placeholder="https://" onChange={(e) => setSourceUrl(e.target.value)} /></label>
      </div>
      <table className="data-table data-table--sheet records__grid">
        <thead><tr><th>{tr("Épreuve", "Event")}</th><th>{tr("Femmes", "Women")}</th><th>{tr("Hommes", "Men")}</th></tr></thead>
        <tbody>
          {RECORD_EVENTS.map((event) => (
            <tr key={event.key}>
              <th scope="row">{language === "fr" ? event.fr : event.en}</th>
              {["W", "M"].map((gender) => {
                const key = `${event.key}|${gender}`;
                return <td key={key}><input aria-label={eventName(key, language)} value={marks[key] || ""} onChange={(e) => setMarks({ ...marks, [key]: e.target.value })} /></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {error ? <p className="notice-card notice-card--warn">{error}</p> : null}
      <div className="records__actions">
        <button type="submit" className="button button--primary button--small">{tr("Enregistrer", "Save")}</button>
        <button type="button" className="button button--secondary button--small" onClick={onClose}>{tr("Annuler", "Cancel")}</button>
      </div>
    </form>
  );
}

function AnimationRecordsPage() {
  const tr = useTr();
  const { language } = useLanguage();
  const { currentUser, userProfile } = useAuth();
  const roles = getActiveRoles(userProfile);
  const canEdit = roles.includes("admin") || roles.includes("gestionnaire");
  const userLabel = currentUser?.email || "";
  const { sets, saved, loading, error } = useReferenceRecords();
  const { data, loading: entriesLoading } = useSpeakerData();
  const daily = useDailyLookup(canEdit);
  const [text, setText] = useState("");
  const [event, setEvent] = useState("60m");
  const [gender, setGender] = useState("");
  const [kind, setKind] = useState("");
  const [category, setCategory] = useState("");
  const [lookup, setLookup] = useState({ running: false, label: "", errors: [], empty: [], changes: null, done: "" });
  const [editing, setEditing] = useState(null);
  const [addingStandard, setAddingStandard] = useState(false);

  const nations = useMemo(() => entryNations((data?.sheets || []).flatMap((sheet) => sheet.entries.map((entry) => entry.athlete))), [data]);
  const search = plain(text).trim();

  const rows = useMemo(() => {
    const words = search.split(/\s+/).filter(Boolean);
    const eventKeys = RECORD_EVENTS.filter((e) => !event || e.key === event).flatMap((e) => ["W", "M"].filter((g) => !gender || g === gender).map((g) => `${e.key}|${g}`));
    return eventKeys.flatMap((key) => sets
      .filter((set) => !kind || (kind === "lux" ? set.nation === "LUX" : set.kind === kind))
      .filter((set) => !category || set.category === category)
      .map((set) => ({ key, set, record: set.records?.[key] }))
      .filter(({ set, record }) => {
        if (!record?.mark) return false;
        if (!words.length) return true;
        const hay = plain([record.athlete, ...(record.others || []), record.nation, nationName(record.nation, language), record.place, record.date, record.mark, setName(set, language), set.nation, eventName(key, language)].join(" "));
        return words.every((word) => hay.includes(word));
      }));
  }, [sets, event, gender, kind, category, search, language]);

  async function runLookup() {
    setLookup({ running: true, label: "", errors: [], empty: [], changes: null, done: "" });
    // Pays des engagés + pays déjà suivis.
    const wanted = [...new Set([...nations, ...saved.map((set) => set.nation).filter(Boolean)])].sort();
    const found = await lookupRecordSets(wanted, (done, total) => setLookup((s) => ({ ...s, label: `${done}/${total}` })));
    const changes = diffRecordSets(saved, found.sets);
    setLookup({
      running: false, label: "", errors: found.errors, empty: found.empty, changes: changes.length ? changes : null,
      done: changes.length || !found.sets.length ? "" : tr("Tout est à jour : aucune différence avec les sources.", "Everything is up to date: no difference with the sources."),
    });
  }

  // Recherche du matin : ce qui diffère encore des tables et mérite une validation.
  const dailyChanges = useMemo(() => (daily && !loading ? diffRecordSets(saved, daily.sets) : []), [daily, saved, loading]);
  const dailyCount = dailyChanges.filter((change) => change.checked).length;
  const dailyDate = daily?.at ? daily.at.toLocaleString(language === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Luxembourg" }) : "";

  const lastUpdate = saved.map((set) => set.updatedAt?.toDate?.()).filter(Boolean).sort((a, b) => b - a)[0];

  return (
    <div className="records">
      <div className="toplists__bar records__bar">
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr("Athlète, pays, lieu…", "Athlete, country, place…")} aria-label={tr("Rechercher un record", "Search a record")} />
        <select value={event} onChange={(e) => setEvent(e.target.value)} aria-label={tr("Épreuve", "Event")}>
          <option value="">{tr("Toutes les épreuves", "All events")}</option>
          {RECORD_EVENTS.map((e) => <option key={e.key} value={e.key}>{language === "fr" ? e.fr : e.en}</option>)}
        </select>
        <select value={gender} onChange={(e) => setGender(e.target.value)} aria-label={tr("Sexe", "Sex")}>
          <option value="">{tr("Femmes et hommes", "Women and men")}</option>
          <option value="W">{tr("Femmes", "Women")}</option>
          <option value="M">{tr("Hommes", "Men")}</option>
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tr("Niveau", "Level")}>
          {KINDS.map((k) => <option key={k.value} value={k.value}>{tr(k.fr, k.en)}</option>)}
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={tr("Catégorie", "Age group")}>
          <option value="">{tr("Toutes catégories", "All age groups")}</option>
          {RECORD_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{tr(c.fr, c.en)}</option>)}
        </select>
        <span className="toplists__spacer" />
        {canEdit ? (
          <>
            <button type="button" className="button button--secondary button--small" onClick={() => setAddingStandard(true)}>{tr("+ Minima", "+ Standards")}</button>
            <button type="button" className="button button--secondary button--small" disabled={lookup.running || entriesLoading || loading} onClick={runLookup}>
              {lookup.running ? tr(`Recherche… ${lookup.label}`, `Searching… ${lookup.label}`) : tr("Rechercher les mises à jour", "Look for updates")}
            </button>
          </>
        ) : null}
      </div>

      {error ? <p className="notice-card notice-card--warn">{tr("Records indisponibles : ", "Records unavailable: ")}{error}</p> : null}
      {dailyDate && !lookup.changes && !lookup.running ? (
        <p className={dailyCount ? "notice-card records__daily" : "stats-muted stats-small"}>
          {dailyCount
            ? tr(`Recherche automatique du ${dailyDate} : ${dailyCount} ligne(s) à vérifier.`, `Automatic search of ${dailyDate}: ${dailyCount} row(s) to check.`)
            : tr(`Recherche automatique du ${dailyDate} : rien de nouveau.`, `Automatic search of ${dailyDate}: nothing new.`)}
          {daily.errors.length ? ` ${tr("Sources non lues : ", "Sources not read: ")}${daily.errors.join(" · ")}` : ""}
          {dailyCount ? <button type="button" className="button button--secondary button--small" onClick={() => setLookup({ running: false, label: "", errors: [], empty: [], changes: dailyChanges, done: "" })}>{tr("Vérifier", "Check")}</button> : null}
        </p>
      ) : null}
      {lookup.errors.length ? <p className="notice-card notice-card--warn">{tr("Sources non lues : ", "Sources not read: ")}{lookup.errors.join(" · ")}</p> : null}
      {lookup.empty.length ? <p className="stats-muted stats-small">{tr("Pas de records en salle trouvés pour : ", "No indoor records found for: ")}{lookup.empty.map((id) => nationName(id.split("-")[1], language)).join(", ")}</p> : null}
      {lookup.done ? <p className="notice-card">{lookup.done}</p> : null}
      {lookup.changes ? (
        <RecordReview
          changes={lookup.changes}
          sets={saved}
          userLabel={userLabel}
          onClose={(count) => setLookup({ running: false, label: "", errors: [], empty: [], changes: null, done: count ? tr(`${count} ligne(s) enregistrée(s).`, `${count} row(s) saved.`) : "" })}
        />
      ) : null}
      {addingStandard ? <StandardForm userLabel={userLabel} onClose={() => setAddingStandard(false)} /> : null}
      {editing ? <RecordForm key={`${editing.set.id}|${editing.key}`} set={editing.set} recordKey={editing.key} userLabel={userLabel} onClose={() => setEditing(null)} /> : null}

      <section className="stats-box">
        {!loading && !saved.length && !error ? (
          <p className="panel-note">{canEdit
            ? tr("Aucun record enregistré pour l'instant : clique sur « Rechercher les mises à jour » pour remplir les tables.", "No records saved yet: click “Look for updates” to fill the tables.")
            : tr("Les records ne sont pas encore remplis.", "The records have not been filled in yet.")}</p>
        ) : null}
        {loading ? <p className="panel-note">{tr("Chargement des records…", "Loading the records…")}</p> : null}
        {rows.length ? (
          <div className="table-wrap">
            <table className="data-table data-table--sheet records__table">
              <thead>
                <tr>
                  <th>{tr("Épreuve", "Event")}</th><th>{tr("Niveau", "Level")}</th><th>{tr("Marque", "Mark")}</th><th>{tr("Athlète", "Athlete")}</th>
                  <th>{tr("Pays", "Nat")}</th><th>Date</th><th>{tr("Lieu", "Place")}</th><th>Source</th>{canEdit ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ key, set, record }, index) => (
                  <tr key={`${set.id}|${key}`} className={index && rows[index - 1].key !== key ? "records__first" : ""}>
                    <td className="sheet-nowrap">{eventName(key, language)}</td>
                    <td>{setName(set, language)}</td>
                    <td className="records__mark">{record.mark}</td>
                    <td className="sheet-name">{record.athlete || "—"}{record.others?.length ? <span className="stats-muted"> = {record.others.join(", ")}</span> : null}{record.note ? <span className="stats-muted"> · {record.note}</span> : null}</td>
                    <td>{record.nation || ""}</td>
                    <td className="sheet-nowrap">{formatDate(record.date)}</td>
                    <td>{record.place || ""}</td>
                    <td className="sheet-nowrap">
                      {record.manual && set.kind !== "standard" ? tr("à la main", "by hand") : (record.sourceUrl || set.sourceUrl) ? <a href={record.sourceUrl || set.sourceUrl} target="_blank" rel="noreferrer">{record.source || set.source} ↗</a> : set.source}
                    </td>
                    {canEdit ? <td><button type="button" className="stats-copy" onClick={() => setEditing({ set, key })}>{tr("Corriger", "Edit")}</button></td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : !loading && saved.length ? <p className="panel-note">{tr("Aucun record pour ces filtres.", "No record for these filters.")}</p> : null}
        <p className="stats-muted stats-small">
          {lastUpdate ? tr(`Dernière mise à jour : ${lastUpdate.toLocaleDateString("fr-FR")}. `, `Last update: ${lastUpdate.toLocaleDateString("en-GB")}. `) : ""}
          {tr(
            "Records en salle, concours compris. Luxembourg : base officielle de la FLA. Monde (senior, U20, U18) et continents : World Athletics. Concours en salle, U23 et autres pays : Wikipédia (CC BY-SA), à recouper avant une annonce importante. Haies et poids des jeunes : engins seniors quand ils sont listés.",
            "Indoor records, field events included. Luxembourg: the FLA's official database. World (senior, U20, U18) and continents: World Athletics. Indoor field events, U23 and other countries: Wikipedia (CC BY-SA), double-check before a big announcement. Youth hurdles and shot: senior equipment when listed.",
          )}
        </p>
      </section>
    </div>
  );
}

export { AnimationRecordsPage };
