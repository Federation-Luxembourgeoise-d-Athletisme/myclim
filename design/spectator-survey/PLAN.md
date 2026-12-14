# Questionnaire spectateurs — plan (préparé le 14/12/2026, à construire le 15/12)

Source : `Downloads\Spectator Survey.docx` (17 questions à plat).
Objectif : page publique, sur mobile, ouverte par QR code à la Coque le dimanche 17 janvier 2027.
Les réponses servent de mesure de départ pour le rapport ABW (mobilité douce, actions durables), à rendre au plus tard le 17/04/2027.

## 1. Le questionnaire restructuré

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

1. **Définir les questions dans un seul fichier**, `src/site/spectator-survey-questions.js` : sections, id stables, type (choix unique, choix multiples, échelle 1–5, texte), options, conditions d'affichage. On corrige un libellé sans toucher à l'écran, et les réponses gardent des codes stables (`car`, `bike`, …) pour les statistiques.
2. **Page publique `/survey`** (`src/site/spectator-survey-page.jsx`) : page seule, sans le menu du site, comme `/roadbook`. Pensée pour le téléphone : un écran par section, barre de progression, gros boutons, Retour / Suivant, style compact.
   - Un téléphone qui a déjà répondu voit « Merci, vous avez déjà répondu » (repère dans le navigateur, sans bloquer vraiment).
   - En dev sans émulateurs, rien n'est enregistré (comme le quiz).
3. **Base de données** : collection `spectatorSurveys`, un document par réponse : `edition`, `answers`, `lang`, `createdAt`.
   - Règle : création seule, champs limités (`hasOnly`), textes libres de 1 000 caractères au plus, `createdAt == request.time` ; lecture et suppression réservées à admin / gestionnaire ; aucune modification.
   - Ajouter un test de la règle dans `tests/`.
4. **Ouverture et fermeture** : un interrupteur « Questionnaire ouvert » dans les réglages de l'édition. Fermé, la page affiche « The survey is closed ».
5. **Page de résultats** `/app/…` (admin + gestionnaire) :
   - en tête, les chiffres utiles au rapport ABW : nombre de réponses, **% de mobilité douce** (marche + vélo + transports en commun), personnes par voiture en moyenne, % qui connaissaient nos engagements, % qui ont vu l'info sur la qualité de l'air ;
   - un tableau compact de résultats par question, puis les textes libres ;
   - **export Excel** pour le rapport post-événement.
6. **Diffusion** : QR code à imprimer (affiche A4/A3 + visuel pour roll-up et écran), lien dans `/links`, annonce du speaker, post sur les réseaux le dimanche soir.
7. Tester sur mobile, commit, puis déploiement quand tu le demandes.

## 3. À décider avant de commencer
- **Langues** : anglais seul (comme le roadbook) ou EN / FR / DE ? Le public de la Coque est surtout luxembourgeois : je recommande EN + FR + DE.
- **Adresse** : `/survey` ?
- **Tranches d'âge** : celles de la section F conviennent-elles ?
- **Période d'ouverture** : dimanche 17/01 dès l'ouverture des portes, jusqu'au 31/01 ?
- **Résultats** : nouvel onglet dans Statistiques, ou entrée « Durabilité » dans le menu ?
