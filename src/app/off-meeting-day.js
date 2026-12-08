// Équipes « Hors jour J » (Margot, 08/12/2026) : des équipes bénévoles qui
// ne travaillent pas le dimanche du meeting — d'abord Athlete shuttle (navettes
// du vendredi au lundi). Réglage de l'équipe (offMeetingDay) dans Équipes
// bénévoles. Elles :
//  - ne comptent pas dans les places / affectés / manquants du dimanche ;
//  - n'apparaissent pas dans les présences du jour J ;
//  - ont leur propre badge bénévole, sans jour : une personne aussi dans une
//    équipe du dimanche reçoit deux badges (un par sorte d'équipe).

const OFF_DAY_BADGE_SUFFIX = "--hors-jour-j";

function normalizeName(value) {
  return String(value || "").trim().toLowerCase();
}

function offMeetingDayTeamNames(roles = []) {
  return new Set(roles.filter((role) => role?.offMeetingDay).map((role) => normalizeName(role.roleName)));
}

function isOffMeetingDayTeam(teamName, roles = []) {
  return offMeetingDayTeamNames(roles).has(normalizeName(teamName));
}

// Sépare les équipes d'une personne : celles du dimanche, celles hors jour J.
function splitTeamsByMeetingDay(teamNames = [], roles = []) {
  const offNames = offMeetingDayTeamNames(roles);
  return {
    meetingDay: teamNames.filter((name) => !offNames.has(normalizeName(name))),
    offDay: teamNames.filter((name) => offNames.has(normalizeName(name))),
  };
}

function pickTeamRoles(teamRoleAssignments = {}, teamNames = []) {
  const keep = new Set(teamNames.map(normalizeName));
  return Object.fromEntries(Object.entries(teamRoleAssignments || {}).filter(([name]) => keep.has(normalizeName(name))));
}

// Accréditations : une ligne (un badge) par sorte d'équipe. Le badge du
// dimanche garde l'identifiant de la personne ; le badge hors jour J prend
// l'identifiant suivi de OFF_DAY_BADGE_SUFFIX (son propre suivi d'impression).
function splitOffMeetingDayBadges(volunteers = [], roles = []) {
  if (!offMeetingDayTeamNames(roles).size) return volunteers;
  return volunteers.flatMap((volunteer) => {
    const teams = Array.isArray(volunteer.assignedRoles) ? volunteer.assignedRoles : [];
    const { meetingDay, offDay } = splitTeamsByMeetingDay(teams, roles);
    if (!offDay.length) return [volunteer];
    const asBadge = (teamNames, extra) => ({
      ...volunteer,
      ...extra,
      assignedRoles: teamNames,
      assignedRole: teamNames[0] || "",
      teamRoleAssignments: pickTeamRoles(volunteer.teamRoleAssignments, teamNames),
      teamRole: (volunteer.teamRoleAssignments || {})[teamNames[0]] || volunteer.teamRole || "Bénévole",
    });
    const offBadge = asBadge(offDay, { offMeetingDay: true });
    if (!meetingDay.length) return [offBadge];
    return [
      asBadge(meetingDay, { offMeetingDay: false }),
      { ...offBadge, id: `${volunteer.id}${OFF_DAY_BADGE_SUFFIX}`, badgeOwnerId: volunteer.id },
    ];
  });
}

export { OFF_DAY_BADGE_SUFFIX, isOffMeetingDayTeam, offMeetingDayTeamNames, splitOffMeetingDayBadges, splitTeamsByMeetingDay };
