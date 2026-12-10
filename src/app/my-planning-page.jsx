import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/auth-context";
import { useSiteEditionYear } from "./edition";
import { useMeetingEditions } from "./meeting-history-hooks";
import { useAllDayProgrammes, usePlanningCategories } from "./meeting-day-programme-hooks";
import { PLANNING_DAYS, getActivityGroups, getCategory, getPlanningDayDate, getTimelineForGroups } from "./meeting-day-programme";
import { assignmentIncludes, orgGroupId } from "./planning-groups";
import { useMyOrganisationTeams } from "./organisation-hooks";
import { useLanguage } from "./language-context";
import { useTr } from "./use-tr";
import { useFieldTasks } from "./communication/com-data.js";
import { FIELD_ACTIVITY_COLORS, compareFieldTasks, taskEndMinutes, toTime } from "./communication/com-field-plan.js";

const DAY_LABEL_EN = {
  "mon-before": "Monday",
  "tue-before": "Tuesday",
  "wed-before": "Wednesday",
  "thu-before": "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday · meeting",
  "mon-after": "Monday (after)",
};

// Mon espace › Mon planning : pour un membre d'une équipe de l'organisation
// (staff, étudiants LUNEX — qui sont gestionnaires —, Apex…), les activités de
// ses équipes jour par jour, de la CLIM Week au lundi après le meeting, plus
// le Général ces jours-là. Lecture seule ; le Planning complet reste dans
// Équipes & affectations.

