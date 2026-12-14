/// <reference types="bun-types" />
/**
 * VOLTRIX STUDIO API v1 — Suite de tests automatisés.
 *
 * Couvre les 11 scénarios de validation :
 *  1. Accès sans clé API
 *  2. Accès avec une mauvaise clé (+ fail-closed si clé serveur absente)
 *  3. Accès avec une bonne clé (Bearer et x-api-key + en-têtes sécurité)
 *  4. Récupération des compétitions (+ filtres sport, region, q, onlyWithFixtures)
 *  5. Récupération des matchs par date (+ minConfidence, onlyWithPrediction, onlyCurrentEngine, limit)
 *  6. Filtrage par compétition
 *  7. Récupération des analyses complètes (includeAnalysis=true et /matches/[id])
 *  8. Gestion des identifiants inexistants (404) et invalides (400)
 *  9. Gestion des dates invalides (400)
 * 10. Gestion des données manquantes (null / available: false, jamais de valeurs inventées)
 * 11. Vérification des permissions en lecture seule (405 sur POST/PUT/PATCH/DELETE, 0 mutation Prisma)
 */

import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";
import { FOOT_PARAMS_VERSION } from "../src/lib/foot/league-params";
import { MODEL_VERSION } from "../src/lib/mma/prediction";

/* ------------------------------------------------------------------ */
/* Jeux de données réalistes conformes au schéma Prisma Fixture        */
/* ------------------------------------------------------------------ */

const SAMPLE_DATE = "2026-11-18";

