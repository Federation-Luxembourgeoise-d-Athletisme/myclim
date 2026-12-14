# MyCLIM

Site public et outil d'organisation du **CMCM Luxembourg Indoor Meeting** (Fédération Luxembourgeoise d'Athlétisme), à la Coque.

- Site en ligne : <https://cmcm-luxembourg-indoor-meeting.lu>
- Back-office : <https://cmcm-luxembourg-indoor-meeting.lu/app>

Une seule application React sert les deux : le site public (programme, billetterie, presse, galerie…) et MyCLIM, l'espace de travail de l'organisation, des bénévoles, des partenaires et des athlètes.

## Stack

| Partie | Technologie |
| --- | --- |
| Front | React 19, Vite, React Router 7 |
| Données, comptes, fichiers | Firebase (Firestore, Auth, Storage) — projet `myclim-5b5e5` |
| Fonctions serveur | Firebase Cloud Functions (Node 22, `europe-west1`) dans `functions/` |
| Hébergement + petites API | Netlify (`netlify.toml`, `netlify/functions/`) |
| Exports | ExcelJS / SheetJS (Excel), QR codes, impression PDF depuis le navigateur |

## Ce que contient l'application

### Site public (`src/site/`)

Accueil, `/event`, `/programme`, billetterie, `/partners` et `/become-a-partner`, `/news`, `/gallery`, `/statistics`, `/press`, `/e-magazine`, `/quiz`, `/links`, `/pre-programme`, `/volunteer-apply`, roadbook athlètes (`/roadbook`).

### Portails externes (sans compte MyCLIM)

- **VIP** : `/vip` (invités) et `/vip/orga/:portalId` (portail de chaque partenaire, quotas VIP / standard)
- **Business Race** : `/business-race/:portalId` (portail de chaque entreprise)
- **Caisse** : `/caisse` (poste de caisse le jour J, ouvert par code)
- **Presse** : `/presse` (demandes d'accréditation)

### Back-office `/app` (`src/app/`)

Le menu dépend du rôle (`src/app/navigation.js` : une page = une adresse).

- **Édition & pilotage** : édition en cours, budget, ventes de billets, documents, calendrier, tâches, planning, rétroplanning, programme du dimanche
- **Bénévoles** : candidatures, équipes bénévoles, affectations, présences, équipes organisation
- **Athlètes** : engagés, transport, roadbook, lettres d'invitation (visa), kiné, résultats / records / base athlètes, statistiques et toplists World Athletics
- **Courses annexes** : U14 et porte-panier, courses nationales (pré-programme), Business Race, Influencer Race
- **Jour J** : accréditations (bénévoles, organisation, presse, VIP…), caisse, exports d'urgence
- **Partenaires & com** : VIP, partenaires et contreparties, presse, actualités, e-magazine, page liens, quiz, communication (Facebook / Instagram)
- **Administration** : utilisateurs et invitations, réglages, notifications push, décomptes de frais
- **Espaces personnels** : mes affectations, mon planning, mon équipe, mes enfants, mes transports, mes décomptes, mon inscription

Rôles principaux : `admin`, `budget`, `gestionnaire`, `gestionnaire_site`, `chef_equipe`, `benevole`, `kine`, `chef_transport_athletes`, `benevole_transport_athletes`, `commission_athletes`, `parent_u14`, `athlete_preprogram`. Les règles d'accès côté données sont dans `firestore.rules` et `storage.rules`.

Interface en français, avec traduction anglaise sur une partie des écrans (hook `useTr`, `src/app/use-tr.js`).

## Arborescence

```
src/
  site/          site public
  app/           back-office MyCLIM (une page ≈ un fichier *-page.jsx + ses helpers)
  context/       authentification
  services/      Firebase, file d'e-mails, URL de l'app
  data/          données importées (ventes de billets, historiques…)
functions/       Cloud Functions Firebase (e-mails, notifications, VIP, caisse, athlètes, U14, réseaux sociaux…)
netlify/functions/  proxys World Athletics, galerie flaphoto, envoi SMTP
scripts/         jeux de données pour l'émulateur Firebase, outils d'import
tests/           tests unitaires (node:test)
design/          maquettes HTML (badges, plans de la Coque, kit presse…)
docs/            notes techniques
```

`functions_backup/` est une ancienne copie des fonctions, plus déployée.

## Lancer en local

```bash
npm install
cp .env.example .env.local   # puis compléter les valeurs
npm run dev                  # front Vite seul
```

Autres commandes :

| Commande | Rôle |
| --- | --- |
| `npm run netlify:dev` | front + fonctions Netlify (proxys WA, galerie) |
| `npm run firebase:emulators` | émulateur des Cloud Functions |
| `node scripts/seed-…-emulator.mjs` | remplit l'émulateur avec des données de test |
| `npm run dev:mail` | serveur SMTP local pour voir les e-mails |
| `npm run lint` | ESLint |
| `npm test` | tests unitaires (`node:test`, avec `tests/setup/assets.mjs` pour les imports d'images) |
| `npm run build` | build de production dans `dist/` |

### Variables d'environnement (front)

Voir `.env.example` :

- `VITE_APP_BASE_URL` : URL publique utilisée dans les liens et les e-mails
- `VITE_MAIL_FUNCTION_URL` : facultatif, URL de la fonction d'envoi de mails
- `VITE_FIREBASE_VAPID_KEY` : clé Web Push pour les notifications

Les variables des Cloud Functions (envoi de mails via Microsoft Graph ou SMTP, secrets Meta…) sont décrites dans [functions/README.md](functions/README.md).

## E-mails

Le front ajoute les e-mails dans la collection Firestore `mailQueue` (`src/services/mailQueue.js`) ; la Cloud Function `processMailQueue` les envoie, de préférence via Microsoft Graph depuis la boîte de l'événement. Le reset de mot de passe passe par `requestPasswordReset`. Détails et mise en place : [functions/README.md](functions/README.md).

## Déploiement

- **Site et application** : Netlify déploie automatiquement à chaque merge dans `main` (build `npm run build`, dossier `dist`, fonctions `netlify/functions`). En ligne en une minute environ.
- **Cloud Functions** : déploiement séparé, à lancer à la main :

  ```bash
  npx firebase-tools deploy --only functions:<nom> --project myclim-5b5e5
  ```

  (sous Windows PowerShell : `npx.cmd`).
- **Règles Firestore / Storage** : `npx firebase-tools deploy --only firestore:rules,storage --project myclim-5b5e5`.

## Façon de travailler

Le travail se fait sur une branche de fonctionnalité, avec un commit par étape (messages en français, qui décrivent le changement côté utilisateur), puis une pull request vers `main`.
