import { useEffect, useMemo, useState } from "react";
import { QUIZ_THEMES } from "./quiz-questions";
import { fetchQuizRanking, quizPercent, saveQuizResult } from "./quiz-results";

// Quiz public /quiz (en français) : choix d'un thème (ou tout mélangé),
// une question à la fois, correction immédiate, score à la fin, situé par
// rapport aux autres participants (parties enregistrées : quiz-results.js).

const LETTERS = ["A", "B", "C", "D"];

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Prépare une partie : questions mélangées, options mélangées en gardant
// la trace de la bonne réponse.
function buildRound(themeId) {
  const themes = themeId === "all" ? QUIZ_THEMES : QUIZ_THEMES.filter((t) => t.id === themeId);
  const pool = themes.flatMap((theme) => theme.questions.map((question) => ({ ...question, theme })));
  const picked = themeId === "all" ? shuffle(pool).slice(0, 15) : shuffle(pool);
  return picked.map((question) => {
    const options = shuffle(question.options.map((text, index) => ({ text, correct: index === question.answer })));
    return { ...question, options };
  });
}

function scoreMessage(ratio) {
  if (ratio === 1) return "Sans faute, record du meeting !";
  if (ratio >= 0.8) return "Bravo, digne d'une finale !";
  if (ratio >= 0.5) return "Belle course, encore un petit effort.";
  return "Échauffement terminé : on retente ?";
}

function RankingLine({ ranking }) {
  if (ranking === undefined) return <p className="site-quiz-result__rank is-loading">Comparaison avec les autres participants…</p>;
  if (!ranking) return null;
  if (!ranking.others) return <p className="site-quiz-result__rank">Vous êtes le tout premier participant sur ce thème !</p>;
  const share = Math.round((ranking.beaten / ranking.others) * 100);
  return (
    <p className="site-quiz-result__rank">
      Vous avez fait aussi bien ou mieux que <strong>{share} %</strong> des participants
      <small> ({ranking.others} {ranking.others > 1 ? "parties jouées" : "partie jouée"} avant vous)</small>
    </p>
  );
}

function ThemePicker({ onStart }) {
  const total = QUIZ_THEMES.reduce((sum, theme) => sum + theme.questions.length, 0);
  return (
    <div className="site-quiz-themes">
      <button className="site-quiz-theme site-quiz-theme--all" type="button" onClick={() => onStart("all")}>
        <span className="site-quiz-theme__icon">🎯</span>
        <span className="site-quiz-theme__body">
          <strong>Tout mélangé</strong>
          <small>15 questions au hasard parmi {total}</small>
        </span>
      </button>
      {QUIZ_THEMES.map((theme) => (
        <button className="site-quiz-theme" key={theme.id} type="button" onClick={() => onStart(theme.id)}>
          <span className="site-quiz-theme__icon">{theme.icon}</span>
          <span className="site-quiz-theme__body">
            <strong>{theme.label}</strong>
            <small>{theme.questions.length} questions</small>
          </span>
        </button>
      ))}
    </div>
  );
}

