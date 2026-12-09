import { useMemo, useState } from "react";
import { useTr } from "./use-tr";
import { ATHLETE_SHUTTLE_TEAM_NAME } from "./team-linked-roles";
import "./support-volunteers-table.css";

// Équipes & affectations › Autour du meeting : les bénévoles disponibles
// avant / après le meeting, une ligne chacun, une tâche par créneau coché.
// Margot, 08/12/2026 : plus compact, et deux tâches seulement — l'aide
// générale au set-up, et surtout Athlete shuttle (reliée à l'équipe du
// même nom).

const SETUP_TASK = "Aide au set-up";
const TASKS = [ATHLETE_SHUTTLE_TEAM_NAME, SETUP_TASK];

// « Avant-meeting - vendredi matin » → « Ven. matin » (FR) / « Fri. morning » (EN).
const DAYS = { vendredi: ["Ven.", "Fri."], samedi: ["Sam.", "Sat."], dimanche: ["Dim.", "Sun."], lundi: ["Lun.", "Mon."] };
const PARTS = { matin: "morning", "après-midi": "afternoon", "apres-midi": "afternoon" };
function shortSlot(slot, english = false) {
  const label = String(slot || "").replace(/^\s*(avant|après|apres)-meeting\s*-\s*/i, "").trim();
  return label
    .split(/\s+/)
    .map((word) => {
      const lower = word.toLowerCase();
      if (DAYS[lower]) return DAYS[lower][english ? 1 : 0];
      if (english && PARTS[lower]) return PARTS[lower];
      return word;
    })
    .join(" ");
}

// Clic sur un créneau : rien → Athlete shuttle → set-up → rien.
function nextTask(task) {
  const index = TASKS.indexOf(task);
  return index < 0 ? TASKS[0] : TASKS[index + 1] || "";
}

function slotsOf(volunteer) {
  return String(volunteer.supportAvailability || "")
    .split(",")
    .map((slot) => slot.trim())
    .filter(Boolean);
}