const uclFixture = {
  id: "foot:uefa.champions:700101",
  sport: "foot",
  leagueCode: "uefa.champions",
  kickoff: "2026-11-18T20:00:00Z",
  status: "pre",
  dayKeys: ["2026-11-18"],
  eventMeta: null,
  engineVersion: FOOT_PARAMS_VERSION,
  oddsStamp: "ml:1.75/3.80/4.50|ou:2.50",
  computedAt: new Date("2026-11-18T05:20:00Z"),
  updatedAt: new Date("2026-11-18T05:20:00Z"),
  data: {
    id: "700101",
    leagueCode: "uefa.champions",
    leagueName: "Ligue des Champions",
    leagueShort: "UCL",
    region: "europe",
    date: "2026-11-18T20:00:00Z",
    status: "pre",
    statusDetail: "",
    home: {
      id: "86",
      name: "Real Madrid",
      shortName: "Real Madrid",
      logo: null,
      score: null,
      form: "WWWDW",
      record: "4-0-0",
    },
    away: {
      id: "359",
      name: "Arsenal",
      shortName: "Arsenal",
      logo: null,
      score: null,
      form: "WLWWW",
      record: "3-1-0",
    },
    hasOdds: true,
    oddsProvider: "DraftKings",
    ouLine: 2.5,
    mlHome: 1.75,
    mlDraw: 3.8,
    mlAway: 4.5,
    venue: { name: "Santiago Bernabéu", city: "Madrid", country: "Spain" },
  },
  predQuick: {
    matchId: "700101",
    leagueCode: "uefa.champions",
    leagueName: "Ligue des Champions",
    status: "pre",
    probs: { home: 0.54, draw: 0.24, away: 0.22 },
    lambda: { home: 1.72, away: 1.05, total: 2.77 },
    confidence: 4,
    confidenceLabel: "Bon",
    recommendedBets: [
      {
        market: "1X2",
        pick: "Victoire Real Madrid",
        prob: 0.54,
        note: "Calé marché — confiance 4/5",
        odds: 1.75,
        ev: 0.945,
        oddsSource: "bookmaker",
      },
    ],
    overUnder: [
      { line: 1.5, over: 0.78, under: 0.22 },
      { line: 2.5, over: 0.55, under: 0.45 },
      { line: 3.5, over: 0.32, under: 0.68 },
    ],
    btts: { yes: 0.52, no: 0.48 },
    topScores: [
      { score: "2-1", prob: 0.11 },
      { score: "1-0", prob: 0.10 },
      { score: "1-1", prob: 0.10 },
    ],
    valueBetsCount: 1,
    ouOdds: { line: 2.5, over: 1.85, under: 1.95 },
    firstGoal: {
      expectedMinute: 29,
      windows: [0.28, 0.21, 0.17, 0.13, 0.09, 0.07],
      noGoal: 0.05,
    },
  },
  predFull: {
    matchId: "700101",
    leagueCode: "uefa.champions",
    leagueName: "Ligue des Champions",
    matchDate: "2026-11-18T20:00:00Z",
    status: "pre",
    statusDetail: "",
    homeScore: null,
    awayScore: null,
    contextMode: "full",
    venue: { name: "Santiago Bernabéu", city: "Madrid", country: "Spain" },
    odds: {
      provider: "DraftKings",
      hasOdds: true,
      moneyline: {
        home: { open: 1.8, close: 1.75 },
        draw: { open: 3.7, close: 3.8 },
        away: { open: 4.3, close: 4.5 },
      },
      overUnderLine: 2.5,
      total: {
        over: { line: 2.5, openOdds: 1.87, closeOdds: 1.85 },
        under: { line: 2.5, openOdds: 1.93, closeOdds: 1.95 },
      },
    },
    home: {
      id: "86",
      name: "Real Madrid",
      logo: null,
      elo: 1642,
      form: [
        { result: "W", opponent: "Sevilla", score: "2-0", home: true, date: "2026-11-10T20:00Z" },
      ],
      formScore: 0.84,
      goalsForPerMatch: 2.1,
      goalsAgainstPerMatch: 0.9,
      goalsForHome: 2.4,
      goalsAgainstHome: 0.7,
      goalsForAway: 1.8,
      goalsAgainstAway: 1.1,
      cleanSheetsPct: 45,
      failedToScorePct: 10,
      fatigueDaysSinceLast: 4,
      matchesLast14Days: 3,
      injuriesCount: 1,
      injuriesKey: 1,
      rank: 1,
      points: 12,
      gamesPlayed: 4,
      gamesHome: 2,
      gamesAway: 2,
    },
    away: {
      id: "359",
      name: "Arsenal",
      logo: null,
      elo: 1605,
      form: [
        { result: "W", opponent: "Chelsea", score: "1-0", home: false, date: "2026-11-10T16:30Z" },
      ],
      formScore: 0.78,
      goalsForPerMatch: 1.85,
      goalsAgainstPerMatch: 0.85,
      goalsForHome: 1.6,
      goalsAgainstHome: 0.9,
      goalsForAway: 2.1,
      goalsAgainstAway: 0.8,
      cleanSheetsPct: 50,
      failedToScorePct: 15,
      fatigueDaysSinceLast: 4,
      matchesLast14Days: 3,
      injuriesCount: 0,
      injuriesKey: 0,
      rank: 3,
      points: 10,
      gamesPlayed: 4,
      gamesHome: 2,
      gamesAway: 2,
    },
    prediction: {
      probs: { home: 0.54, draw: 0.24, away: 0.22 },
      raw1x2: { home: 0.51, draw: 0.25, away: 0.24 },
      market1x2: { home: 0.55, draw: 0.24, away: 0.21 },
      poisson: { home: 0.52, draw: 0.25, away: 0.23 },
      elo: { home: 0.53, draw: 0.25, away: 0.22 },
      form: { home: 0.49, draw: 0.26, away: 0.25 },
      doubleChance: {
        p1x: 0.78,
        p12: 0.76,
        px2: 0.46,
        odds1x: 1.21,
        odds12: 1.24,
        oddsX2: 2.02,
        source: "bookmaker",
      },
      overUnder: [
        { line: 1.5, over: 0.78, under: 0.22 },
        { line: 2.5, over: 0.55, under: 0.45 },
        { line: 3.5, over: 0.32, under: 0.68 },
      ],
      btts: { yes: 0.52, no: 0.48 },
      raw: {
        overUnder: [
          { line: 1.5, over: 0.76, under: 0.24 },
          { line: 2.5, over: 0.53, under: 0.47 },
          { line: 3.5, over: 0.3, under: 0.7 },
        ],
        btts: { yes: 0.5, no: 0.5 },
      },
      topScores: [{ score: "2-1", prob: 0.11 }],
      firstGoalTiming: [
        { window: "0-15", label: "Avant la 16e", prob: 0.28, basis: "equipes", sampleMatches: 20 },
      ],
      firstGoalHeadline: {
        expectedMinute: 29,
        bestWindow: 0,
        medianWindow: 1,
        bestWindowProb: 0.28,
        noGoalProb: 0.05,
        homeMedianMinute: 31,
        awayMedianMinute: 35,
        basis: "equipes",
        sampleMatches: 20,
        lambdaScale: 1.08,
      },
      firstToScore: { home: 0.58, away: 0.37, noGoal: 0.05 },
      handicap: {
        dnb: { home: 0.71, away: 0.29, oddsHome: 1.31, oddsAway: 3.2 },
        ah: [
          { line: -0.5, label: "Real Madrid −0.5", home: 0.54, away: 0.46, oddsHome: 1.72, oddsAway: 2.02 },
        ],
      },
      teamTotals: {
        home: [{ line: 0.5, over: 0.82, under: 0.18, oddsOver: 1.13, oddsUnder: 5.16 }],
        away: [{ line: 0.5, over: 0.65, under: 0.35, oddsOver: 1.43, oddsUnder: 2.65 }],
      },
      lambda: { home: 1.72, away: 1.05, total: 2.77 },
      lambdaCalibrated: { home: 1.76, away: 1.07, total: 2.83 },
      confidence: 4,
      confidenceLabel: "Bon",
      valueBets: [
        {
          market: "1X2",
          pick: "Victoire domicile",
          code: "1X2:H",
          modelProb: 0.54,
          odds: 1.75,
          edge: 0.055,
          kelly: 0.073,
        },
      ],
      oddsMovement: null,
      recommendedBets: [
        {
          market: "1X2",
          pick: "Victoire Real Madrid",
          prob: 0.54,
          note: "Calé marché — confiance 4/5",
          odds: 1.75,
          ev: 0.945,
          oddsSource: "bookmaker",
        },
      ],
      mc: {
        model: "bivariate-poisson",
        rho: 0.1,
        lambda3: 0.135,
        iterations: 10000,
        seed: 123456,
        agreement: 0.008,
        medianGoals: 3,
        totalGoalsHist: [0.05, 0.16, 0.24, 0.23, 0.16, 0.09, 0.04, 0.02, 0.007, 0.002, 0.001],
        winToNil: { home: 0.25, away: 0.09 },
      },
    },
    h2h: [
      {
        date: "2025-04-16T19:00Z",
        homeTeam: "Real Madrid",
        awayTeam: "Arsenal",
        score: "1-2",
        winner: "away",
      },
    ],
    h2hSummary: { homeWins: 0, draws: 0, awayWins: 1, total: 1 },
    context: {
      isDerby: false,
      derbyLabel: null,
      stakesHome: "Course au titre",
      stakesAway: "Places européennes",
      weather: {
        description: "Ciel dégagé",
        tempC: 14,
        windKmh: 8,
        precipitationMm: 0,
        impact: "Conditions neutres pour le jeu",
      },
      fatigueNoteHome: null,
      fatigueNoteAway: null,
      injuriesNoteHome: "1 joueur(s) clé(s) absent(s) ou incertain(s)",
      injuriesNoteAway: null,
    },
    lineups: {
      home: {
        teamId: "86",
        teamName: "Real Madrid",
        formation: "4-3-3",
        source: "current",
        referenceMatchLabel: null,
        referenceMatchDate: null,
        starters: [
          {
            id: "1001",
            name: "Thibaut Courtois",
            shortName: "Courtois",
            jersey: "1",
            position: "G",
            formationPlace: 1,
            headshot: null,
            starter: true,
            subbedIn: false,
            subbedOut: false,
            stats: null,
          },
        ],
        subs: [],
      },
      away: {
        teamId: "359",
        teamName: "Arsenal",
        formation: "4-3-3",
        source: "previous",
        referenceMatchLabel: "vs Chelsea",
        referenceMatchDate: "2026-11-10T16:30Z",
        starters: [],
        subs: [],
      },
      summaryInjuries: [],
    },
    teamInjuries: {
      home: [
        {
          teamId: "86",
          athleteId: "99",
          playerName: "Dani Carvajal",
          position: "DEF",
          status: "Out",
          detail: "Knee",
          date: "2026-11-01",
        },
      ],
      away: [],
    },
  },
};

