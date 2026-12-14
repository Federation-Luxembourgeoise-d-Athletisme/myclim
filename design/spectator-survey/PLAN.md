# Questionnaire spectateurs — plan (préparé le 14/12/2026, à construire le 15/12)

Source : `Downloads\Spectator Survey.docx` (17 questions à plat).
Objectif : interroger les spectateurs à la Coque le dimanche 17 janvier 2027.
Les réponses servent de mesure de départ pour le rapport ABW (mobilité douce, actions durables), à rendre au plus tard le 17/04/2027.

## 0. Deux formats, une seule base de réponses

Le questionnaire complet est trop long pour être posé à voix haute en tribune (6 à 8 minutes), certaines questions sont gênantes devant un bénévole (accès, genre, discrimination), et d'autres orientent la réponse quand c'est l'organisation qui les pose. On fait donc deux formats.

| | **Version courte avec enquêteur** | **Version complète en ligne** |
|---|---|---|
| Qui remplit | un étudiant LUNEX, sur son téléphone, en posant les questions | le spectateur seul, sur son téléphone |
| Durée | ~90 secondes, 5 questions posées | ~3 minutes, questionnaire complet (section 1) |
| Accès | écran « mode enquêteur » dans l'app (connexion requise) | page publique `/survey`, par QR code |
| But | **chiffres fiables sur la mobilité** : échantillon au hasard, pas seulement les plus motivés | avis, confort, accueil, impact, idées : des questions qu'on répond mieux seul |
| Enregistrement | même collection, `source: "interviewer"` + l'enquêteur | même collection, `source: "online"` |

Les deux formats lisent les mêmes définitions de questions : la version courte prend un sous-ensemble (questions marquées `short`) avec les mêmes codes de réponse. Les résultats peuvent donc se lire ensemble ou séparément.

### Version courte avec enquêteur (5 questions posées + 2 champs notés par l'enquêteur)
Phrase d'accroche : *« Hi! We're doing a 1-minute anonymous survey for the meeting's sustainability, may I ask you 5 quick questions? »*

1. Where did you travel from today? *(= Q1)*
2. How did you mainly travel to the Coque? *(= Q2)*
   - 2a. Si Car : how many people in the car? *(= Q2a)*
   - 2b. Si Bike : did you use the bike parking? *(= Q2b)*
3. Before coming, did you see information on how to get here by public transport, on foot or by bike? *(= Q3, sans la sous-question)*
4. Which of these have you noticed so far? Water refill · Reusable cups · Sorting bins · Plant-based / local food · Sustainability stand · None *(= Q5a, « so far » car la personne n'a peut-être pas encore tout vu)*
5. Age group *(= Q14, l'enquêteur montre l'écran)*
6. *Rempli par l'enquêteur, sans poser de question :* moment (avant les courses / pendant les courses / après), lieu (file d'entrée / hall / bar / tribune).
7. Dernière phrase : *« Thanks! If you have 3 more minutes, scan this for the full survey »* + carte avec QR code vers `/survey`.

Pas de question sur le genre, l'accès, l'accueil ou les engagements durables à l'oral.

**Règles pour les enquêteurs** (à mettre dans le handbook LUNEX) :
- **Quand** : file d'entrée et hall de 14h00 à 15h30 (avant les courses), bar, pauses entre les séries. Jamais pendant une course.
- **Au hasard** : une personne sur 5 dans la file, ou la 3e personne qui passe devant le stand, pas les gens qui ont l'air sympas.
- **Une personne par groupe**, un adulte.
- **Objectif** : 150 à 200 réponses au total, soit environ 40 par enquêteur pour 4 à 5 enquêteurs.
- On note la réponse telle qu'elle est donnée, sans la reformuler.

### Version complète en ligne
Le questionnaire complet ci-dessous (section 1). Diffusion : affiches A5 sur des sièges, cartes QR données par les enquêteurs, écran géant, annonce du speaker en fin de meeting, lien dans `/links`, post réseaux le dimanche soir. Elle peut aussi tourner sur une tablette au stand durabilité / Mentimeter « constructive feedback ».
Comme on la remplit plutôt à la fin ou le soir, les questions « after today » y ont du sens.

## 1. Le questionnaire complet (version en ligne)

Changements demandés :
- les questions sont regroupées en **6 sections avec sous-titres**, un écran par section, barre de progression ;
- les **Q6 et Q7 sont réécrites** (voir section B) ;
- la **Q15 (contact par un club, e-mail) est supprimée**. Le questionnaire ne demande plus aucune donnée personnelle : il est 100 % anonyme, sans case de consentement.

