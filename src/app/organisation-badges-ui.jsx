import { BADGE_CATEGORIES } from "./accreditation-config";
import { NO_BADGE, NO_BADGE_CATEGORY, categoryOf, toggle, zoneNumber } from "./organisation-badges";

// Badges de l'organisation, réglés depuis Équipes organisation (maquette
// design/accreditation/maquette-equipes-orga-badges.html, validée par Margot le
// 18/11/2026). L'impression reste dans Accréditations › Organisation.

// Barre « Badge de l'équipe » : couleur, libellé par défaut, zones.
function TeamBadgeBar({ team, zones, onChange }) {
  const category = categoryOf(team.badgeCategory);
  const hasBadge = team.badgeCategory !== NO_BADGE_CATEGORY;
  const zoneNames = zones.filter((zone) => team.badgeZoneIds.includes(zone.id)).map((zone) => zone.name);
  return (
    <div className="orgb-bar">
      <span className="orgb-bar__title">Badge de l'équipe</span>
      <span className="orgb-cat">
        <span className="orgb-dot" style={{ background: category.color }} />
        <select aria-label="Catégorie du badge" value={team.badgeCategory} onChange={(event) => onChange({ badgeCategory: event.target.value })}>
          {BADGE_CATEGORIES.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
          <option value={NO_BADGE_CATEGORY}>{NO_BADGE.label}</option>
        </select>
      </span>
      {hasBadge ? (
        <>
          <label className="orgb-bar__label">
            Libellé par défaut
            <input placeholder={team.name} value={team.badgeLabel} onChange={(event) => onChange({ badgeLabel: event.target.value })} />
          </label>
          <span className="orgb-bar__zones">
            Zones
            <span className="orgb-zones">
              {zones.map((zone, index) => {
                const on = team.badgeZoneIds.includes(zone.id);
                return (
                  <button
                    key={zone.id}
                    aria-pressed={on}
                    className={on ? "is-on" : ""}
                    style={on ? { background: category.color } : undefined}
                    title={zone.name}
                    type="button"
                    onClick={() => onChange({ badgeZoneIds: toggle(team.badgeZoneIds, zone.id) })}
                  >
                    {zoneNumber(zone, index)}
                  </button>
                );
              })}
            </span>
          </span>
          <span className="orgb-muted">{zoneNames.length ? zoneNames.join(", ") : "aucune zone (accès public)"}</span>
        </>
      ) : (
        <span className="orgb-muted">Les membres de cette équipe n'ont pas de badge.</span>
      )}
    </div>
  );
}

// Aperçu recto / verso, au format des badges imprimés (bande de couleur).
function BadgePreview({ holder, zones }) {
  const category = categoryOf(holder.category);
  const allowed = zones.filter((zone) => holder.zoneIds.includes(zone.id));
  return (
    <div className="orgb-preview">
      <div className="orgb-mini">
        <div className="orgb-mini__band" style={{ background: category.color }}>
          {category.label}
        </div>
        <div className="orgb-mini__body">
          <div>
            <div className="orgb-mini__name">
              {holder.firstName}
              <br />
              {String(holder.lastName || "").toUpperCase()}
            </div>
            <div className="orgb-mini__role" style={{ color: category.color }}>
              {holder.label}
            </div>
          </div>
          <span className="orgb-mini__event">CMCM Indoor Meeting</span>
        </div>
      </div>
      <div className="orgb-mini orgb-mini--back">
        <div className="orgb-mini__band" style={{ background: category.color }}>
          Access
        </div>
        <div className="orgb-mini__body orgb-mini__body--zones">
          {allowed.length ? (
            allowed.map((zone) => (
              <div key={zone.id} className="orgb-mini__zone">
                <i style={{ background: category.color }}>{zoneNumber(zone, zones.indexOf(zone))}</i>
                {zone.name}
              </div>
            ))
          ) : (
            <span className="orgb-muted">No restricted area</span>
          )}
        </div>
      </div>
    </div>
  );
}

// Fiche badge d'une personne : aperçu, libellé, zones perso, cheffe d'équipes
// bénévoles. `member` est sa ligne dans l'équipe affichée ; les zones perso et
// les équipes bénévoles s'enregistrent sur cette ligne.
function MemberBadgePanel({ team, member, holder, zones, status, volunteerRoles, onChangeMember }) {
  if (!member) return null;
  const name = [member.firstName, member.lastName].filter(Boolean).join(" ") || "—";
  if (!holder) {
    return (
      <section className="orgb-panel">
        <h4>{name}</h4>
        <p className="orgb-muted">
          {team.badgeCategory === NO_BADGE_CATEGORY ? "Son équipe est réglée sur « Pas de badge »." : "Ajoutez un prénom et un nom pour préparer son badge."}
        </p>
      </section>
    );
  }
  const inherited = new Set(holder.teamZoneIds);
  return (
    <section className="orgb-panel">
      <div className="orgb-panel__head">
        <h4>{name}</h4>
        {status ? <span className={status.className}>{status.label}</span> : null}
        <span className="orgb-muted">
          {holder.teamNames.length > 1 ? `Un seul badge pour ses équipes : ${holder.teamNames.join(", ")}` : ""}
        </span>
      </div>
      <div className="orgb-panel__grid">
        <BadgePreview holder={holder} zones={zones} />
        <div className="orgb-panel__settings">
          <label className="orgb-field">
            <span>
              Libellé badge <small>vide = « {holder.defaultLabel} »</small>
            </span>
            <input placeholder={holder.defaultLabel} value={member.role} onChange={(event) => onChangeMember({ role: event.target.value })} />
          </label>
          <div className="orgb-field">
            <span>
              Zones <small>{holder.zoneIds.length}/{zones.length} · cliquer = exception pour cette personne seulement</small>
            </span>
            <div className="orgb-zonegrid">
              {zones.map((zone, index) => {
                const on = holder.zoneIds.includes(zone.id);
                const plus = member.addZoneIds.includes(zone.id);
                const minus = member.removeZoneIds.includes(zone.id);
                const color = categoryOf(holder.category).color;
                return (
                  <button
                    key={zone.id}
                    className={`orgb-zbtn${on ? " is-on" : ""}${plus ? " is-plus" : ""}${minus ? " is-minus" : ""}`}
                    type="button"
                    onClick={() =>
                      inherited.has(zone.id)
                        ? onChangeMember({ removeZoneIds: toggle(member.removeZoneIds, zone.id), addZoneIds: member.addZoneIds.filter((id) => id !== zone.id) })
                        : onChangeMember({ addZoneIds: toggle(member.addZoneIds, zone.id), removeZoneIds: member.removeZoneIds.filter((id) => id !== zone.id) })
                    }
                  >
                    <i style={on ? { background: color } : undefined}>{zoneNumber(zone, index)}</i>
                    <span>{zone.name}</span>
                    <small>{plus ? "+ perso" : minus ? "− perso" : inherited.has(zone.id) ? "équipe" : ""}</small>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="orgb-field">
            <span>
              Chef·fe de (équipes bénévoles) <small>sans devenir bénévole</small>
            </span>
            <div className="orgb-chips">
              {volunteerRoles.map((role) => {
                const on = member.volunteerLeadRoleIds.includes(role.id);
                return (
                  <button
                    key={role.id}
                    className={`orgb-chip${on ? " is-on" : ""}`}
                    type="button"
                    onClick={() => onChangeMember({ volunteerLeadRoleIds: toggle(member.volunteerLeadRoleIds, role.id) })}
                  >
                    {on ? "✓ " : "+ "}
                    {role.roleName}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export { BadgePreview, MemberBadgePanel, TeamBadgeBar };
