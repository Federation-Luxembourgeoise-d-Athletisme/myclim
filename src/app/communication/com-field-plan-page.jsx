// Communication › Plan des 3 jours : le planning de terrain de l'équipe com
// (tournages, montages, publications, logistique) du vendredi au dimanche du
// meeting. Règles et décisions dans com-field-plan.js.
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../../services/firebase";
import { useAuth } from "../../context/auth-context";
import { useSiteEditionYear } from "../edition";
import { getActiveRoles } from "../navigation";
import { useOrganisationTeams } from "../organisation-hooks";
import { useAllDayProgrammes } from "../meeting-day-programme-hooks";
import { useIsNarrow } from "../use-is-narrow";
import { getActivityGroups } from "../meeting-day-programme";
import { assignmentIncludesAny, orgGroupId } from "../planning-groups";
import rawPlan from "../../data/communicationPlan2027.json";
import { useFieldTasks } from "./com-data.js";
import {
  FIELD_ACTIVITIES,
  FIELD_ACTIVITY_COLORS,
  FIELD_COLLECTION,
  FIELD_DAYS,
  FIELD_FORMATS,
  FIELD_STATUSES,
  FIELD_STATUS_LABELS,
  buildEmailDirectory,
  buildFieldTimeline,
  emailsForPeople,
  equipmentByDay,
  findFieldConflicts,
  importFieldPlan,
  isSharedPerson,
  summarizeByPerson,
  toMinutes,
} from "./com-field-plan.js";
import { pick, useComLang } from "./com-i18n.js";
import { ComPageHeader, Dialog, Toast } from "./com-ui.jsx";
import { useToast } from "./com-ui-helpers.js";

const EMPTY = {
  kind: "task",
  day: "friday",
  start: "",
  end: "",
  publishAt: "",
  activity: "Shooting",
  title: "",
  format: "",
  equipment: "",
  people: [],
  support: "",
  place: "",
  status: "todo",
  brief: "",
};

function plainName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

// Autres missions d'une personne dans le grand planning : activités de ses
// équipes de l'organisation, ou qui la nomment (Pour qui / Responsable).
function planningDuties(name, programme, orgTeams) {
  if (!programme || isSharedPerson(name)) return [];
  const wanted = plainName(name);
  const groups = orgTeams
    .filter((team) => team.members.some((member) => plainName(`${member.firstName} ${member.lastName}`) === wanted))
    .filter((team) => plainName(team.name) !== "communication")
    .map((team) => orgGroupId(team.id));
  return programme.activities.filter((activity) => {
    if (activity.allDay || toMinutes(activity.start) == null) return false;
    const named = plainName(`${activity.people} ${activity.owner}`).includes(wanted);
    return named || (groups.length && assignmentIncludesAny(getActivityGroups(activity, programme.columns), groups));
  });
}