/* Match Ligue 1 avec données manquantes (aucune prédiction, pas de cotes, pas d'analyse, ancienne version) */
const ligue1MissingFixture = {
  id: "foot:fra.1:700202",
  sport: "foot",
  leagueCode: "fra.1",
  kickoff: "2026-11-18T18:00:00Z",
  status: "post",
  dayKeys: ["2026-11-18"],
  eventMeta: null,
  engineVersion: "voltrix-foot-v2.6",
  oddsStamp: "none",
  computedAt: new Date("2026-11-18T05:18:00Z"),
  updatedAt: new Date("2026-11-18T05:18:00Z"),
  data: {
    id: "700202",
    leagueCode: "fra.1",
    leagueName: "Ligue 1",
    leagueShort: "L1",
    region: "europe",
    date: "2026-11-18T18:00:00Z",
    status: "post",
    statusDetail: "FT",
    home: {
      id: "160",
      name: "Paris Saint-Germain",
      shortName: "PSG",
      logo: null,
      score: 2,
      form: null,
      record: null,
    },
    away: {
      id: "176",
      name: "Olympique de Marseille",
      shortName: "OM",
      logo: null,
      score: 1,
      form: null,
      record: null,
    },
    hasOdds: false,
    oddsProvider: null,
    ouLine: null,
    mlHome: null,
    mlDraw: null,
    mlAway: null,
    venue: { name: "Parc des Princes", city: "Paris", country: "France" },
  },
  predQuick: null,
  predFull: null,
};

