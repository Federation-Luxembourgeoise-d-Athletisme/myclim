import { useEffect, useMemo, useState } from "react";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { db } from "../services/firebase";
import { BADGE_CATEGORIES } from "./accreditation-config";
import { getBadgeStep } from "./accreditation-steps";
import { NO_BADGE_CATEGORY, VIP_BADGE_CATEGORY, hasBadgeChangedSincePrint, normalizeKey, organisationPersonKey } from "./organisation-teams";

// Badges de l'organisation (Équipes organisation) : fonctions partagées par
// les composants de organisation-badges-ui.jsx et la page des équipes.

const NO_BADGE = { key: NO_BADGE_CATEGORY, label: "Pas de badge", color: "#c3ccd5" };
// Badge VIP (visuel des invités VIP, imprimé dans Accréditations › VIP).
const VIP_BADGE = { key: VIP_BADGE_CATEGORY, label: "VIP", color: "#b8912a" };

function categoryOf(key) {
  if (key === VIP_BADGE_CATEGORY) return VIP_BADGE;
  return key === NO_BADGE_CATEGORY ? NO_BADGE : BADGE_CATEGORIES.find((category) => category.key === key) || BADGE_CATEGORIES[0];
}

function toggle(list = [], value) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

const STATUS = {
  todo: { label: "À imprimer", className: "orgb-pill" },
  done: { label: "Imprimé", className: "orgb-pill orgb-pill--done" },
  given: { label: "Remis", className: "orgb-pill orgb-pill--done" },
  changed: { label: "À réimprimer", className: "orgb-pill orgb-pill--warn" },
  attn: { label: "À traiter", className: "orgb-pill orgb-pill--warn" },
};

// Étape du badge d'une personne : celle d'Accréditations, plus « À réimprimer »
// quand son libellé ou ses zones ont changé depuis l'impression.
function getHolderStatus(holder, volunteerOverrides = {}) {
  if (!holder) return null;
  const override = volunteerOverrides[holder.key] || {};
  const { step } = getBadgeStep(override);
  if (!step) return STATUS.todo;
  if ((step === "done" || step === "given") && override.printedSnapshot && hasBadgeChangedSincePrint(holder, override.printedSnapshot)) {
    return STATUS.changed;
  }
  return STATUS[step] || STATUS.todo;
}

function zoneNumber(zone, index) {
  return Number.isFinite(Number(zone.order)) && Number(zone.order) > 0 ? Number(zone.order) : index + 1;
}


// Bénévoles (comptes « benevole ») qui sont aussi dans une équipe organisation.
// Une personne est bénévole OU organisation (Margot, 18/11/2026) : l'écran le
// signale tant que personne n'a tranché (badgeFromOrganisation sur le compte).
function useVolunteerDuplicates(teams) {
  const [volunteers, setVolunteers] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    getDocs(query(collection(db, "users"), where("userTypes", "array-contains", "benevole")))
      .then((snapshot) => {
        if (!cancelled) setVolunteers(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      })
      .catch(() => !cancelled && setVolunteers([]));
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const duplicates = useMemo(() => {
    const byKey = new Map();
    volunteers
      .filter((user) => !user.badgeFromOrganisation)
      .forEach((user) => {
        if (user.email) byKey.set(`email:${String(user.email).toLowerCase()}`, user);
        const nameKey = normalizeKey(`${user.firstName} ${user.lastName}`);
        if (nameKey.includes(" ")) byKey.set(`name:${nameKey}`, user);
      });
    const found = new Map();
    teams.forEach((team) =>
      team.members.forEach((member) => {
        const user =
          (member.email && byKey.get(`email:${member.email}`)) || byKey.get(`name:${normalizeKey(`${member.firstName} ${member.lastName}`)}`);
        if (user) found.set(organisationPersonKey(member), user);
      }),
    );
    return found;
  }, [teams, volunteers]);

  async function keepAsOrganisation(user) {
    await updateDoc(doc(db, "users", user.id), { badgeFromOrganisation: true });
    setRefreshKey((value) => value + 1);
  }

  return { duplicates, keepAsOrganisation };
}

function volunteerSummary(user, tr = (fr) => fr) {
  const teams = Array.isArray(user.assignedRoles) && user.assignedRoles.length ? user.assignedRoles : [user.assignedRole].filter(Boolean);
  return teams.length ? tr(`affecté·e à ${teams.join(", ")}`, `assigned to ${teams.join(", ")}`) : tr("candidature bénévole", "volunteer application");
}


export { NO_BADGE, NO_BADGE_CATEGORY, VIP_BADGE, VIP_BADGE_CATEGORY, STATUS, categoryOf, getHolderStatus, toggle, useVolunteerDuplicates, volunteerSummary, zoneNumber };