Les questions conditionnelles (« If car… », « If yes… ») ne s'affichent que si elles concernent la personne.

**Intro** : *Thank you for coming! This anonymous survey takes about 3 minutes and helps us make the meeting more sustainable.*

### A. Your trip today
1. **Where did you travel from today?** Choix : Luxembourg (puis code postal, facultatif) / Another country (liste).
2. **How did you mainly travel to the Coque?** Un seul choix : Walk · Bike / e-bike / scooter · Public transport (bus, tram, train) · Car · Taxi / ride-hailing · Motorbike · Plane, then local transport · Other
   - 2a. *Si Car :* **How many people, including you, were in the car?** 1 · 2 · 3 · 4 · 5+
   - 2b. *Si Bike / scooter :* **Did you use the bike parking?** Yes · No · I didn't know there was one
3. **Before coming, did you see information on how to get here by public transport, on foot or by bike?** Yes · No
   - 3a. *Si Yes :* **Did it change how you travelled?** A lot · A little · Not at all

### B. Our sustainability actions
4. **Before today, did you know the meeting makes sustainability commitments?** Yes · No
   - 4a. *(ancienne Q6, seulement si Yes)* **Where did you hear about them?** *(plusieurs réponses)* Event website · Social media · E-mail or ticket · Posters / roll-ups · Announcements in the arena · Athlete ambassadors · CMCM stand · Other
     → « I haven't seen any » disparaît : c'est déjà la réponse No à la Q4. Correction aussi d'une virgule qui manquait entre « Announcements » et « Athlete ambassadors ».