function SupportVolunteersTable({ volunteers, allVolunteers, getAssignedTeams, shuttleTeamName, shuttleTeam = null, onTask, onOpen, onRemoveFromShuttle }) {
  const tr = useTr();
  const english = tr("fr", "en") === "en";
  const [slotFilter, setSlotFilter] = useState("");
  const taskLabels = { [SETUP_TASK]: tr("Aide au set-up", "Set-up help"), [ATHLETE_SHUTTLE_TEAM_NAME]: shuttleTeamName || "Athlete transport" };

  const slotOptions = useMemo(
    () => [...new Set(allVolunteers.flatMap(slotsOf))],
    [allVolunteers],
  );
  // Compteurs : créneaux couverts par tâche, créneaux sans tâche.
  const counts = useMemo(() => {
    const result = { [SETUP_TASK]: 0, [ATHLETE_SHUTTLE_TEAM_NAME]: 0, none: 0 };
    allVolunteers.forEach((volunteer) =>
      slotsOf(volunteer).forEach((slot) => {
        const task = volunteer.supportTasks?.[slot] || "";
        if (task in result) result[task] += 1;
        else if (!task) result.none += 1;
      }),
    );
    return result;
  }, [allVolunteers]);

  const rows = slotFilter ? volunteers.filter((volunteer) => slotsOf(volunteer).includes(slotFilter)) : volunteers;

  return (
    <div className="svt">
      <div className="svt-bar">
        <span><b>{allVolunteers.length}</b> {tr("bénévoles disponibles", "volunteers available")}</span>
        <span className="svt-count svt-count--shuttle"><b>{counts[ATHLETE_SHUTTLE_TEAM_NAME]}</b> {taskLabels[ATHLETE_SHUTTLE_TEAM_NAME]}</span>
        <span className="svt-count svt-count--setup"><b>{counts[SETUP_TASK]}</b> {taskLabels[SETUP_TASK]}</span>
        <span className="svt-count svt-count--none"><b>{counts.none}</b> {tr("créneaux sans tâche", "slots without a task")}</span>
        <span className="svt-hint">{tr("Clic sur un créneau : Transport → Set-up → aucune", "Click a slot: Transport → Set-up → none")}</span>
        <select aria-label={tr("Créneau", "Slot")} value={slotFilter} onChange={(event) => setSlotFilter(event.target.value)}>
          <option value="">{tr("Tous les créneaux", "All slots")}</option>
          {slotOptions.map((slot) => <option key={slot} value={slot}>{shortSlot(slot, english)}</option>)}
        </select>
      </div>
      {shuttleTeamName ? null : (
        <p className="svt-note">
          {tr(
            "Il manque l'équipe « Athlete transport » : créez-la dans Équipes bénévoles (+ Équipe) ; elle s'affiche ensuite ici, et la tâche Transport y ajoute la personne.",
            "The “Athlete transport” team is missing: create it in Volunteer teams (+ Team); it then shows here, and the Transport task adds the person to it.",
          )}
        </p>
      )}

      {shuttleTeam ? (
        <div className="svt-team-card">
          <div className="svt-team-card__head">
            <strong>{shuttleTeam.name}</strong>
            <span>
              {tr("Chefs", "Leads")} : {shuttleTeam.leads.length ? shuttleTeam.leads.join(", ") : <em>{tr("aucun", "none")}</em>}
            </span>
            <small>{tr("Chefs nommés dans Équipes organisation (« Chef·fe de »).", "Leads are appointed in Organisation teams (“Lead of”).")}</small>
          </div>
          <div className="svt-team-card__members">
            {shuttleTeam.members.length ? (
              shuttleTeam.members.map((volunteer) => (
                <span key={volunteer.id} className="svt-member">
                  <button type="button" onClick={() => onOpen(volunteer.id)}>{`${volunteer.firstName} ${volunteer.lastName}`.trim() || volunteer.email}</button>
                  <button
                    aria-label={tr(`Retirer ${volunteer.firstName} de ${shuttleTeam.name}`, `Remove ${volunteer.firstName} from ${shuttleTeam.name}`)}
                    className="svt-member__x"
                    type="button"
                    onClick={() => onRemoveFromShuttle?.(volunteer)}
                  >
                    ×
                  </button>
                </span>
              ))
            ) : (
              <span className="svt-dim">{tr("Aucun bénévole : cliquez un créneau pour lui donner la tâche Transport.", "No volunteer yet: click a slot to give the Transport task.")}</span>
            )}
          </div>
        </div>
      ) : null}

      <table className="svt-table">
        <thead>
          <tr>
            <th>{tr("Bénévole", "Volunteer")}</th>
            <th>{tr("Équipe(s)", "Team(s)")}</th>
            <th>{tr("Créneaux", "Slots")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.length ? null : (
            <tr>
              <td className="svt-empty" colSpan={3}>{tr("Personne sur ce créneau.", "No one on this slot.")}</td>
            </tr>
          )}
          {rows.map((volunteer) => {
            const teams = getAssignedTeams(volunteer);
            return (
              <tr key={volunteer.id}>
                <td className="svt-who">
                  <div>
                  <button type="button" onClick={() => onOpen(volunteer.id)}>
                    {`${volunteer.firstName} ${volunteer.lastName}`.trim() || volunteer.email}
                  </button>
                  <small>{[volunteer.phone, volunteer.languages.join(", ")].filter(Boolean).join(" · ")}</small>
                  </div>
                </td>
                <td className="svt-team">
                  {teams.length ? teams.join(", ") : <span className="svt-dim">—</span>}
                </td>
                <td>
                  <div className="svt-slots">
                    {slotsOf(volunteer).map((slot) => {
                      const task = volunteer.supportTasks?.[slot] || "";
                      const tag = task === ATHLETE_SHUTTLE_TEAM_NAME ? "Transport" : task === SETUP_TASK ? "Set-up" : task;
                      return (
                        <button
                          key={slot}
                          className={`svt-slot${task === SETUP_TASK ? " is-setup" : task === ATHLETE_SHUTTLE_TEAM_NAME ? " is-shuttle" : task ? " is-other" : ""}`}
                          title={`${shortSlot(slot, english)} : ${task ? taskLabels[task] || task : tr("aucune tâche", "no task")}`}
                          type="button"
                          onClick={() => onTask(volunteer.id, slot, nextTask(task))}
                        >
                          {shortSlot(slot, english)}
                          {tag ? <b>{tag}</b> : null}
                        </button>
                      );
                    })}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export { SupportVolunteersTable };
