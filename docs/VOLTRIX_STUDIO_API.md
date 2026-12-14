# VOLTRIX STUDIO API v1 — Documentation

API HTTP en **lecture seule** dédiée à l'extraction de données sportives et de pronostics pré-calculés par **VOLTRIX BET** pour des systèmes externes (notamment **VOLTRIX VIDEO STUDIO** et ses agents IA de génération vidéo).

---

## 1. Architecture et principes

- **Hébergement** : intégrée directement dans l'application Next.js (App Router) sous `/api/studio/v1/*`.
- **Lecture seule stricte** :
  - Seule la méthode `GET` est autorisée (`POST`, `PUT`, `PATCH`, `DELETE` retournent HTTP `405 Method Not Allowed` avec `Allow: GET`).
  - L'API lit uniquement la table PostgreSQL Neon `Fixture` via Prisma (`findMany`, `findUnique`, `groupBy`).
  - Aucune écriture en base, aucune exposition de `DATABASE_URL` / `DIRECT_DATABASE_URL`, ni d'objets Prisma bruts.
- **Indépendance** :
  - Aucune modification du frontend VOLTRIX BET, du schéma Prisma, des moteurs de prédiction (`voltrix-foot-v2.8`, `voltrix-mma-v1.1`) ni des routes existantes (`/api/fixtures`, `/api/fixtures/[id]`, `/api/espn/[...path]`).
- **Honnêteté des données** :
  - Aucune donnée n'est jamais inventée ou interpolée par la couche de normalisation (`src/lib/studio/mapper.ts`).
  - Si une information (cotes, compositions, blessures, H2H, analyse complète, prédiction) est absente en base, l'API retourne `null` ou un indicateur explicite `available: false` / `availability.*: false`.

### Modules créés

| Fichier | Rôle |
| --- | --- |
| `src/lib/studio/types.ts` | Contrats TypeScript publics des réponses JSON normalisées (`StudioCompetitionsResponse`, `StudioMatchesResponse`, `StudioMatchDetailResponse`, `StudioErrorResponse`). |
| `src/lib/studio/auth.ts` | Vérification timing-safe de `VOLTRIX_STUDIO_API_KEY`, helpers `studioJson` / `studioError` / `studioMethodNotAllowed`, en-têtes de sécurité (`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`). |
| `src/lib/studio/mapper.ts` | Normalisation des lignes `Fixture` (football & MMA) et du catalogue des compétitions (`LEAGUES`, `TEAM_LOGOS`). |
| `src/app/api/studio/v1/competitions/route.ts` | Endpoint `GET /api/studio/v1/competitions`. |
| `src/app/api/studio/v1/matches/route.ts` | Endpoint `GET /api/studio/v1/matches`. |
| `src/app/api/studio/v1/matches/[id]/route.ts` | Endpoint `GET /api/studio/v1/matches/[id]`. |

---

## 2. Authentification et sécurité

### Variable d'environnement serveur

Configurer côté serveur uniquement (Vercel, `.env`, etc.) :

```env
VOLTRIX_STUDIO_API_KEY="votre-cle-secrete-longue-et-aleatoire"
```

> **Important :**
> - Ne **jamais** préfixer par `NEXT_PUBLIC_` (sinon la clé serait embarquée dans le bundle client).
> - Sans `VOLTRIX_STUDIO_API_KEY` configurée côté serveur, l'API applique un mode **fail-closed** (HTTP `503 STUDIO_API_NOT_CONFIGURED`) dès qu'un client fournit une clé, ou `401 UNAUTHORIZED` sans clé.

### Transmission de la clé par le client