/* Combat MMA avec prédiction indisponible */
const mmaFixture = {
  id: "mma:espn:competition:800303",
  sport: "mma",
  leagueCode: "ufc",
  kickoff: "2026-11-18T23:00:00Z",
  status: "pre",
  dayKeys: [] as string[],
  eventMeta: null,
  engineVersion: MODEL_VERSION,
  oddsStamp: null,
  computedAt: new Date("2026-11-18T05:25:00Z"),
  updatedAt: new Date("2026-11-18T05:25:00Z"),
  data: {
    id: "espn:competition:800303",
    org: "UFC",
    orgShort: "UFC 334",
    eventName: "UFC 334",
    weightClass: "Léger",
    weightClassShort: "LW",
    rounds: 3,
    cardSegment: "Carte principale",
    date: "2026-11-18T23:00:00Z",
    status: "pre",
    statusDetail: "Programmé",
    fighterA: {
      id: "espn:athlete:1",
      espnAthleteId: "1",
      name: "Combattant Alpha",
      shortName: "Alpha",
      headshotUrl: null,
      flagUrl: null,
      record: { wins: 12, losses: 2, draws: 0 },
      form: "WWLWW",
      isWinner: null,
    },
    fighterB: {
      id: "espn:athlete:2",
      espnAthleteId: "2",
      name: "Combattant Beta",
      shortName: "Beta",
      headshotUrl: null,
      flagUrl: null,
      record: { wins: 10, losses: 3, draws: 0 },
      form: "LWWWW",
      isWinner: null,
    },
    winner: null,
    method: null,
    venue: { name: "T-Mobile Arena", city: "Las Vegas", country: "USA" },
    prospect: false,
  },
  predQuick: {
    fightId: "espn:competition:800303",
    available: false,
    favorite: null,
    probs: { a: 0.5, b: 0.5 },
    level: "indécis",
    basis: "données insuffisantes",
    confidence: 1,
    confidenceLabel: "Limitée",
  },
  predFull: null,
};

const ALL_FIXTURES = [uclFixture, ligue1MissingFixture, mmaFixture];

/* Tracking des opérations Prisma pour prouver qu'aucune écriture n'est appelée */
const dbWriteCalls: string[] = [];

function pickSelect<T extends Record<string, unknown>>(
  row: T,
  select?: Record<string, boolean>,
): Partial<T> {
  if (!select) return row;
  const out: Partial<T> = {};
  for (const [k, include] of Object.entries(select)) {
    if (include) (out as Record<string, unknown>)[k] = row[k];
  }
  return out;
}

