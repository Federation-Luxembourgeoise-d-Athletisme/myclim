import { useMemo, useState } from "react";
import { QUIZ_THEMES } from "../site/quiz-questions";
import { useQuizResults } from "../site/quiz-results";

// Résultats du quiz public /quiz : parties anonymes enregistrées en fin de
// partie (quizResults). Volume, scores par thème, questions les plus ratées
// et dernières parties.

const THEME_LABELS = {
  all: "Tout mélangé",
  ...Object.fromEntries(QUIZ_THEMES.map((theme) => [theme.id, theme.label])),
};

const number = new Intl.NumberFormat("fr-FR");

function toDate(value) {
  if (!value) return null;
  return value.toDate ? value.toDate() : new Date(value);
}

function formatDateTime(value) {
  const date = toDate(value);
  return date
    ? date.toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}

function average(list) {
  return list.length ? Math.round(list.reduce((sum, value) => sum + value, 0) / list.length) : 0;
}

function Kpi({ label, value, sub }) {
  return (
    <div className="stats-kpi">
      <div className="stats-kpi__label">{label}</div>
      <div className="stats-kpi__value">{value}</div>
      {sub ? <div className="stats-kpi__sub">{sub}</div> : null}
    </div>
  );
}

export function WebsiteQuizPage({ Panel }) {
  const { results, loading, error } = useQuizResults();
  const [themeFilter, setThemeFilter] = useState("");
  const [openedAt] = useState(() => Date.now());

  const filtered = useMemo(
    () => (themeFilter ? results.filter((row) => row.theme === themeFilter) : results),
    [results, themeFilter],
  );

  const kpis = useMemo(() => {
    const weekAgo = openedAt - 7 * 24 * 3600 * 1000;
    return {
      plays: filtered.length,
      lastWeek: filtered.filter((row) => (toDate(row.createdAt)?.getTime() || 0) >= weekAgo).length,
      averagePercent: average(filtered.map((row) => row.percent || 0)),
      perfect: filtered.filter((row) => row.score === row.total).length,
    };
  }, [filtered, openedAt]);

  const byTheme = useMemo(() => Object.keys(THEME_LABELS).map((themeId) => {
    const rows = results.filter((row) => row.theme === themeId);
    return {
      themeId,
      plays: rows.length,
      averagePercent: average(rows.map((row) => row.percent || 0)),
      perfect: rows.filter((row) => row.score === row.total).length,
    };
  }), [results]);

  // Questions les plus ratées (au moins 3 réponses pour être parlant).
  const hardest = useMemo(() => {
    const stats = new Map();
    for (const row of filtered) {
      for (const answer of row.answers || []) {
        const entry = stats.get(answer.q) || { q: answer.q, asked: 0, correct: 0 };
        entry.asked += 1;
        if (answer.ok) entry.correct += 1;
        stats.set(answer.q, entry);
      }
    }
    return [...stats.values()]
      .filter((entry) => entry.asked >= 3)
      .map((entry) => ({ ...entry, rate: Math.round((entry.correct / entry.asked) * 100) }))
      .sort((a, b) => a.rate - b.rate || b.asked - a.asked)
      .slice(0, 15);
  }, [filtered]);

  const themeSelect = (
    <select value={themeFilter} onChange={(event) => setThemeFilter(event.target.value)}>
      <option value="">Tous les thèmes</option>
      {Object.entries(THEME_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
  );

  return (
    <>
      <Panel
        title="Quiz public"
        subtitle="Parties anonymes jouées sur /quiz : aucun nom ni e-mail n'est enregistré."
        actions={(
          <>
            {themeSelect}
            <a className="secondary-button" href="/quiz" target="_blank" rel="noreferrer">Ouvrir le quiz ↗</a>
          </>
        )}
      >
        {error ? <p className="form-error">Impossible de charger les parties : {error}</p> : null}
        {loading ? <p>Chargement…</p> : (
          <div className="stats-kpis">
            <Kpi label="Parties jouées" value={number.format(kpis.plays)} />
            <Kpi label="7 derniers jours" value={number.format(kpis.lastWeek)} />
            <Kpi label="Score moyen" value={`${kpis.averagePercent} %`} />
            <Kpi label="Sans faute" value={number.format(kpis.perfect)} sub={kpis.plays ? `${Math.round((kpis.perfect / kpis.plays) * 100)} % des parties` : null} />
          </div>
        )}
      </Panel>

      <Panel title="Par thème">
        <div className="table-wrap">
          <table className="data-table data-table--admin">
            <thead>
              <tr><th>Thème</th><th>Parties</th><th>Score moyen</th><th>Sans faute</th></tr>
            </thead>
            <tbody>
              {byTheme.map((row) => (
                <tr key={row.themeId}>
                  <td>{THEME_LABELS[row.themeId]}</td>
                  <td>{number.format(row.plays)}</td>
                  <td>{row.plays ? `${row.averagePercent} %` : "—"}</td>
                  <td>{row.plays ? number.format(row.perfect) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Questions les plus ratées" subtitle="Taux de bonnes réponses, questions posées au moins 3 fois.">
        {hardest.length === 0 ? <p>Pas encore assez de parties.</p> : (
          <div className="table-wrap">
            <table className="data-table data-table--admin">
              <thead>
                <tr><th>Question</th><th>Posée</th><th>Bonnes réponses</th></tr>
              </thead>
              <tbody>
                {hardest.map((row) => (
                  <tr key={row.q}>
                    <td>{row.q}</td>
                    <td>{number.format(row.asked)}</td>
                    <td>{row.rate} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Dernières parties" subtitle={filtered.length > 100 ? "Les 100 plus récentes." : undefined}>
        {filtered.length === 0 ? <p>Aucune partie enregistrée pour l'instant.</p> : (
          <div className="table-wrap">
            <table className="data-table data-table--admin">
              <thead>
                <tr><th>Date</th><th>Thème</th><th>Score</th><th>%</th></tr>
              </thead>
              <tbody>
                {filtered.slice(0, 100).map((row) => (
                  <tr key={row.id}>
                    <td>{formatDateTime(row.createdAt)}</td>
                    <td>{THEME_LABELS[row.theme] || row.theme}</td>
                    <td>{row.score} / {row.total}</td>
                    <td>{row.percent} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
