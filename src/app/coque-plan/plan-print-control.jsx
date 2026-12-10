// Impression A4 des plans (Coque, entrée, juges, fiches contrôle) : choix portrait / paysage,
// mémorisé sur ce poste, puis bouton « Imprimer » (un par langue si besoin). Margot, 10/12/2026.
import { useState } from "react";
import { useTr } from "../use-tr";
import { PRINT_ORIENTATION_KEY, readPrintOrientation } from "./plan-print";
import "./coque-plan.css";

// langs : ["fr", "en"] pour un bouton par langue ; sans, un seul bouton (langue de l'interface).
export function PlanPrintControl({ onPrint, langs = null, disabled = false, label = "" }) {
  const tr = useTr();
  const [orientation, setOrientation] = useState(readPrintOrientation);

  function choose(value) {
    setOrientation(value);
    try {
      window.localStorage.setItem(PRINT_ORIENTATION_KEY, value);
    } catch {
      // Stockage indisponible : le choix vaut pour cette page.
    }
  }

  return (
    <div className="plan-print" role="group" aria-label={tr("Imprimer en A4", "Print in A4")}>
      <div className="cpe-seg plan-print__orient">
        <button type="button" className={orientation === "portrait" ? "is-on" : ""} aria-pressed={orientation === "portrait"} onClick={() => choose("portrait")}>
          <span className="plan-print__sheet" aria-hidden="true" />
          {tr("Portrait", "Portrait")}
        </button>
        <button type="button" className={orientation === "landscape" ? "is-on" : ""} aria-pressed={orientation === "landscape"} onClick={() => choose("landscape")}>
          <span className="plan-print__sheet is-wide" aria-hidden="true" />
          {tr("Paysage", "Landscape")}
        </button>
      </div>
      {langs ? (
        <div className="cpe-seg plan-print__go">
          {langs.map((lang, index) => (
            <button key={lang} type="button" disabled={disabled} onClick={() => onPrint(orientation, lang)}>
              {index === 0 ? `${label || tr("Imprimer A4", "Print A4")} · ${lang.toUpperCase()}` : lang.toUpperCase()}
            </button>
          ))}
        </div>
      ) : (
        <button type="button" className="cpe-btn" disabled={disabled} onClick={() => onPrint(orientation)}>
          {label || tr("Imprimer A4", "Print A4")}
        </button>
      )}
    </div>
  );
}
