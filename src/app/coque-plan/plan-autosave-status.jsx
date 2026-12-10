import { useTr } from "../use-tr";

// Barre d'état : flèche retour + où en est l'enregistrement.
export function PlanAutosaveStatus({ autosave, loading, saving, dirty, message, savedNote, className = "cpe-status", canEdit = true }) {
  const tr = useTr();
  const text = loading
    ? tr("Chargement…", "Loading…")
    : saving
      ? tr("Enregistrement…", "Saving…")
      : message || (dirty ? tr("Modifications en cours…", "Changes pending…") : savedNote || tr("Enregistré automatiquement", "Saved automatically"));
  return (
    <div className={`${className} ${dirty ? "is-dirty" : ""}`}>
      {text}
      {canEdit ? (
        <button
          type="button"
          className="cpe-btn cpe-undo"
          onClick={autosave.undo}
          disabled={!autosave.canUndo}
          title={tr("Revenir en arrière (Ctrl+Z)", "Undo (Ctrl+Z)")}
          aria-label={tr("Revenir en arrière", "Undo")}
        >
          ↶
        </button>
      ) : null}
    </div>
  );
}
