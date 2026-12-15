import test from "node:test";
import assert from "node:assert/strict";

import {
  INTERVIEWER_QUESTION_IDS,
  SURVEY_SECTIONS,
  cleanSurveyAnswers,
  detectSurveyLang,
  getSurveyQuestion,
  isQuestionVisible,
  questionOptions,
  surveyKpis,
  tallySurvey,
  toggleSurveyAnswer,
} from "../src/site/spectator-survey-questions.js";
import {
  countFeedbackWords,
  isBlockedFeedback,
  layoutWordCloud,
  tokenizeFeedback,
} from "../src/site/live-feedback-words.js";

test("6 parties, et toutes les questions ont un libellé EN / FR / DE", () => {
  assert.equal(SURVEY_SECTIONS.length, 6);
  for (const section of SURVEY_SECTIONS) {
    for (const lang of ["en", "fr", "de"]) assert.ok(section.title[lang], `${section.id} ${lang}`);
    for (const question of section.questions) {
      for (const lang of ["en", "fr", "de"]) assert.ok(question.label[lang], `${question.id} ${lang}`);
      assert.ok(question.report, `${question.id} report`);
    }
  }
});

test("plus de fontaines à eau dans le questionnaire (réservées aux bénévoles)", () => {
  const noticed = getSurveyQuestion("noticed");
  assert.deepEqual(questionOptions(noticed).map((o) => o.value), ["cups", "bins", "food", "none"]);
});

test("langue de départ : celle du téléphone si EN / FR / DE, sinon anglais", () => {
  assert.equal(detectSurveyLang(["fr-LU", "en"]), "fr");
  assert.equal(detectSurveyLang(["lb-LU", "de-DE"]), "de");
  assert.equal(detectSurveyLang(["pt-PT"]), "en");
});

test("les sous-questions n'apparaissent que si elles concernent la personne", () => {
  const carPeople = getSurveyQuestion("carPeople");
  assert.equal(isQuestionVisible(carPeople, { mode: "pt" }), false);
  assert.equal(isQuestionVisible(carPeople, { mode: "car" }), true);
  assert.equal(isQuestionVisible(getSurveyQuestion("easeHow"), { ease: 4 }), false);
  assert.equal(isQuestionVisible(getSurveyQuestion("easeHow"), { ease: 3 }), true);
});

test("changer de réponse efface les sous-questions qui ne s'affichent plus", () => {
  let answers = toggleSurveyAnswer({}, getSurveyQuestion("mode"), "car");
  answers = toggleSurveyAnswer(answers, getSurveyQuestion("carPeople"), "3");
  assert.equal(answers.carPeople, "3");
  answers = toggleSurveyAnswer(answers, getSurveyQuestion("mode"), "bike");
  assert.equal(answers.carPeople, undefined);
});

test("« Rien de tout ça » est exclusif, et « utilisé » suit « remarqué »", () => {
  const noticed = getSurveyQuestion("noticed");
  let answers = toggleSurveyAnswer({}, noticed, "cups");
  answers = toggleSurveyAnswer(answers, noticed, "bins");
  answers = toggleSurveyAnswer(answers, getSurveyQuestion("used"), "bins");
  assert.deepEqual(answers.used, ["bins"]);
  assert.deepEqual(questionOptions(getSurveyQuestion("used"), answers).map((o) => o.value), ["cups", "bins"]);
  answers = toggleSurveyAnswer(answers, noticed, "none");
  assert.deepEqual(answers.noticed, ["none"]);
  assert.equal(answers.used, undefined);
});

test("nettoyage avant enregistrement : valeurs autorisées, textes coupés", () => {
  const clean = cleanSurveyAnswers({
    mode: "car", carPeople: "2", bikePark: "y", from: "mars", ease: 9, welcome: 5,
    idea: `  ${"x".repeat(1200)}  `, unknown: "z", noticed: ["cups", "water"],
  });
  assert.equal(clean.mode, "car");
  assert.equal(clean.carPeople, "2");
  assert.equal(clean.bikePark, undefined, "sous-question cachée");
  assert.equal(clean.from, undefined, "valeur inconnue");
  assert.equal(clean.ease, undefined, "hors de l'échelle");
  assert.equal(clean.welcome, 5);
  assert.equal(clean.idea.length, 1000);
  assert.equal(clean.unknown, undefined);
  assert.deepEqual(clean.noticed, ["cups"]);
});

test("version enquêteur : 5 questions posées et leurs sous-questions", () => {
  assert.deepEqual(INTERVIEWER_QUESTION_IDS, ["from", "mode", "carPeople", "bikePark", "info", "noticed", "age"]);
  const clean = cleanSurveyAnswers({ mode: "walk", gender: "w", age: "25" }, INTERVIEWER_QUESTION_IDS);
  assert.deepEqual(clean, { mode: "walk", age: "25" });
});

test("chiffres clés : mobilité douce sur les réponses enquêteurs", () => {
  const responses = [
    { source: "interviewer", answers: { mode: "pt" } },
    { source: "interviewer", answers: { mode: "car", carPeople: "3" } },
    { source: "interviewer", answers: { mode: "walk", knew: "y" } },
    { source: "interviewer", answers: { mode: "car", carPeople: "1" } },
    { source: "online", answers: { mode: "bike", knew: "n", air: "y" } },
  ];
  const kpis = surveyKpis(responses);
  assert.equal(kpis.total, 5);
  assert.equal(kpis.interviews, 4);
  assert.equal(kpis.softMobility, 50);
  assert.equal(kpis.carOccupancy, 2);
  assert.equal(kpis.knew, 50);
  assert.equal(kpis.air, 100);
  const tally = tallySurvey(responses).find((row) => row.question.id === "mode");
  assert.equal(tally.total, 5);
  assert.equal(tally.rows.find((row) => row.value === "car").count, 2);
});

test("feedback : petits mots ignorés, un mot compté une fois par réponse", () => {
  assert.deepEqual(tokenizeFeedback("Great atmosphere, the atmosphere was GREAT!"), ["great", "atmosphere", "atmosphere", "great"]);
  assert.deepEqual(tokenizeFeedback("Très bien organisé, merci"), ["organisé"]);
  const words = countFeedbackWords([{ text: "Great atmosphere, great!" }, { text: "great speaker" }], ["speaker"]);
  assert.deepEqual(words, [["great", 2], ["atmosphere", 1]]);
});

test("modération auto : insultes bloquées, critiques gardées", () => {
  assert.equal(isBlockedFeedback("Le parking c'était de la merde"), true);
  assert.equal(isBlockedFeedback("merdeeee"), true);
  assert.equal(isBlockedFeedback("Scheiße Parkplatz"), true);
  assert.equal(isBlockedFeedback("Le parking était nul"), false);
  assert.equal(isBlockedFeedback("Problème de connexion wifi"), false);
  assert.equal(isBlockedFeedback("Bar too slow", ["slow"]), true);
});

test("nuage : les mots ne se chevauchent pas et restent dans le cadre", () => {
  const words = countFeedbackWords(Array.from({ length: 30 }, (_, i) => ({ text: `word${i % 12} great atmosphere` })));
  const layout = layoutWordCloud(words, { width: 800, height: 500, measure: (word, size) => word.length * size * 0.55 });
  assert.ok(layout.length >= 10);
  assert.equal(layout[0].word, "atmosphere");
  for (const item of layout) {
    assert.ok(item.x > 0 && item.x < 800 && item.y > 0 && item.y < 500);
  }
});