mock.module("@/lib/db", () => ({
  prisma: {
    fixture: {
      groupBy: async () => [
        { sport: "foot", leagueCode: "uefa.champions", _count: { _all: 1 } },
        { sport: "foot", leagueCode: "fra.1", _count: { _all: 1 } },
        { sport: "mma", leagueCode: "ufc", _count: { _all: 1 } },
      ],
      findMany: async (args: {
        where?: Record<string, unknown>;
        select?: Record<string, boolean>;
      }) => {
        const w = args?.where ?? {};
        const filtered = ALL_FIXTURES.filter((row) => {
          if (w.sport && row.sport !== w.sport) return false;
          if (w.dayKeys && typeof w.dayKeys === "object" && "has" in w.dayKeys) {
            if (!row.dayKeys.includes(String(w.dayKeys.has))) return false;
          }
          if (w.kickoff && typeof w.kickoff === "object") {
            const k = w.kickoff as { gte?: string; lt?: string };
            if (k.gte && row.kickoff < k.gte) return false;
            if (k.lt && row.kickoff >= k.lt) return false;
          }
          if (w.leagueCode && typeof w.leagueCode === "object" && "in" in w.leagueCode) {
            const list = (w.leagueCode as { in: string[] }).in;
            if (!list.includes(row.leagueCode)) return false;
          }
          if (w.status && typeof w.status === "object" && "in" in w.status) {
            const list = (w.status as { in: string[] }).in;
            if (!list.includes(row.status)) return false;
          }
          if (w.predQuick !== undefined) {
            if (row.predQuick === null) return false;
          }
          if (w.engineVersion && row.engineVersion !== w.engineVersion) return false;
          return true;
        });
        return filtered.map((r) => pickSelect(r, args?.select));
      },
      findUnique: async (args: {
        where: { id: string };
        select?: Record<string, boolean>;
      }) => {
        const hit = ALL_FIXTURES.find((r) => r.id === args.where.id);
        if (!hit) return null;
        return pickSelect(hit, args?.select);
      },
      create: async () => {
        dbWriteCalls.push("create");
        throw new Error("FORBIDDEN_WRITE");
      },
      update: async () => {
        dbWriteCalls.push("update");
        throw new Error("FORBIDDEN_WRITE");
      },
      upsert: async () => {
        dbWriteCalls.push("upsert");
        throw new Error("FORBIDDEN_WRITE");
      },
      delete: async () => {
        dbWriteCalls.push("delete");
        throw new Error("FORBIDDEN_WRITE");
      },
      deleteMany: async () => {
        dbWriteCalls.push("deleteMany");
        throw new Error("FORBIDDEN_WRITE");
      },
    },
  },
}));

const VALID_KEY = "test-voltrix-studio-secret-key-2026";
let originalEnvKey: string | undefined;

/* Imports dynamiques APRÈS mock.module("@/lib/db") */
let compRoute: typeof import("../src/app/api/studio/v1/competitions/route");
let matchesRoute: typeof import("../src/app/api/studio/v1/matches/route");
let matchDetailRoute: typeof import("../src/app/api/studio/v1/matches/[id]/route");

beforeAll(async () => {
  originalEnvKey = process.env.VOLTRIX_STUDIO_API_KEY;
  process.env.VOLTRIX_STUDIO_API_KEY = VALID_KEY;
  compRoute = await import("../src/app/api/studio/v1/competitions/route");
  matchesRoute = await import("../src/app/api/studio/v1/matches/route");
  matchDetailRoute = await import("../src/app/api/studio/v1/matches/[id]/route");
});

afterAll(() => {
  if (originalEnvKey === undefined) delete process.env.VOLTRIX_STUDIO_API_KEY;
  else process.env.VOLTRIX_STUDIO_API_KEY = originalEnvKey;
});

function makeReq(url: string, opts: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(url, {
    method: opts.method ?? "GET",
    headers: opts.headers,
  });
}

