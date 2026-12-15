import { SURVEY_LANGS, SURVEY_UI, pickText, questionOptions } from "./spectator-survey-questions";

// Briques communes au questionnaire public (/survey), au feedback live et au
// mode enquêteur.

export function LangSwitch({ lang, onChange }) {
  return (
    <div className="ss-lang" role="group" aria-label="Language">
      {SURVEY_LANGS.map((code) => (
        <button key={code} type="button" className={lang === code ? "is-on" : ""} onClick={() => onChange(code)} aria-pressed={lang === code}>
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/**
 * Une question. variant "full" (public, libellés traduits) ou "short"
 * (enquêteur : libellés courts en anglais, boutons en grille de `columns`).
 */
export function SurveyQuestion({ question, answers, lang = "en", onToggle, onText, variant = "full", columns }) {
  const value = answers[question.id];
  const isShort = variant === "short";
  const label = isShort ? question.shortLabel || pickText(question.label, "en") : pickText(question.label, lang);
  const options = questionOptions(question, answers);
  const optionLabel = (option) => (isShort ? option.short || pickText(option.label, "en") : pickText(option.label, lang));
  const isOn = (option) => (question.type === "multi" ? (value || []).includes(option.value) : value === option.value);

  let control = null;
  if (question.type === "single" || question.type === "multi") {
    const className = isShort
      ? "ss-grid"
      : question.layout === "row" ? "ss-opts ss-opts--row" : question.layout === "cols2" ? "ss-opts ss-opts--cols2" : "ss-opts";
    control = (
      <div className={className} style={isShort ? { gridTemplateColumns: `repeat(${columns || 2}, 1fr)` } : undefined}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`ss-opt${isOn(option) ? " is-on" : ""}`}
            aria-pressed={isOn(option)}
            onClick={() => onToggle(question, option.value)}
          >
            {optionLabel(option)}
          </button>
        ))}
      </div>
    );
  } else if (question.type === "scale") {
    control = (
      <>
        <div className="ss-scale">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" className={`ss-opt${value === n ? " is-on" : ""}`} aria-pressed={value === n} onClick={() => onToggle(question, n)}>
              {n}
            </button>
          ))}
        </div>
        <div className="ss-scale-legend"><span>{pickText(question.low, lang)}</span><span>{pickText(question.high, lang)}</span></div>
      </>
    );
  } else if (question.type === "text") {
    control = (
      <input
        className="ss-input"
        value={value || ""}
        maxLength={question.maxLength}
        placeholder={question.placeholder || ""}
        onChange={(event) => onText(question, event.target.value)}
      />
    );
  } else if (question.type === "textarea") {
    control = (
      <textarea
        className="ss-input"
        rows={3}
        value={value || ""}
        maxLength={question.maxLength}
        onChange={(event) => onText(question, event.target.value)}
      />
    );
  }

  return (
    <div className={`ss-q${question.sub ? " ss-q--sub" : ""}`}>
      {question.intro && !isShort ? <p className="ss-q-intro">{pickText(question.intro, lang)}</p> : null}
      <h3>{label}</h3>
      {question.type === "multi" && !isShort ? <p className="ss-q-hint">{pickText(SURVEY_UI.multi, lang)}</p> : null}
      {control}
    </div>
  );
}