export function ComFieldPlanPage() {
  const { userProfile } = useAuth();
  const roles = getActiveRoles(userProfile);
  const isManager = roles.includes("admin") || roles.includes("gestionnaire");
  const { lang, tr } = useComLang();
  const { siteEditionYear } = useSiteEditionYear();
  const year = Number(siteEditionYear) || null;
  const { tasks: all, loading, error } = useFieldTasks({ year });
  const { teams: orgTeams } = useOrganisationTeams(isManager);
  const programmes = useAllDayProgrammes(year);
  const [params, setParams] = useSearchParams();
  const [toast, setToast] = useToast();

  const [view, setView] = useState("list");
  const [day, setDay] = useState("");
  const [person, setPerson] = useState("");
  const [status, setStatus] = useState("");
  const [activity, setActivity] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const narrow = useIsNarrow();

  const tasks = useMemo(() => all.filter((task) => task.kind === "task"), [all]);
  const ideas = useMemo(() => all.filter((task) => task.kind === "idea"), [all]);
  const conflicts = useMemo(() => findFieldConflicts(tasks), [tasks]);
  const directory = useMemo(() => buildEmailDirectory(orgTeams), [orgTeams]);
  const allPeople = useMemo(() => [...new Set(tasks.flatMap((task) => task.people))].sort((a, b) => a.localeCompare(b)), [tasks]);
  const preview = useMemo(() => importFieldPlan(rawPlan, { editionYear: year }), [year]);
  // « Mes tâches » : le nom du compte connecté, s'il figure dans le plan.
  const myName = useMemo(() => {
    const full = plainName(`${userProfile?.firstName || ""} ${userProfile?.lastName || ""}`);
    return full ? allPeople.find((name) => plainName(name) === full) || "" : "";
  }, [userProfile, allPeople]);
  const dayLabel = (key) => pick(FIELD_DAYS.find((item) => item.key === key)?.label, lang) || "—";

  // Lien depuis le grand planning : ?task=<id> ouvre la fiche.
  const linked = params.get("task");
  const linkedDay = params.get("day");
  useEffect(() => {
    if (!linkedDay) return;
    setDay(linkedDay);
    setView("list");
    setParams({}, { replace: true });
  }, [linkedDay, setParams]);
  useEffect(() => {
    if (!linked) return;
    const task = all.find((item) => item.id === linked);
    if (task) {
      setForm({ ...task });
      setDay(task.day);
      setParams({}, { replace: true });
    }
  }, [linked, all, setParams]);

  const filtered = useMemo(() => {
    const needle = plainName(search);
    return tasks.filter((task) => {
      if (day && task.day !== day) return false;
      if (person && !task.people.includes(person)) return false;
      if (status && task.status !== status) return false;
      if (activity && task.activity !== activity) return false;
      if (needle && !plainName(`${task.title} ${task.place} ${task.brief} ${task.equipment}`).includes(needle)) return false;
      return true;
    });
  }, [tasks, day, person, status, activity, search]);

  async function run(action, success) {
    setBusy(true);
    try {
      await action();
      if (success) setToast(success);
    } catch (runError) {
      console.error(runError);
      setToast(tr("L'enregistrement a échoué. Réessaie.", "Saving failed. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  function payloadOf(task) {
    const rest = { ...task };
    delete rest.id;
    return { ...rest, editionYear: year, peopleEmails: emailsForPeople(task.people, directory), updatedAt: serverTimestamp() };
  }

  async function importExcel() {
    const rows = [...preview.tasks, ...preview.ideas];
    await run(async () => {
      const batch = writeBatch(db);
      rows.forEach((row) => batch.set(doc(collection(db, FIELD_COLLECTION)), { ...payloadOf(row), createdAt: serverTimestamp() }));
      await batch.commit();
    }, tr(`${preview.tasks.length} tâches et ${preview.ideas.length} idées importées.`, `${preview.tasks.length} tasks and ${preview.ideas.length} ideas imported.`));
  }

  async function save(event) {
    event.preventDefault();
    if (!form.title.trim()) return;
    const task = { ...form, title: form.title.trim() };
    await run(async () => {
      if (form.id && !isManager) await updateDoc(doc(db, FIELD_COLLECTION, form.id), { status: task.status, updatedAt: serverTimestamp() });
      else if (form.id) await updateDoc(doc(db, FIELD_COLLECTION, form.id), payloadOf(task));
      else await addDoc(collection(db, FIELD_COLLECTION), { ...payloadOf(task), createdAt: serverTimestamp() });
      setForm(null);
    }, tr("Enregistré.", "Saved."));
  }

  function changeStatus(task, value) {
    run(() => updateDoc(doc(db, FIELD_COLLECTION, task.id), { status: value, updatedAt: serverTimestamp() }));
  }

  if (loading) return <p className="com-muted">{tr("Chargement du plan des 3 jours…", "Loading the 3-day plan…")}</p>;
  if (error) return <p className="com-muted">{error}</p>;

  const header = (
    <ComPageHeader
      title={tr("Plan des 3 jours", "3-day plan")}
      description={tr(
        "Qui filme, monte et publie quoi, du vendredi au dimanche du meeting. Ces tâches apparaissent aussi dans le grand planning (colonne Communication).",
        "Who shoots, edits and posts what, from Friday to the meeting Sunday. These tasks also show in the main planning (Communication column).",
      )}
      actions={
        isManager && all.length ? (
          <button className="button button--primary button--small" type="button" onClick={() => setForm({ ...EMPTY, day: day || "friday" })}>
            + {tr("Tâche", "Task")}
          </button>
        ) : null
      }
    />
  );

  if (!all.length) {
    const unknown = [...new Set(preview.tasks.flatMap((task) => task.people))].filter(
      (name) => !isSharedPerson(name) && !directory.has(plainName(name)),
    );
    return (
      <div className="com-stack">
        {header}
        <section className="cfp-import">
          <h2>{tr("Importer l'Excel de l'équipe com", "Import the com team's Excel")}</h2>
          <p>
            {tr(
              `« ${rawPlan.source} » : ${preview.sourceRows} lignes deviennent ${preview.tasks.length} tâches et ${preview.ideas.length} idées. Ensuite, tout se modifie ici : l'Excel ne sert plus.`,
              `"${rawPlan.source}": ${preview.sourceRows} rows become ${preview.tasks.length} tasks and ${preview.ideas.length} ideas. After that everything is edited here; the Excel is no longer used.`,
            )}
          </p>
          <h3>{tr("Corrections faites à l'import", "Fixes made on import")}</h3>
          <ul>
            {preview.fixes.map((fix) => (
              <li key={fix.why.fr}>
                {pick(fix.why, lang)}
                {fix.rows.length ? <span className="com-muted"> ({tr("lignes", "rows")} {fix.rows.join(", ")})</span> : null}
              </li>
            ))}
          </ul>
          {unknown.length ? (
            <p className="cfp-warn">
              {tr(
                `Pas dans les équipes de l'organisation (pas de Mon planning pour eux) : ${unknown.join(", ")}.`,
                `Not in the organisation teams (no My planning for them): ${unknown.join(", ")}.`,
              )}
            </p>
          ) : null}
          {isManager ? (
            <button className="button button--primary" disabled={busy || !year} type="button" onClick={importExcel}>
              {tr("Importer", "Import")}
            </button>
          ) : null}
        </section>
        <Toast message={toast} />
      </div>
    );
  }

  const timelineDay = day || "friday";

  return (
    <div className="com-stack cfp">
      {header}
      <div className="cfp-toolbar">
        <div className="com-segmented">
          {[
            ["list", tr("Liste", "List")],
            ["timeline", tr("Timeline", "Timeline")],
            ["people", tr("Par personne", "By person")],
            ["ideas", `${tr("Idées", "Ideas")} (${ideas.length})`],
          ].map(([key, label]) => (
            <button key={key} className={view === key ? "is-on" : ""} type="button" onClick={() => setView(key)}>
              {label}
            </button>
          ))}
        </div>
        <div className="com-segmented">
          {view !== "timeline" ? (
            <button className={!day ? "is-on" : ""} type="button" onClick={() => setDay("")}>
              {tr("3 jours", "3 days")}
            </button>
          ) : null}
          {FIELD_DAYS.map((item) => (
            <button key={item.key} className={(view === "timeline" ? timelineDay : day) === item.key ? "is-on" : ""} type="button" onClick={() => setDay(item.key)}>
              {pick(item.label, lang)}
            </button>
          ))}
        </div>
        {view === "list" ? (
          <>
            {myName ? (
              <button className={`cfp-mine${person === myName ? " is-on" : ""}`} type="button" onClick={() => setPerson(person === myName ? "" : myName)}>
                {tr("Mes tâches", "My tasks")}
              </button>
            ) : null}
            <select className="com-input cfp-filter" value={person} onChange={(event) => setPerson(event.target.value)}>
              <option value="">{tr("Personne", "Person")}</option>
              {allPeople.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <select className="com-input cfp-filter" value={activity} onChange={(event) => setActivity(event.target.value)}>
              <option value="">{tr("Activité", "Activity")}</option>
              {FIELD_ACTIVITIES.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <select className="com-input cfp-filter" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">{tr("Statut", "Status")}</option>
              {FIELD_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {pick(FIELD_STATUS_LABELS[value], lang)}
                </option>
              ))}
            </select>
            <input className="com-input cfp-filter cfp-search" placeholder={tr("Rechercher…", "Search…")} value={search} onChange={(event) => setSearch(event.target.value)} />
            <span className="com-muted cfp-count">
              {filtered.length} / {tasks.length}
            </span>
          </>
        ) : null}
      </div>

      {view === "list" ? (
        <TaskList
          narrow={narrow}
          conflicts={conflicts}
          dayLabel={dayLabel}
          lang={lang}
          tasks={filtered}
          tr={tr}
          onOpen={(task) => setForm({ ...task })}
          onStatus={changeStatus}
        />
      ) : null}
      {view === "timeline" ? (
        <Timeline
          day={timelineDay}
          orgTeams={orgTeams}
          programme={programmes[timelineDay]?.programme}
          tasks={tasks}
          tr={tr}
          onOpen={(task) => setForm({ ...task })}
        />
      ) : null}
      {view === "people" ? <PeopleSummary tasks={day ? tasks.filter((task) => task.day === day) : tasks} tr={tr} /> : null}
      {view === "ideas" ? (
        <IdeaList
          dayLabel={dayLabel}
          ideas={day ? ideas.filter((idea) => !idea.day || idea.day === day) : ideas}
          isManager={isManager}
          tr={tr}
          onOpen={(idea) => setForm({ ...idea })}
          onPlan={(idea) => setForm({ ...idea, kind: "task", day: idea.day || "friday", activity: "Shooting" })}
        />
      ) : null}

      {form ? (
        <TaskDialog
          allPeople={allPeople}
          busy={busy}
          conflicts={form.id ? conflicts.get(form.id) || [] : []}
          form={form}
          isManager={isManager}
          lang={lang}
          setForm={setForm}
          tr={tr}
          onClose={() => setForm(null)}
          onDelete={() => {
            if (!window.confirm(tr(`Supprimer « ${form.title} » ?`, `Delete "${form.title}"?`))) return;
            run(() => deleteDoc(doc(db, FIELD_COLLECTION, form.id)), tr("Supprimé.", "Deleted."));
            setForm(null);
          }}
          onSubmit={save}
        />
      ) : null}
      <Toast message={toast} />
    </div>
  );
}

function ActivityTag({ activity }) {
  return (
    <span className="cfp-act" style={{ "--cfp-c": FIELD_ACTIVITY_COLORS[activity] || "#888" }}>
      {activity}
    </span>
  );
}

function People({ people }) {
  return (
    <span className="cfp-people">
      {people.map((name) => (
        <span key={name} className={`cfp-person${isSharedPerson(name) ? " is-shared" : ""}`}>
          {name.split(" ")[0]}
        </span>
      ))}
    </span>
  );
}

function StatusSelect({ task, lang, tr, onStatus }) {
  return (
    <select
      aria-label={tr("Statut", "Status")}
      className={`cfp-status cfp-status--${task.status}`}
      value={task.status}
      onChange={(event) => onStatus(task, event.target.value)}
    >
      {FIELD_STATUSES.map((value) => (
        <option key={value} value={value}>
          {pick(FIELD_STATUS_LABELS[value], lang)}
        </option>
      ))}
    </select>
  );
}

function TaskList({ tasks, conflicts, dayLabel, lang, tr, narrow, onOpen, onStatus }) {
  const days = FIELD_DAYS.map((item) => ({ key: item.key, tasks: tasks.filter((task) => task.day === item.key) })).filter((group) => group.tasks.length);
  const loose = tasks.filter((task) => !task.day);
  if (!tasks.length) return <p className="com-muted">{tr("Aucune tâche avec ces filtres.", "No task matches these filters.")}</p>;
  // Téléphone : une carte par tâche (heure à gauche, tout le reste lisible sans défiler de côté).
  if (narrow) {
    return (
      <div className="cfp-cards">
        {[...days, ...(loose.length ? [{ key: "", tasks: loose }] : [])].map((group) => (
          <section key={group.key || "none"}>
            <h3 className="cfp-cards__day">
              {group.key ? dayLabel(group.key) : tr("Sans jour", "No day")}
              <small>{group.tasks.length}</small>
            </h3>
            {group.tasks.map((task) => {
              const clash = conflicts.get(task.id) || [];
              return (
                <article
                  key={task.id}
                  className={`cfp-card${task.status === "published" ? " is-done" : ""}`}
                  style={{ "--cfp-c": FIELD_ACTIVITY_COLORS[task.activity] || "#888" }}
                  onClick={() => onOpen(task)}
                >
                  <div className="cfp-card__time">
                    <strong>{task.start || "—"}</strong>
                    {task.end ? <span>{task.end}</span> : null}
                    {task.publishAt ? <small>↗ {task.publishAt}</small> : null}
                  </div>
                  <div className="cfp-card__body">
                    <div className="cfp-card__title">
                      {task.title}
                      {task.format ? <span className="cfp-format">{task.format}</span> : null}
                    </div>
                    <div className="cfp-card__meta">
                      <ActivityTag activity={task.activity} />
                      <People people={task.people} />
                    </div>
                    {task.place || task.equipment ? (
                      <div className="cfp-small">{[task.place && `📍 ${task.place}`, task.equipment && `🎥 ${task.equipment}`].filter(Boolean).join("  ·  ")}</div>
                    ) : null}
                    {clash.length ? (
                      <div className="cfp-clash">⚠ {clash.map((item) => `${item.people.map((name) => name.split(" ")[0]).join(", ")} : ${item.other.title}`).join(" · ")}</div>
                    ) : null}
                    <div onClick={(event) => event.stopPropagation()}>
                      <StatusSelect lang={lang} task={task} tr={tr} onStatus={onStatus} />
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        ))}
      </div>
    );
  }
  return (
    <div className="table-wrap">
      <table className="data-table data-table--sheet cfp-table">
        <thead>
          <tr>
            <th>{tr("Heure", "Time")}</th>
            <th>{tr("Activité", "Activity")}</th>
            <th>{tr("Tâche", "Task")}</th>
            <th>{tr("Personnes", "People")}</th>
            <th>{tr("Lieu", "Place")}</th>
            <th>{tr("Matériel", "Equipment")}</th>
            <th>{tr("Statut", "Status")}</th>
          </tr>
        </thead>
        {[...days, ...(loose.length ? [{ key: "", tasks: loose }] : [])].map((group) => (
          <tbody key={group.key || "none"}>
            <tr className="cfp-day">
              <td colSpan={7}>
                {group.key ? dayLabel(group.key) : tr("Sans jour", "No day")}
                <small>{group.tasks.length}</small>
              </td>
            </tr>
            {group.tasks.map((task) => {
              const clash = conflicts.get(task.id) || [];
              return (
                <tr key={task.id} className={task.status === "published" ? "cfp-row--done" : ""} onClick={() => onOpen(task)}>
                  <td className="cfp-time">
                    {task.start ? `${task.start}${task.end ? `–${task.end}` : ""}` : "—"}
                    {task.publishAt ? <small title={tr("Heure de publication", "Publish time")}>↗ {task.publishAt}</small> : null}
                  </td>
                  <td>
                    <ActivityTag activity={task.activity} />
                  </td>
                  <td className="cfp-title">
                    {task.title}
                    {task.format ? <span className="cfp-format">{task.format}</span> : null}
                    {clash.length ? (
                      <span
                        className="cfp-clash"
                        title={clash.map((item) => `${item.people.join(", ")} : ${item.other.start} ${item.other.title}`).join("\n")}
                      >
                        ⚠ {tr("conflit", "clash")}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <People people={task.people} />
                  </td>
                  <td className="cfp-small">{task.place || "—"}</td>
                  <td className="cfp-small">{task.equipment || "—"}</td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <StatusSelect lang={lang} task={task} tr={tr} onStatus={onStatus} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Timeline({ tasks, day, programme, orgTeams, tr, onOpen }) {
  const timeline = useMemo(() => buildFieldTimeline(tasks, day), [tasks, day]);
  const duties = useMemo(
    () => Object.fromEntries(timeline.people.map((name) => [name, planningDuties(name, programme, orgTeams)])),
    [timeline.people, programme, orgTeams],
  );
  if (!timeline.people.length) return <p className="com-muted">{tr("Aucune tâche ce jour-là.", "No task that day.")}</p>;
  const conflictCount = new Set([...timeline.conflicts].map((key) => key.split("|")[0])).size;
  return (
    <div className="com-stack">
      <p className="com-muted cfp-legend">
        {FIELD_ACTIVITIES.map((name) => (
          <ActivityTag key={name} activity={name} />
        ))}
        <span className="cfp-legend__duty">{tr("autre mission (grand planning)", "other duty (main planning)")}</span>
        {conflictCount ? <span className="cfp-clash">⚠ {tr(`${conflictCount} personne(s) sur deux tâches à la fois`, `${conflictCount} person(s) on two tasks at once`)}</span> : null}
      </p>
      <div className="table-wrap cfp-tlwrap">
        <table className="cfp-tl" style={{ width: 52 + timeline.people.length * 120 }}>
          <thead>
            <tr>
              <th />
              {timeline.people.map((name) => (
                <th key={name} className={isSharedPerson(name) ? "is-shared" : ""}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {timeline.slots.map((slot) => (
              <tr key={slot.minute} className={slot.minute % 60 === 0 ? "is-hour" : ""}>
                <th>{slot.label}</th>
                {timeline.people.map((name) => {
                  const cell = slot.cells[name];
                  const busyDuty = (duties[name] || []).filter(
                    (activity) => toMinutes(activity.start) < slot.minute + 30 && toMinutes(activity.end) > slot.minute,
                  );
                  const clash = timeline.conflicts.has(`${name}|${slot.minute}`) || (cell.length && busyDuty.length);
                  return (
                    <td key={name} className={clash ? "is-clash" : ""}>
                      {cell.map((task) => {
                        const first = toMinutes(task.start) >= slot.minute;
                        return (
                          <button
                            key={task.id}
                            className={`cfp-tlcell${first ? " is-first" : ""}`}
                            style={{ "--cfp-c": FIELD_ACTIVITY_COLORS[task.activity] }}
                            title={`${task.start}–${task.end || ""} ${task.title}${task.place ? ` · ${task.place}` : ""}`}
                            type="button"
                            onClick={() => onOpen(task)}
                          >
                            {first ? task.title : " "}
                          </button>
                        );
                      })}
                      {busyDuty.map((activity) => (
                        <span key={activity.id} className="cfp-duty" title={`${activity.start}–${activity.end} ${activity.title}`}>
                          {toMinutes(activity.start) >= slot.minute ? activity.title : " "}
                        </span>
                      ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {timeline.untimed.length ? (
        <p className="com-muted">
          {tr("Sans heure :", "No time:")} {timeline.untimed.map((task) => task.title).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

function hours(minutes) {
  if (!minutes) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h${m ? String(m).padStart(2, "0") : ""}`;
}

function PeopleSummary({ tasks, tr }) {
  const rows = summarizeByPerson(tasks);
  const equipment = equipmentByDay(tasks);
  return (
    <div className="cfp-two">
      <div className="table-wrap">
        <table className="data-table data-table--sheet">
          <thead>
            <tr>
              <th>{tr("Personne", "Person")}</th>
              <th className="cfp-num">{tr("Ven.", "Fri")}</th>
              <th className="cfp-num">{tr("Sam.", "Sat")}</th>
              <th className="cfp-num">{tr("Dim.", "Sun")}</th>
              <th className="cfp-num">{tr("Tâches", "Tasks")}</th>
              <th className="cfp-num">{tr("Durée cumulée", "Total time")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name} className={isSharedPerson(row.name) ? "cfp-row--done" : ""}>
                <td>{row.name}</td>
                <td className="cfp-num">{row.friday || "—"}</td>
                <td className="cfp-num">{row.saturday || "—"}</td>
                <td className="cfp-num">{row.sunday || "—"}</td>
                <td className="cfp-num">{row.total}</td>
                <td className="cfp-num">{hours(row.minutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-wrap">
        <table className="data-table data-table--sheet">
          <thead>
            <tr>
              <th>{tr("Matériel", "Equipment")}</th>
              <th className="cfp-num">{tr("Ven.", "Fri")}</th>
              <th className="cfp-num">{tr("Sam.", "Sat")}</th>
              <th className="cfp-num">{tr("Dim.", "Sun")}</th>
            </tr>
          </thead>
          <tbody>
            {equipment.map((row) => (
              <tr key={row.item}>
                <td>{row.item}</td>
                <td className="cfp-num">{row.friday || "—"}</td>
                <td className="cfp-num">{row.saturday || "—"}</td>
                <td className="cfp-num">{row.sunday || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="com-muted cfp-small">{tr("Nombre de tâches qui utilisent chaque matériel.", "Number of tasks using each item.")}</p>
      </div>
    </div>
  );
}

function IdeaList({ ideas, dayLabel, isManager, tr, onOpen, onPlan }) {
  if (!ideas.length) return <p className="com-muted">{tr("Aucune idée en réserve.", "No idea in the backlog.")}</p>;
  return (
    <div className="table-wrap">
      <table className="data-table data-table--sheet cfp-table">
        <thead>
          <tr>
            <th>{tr("Idée", "Idea")}</th>
            <th>{tr("Format", "Format")}</th>
            <th>{tr("Jour", "Day")}</th>
            <th>{tr("Note", "Note")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ideas.map((idea) => (
            <tr key={idea.id} onClick={() => onOpen(idea)}>
              <td className="cfp-title">{idea.title}</td>
              <td>{idea.format || "—"}</td>
              <td>{idea.day ? dayLabel(idea.day) : "—"}</td>
              <td className="cfp-small">{idea.brief || "—"}</td>
              <td onClick={(event) => event.stopPropagation()}>
                {isManager ? (
                  <button className="button button--secondary button--small" type="button" onClick={() => onPlan(idea)}>
                    {tr("Planifier", "Schedule")}
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TaskDialog({ form, setForm, allPeople, conflicts, isManager, busy, lang, tr, onSubmit, onDelete, onClose }) {
  const [peopleText, setPeopleText] = useState(form.people.join(", "));
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const readOnly = !isManager;
  const isIdea = form.kind === "idea";
  return (
    <Dialog wide title={isIdea ? tr("Idée", "Idea") : form.id ? tr("Tâche", "Task") : tr("Nouvelle tâche", "New task")} onClose={onClose}>
      <form className="com-stack cfp-form" onSubmit={onSubmit}>
        <label className="com-field">
          <span>{isIdea ? tr("Idée", "Idea") : tr("Tâche / thème", "Task / theme")}</span>
          <input className="com-input" disabled={readOnly} required value={form.title} onChange={set("title")} />
        </label>
        <div className="cfp-grid">
          <label className="com-field">
            <span>{tr("Jour", "Day")}</span>
            <select className="com-input" disabled={readOnly} value={form.day} onChange={set("day")}>
              {isIdea ? <option value="">—</option> : null}
              {FIELD_DAYS.map((item) => (
                <option key={item.key} value={item.key}>
                  {pick(item.label, lang)}
                </option>
              ))}
            </select>
          </label>
          {!isIdea ? (
            <>
              <label className="com-field">
                <span>{tr("Début", "Start")}</span>
                <input className="com-input" disabled={readOnly} step="900" type="time" value={form.start} onChange={set("start")} />
              </label>
              <label className="com-field">
                <span>{tr("Fin", "End")}</span>
                <input className="com-input" disabled={readOnly} step="900" type="time" value={form.end} onChange={set("end")} />
              </label>
              <label className="com-field">
                <span>{tr("Publication", "Publish at")}</span>
                <input className="com-input" disabled={readOnly} step="900" type="time" value={form.publishAt} onChange={set("publishAt")} />
              </label>
              <label className="com-field">
                <span>{tr("Activité", "Activity")}</span>
                <select className="com-input" disabled={readOnly} value={form.activity} onChange={set("activity")}>
                  {FIELD_ACTIVITIES.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
          <label className="com-field">
            <span>{tr("Format", "Format")}</span>
            <select className="com-input" disabled={readOnly} value={form.format} onChange={set("format")}>
              <option value="">—</option>
              {[...new Set([...FIELD_FORMATS, form.format].filter(Boolean))].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          {!isIdea ? (
            <label className="com-field">
              <span>{tr("Statut", "Status")}</span>
              <select className="com-input" value={form.status} onChange={set("status")}>
                {FIELD_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {pick(FIELD_STATUS_LABELS[value], lang)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {!isIdea ? (
          <>
            <label className="com-field">
              <span>{tr("Personnes (séparées par des virgules)", "People (comma-separated)")}</span>
              <input
                className="com-input"
                disabled={readOnly}
                list="cfp-people"
                value={peopleText}
                onChange={(event) => {
                  setPeopleText(event.target.value);
                  setForm({ ...form, people: event.target.value.split(",").map((name) => name.trim()).filter(Boolean) });
                }}
              />
              <datalist id="cfp-people">
                {allPeople.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <div className="cfp-grid">
              <label className="com-field">
                <span>{tr("Lieu", "Place")}</span>
                <input className="com-input" disabled={readOnly} value={form.place} onChange={set("place")} />
              </label>
              <label className="com-field">
                <span>{tr("Matériel", "Equipment")}</span>
                <input className="com-input" disabled={readOnly} value={form.equipment} onChange={set("equipment")} />
              </label>
              <label className="com-field">
                <span>{tr("En soutien", "Support")}</span>
                <input className="com-input" disabled={readOnly} value={form.support} onChange={set("support")} />
              </label>
            </div>
          </>
        ) : null}
        <label className="com-field">
          <span>{isIdea ? tr("Note", "Note") : tr("Brief / lien", "Brief / link")}</span>
          <textarea className="com-input" disabled={readOnly} rows="3" value={form.brief} onChange={set("brief")} />
        </label>
        {conflicts.length ? (
          <div className="cfp-warn">
            {conflicts.map((item) => (
              <div key={item.other.id}>
                ⚠ {item.people.join(", ")} : {tr("aussi sur", "also on")} « {item.other.title} » ({item.other.start}–{item.other.end || "…"})
              </div>
            ))}
          </div>
        ) : null}
        <div className="com-row">
          <button className="button button--primary button--small" disabled={busy} type="submit">
            {tr("Enregistrer", "Save")}
          </button>
          {isManager && form.id ? (
            <button className="button button--danger-soft button--small" disabled={busy} type="button" onClick={onDelete}>
              {tr("Supprimer", "Delete")}
            </button>
          ) : null}
          <button className="com-btn-ghost" type="button" onClick={onClose}>
            {tr("Fermer", "Close")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