5. *(ancienne Q7, coupée en deux questions simples au lieu d'un tableau à 3 colonnes)*
   - 5a. **Which of these did you notice today?** *(plusieurs réponses)* Water refill stations · Reusable cups and tableware · Waste sorting bins · Plant-based or local food · Sustainability stand · None of these
   - 5b. *Pour ceux cochés en 5a seulement :* **Which of them did you use or visit?** *(plusieurs réponses, même liste filtrée)*
6. **Did you see information about air quality at the event?** Yes · No
   - 6a. *Si Yes :* **How aware are you now of how travel choices affect air quality?** 1 (not at all) → 5 (very)

### C. After today
7. **Has the event made you more likely to do any of these in daily life?** *(plusieurs réponses)* Use public transport, walk or cycle · Use less single-use plastic · Sort my waste · Choose plant-based or local food · None of these

### D. Your comfort at the event
8. **Do you, or anyone with you, have an access need (mobility, vision, hearing, other)?** Yes · No · Prefer not to say
9. **How easy was it to find your way around the venue (entrances, seats, toilets, signs)?** 1 (very hard) → 5 (very easy)
   - 9a. *Si 1 à 3 :* **What would make it easier?** (texte libre)
10. **Do you agree?** 1 (strongly disagree) → 5 (strongly agree)
    - « I felt welcome and respected here. »
    - « It was clear how to report discrimination or raise a concern. »

### E. You and athletics
11. **Do you do athletics or running?** Yes, in a club · Yes, for fun · No
12. **Did the event make you want to do athletics or be more active?** Yes · Maybe · No
13. **Did you see information about local clubs or the health benefits of athletics?** Yes · No
*(Q15 « Would you like a local athletics club to contact you? » supprimée.)*

### F. About you
14. **Age group** : Under 16 · 16–24 · 25–34 · 35–49 · 50–64 · 65+ · Prefer not to say
15. **Gender** : Woman · Man · Another · Prefer not to say
16. **Any idea to make the meeting more sustainable?** (texte libre, facultatif)

**Fin** : *Thank you! See you next year.* (+ lien vers le site)

Toutes les questions sont facultatives (on peut passer). Une section se valide en un clic.

## 2. Construction (demain)

Modèle à suivre : le quiz public `/quiz`, qui enregistre déjà des réponses anonymes (`src/site/quiz-results.js`, règle `quizResults` dans `firestore.rules`).

1. **Définir les questions dans un seul fichier**, `src/site/spectator-survey-questions.js` : sections, id stables, type (choix unique, choix multiples, échelle 1–5, texte), options, conditions d'affichage, et une marque `short` pour les questions de la version enquêteur (avec leur libellé court, ex. « so far »). On corrige un libellé sans toucher à l'écran, et les réponses gardent des codes stables (`car`, `bike`, …) pour les statistiques.
2. **Mode enquêteur** `/app/enquete-spectateurs` (rôles : admin, gestionnaire, et les étudiants LUNEX qui feront l'enquête) :
   - un seul écran, très gros boutons, une main suffit ; un tap = une réponse, pas de « Suivant » quand ce n'est pas utile ;
   - moment et lieu préremplis avec le dernier choix de l'enquêteur (il ne les change que quand il se déplace) ;
   - « Enregistrer et suivant » remet l'écran à zéro en une seconde ; compteur « 23 réponses aujourd'hui » pour l'enquêteur ;
   - si le réseau de la Coque lâche, les réponses sont gardées sur le téléphone et envoyées dès que ça revient (cache hors ligne de Firestore).
3. **Page publique `/survey`** (`src/site/spectator-survey-page.jsx`) : page seule, sans le menu du site, comme `/roadbook`. Pensée pour le téléphone : un écran par section, barre de progression, gros boutons, Retour / Suivant, style compact.
   - Un téléphone qui a déjà répondu voit « Merci, vous avez déjà répondu » (repère dans le navigateur, sans bloquer vraiment).
   - En dev sans émulateurs, rien n'est enregistré (comme le quiz).
4. **Base de données** : collection `spectatorSurveys`, un document par réponse : `edition`, `source` (`online` / `interviewer`), `answers`, `lang`, `createdAt`, et pour l'enquêteur seulement `interviewerUid`, `moment`, `place`.
   - Règle `online` : création sans connexion, champs limités (`hasOnly`), textes libres de 1 000 caractères au plus, `createdAt == request.time`, pas de champ enquêteur.
   - Règle `interviewer` : création seulement si connecté avec le bon rôle et `interviewerUid == request.auth.uid` (l'heure vient du téléphone si la réponse part en différé, on garde donc aussi `savedAt` côté client).
   - Lecture et suppression : admin / gestionnaire ; aucune modification.
   - Ajouter un test des deux règles dans `tests/`.
5. **Ouverture et fermeture** : un interrupteur « Questionnaire ouvert » dans les réglages de l'édition. Fermé, la page publique affiche « The survey is closed » (le mode enquêteur reste utilisable pour les tests).
6. **Page de résultats** `/app/…` (admin + gestionnaire), avec un filtre **Tous / Enquêteurs / En ligne** :
   - en tête, les chiffres utiles au rapport ABW : nombre de réponses (par format), **% de mobilité douce** (marche + vélo + transports en commun) calculé **sur les réponses enquêteurs**, l'échantillon au hasard, personnes par voiture en moyenne, % qui connaissaient nos engagements, % qui ont vu l'info sur la qualité de l'air ;
   - un tableau compact de résultats par question, puis les textes libres ;
   - pendant le meeting : nombre de réponses par enquêteur et par heure, pour voir si l'objectif de 150 à 200 est en route ;
   - **export Excel** pour le rapport post-événement.
7. **Supports à imprimer** : carte QR (format carte de visite, à donner après l'interview), affiche A5 pour les sièges, affiche A3, visuel écran géant ; fiche « règles de l'enquêteur » d'une page pour le handbook LUNEX.
8. **Diffusion** : lien dans `/links`, annonce du speaker en fin de meeting, post réseaux le dimanche soir.
9. Tester sur mobile (les deux formats, y compris hors ligne pour l'enquêteur), commit, puis déploiement quand tu le demandes.

## 3. À décider avant de commencer
- **Langues** : anglais seul (comme le roadbook) ou EN / FR / DE ? Le public de la Coque est surtout luxembourgeois : je recommande EN + FR + DE.
- **Adresse** : `/survey` ?
- **Tranches d'âge** : celles de la section F conviennent-elles ?
- **Période d'ouverture** : dimanche 17/01 dès l'ouverture des portes, jusqu'au 31/01 ?
- **Résultats** : nouvel onglet dans Statistiques, ou entrée « Durabilité » dans le menu ?
- **Enquêteurs** : quels étudiants LUNEX, combien (4 à 5 ?), sur quels créneaux ? Ils sont déjà pris le dimanche matin : à caler avec leurs postes.
- **Langue des interviews** : l'enquêteur parle la langue de la personne ; l'écran enquêteur peut rester en anglais (ou en français) puisque c'est lui qui le lit.