La clé doit être transmise dans les en-têtes HTTP (les paramètres d'URL comme `?api_key=...` sont volontairement ignorés pour éviter toute fuite dans les journaux HTTP) :

- **Option 1 (recommandée)** :
  ```http
  Authorization: Bearer <VOLTRIX_STUDIO_API_KEY>
  ```
- **Option 2** :
  ```http
  x-api-key: <VOLTRIX_STUDIO_API_KEY>
  ```

### En-têtes HTTP systématiques sur toutes les réponses

```http
Cache-Control: private, no-store
Pragma: no-cache
X-Content-Type-Options: nosniff
X-Robots-Tag: noindex, nofollow
```

---

## 3. Endpoints

### 3.1. `GET /api/studio/v1/competitions`

Retourne le catalogue des compétitions supportées par VOLTRIX (football via `LEAGUES` + UFC pour le MMA), enrichi avec le nombre de matchs/combats actuellement pré-calculés en base lorsque PostgreSQL est joignable.

#### Paramètres de requête (optionnels)

| Paramètre | Type | Valeurs / Description |
| --- | --- | --- |
| `sport` | string | `foot` ou `mma` |
| `region` | string | `europe`, `americas`, `asia`, `africa`, `international` |
| `onlyWithFixtures` | boolean | `true` \| `false` (défaut : `false`). Si `true`, ne garde que les compétitions ayant au moins 1 ligne en base (retourne `503` si la DB est inaccessible). |
| `q` | string | Recherche insensible à la casse sur `id`, `name`, `shortName`, `country` (max 64 caractères). |

#### Exemple de réponse (`200 OK`)

```json
{
  "competitions": [
    {
      "id": "uefa.champions",
      "name": "Ligue des Champions",
      "shortName": "UCL",
      "sport": "foot",
      "country": null,
      "region": "europe",
      "logo": null,
      "priority": 1,
      "activeFixturesCount": 18
    },
    {
      "id": "fra.1",
      "name": "Ligue 1",
      "shortName": "L1",
      "sport": "foot",
      "country": "France",
      "region": "europe",
      "logo": null,
      "priority": 1,
      "activeFixturesCount": 9
    },
    {
      "id": "ufc",
      "name": "UFC",
      "shortName": "UFC",
      "sport": "mma",
      "country": null,
      "region": "international",
      "logo": null,
      "priority": 1,
      "activeFixturesCount": 12
    }
  ],
  "meta": {
    "total": 3,
    "dbCountsAvailable": true,
    "generatedAt": "2026-11-18T10:00:00.000Z"
  }
}
```

> Note sur `country` et `logo` : les compétitions transnationales (`uefa.champions`, `ufc`, etc.) ont `country: null`. Le catalogue interne `LEAGUES` ne stocke pas de logo de ligue, donc `logo` vaut `null` (sans valeur inventée).

---

### 3.2. `GET /api/studio/v1/matches`

Retourne les matchs (et/ou combats MMA) d'une date donnée avec filtres avancés, triés par ordre chronologique (`kickoff` croissant, puis `id`).

#### Paramètres de requête

| Paramètre | Type | Défaut | Validation / Description |
| --- | --- | --- | --- |
| `date` | string | Date UTC du jour | Format calendaire réel `YYYY-MM-DD` (ex. `2026-11-18`). Les dates invalides (`2026-02-30`, `2026-13-01`, etc.) retournent `400 INVALID_DATE`. |
| `competition` | string | `null` | Un ou plusieurs codes séparés par virgule (max 20, ex. `uefa.champions` ou `fra.1,eng.1,ufc`), validés via `isValidLeagueCode()`. |
| `sport` | string | `null` | `foot` ou `mma`. |
| `status` | string | `null` | `pre`, `in`, `post` (virgules acceptées, ex. `pre,in`). |
| `minConfidence` | number | `null` | Nombre entre `1` et `5`. Filtre les matchs ayant une prédiction disponible avec `confidence >= minConfidence`. |
| `onlyWithPrediction` | boolean | `false` | `true` \| `false`. Exclut les matchs sans prédiction disponible (`predQuick` nul ou `available === false`). |
| `onlyCurrentEngine` | boolean | `false` | `true` \| `false`. Filtre sur la version courante du moteur (`voltrix-foot-v2.8` en football, `voltrix-mma-v1.1` en MMA). |
| `includeAnalysis` | boolean | `false` | `true` \| `false`. Si `true`, inclut le champ `analysis` (`predFull` normalisé) dans chaque élément. |
| `limit` | integer | `50` | Entier entre `1` et `100`. |

#### Exemple de réponse (`200 OK`, football avec `includeAnalysis=false`)

```json
{
  "matches": [
    {
      "id": "foot:uefa.champions:700101",
      "externalId": "700101",
      "sport": "foot",
      "title": "Real Madrid vs Arsenal",
      "competition": {
        "id": "uefa.champions",
        "name": "Ligue des Champions",
        "shortName": "UCL",
        "country": null,
        "region": "europe",
        "logo": null
      },
      "kickoff": "2026-11-18T20:00:00Z",
      "status": "pre",
      "statusDetail": null,
      "venue": {
        "name": "Santiago Bernabéu",
        "city": "Madrid",
        "country": "Spain"
      },
      "teams": {
        "home": {
          "id": "86",
          "name": "Real Madrid",
          "shortName": "Real Madrid",
          "logo": "/logos/rea-21128.png",
          "score": null,
          "form": "WWWDW",
          "record": "4-0-0"
        },
        "away": {
          "id": "359",
          "name": "Arsenal",
          "shortName": "Arsenal",
          "logo": "/logos/ars-19973.png",
          "score": null,
          "form": "WLWWW",
          "record": "3-1-0"
        }
      },
      "fighters": null,
      "odds": {
        "hasOdds": true,
        "provider": "DraftKings",
        "overUnderLine": 2.5,
        "moneyline": {
          "home": 1.75,
          "draw": 3.8,
          "away": 4.5
        }
      },
      "engine": {
        "version": "voltrix-foot-v2.8",
        "currentVersion": "voltrix-foot-v2.8",
        "isCurrent": true,
        "computedAt": "2026-11-18T05:20:00.000Z",
        "oddsStamp": "ml:1.75/3.80/4.50|ou:2.50"
      },
      "prediction": {
        "available": true,
        "probs": { "home": 0.54, "draw": 0.24, "away": 0.22 },
        "expectedGoals": { "home": 1.72, "away": 1.05, "total": 2.77 },
        "confidence": 4,
        "confidenceLabel": "Bon",
        "recommendedBets": [
          {
            "market": "1X2",
            "pick": "Victoire Real Madrid",
            "prob": 0.54,
            "note": "Calé marché — confiance 4/5",
            "odds": 1.75,
            "ev": 0.945,
            "oddsSource": "bookmaker"
          }
        ],
        "overUnder": [
          { "line": 1.5, "over": 0.78, "under": 0.22 },
          { "line": 2.5, "over": 0.55, "under": 0.45 },
          { "line": 3.5, "over": 0.32, "under": 0.68 }
        ],
        "btts": { "yes": 0.52, "no": 0.48 },
        "topScores": [
          { "score": "2-1", "prob": 0.11 },
          { "score": "1-0", "prob": 0.1 }
        ],
        "valueBetsCount": 1,
        "ouOdds": { "line": 2.5, "over": 1.85, "under": 1.95 },
        "firstGoal": {
          "expectedMinute": 29,
          "windows": [0.28, 0.21, 0.17, 0.13, 0.09, 0.07],
          "noGoal": 0.05
        }
      },
      "analysis": null
    }
  ],
  "meta": {
    "date": "2026-11-18",
    "totalMatching": 1,
    "returned": 1,
    "limit": 50,
    "filters": {
      "competition": ["uefa.champions"],
      "sport": null,
      "status": null,
      "minConfidence": null,
      "onlyWithPrediction": false,
      "onlyCurrentEngine": false,
      "includeAnalysis": false
    },
    "currentEngines": {
      "foot": "voltrix-foot-v2.8",
      "mma": "voltrix-mma-v1.1"
    },
    "generatedAt": "2026-11-18T10:05:00.000Z"
  }
}
```

---

### 3.3. `GET /api/studio/v1/matches/[id]`

Retourne le dossier complet d'un match ou d'un combat MMA.

#### Paramètre de chemin

- `id` : identifiant `Fixture.id` URL-encodé.
  - Format football : `foot:<leagueCode>:<espnEventId>` (ex. `foot%3Auefa.champions%3A700101`).
  - Format MMA : `mma:<fightId>` (ex. `mma%3Aespn%3Acompetition%3A800303`).

#### Structure de la réponse (`200 OK`)

L'objet `match` contient :
- **Identité & contexte** : `id`, `externalId`, `sport`, `title`, `competition`, `kickoff`, `status`, `statusDetail`, `score`, `venue`, `odds`, `engine`.
- **Équipes (`teams` pour football, sinon `null`)** : pour `home` et `away`, inclut `elo`, `ranking` (`rank`, `points`, `gamesPlayed`, `gamesHome`, `gamesAway`), `recentForm` (`summary`, `formScore`, `matches`), `stats` (`goalsForPerMatch`, `goalsAgainstPerMatch`, `goalsForHome`, `goalsAgainstHome`, `goalsForAway`, `goalsAgainstAway`, `cleanSheetsPct`, `failedToScorePct`, `fatigueDaysSinceLast`, `matchesLast14Days`, `injuriesCount`, `injuriesKey`).
- **Combattants (`fighters` pour MMA, sinon `null`)** : `a` et `b` avec identité, headshot, drapeau, record, forme et statut vainqueur.
- **`quickPrediction`** : synthèse rapide pré-calculée (ou `null`).
- **`analysis`** : dossier complet pré-calculé (ou `null` si non disponible) comprenant :
  - **Football** :
    - `odds` (ouverture/clôture 1X2 et O/U),
    - `prediction` (probabilités calibrées, brutes `rawModelProbs`, `marketProbs`, composantes `poisson` / `elo` / `form`, `doubleChance`, `overUnder`, `btts`, `rawTotals`, `topScores`, `firstGoalTiming`, `firstGoalHeadline`, `firstToScore`, `handicap`, `teamTotals`, `expectedGoals`, `expectedGoalsCalibrated`, `confidence`, `valueBets`, `recommendedBets`, `monteCarlo`),
    - `h2h` (`available`, `summary`, `matches`),
    - `context` (`isDerby`, `derbyLabel`, `stakesHome`, `stakesAway`, `weather`, notes de fatigue/blessures),
    - `lineups` (`available`, `home`, `away` avec `source: "current" | "previous" | "unavailable"`, formation, titulaires et remplaçants),
    - `injuries` (`available`, `home`, `away`).
  - **MMA** :
    - `fight`, `fighterA`, `fighterB`, `prediction` (probabilités, confiance, méthode probable, finition par round, facteurs clés, points de vigilance, `recommendedBets`), `h2h`, `dimensions` (12 dimensions comparatives), `limitations`.
- **`availability`** : bloc booléen résumant immédiatement ce qui est disponible dans ce dossier :
  ```json
  {
    "hasQuickPrediction": true,
    "hasFullAnalysis": true,
    "hasLineups": true,
    "hasInjuries": true,
    "hasH2H": true,
    "hasOdds": true
  }
  ```

---

## 4. Codes d'erreur normalisés

Toutes les erreurs retournent le format JSON :

```json
{
  "error": {
    "code": "CODE_ERREUR",
    "message": "Description explicite en français."
  }
}
```

| HTTP | Code | Signification |
| --- | --- | --- |
| `400` | `INVALID_DATE` | Paramètre `date` absent du calendrier réel ou ne respectant pas `YYYY-MM-DD`. |
| `400` | `INVALID_SPORT` | Paramètre `sport` différent de `foot` ou `mma`. |
| `400` | `INVALID_REGION` | Paramètre `region` invalide. |
| `400` | `INVALID_COMPETITION` | Code compétition inconnu ou liste invalide (> 20 éléments ou vide). |
| `400` | `INVALID_STATUS` | Statut différent de `pre`, `in`, `post`. |
| `400` | `INVALID_MIN_CONFIDENCE` | `minConfidence` hors de `[1, 5]` ou non numérique. |
| `400` | `INVALID_LIMIT` | `limit` non entier ou hors de `[1, 100]`. |
| `400` | `INVALID_MATCH_ID` | Identifiant de match malformé ou encodage URL invalide. |
| `400` | `INVALID_PARAMETER` | Paramètre booléen (`true`/`false`) ou paramètre `q` invalide. |
| `401` | `UNAUTHORIZED` | En-tête `Authorization: Bearer` / `x-api-key` absent ou vide. |
| `401` | `INVALID_API_KEY` | Clé fournie incorrecte. |
| `404` | `MATCH_NOT_FOUND` | Aucune ligne `Fixture` correspondante en base pour cet identifiant. |
| `405` | `METHOD_NOT_ALLOWED` | Tentative d'appel avec `POST`, `PUT`, `PATCH` ou `DELETE` (réponse inclut `Allow: GET`). |
| `503` | `STUDIO_API_NOT_CONFIGURED` | `VOLTRIX_STUDIO_API_KEY` manquante côté serveur. |
| `503` | `DATABASE_UNAVAILABLE` | Base PostgreSQL Neon temporairement inaccessible. |

---

## 5. Exemples d'utilisation (Agent VOLTRIX VIDEO STUDIO)

### Scénario : « Prépare une vidéo présentant les pronostics VOLTRIX pour les matchs de Ligue des Champions de mercredi. »

#### 1) Lister les matchs de Ligue des Champions pour mercredi (`2026-11-18`)

```bash
curl -sS \
  -H "Authorization: Bearer $VOLTRIX_STUDIO_API_KEY" \
  "https://votre-domaine.vercel.app/api/studio/v1/matches?date=2026-11-18&competition=uefa.champions&onlyWithPrediction=true&onlyCurrentEngine=true"
```

#### 2) Récupérer le dossier complet d'un match sélectionné

```bash
curl -sS \
  -H "x-api-key: $VOLTRIX_STUDIO_API_KEY" \
  "https://votre-domaine.vercel.app/api/studio/v1/matches/foot%3Auefa.champions%3A700101"
```

#### 3) Exemple TypeScript côté agent vidéo

```ts
const baseUrl = process.env.VOLTRIX_BET_BASE_URL!;
const apiKey = process.env.VOLTRIX_STUDIO_API_KEY!;

const res = await fetch(
  `${baseUrl}/api/studio/v1/matches?date=2026-11-18&competition=uefa.champions&onlyWithPrediction=true&includeAnalysis=true`,
  {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
    cache: "no-store",
  },
);

if (!res.ok) {
  const err = await res.json();
  throw new Error(`VOLTRIX STUDIO API ${res.status}: ${err.error?.code}`);
}

const data = await res.json();
// data.matches contient les matchs normalisés prêts pour le script vidéo
```

---

## 6. Déploiement et configuration de la clé API

1. Générer une clé secrète forte :
   ```bash
   openssl rand -hex 32
   ```
2. En local, ajouter dans `.env` (non versionné) :
   ```env
   VOLTRIX_STUDIO_API_KEY="la-cle-generee"
   ```
3. Sur **Vercel** : *Project Settings → Environment Variables* → ajouter `VOLTRIX_STUDIO_API_KEY` (Production / Preview), puis redéployer.
4. Côté **VOLTRIX VIDEO STUDIO** : stocker la même clé dans les variables d'environnement privées du service backend/agent IA (jamais dans un client navigateur).