function sameDay(a, b) {
  return Boolean(a && b) && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function minutesOf(time) {
  const match = String(time || "").match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

// Heure courante, rafraîchie chaque minute (repère « Maintenant » le jour J).
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function formatDay(day, date, language) {
  const label = language === "fr" ? (day.key === "sunday" ? "Dimanche · meeting" : day.label) : DAY_LABEL_EN[day.key] || day.label;
  const locale = language === "fr" ? "fr-FR" : "en-GB";
  return date ? `${label} ${date.toLocaleDateString(locale, { day: "numeric", month: "long" })}` : label;
}

export function MyPlanningPage() {
  const { currentUser, userProfile } = useAuth();
  const tr = useTr();
  const { language } = useLanguage();
  const { teams: myTeams, loading: teamsLoading } = useMyOrganisationTeams(currentUser?.email);
  const { siteEditionYear, loading: yearLoading } = useSiteEditionYear();
  const { editions } = useMeetingEditions();
  const year = siteEditionYear || editions[0]?.year || null;
  const edition = editions.find((item) => Number(item.year || item.id) === Number(year)) || null;
  const allDays = useAllDayProgrammes(year);
  const categories = usePlanningCategories(year);
  const [teamFilter, setTeamFilter] = useState("");
  const [dayChoice, setDayChoice] = useState(null);
  const now = useNow();
  const myName = `${userProfile?.firstName || ""} ${userProfile?.lastName || ""}`.trim().toLowerCase();
  // Tâches du plan des 3 jours de l'équipe com où figure cette personne.
  const { tasks: comTasks } = useFieldTasks({ year, email: currentUser?.email, mine: true });

  const shownTeams = useMemo(() => myTeams.filter((team) => !teamFilter || team.id === teamFilter), [myTeams, teamFilter]);
  const days = useMemo(
    () =>
      PLANNING_DAYS.map((day) => {
        const entry = allDays[day.key];
        const com = comTasks
          .filter((task) => task.kind === "task" && task.day === day.key)
          .sort(compareFieldTasks)
          .map((task) => ({
            id: `com-${task.id}`,
            com: true,
            title: task.title,
            allDay: !task.start,
            start: task.start,
            end: task.start ? toTime(taskEndMinutes(task)) : "",
            activity: task.activity,
            place: task.place,
            // Les autres personnes de la tâche (son propre nom ne sert à rien).
            people: (() => {
              const others = task.people.filter((name) => name.toLowerCase() !== myName);
              if (others.length === task.people.length) return task.people.join(", ");
              return others.length ? tr(`avec ${others.join(", ")}`, `with ${others.join(", ")}`) : "";
            })(),
            note: [task.format, task.equipment, task.publishAt && `↗ ${task.publishAt}`].filter(Boolean).join(" · "),
          }));
        if (!entry?.exists || !entry.programme) return com.length ? { day, date: getPlanningDayDate(edition?.date, day.key), timeline: com } : null;
        // Activités assignées à ses équipes (directement ou par leur colonne) ;
        // un jour n'apparaît que si une de ses équipes y a quelque chose à elle.
        const timeline = getTimelineForGroups(entry.programme, shownTeams.map((team) => orgGroupId(team.id))).map((activity) => ({
          ...activity,
          teams: shownTeams
            .filter((team) => assignmentIncludes(getActivityGroups(activity, entry.programme.columns), orgGroupId(team.id)))
            .map((team) => team.name),
        }));
        const merged = com.length && !teamFilter
          ? [...timeline, ...com].sort((a, b) => Number(!a.allDay) - Number(!b.allDay) || String(a.start).localeCompare(String(b.start)))
          : timeline;
        return merged.some((activity) => !activity.general) ? { day, date: getPlanningDayDate(edition?.date, day.key), timeline: merged } : null;
      }).filter(Boolean),
    [allDays, shownTeams, edition, comTasks, teamFilter, myName, tr],
  );

  const todayKey = days.find((item) => sameDay(item.date, now))?.day.key || "";
  const shownDay = dayChoice ?? todayKey;
  const visibleDays = shownDay ? days.filter((item) => item.day.key === shownDay) : days;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  // Le jour J : ce qui se passe maintenant et la suite.
  const todayTimeline = days.find((item) => item.day.key === todayKey)?.timeline || [];
  const current = todayTimeline.filter((activity) => !activity.allDay && minutesOf(activity.start) <= nowMinutes && minutesOf(activity.end) > nowMinutes);
  const next = todayTimeline.find((activity) => !activity.allDay && minutesOf(activity.start) > nowMinutes);

  if (teamsLoading || yearLoading) return <p className="mdp-status">{tr("Chargement de votre planning…", "Loading your schedule…")}</p>;

  if (!myTeams.length) {
    return (
      <section className="mdp-empty">
        <h3>{tr("Mon planning", "My schedule")}</h3>
        <p>
          {tr(
            `Vous ne faites partie d'aucune équipe de l'organisation. Demandez à un organisateur de vous ajouter (avec cet e-mail : ${currentUser?.email}) dans Équipes & affectations › Équipes organisation.`,
            `You are not in any organisation team yet. Ask an organiser to add you (with this e-mail: ${currentUser?.email}).`,
          )}
        </p>
      </section>
    );
  }

  return (
    <section className="myp">
      <div className="myp-head">
        <p className="mdp-team__eyebrow">CLIM Week {year}</p>
        <h2>{tr("Mon planning", "My schedule")}</h2>
        <p className="mdp-muted">
          {myTeams.length > 1
            ? tr("Les activités de vos équipes, plus les moments pour tout le monde (bordure pointillée). Lecture seule.", "Your teams' activities, plus the moments for everyone (dotted border). Read only.")
            : tr("Les activités de votre équipe, plus les moments pour tout le monde (bordure pointillée). Lecture seule.", "Your team's activities, plus the moments for everyone (dotted border). Read only.")}
        </p>
        {myTeams.length > 1 ? (
          <div className="mdp-seg myp-teams">
            <button className={!teamFilter ? "is-on" : ""} type="button" onClick={() => setTeamFilter("")}>
              {tr("Toutes mes équipes", "All my teams")}
            </button>
            {myTeams.map((team) => (
              <button key={team.id} className={teamFilter === team.id ? "is-on" : ""} type="button" onClick={() => setTeamFilter(team.id)}>
                {team.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="myp-team">
            {tr("Équipe", "Team")} : <strong>{myTeams[0].name}</strong>
            {myTeams[0].lead ? tr(" · chef d'équipe", " · team leader") : ""}
          </p>
        )}
      </div>

      {days.length === 0 ? (
        <p className="mdp-muted">
          {myTeams.length > 1
            ? tr("Rien n'est encore planifié pour vos équipes.", "Nothing is planned for your teams yet.")
            : tr("Rien n'est encore planifié pour votre équipe.", "Nothing is planned for your team yet.")}
        </p>
      ) : null}

      {days.length > 1 ? (
        <div className="mdp-seg myp-daychips" aria-label={tr("Jour affiché", "Day shown")}>
          <button className={!shownDay ? "is-on" : ""} type="button" onClick={() => setDayChoice("")}>
            {tr("Tous", "All")}
          </button>
          {days.map(({ day, date }) => (
            <button key={day.key} className={shownDay === day.key ? "is-on" : ""} type="button" onClick={() => setDayChoice(day.key)}>
              {day.key === todayKey
                ? tr("Aujourd'hui", "Today")
                : date
                  ? date.toLocaleDateString(language === "fr" ? "fr-FR" : "en-GB", { weekday: "short", day: "numeric" })
                  : day.label}
            </button>
          ))}
        </div>
      ) : null}

      {todayKey && (shownDay === todayKey || !shownDay) && (current.length || next) ? (
        <div className="myp-now">
          {current.map((activity) => (
            <p key={activity.id}>
              <span className="myp-now__tag">{tr("Maintenant", "Now")}</span>
              <strong>{activity.title}</strong>
              <small>
                {tr("jusqu'à", "until")} {activity.end}
                {activity.place ? ` · ${activity.place}` : ""}
              </small>
            </p>
          ))}
          {next ? (
            <p>
              <span className="myp-now__tag myp-now__tag--next">{tr("Ensuite", "Next")}</span>
              <strong>{next.title}</strong>
              <small>
                {next.start}
                {next.place ? ` · ${next.place}` : ""}
              </small>
            </p>
          ) : null}
        </div>
      ) : null}

      {visibleDays.map(({ day, date, timeline }) => (
        <div key={day.key} className={`myp-day${day.key === "sunday" ? " myp-day--meeting" : ""}`}>
          <h3>{formatDay(day, date, language)}</h3>
          <div className="mdp-timeline">
            {timeline.map((activity) => {
              const category = activity.com
                ? { background: "#e3f1f7", border: FIELD_ACTIVITY_COLORS[activity.activity] || "#0b7fb3" }
                : getCategory(activity.category, categories);
              return (
                <div
                  key={activity.id}
                  className={`mdp-timeline__row${
                    day.key === todayKey && !activity.allDay && minutesOf(activity.end) <= nowMinutes ? " myp-row--past" : ""
                  }${current.includes(activity) ? " myp-row--now" : ""}`}
                >
                  <span className="mdp-timeline__time">
                    {activity.allDay ? (
                      tr("Journée", "All day")
                    ) : (
                      <>
                        {activity.start}
                        <small> – {activity.end}</small>
                      </>
                    )}
                  </span>
                  <div
                    className={`mdp-timeline__body${activity.general ? " mdp-timeline__body--general" : ""}`}
                    style={{ background: category.background, borderLeftColor: category.border }}
                  >
                    <strong>
                      {activity.title}
                      {activity.general ? <span className="mdp-muted">{tr(" · tout le monde", " · everyone")}</span> : null}
                      {activity.com ? <span className="mdp-muted">{tr(" · Communication", " · Communication")}</span> : null}
                      {!activity.general && myTeams.length > 1 && !teamFilter ? (
                        <span className="mdp-muted"> · {activity.teams.join(", ")}</span>
                      ) : null}
                    </strong>
                    {[activity.people, activity.place, activity.owner, activity.note].some(Boolean) ? (
                      <span>
                        {[activity.people, activity.place, activity.owner && tr(`Resp. ${activity.owner}`, `Lead: ${activity.owner}`), activity.note].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}