function QuestionCard({ question, index, count, onAnswer, chosen, onNext }) {
  const answered = chosen !== null;
  return (
    <div className="site-quiz-card">
      <div className="site-quiz-card__top">
        <span className="site-badge site-badge--gray">{question.theme.icon} {question.theme.short}</span>
        <span className="site-quiz-card__count">{index + 1} / {count}</span>
      </div>
      <div className="site-quiz-progress" aria-hidden="true">
        <span style={{ width: `${((index + (answered ? 1 : 0)) / count) * 100}%` }} />
      </div>
      <h2 className="site-quiz-card__question">{question.q}</h2>
      <div className="site-quiz-options">
        {question.options.map((option, optionIndex) => {
          let state = "";
          if (answered && option.correct) state = " is-correct";
          else if (answered && optionIndex === chosen) state = " is-wrong";
          return (
            <button
              className={`site-quiz-option${state}`}
              disabled={answered}
              key={option.text}
              type="button"
              onClick={() => onAnswer(optionIndex)}
            >
              <span className="site-quiz-option__letter">{LETTERS[optionIndex]}</span>
              <span>{option.text}</span>
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="site-quiz-feedback" role="status">
          <strong>{question.options[chosen].correct ? "Bonne réponse !" : "Raté…"}</strong>
          {!question.options[chosen].correct && (
            <span> La bonne réponse : {question.options.find((o) => o.correct).text}.</span>
          )}
          {question.note && <p>{question.note}</p>}
          <button className="site-btn site-btn--primary site-btn--sm" type="button" onClick={onNext}>
            {index + 1 === count ? "Voir mon score" : "Question suivante →"}
          </button>
        </div>
      )}
    </div>
  );
}

export function SiteQuiz() {
  const [themeId, setThemeId] = useState(null);
  const [roundKey, setRoundKey] = useState(0);
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState(null);
  const [score, setScore] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [ranking, setRanking] = useState(undefined);

  const round = useMemo(() => (themeId ? buildRound(themeId) : []), [themeId, roundKey]);
  const finished = themeId && index >= round.length;

  // Fin de partie : on se compare aux parties déjà enregistrées, puis on
  // enregistre la sienne (dans cet ordre, pour ne pas se compter soi-même).
  useEffect(() => {
    if (!finished) return undefined;
    let cancelled = false;
    const total = round.length;
    fetchQuizRanking(themeId, quizPercent(score, total)).then((result) => {
      if (!cancelled) setRanking(result);
      saveQuizResult({ themeId, score, total, answers });
    });
    return () => { cancelled = true; };
    // Une seule fois par partie terminée.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, roundKey]);

  function start(id) {
    setThemeId(id);
    setRoundKey((key) => key + 1);
    setIndex(0);
    setChosen(null);
    setScore(0);
    setAnswers([]);
    setRanking(undefined);
  }

  function answer(optionIndex) {
    if (chosen !== null) return;
    setChosen(optionIndex);
    const ok = round[index].options[optionIndex].correct;
    if (ok) setScore((value) => value + 1);
    setAnswers((list) => [...list, { q: round[index].q, ok }]);
  }

  function next() {
    setChosen(null);
    setIndex((value) => value + 1);
  }

  return (
    <>
      <section className="site-press-hero site-quiz-hero">
        <div className="site-container">
          <span className="site-eyebrow">Jeu</span>
          <h1 className="site-heading">Le quiz de l'athlétisme</h1>
          <p className="site-lead">
            Testez vos connaissances sur l'athlétisme luxembourgeois et mondial, et sur le CMCM Luxembourg Indoor Meeting.
          </p>
        </div>
      </section>

      <section className="site-section site-quiz-section">
        <div className="site-container site-quiz-container">
          {!themeId && <ThemePicker onStart={start} />}

          {themeId && !finished && round[index] && (
            <QuestionCard
              chosen={chosen}
              count={round.length}
              index={index}
              question={round[index]}
              onAnswer={answer}
              onNext={next}
            />
          )}

          {finished && (
            <div className="site-quiz-card site-quiz-result">
              <span className="site-eyebrow">Résultat</span>
              <div className="site-quiz-result__score">{score}<small> / {round.length}</small></div>
              <p>{scoreMessage(score / round.length)}</p>
              <RankingLine ranking={ranking} />
              <div className="site-quiz-result__actions">
                <button className="site-btn site-btn--primary" type="button" onClick={() => start(themeId)}>Rejouer</button>
                <button className="site-btn site-btn--secondary" type="button" onClick={() => setThemeId(null)}>Changer de thème</button>
              </div>
            </div>
          )}

          {themeId && !finished && (
            <button className="site-quiz-back" type="button" onClick={() => setThemeId(null)}>← Changer de thème</button>
          )}
        </div>
      </section>
    </>
  );
}