describe("VOLTRIX STUDIO API v1", () => {
  it("1. Refuse l'accès sans clé API (401 + Cache-Control: private, no-store)", async () => {
    const r1 = await compRoute.GET(makeReq("http://localhost/api/studio/v1/competitions"));
    const r2 = await matchesRoute.GET(
      makeReq(`http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}`),
    );
    const r3 = await matchDetailRoute.GET(
      makeReq("http://localhost/api/studio/v1/matches/foot%3Auefa.champions%3A700101"),
      { params: Promise.resolve({ id: "foot%3Auefa.champions%3A700101" }) },
    );
    /* Clé passée dans l'URL (?api_key=) volontairement refusée */
    const r4 = await compRoute.GET(
      makeReq(`http://localhost/api/studio/v1/competitions?api_key=${VALID_KEY}`),
    );

    for (const r of [r1, r2, r3, r4]) {
      expect(r.status).toBe(401);
      expect(r.headers.get("cache-control")).toBe("private, no-store");
      const json = await r.json();
      expect(json.error.code).toBe("UNAUTHORIZED");
    }
  });

  it("2. Refuse l'accès avec une mauvaise clé API (401) et fail-closed si clé serveur absente (503)", async () => {
    const rBearer = await matchesRoute.GET(
      makeReq(`http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}`, {
        headers: { Authorization: "Bearer mauvaise-cle" },
      }),
    );
    expect(rBearer.status).toBe(401);
    expect((await rBearer.json()).error.code).toBe("INVALID_API_KEY");

    const rHeader = await compRoute.GET(
      makeReq("http://localhost/api/studio/v1/competitions", {
        headers: { "x-api-key": "mauvaise-cle" },
      }),
    );
    expect(rHeader.status).toBe(401);
    expect((await rHeader.json()).error.code).toBe("INVALID_API_KEY");

    /* Fail-closed si VOLTRIX_STUDIO_API_KEY est vide côté serveur */
    process.env.VOLTRIX_STUDIO_API_KEY = "";
    const rUnconfigured = await compRoute.GET(
      makeReq("http://localhost/api/studio/v1/competitions", {
        headers: { Authorization: `Bearer ${VALID_KEY}` },
      }),
    );
    process.env.VOLTRIX_STUDIO_API_KEY = VALID_KEY;
    expect(rUnconfigured.status).toBe(503);
    expect((await rUnconfigured.json()).error.code).toBe("STUDIO_API_NOT_CONFIGURED");
  });

  it("3. Autorise l'accès avec la bonne clé (Bearer et x-api-key) et applique les en-têtes sécurité", async () => {
    const r1 = await compRoute.GET(
      makeReq("http://localhost/api/studio/v1/competitions", {
        headers: { Authorization: `Bearer ${VALID_KEY}` },
      }),
    );
    expect(r1.status).toBe(200);
    expect(r1.headers.get("cache-control")).toBe("private, no-store");
    expect(r1.headers.get("x-content-type-options")).toBe("nosniff");

    const r2 = await compRoute.GET(
      makeReq("http://localhost/api/studio/v1/competitions", {
        headers: { "x-api-key": VALID_KEY },
      }),
    );
    expect(r2.status).toBe(200);
  });

  it("4. Récupère les compétitions avec id, nom, pays, logo et comptages", async () => {
    const res = await compRoute.GET(
      makeReq("http://localhost/api/studio/v1/competitions", {
        headers: { "x-api-key": VALID_KEY },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.meta.dbCountsAvailable).toBe(true);
    expect(body.meta.total).toBeGreaterThan(100);

    const ucl = body.competitions.find((c: { id: string }) => c.id === "uefa.champions");
    expect(ucl).toBeDefined();
    expect(ucl.name).toBe("Ligue des Champions");
    expect(ucl.country).toBeNull();
    expect(ucl.logo).toBeNull();
    expect(ucl.activeFixturesCount).toBe(1);

    const l1 = body.competitions.find((c: { id: string }) => c.id === "fra.1");
    expect(l1).toBeDefined();
    expect(l1.country).toBe("France");

    const ufc = body.competitions.find((c: { id: string }) => c.id === "ufc");
    expect(ufc).toBeDefined();
    expect(ufc.sport).toBe("mma");

    /* Filtres combinés */
    const activeOnly = await compRoute.GET(
      makeReq("http://localhost/api/studio/v1/competitions?onlyWithFixtures=true&q=Champions", {
        headers: { "x-api-key": VALID_KEY },
      }),
    );
    const activeBody = await activeOnly.json();
    expect(activeBody.competitions.length).toBe(1);
    expect(activeBody.competitions[0].id).toBe("uefa.champions");
  });

  it("5. Récupère les matchs par date et applique minConfidence, onlyWithPrediction, onlyCurrentEngine, limit", async () => {
    const res = await matchesRoute.GET(
      makeReq(`http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}`, {
        headers: { Authorization: `Bearer ${VALID_KEY}` },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.meta.date).toBe(SAMPLE_DATE);
    expect(body.meta.totalMatching).toBe(3);
    /* Ordre chronologique : 18:00 (Ligue 1), 20:00 (UCL), 23:00 (MMA) */
    expect(body.matches.map((m: { id: string }) => m.id)).toEqual([
      "foot:fra.1:700202",
      "foot:uefa.champions:700101",
      "mma:espn:competition:800303",
    ]);
    /* Logos résolus depuis TEAM_LOGOS sur le match UCL */
    const ucl = body.matches[1];
    expect(ucl.teams.home.logo).toBe("/logos/rea-21128.png");
    expect(ucl.teams.away.logo).toBe("/logos/ars-19973.png");
    expect(ucl.analysis).toBeNull();

    /* Filtres avancés */
    const filtered = await matchesRoute.GET(
      makeReq(
        `http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}&minConfidence=4&onlyWithPrediction=true&onlyCurrentEngine=true&status=pre&limit=5`,
        { headers: { Authorization: `Bearer ${VALID_KEY}` } },
      ),
    );
    const filteredBody = await filtered.json();
    expect(filteredBody.matches.length).toBe(1);
    expect(filteredBody.matches[0].id).toBe("foot:uefa.champions:700101");

    /* Limit = 1 */
    const limited = await matchesRoute.GET(
      makeReq(`http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}&limit=1`, {
        headers: { Authorization: `Bearer ${VALID_KEY}` },
      }),
    );
    const limitedBody = await limited.json();
    expect(limitedBody.meta.totalMatching).toBe(3);
    expect(limitedBody.meta.returned).toBe(1);
    expect(limitedBody.matches.length).toBe(1);
  });

  it("6. Filtre par compétition et rejette les codes invalides", async () => {
    const res = await matchesRoute.GET(
      makeReq(
        `http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}&competition=uefa.champions`,
        { headers: { "x-api-key": VALID_KEY } },
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.matches.length).toBe(1);
    expect(body.matches[0].competition.id).toBe("uefa.champions");
    expect(body.matches[0].competition.name).toBe("Ligue des Champions");

    const badComp = await matchesRoute.GET(
      makeReq(
        `http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}&competition=../etc/passwd`,
        { headers: { "x-api-key": VALID_KEY } },
      ),
    );
    expect(badComp.status).toBe(400);
    expect((await badComp.json()).error.code).toBe("INVALID_COMPETITION");
  });

  it("7. Récupère les analyses complètes via includeAnalysis=true et GET /matches/[id]", async () => {
    const listRes = await matchesRoute.GET(
      makeReq(
        `http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}&competition=uefa.champions&includeAnalysis=true`,
        { headers: { Authorization: `Bearer ${VALID_KEY}` } },
      ),
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.matches[0].analysis).not.toBeNull();
    expect(listBody.matches[0].analysis.prediction.monteCarlo.model).toBe("bivariate-poisson");

    const detailRes = await matchDetailRoute.GET(
      makeReq("http://localhost/api/studio/v1/matches/foot%3Auefa.champions%3A700101", {
        headers: { Authorization: `Bearer ${VALID_KEY}` },
      }),
      { params: Promise.resolve({ id: "foot%3Auefa.champions%3A700101" }) },
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.headers.get("cache-control")).toBe("private, no-store");
    const detail = await detailRes.json();

    expect(detail.match.id).toBe("foot:uefa.champions:700101");
    expect(detail.match.teams.home.elo).toBe(1642);
    expect(detail.match.teams.home.recentForm.matches.length).toBe(1);
    expect(detail.match.teams.home.stats.goalsForHome).toBe(2.4);
    expect(detail.match.analysis.h2h.available).toBe(true);
    expect(detail.match.analysis.h2h.summary.total).toBe(1);
    expect(detail.match.analysis.prediction.recommendedBets.length).toBeGreaterThan(0);
    expect(detail.match.analysis.lineups.available).toBe(true);
    expect(detail.match.analysis.lineups.home.formation).toBe("4-3-3");
    expect(detail.match.analysis.injuries.available).toBe(true);
    expect(detail.match.analysis.injuries.home[0].playerName).toBe("Dani Carvajal");
    expect(detail.match.availability).toEqual({
      hasQuickPrediction: true,
      hasFullAnalysis: true,
      hasLineups: true,
      hasInjuries: true,
      hasH2H: true,
      hasOdds: true,
    });
  });

  it("8. Gère les identifiants inexistants (404) et malformés (400)", async () => {
    const notFound = await matchDetailRoute.GET(
      makeReq("http://localhost/api/studio/v1/matches/foot%3Auefa.champions%3A9999999", {
        headers: { "x-api-key": VALID_KEY },
      }),
      { params: Promise.resolve({ id: "foot%3Auefa.champions%3A9999999" }) },
    );
    expect(notFound.status).toBe(404);
    expect((await notFound.json()).error.code).toBe("MATCH_NOT_FOUND");

    const invalid = await matchDetailRoute.GET(
      makeReq("http://localhost/api/studio/v1/matches/bad-id", {
        headers: { "x-api-key": VALID_KEY },
      }),
      { params: Promise.resolve({ id: "bad-id" }) },
    );
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.code).toBe("INVALID_MATCH_ID");
  });

  it("9. Rejette les dates invalides et paramètres hors bornes (400)", async () => {
    for (const bad of ["invalid", "2026-02-30", "2026-13-01", ""]) {
      const res = await matchesRoute.GET(
        makeReq(`http://localhost/api/studio/v1/matches?date=${encodeURIComponent(bad)}`, {
          headers: { "x-api-key": VALID_KEY },
        }),
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("INVALID_DATE");
    }

    const badConf = await matchesRoute.GET(
      makeReq(`http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}&minConfidence=9`, {
        headers: { "x-api-key": VALID_KEY },
      }),
    );
    expect(badConf.status).toBe(400);
    expect((await badConf.json()).error.code).toBe("INVALID_MIN_CONFIDENCE");

    const badLimit = await matchesRoute.GET(
      makeReq(`http://localhost/api/studio/v1/matches?date=${SAMPLE_DATE}&limit=500`, {
        headers: { "x-api-key": VALID_KEY },
      }),
    );
    expect(badLimit.status).toBe(400);
    expect((await badLimit.json()).error.code).toBe("INVALID_LIMIT");
  });

  it("10. Gère les données manquantes sans jamais inventer de champs", async () => {
    const res = await matchDetailRoute.GET(
      makeReq("http://localhost/api/studio/v1/matches/foot%3Afra.1%3A700202", {
        headers: { Authorization: `Bearer ${VALID_KEY}` },
      }),
      { params: Promise.resolve({ id: "foot%3Afra.1%3A700202" }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.match.score).toEqual({ home: 2, away: 1 });
    expect(body.match.engine.isCurrent).toBe(false);
    expect(body.match.quickPrediction).toBeNull();
    expect(body.match.analysis).toBeNull();
    expect(body.match.teams.home.elo).toBeNull();
    expect(body.match.teams.home.stats).toBeNull();
    expect(body.match.teams.home.ranking).toBeNull();
    expect(body.match.teams.home.recentForm).toEqual({
      summary: null,
      formScore: null,
      matches: [],
    });
    expect(body.match.odds).toEqual({
      hasOdds: false,
      provider: null,
      overUnderLine: null,
      moneyline: { home: null, draw: null, away: null },
    });
    expect(body.match.availability).toEqual({
      hasQuickPrediction: false,
      hasFullAnalysis: false,
      hasLineups: false,
      hasInjuries: false,
      hasH2H: false,
      hasOdds: false,
    });
  });

  it("11. Garantit la lecture seule stricte (405 sur POST/PUT/PATCH/DELETE et aucune écriture DB)", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      const r1 = await compRoute[method]();
      const r2 = await matchesRoute[method]();
      const r3 = await matchDetailRoute[method]();
      for (const r of [r1, r2, r3]) {
        expect(r.status).toBe(405);
        expect(r.headers.get("allow")).toBe("GET");
        expect(r.headers.get("cache-control")).toBe("private, no-store");
        expect((await r.json()).error.code).toBe("METHOD_NOT_ALLOWED");
      }
    }
    expect(dbWriteCalls).toEqual([]);
  });
});
