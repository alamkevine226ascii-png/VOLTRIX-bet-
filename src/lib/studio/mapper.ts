/**
 * VOLTRIX STUDIO API v1 — Normalisation des données internes vers JSON Studio.
 *
 * Transforme les lignes `Fixture` (PostgreSQL/Prisma) et les catalogues
 * internes (LEAGUES, TEAM_LOGOS) en réponses JSON propres, typées et
 * prévisibles pour un agent IA.
 *
 * Règle d'honnêteté absolue : aucune donnée n'est jamais inventée ni
 * interpolée. Toute information absente en base est retournée à `null`
 * ou accompagnée d'un indicateur `available: false`.
 */

import { LEAGUES, getLeague, type LeagueDef } from "@/lib/foot/leagues";
import { FOOT_PARAMS_VERSION } from "@/lib/foot/league-params";
import { MODEL_VERSION } from "@/lib/mma/prediction";
import { TEAM_LOGOS } from "@/lib/team-logos.generated";
import type { AnalyzeResult } from "@/lib/foot/analyze";
import type { EspnInjury, MatchLineups, TeamLineup } from "@/lib/foot/espn";
import type { TeamAnalysis } from "@/lib/foot/prediction";
import type { LightMatch, QuickPred, RecommendedBet } from "@/lib/voltrix-types";
import type { MmaFight, MmaFightDetail, MmaQuickPred } from "@/lib/mma-types";
import type {
  StudioCompetition,
  StudioCompetitionRef,
  StudioEngineInfo,
  StudioFighterSummary,
  StudioFootFullAnalysis,
  StudioFootH2H,
  StudioFootInjury,
  StudioFootQuickPrediction,
  StudioFootTeamDetail,
  StudioFootTeamLineup,
  StudioMatchDetailResponse,
  StudioMatchListItem,
  StudioMatchStatus,
  StudioMmaFullAnalysis,
  StudioMmaQuickPrediction,
  StudioOddsSummary,
  StudioRecommendedBet,
  StudioSport,
  StudioTeamSummary,
} from "./types";

/* ------------------------------------------------------------------ */
/* Résolution logos d'équipes (serveur-safe, réutilise TEAM_LOGOS)     */
/* ------------------------------------------------------------------ */

const TEAM_LOGO_LOWER = new Map<string, string>();
for (const [teamName, path] of Object.entries(TEAM_LOGOS)) {
  TEAM_LOGO_LOWER.set(teamName.toLowerCase(), path);
}

export function resolveTeamLogoPath(
  apiLogo: string | null | undefined,
  teamName: string | null | undefined,
): string | null {
  if (typeof apiLogo === "string" && apiLogo.trim().length > 0) {
    return apiLogo.trim();
  }
  if (!teamName) return null;
  return TEAM_LOGO_LOWER.get(teamName.trim().toLowerCase()) ?? null;
}

/* ------------------------------------------------------------------ */
/* Compétitions & pays factuels                                        */
/* ------------------------------------------------------------------ */

const COUNTRY_BY_PREFIX: Readonly<Record<string, string>> = {
  eng: "Angleterre",
  sco: "Écosse",
  wal: "Pays de Galles",
  nir: "Irlande du Nord",
  irl: "Irlande",
  fra: "France",
  esp: "Espagne",
  ita: "Italie",
  ger: "Allemagne",
  ned: "Pays-Bas",
  por: "Portugal",
  bel: "Belgique",
  tur: "Turquie",
  gre: "Grèce",
  sui: "Suisse",
  aut: "Autriche",
  den: "Danemark",
  nor: "Norvège",
  swe: "Suède",
  rus: "Russie",
  rou: "Roumanie",
  cze: "Tchéquie",
  mlt: "Malte",
  isr: "Israël",
  usa: "États-Unis",
  mex: "Mexique",
  bra: "Brésil",
  arg: "Argentine",
  chi: "Chili",
  col: "Colombie",
  uru: "Uruguay",
  par: "Paraguay",
  ecu: "Équateur",
  per: "Pérou",
  ven: "Venezuela",
  bol: "Bolivie",
  crc: "Costa Rica",
  hon: "Honduras",
  slv: "Salvador",
  gua: "Guatemala",
  jam: "Jamaïque",
  jpn: "Japon",
  chn: "Chine",
  aus: "Australie",
  ksa: "Arabie saoudite",
  ind: "Inde",
  idn: "Indonésie",
  tha: "Thaïlande",
  mys: "Malaisie",
  sgp: "Singapour",
  rsa: "Afrique du Sud",
  gha: "Ghana",
  nga: "Nigeria",
  ken: "Kenya",
  uga: "Ouganda",
  zim: "Zimbabwe",
};

export function countryForLeagueCode(leagueCode: string): string | null {
  const prefix = leagueCode.split(".")[0]?.toLowerCase() ?? "";
  return COUNTRY_BY_PREFIX[prefix] ?? null;
}

export function resolveCompetitionRef(
  leagueCode: string,
  fallbackName?: string | null,
): StudioCompetitionRef {
  if (leagueCode === "ufc") {
    return {
      id: "ufc",
      name: fallbackName?.trim() || "UFC",
      shortName: "UFC",
      country: null,
      region: "international",
      logo: null,
    };
  }
  const def: LeagueDef | undefined = getLeague(leagueCode);
  return {
    id: leagueCode,
    name: def?.name ?? fallbackName?.trim() ?? leagueCode,
    shortName: def?.shortName ?? leagueCode.toUpperCase(),
    country: countryForLeagueCode(leagueCode),
    region: def?.region ?? "international",
    logo: null,
  };
}

export function buildCompetitionsCatalog(
  countsByKey: Map<string, number> | null,
): StudioCompetition[] {
  const footList: StudioCompetition[] = LEAGUES.map((l) => ({
    id: l.code,
    name: l.name,
    shortName: l.shortName,
    sport: "foot",
    country: countryForLeagueCode(l.code),
    region: l.region,
    logo: null,
    priority: l.priority,
    activeFixturesCount: countsByKey ? (countsByKey.get(`foot:${l.code}`) ?? 0) : null,
  }));

  const mmaEntry: StudioCompetition = {
    id: "ufc",
    name: "UFC",
    shortName: "UFC",
    sport: "mma",
    country: null,
    region: "international",
    logo: null,
    priority: 1,
    activeFixturesCount: countsByKey ? (countsByKey.get("mma:ufc") ?? 0) : null,
  };

  return [...footList, mmaEntry];
}

/* ------------------------------------------------------------------ */
/* Helpers communs de normalisation                                    */
/* ------------------------------------------------------------------ */

export interface StudioFixtureRow {
  id: string;
  sport: string;
  leagueCode: string;
  kickoff: string;
  status: string;
  data: unknown;
  predQuick: unknown;
  predFull?: unknown;
  engineVersion: string;
  oddsStamp: string | null;
  computedAt: Date;
}

function normalizeSport(sport: string): StudioSport {
  return sport === "mma" ? "mma" : "foot";
}

function normalizeStatus(status: string): StudioMatchStatus {
  if (status === "in" || status === "post") return status;
  return "pre";
}

export function currentEngineVersionFor(sport: StudioSport): string {
  return sport === "mma" ? MODEL_VERSION : FOOT_PARAMS_VERSION;
}

function mapEngineInfo(row: StudioFixtureRow): StudioEngineInfo {
  const sport = normalizeSport(row.sport);
  const currentVersion = currentEngineVersionFor(sport);
  return {
    version: row.engineVersion,
    currentVersion,
    isCurrent: row.engineVersion === currentVersion,
    computedAt:
      row.computedAt instanceof Date
        ? row.computedAt.toISOString()
        : new Date(row.computedAt).toISOString(),
    oddsStamp: row.oddsStamp ?? null,
  };
}

function mapRecommendedBet(b: RecommendedBet): StudioRecommendedBet {
  return {
    market: b.market,
    pick: b.pick,
    prob: b.prob,
    note: b.note,
    odds: b.odds ?? null,
    ev: b.ev ?? null,
    oddsSource: b.oddsSource ?? null,
  };
}

function mapOddsSummaryFromLight(light: LightMatch | null): StudioOddsSummary | null {
  if (!light) return null;
  return {
    hasOdds: Boolean(light.hasOdds),
    provider: light.oddsProvider ?? null,
    overUnderLine: light.ouLine ?? null,
    moneyline: {
      home: light.mlHome ?? null,
      draw: light.mlDraw ?? null,
      away: light.mlAway ?? null,
    },
  };
}

function mapFootQuickPred(raw: unknown): StudioFootQuickPrediction | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as QuickPred;
  if (!q.probs || typeof q.confidence !== "number") return null;
  return {
    available: true,
    probs: q.probs,
    expectedGoals: q.lambda ?? null,
    confidence: q.confidence,
    confidenceLabel: q.confidenceLabel,
    recommendedBets: Array.isArray(q.recommendedBets)
      ? q.recommendedBets.map(mapRecommendedBet)
      : [],
    overUnder: Array.isArray(q.overUnder) ? q.overUnder : [],
    btts: q.btts,
    topScores: Array.isArray(q.topScores) ? q.topScores : [],
    valueBetsCount: typeof q.valueBetsCount === "number" ? q.valueBetsCount : 0,
    ouOdds: q.ouOdds ?? null,
    firstGoal: q.firstGoal ?? null,
  };
}

function mapMmaQuickPred(raw: unknown): StudioMmaQuickPrediction | null {
  if (!raw || typeof raw !== "object") return null;
  const q = raw as MmaQuickPred;
  if (typeof q.available !== "boolean" || !q.probs) return null;
  return {
    available: q.available,
    favorite: q.favorite ?? null,
    probs: q.probs,
    level: q.level,
    basis: q.basis,
    confidence: q.confidence,
    confidenceLabel: q.confidenceLabel,
  };
}

function mapLineupTeam(team: TeamLineup | null | undefined): StudioFootTeamLineup | null {
  if (!team) return null;
  return {
    teamId: team.teamId,
    teamName: team.teamName,
    formation: team.formation ?? null,
    source: team.source,
    referenceMatchLabel: team.referenceMatchLabel ?? null,
    referenceMatchDate: team.referenceMatchDate ?? null,
    starters: Array.isArray(team.starters)
      ? team.starters.map((p) => ({
          id: p.id ?? null,
          name: p.name,
          shortName: p.shortName,
          jersey: p.jersey ?? null,
          position: p.position ?? null,
          formationPlace: p.formationPlace ?? null,
          headshot: p.headshot ?? null,
          starter: Boolean(p.starter),
          subbedIn: Boolean(p.subbedIn),
          subbedOut: Boolean(p.subbedOut),
          stats: p.stats ?? null,
        }))
      : [],
    subs: Array.isArray(team.subs)
      ? team.subs.map((p) => ({
          id: p.id ?? null,
          name: p.name,
          shortName: p.shortName,
          jersey: p.jersey ?? null,
          position: p.position ?? null,
          formationPlace: p.formationPlace ?? null,
          headshot: p.headshot ?? null,
          starter: Boolean(p.starter),
          subbedIn: Boolean(p.subbedIn),
          subbedOut: Boolean(p.subbedOut),
          stats: p.stats ?? null,
        }))
      : [],
  };
}

function mapInjuries(list: EspnInjury[] | undefined): StudioFootInjury[] {
  if (!Array.isArray(list)) return [];
  return list.map((i) => ({
    teamId: i.teamId,
    athleteId: i.athleteId ?? null,
    playerName: i.playerName,
    position: i.position ?? null,
    status: i.status ?? null,
    detail: i.detail ?? null,
    date: i.date ?? null,
  }));
}

function mapFootFullAnalysis(raw: unknown): StudioFootFullAnalysis | null {
  if (!raw || typeof raw !== "object") return null;
  const full = raw as AnalyzeResult;
  if (!full.prediction) return null;

  const lineupsRaw: MatchLineups | null | undefined = full.lineups;
  const hasLineups = Boolean(
    lineupsRaw &&
      ((lineupsRaw.home && lineupsRaw.home.source !== "unavailable") ||
        (lineupsRaw.away && lineupsRaw.away.source !== "unavailable")),
  );

  const homeInj = mapInjuries(full.teamInjuries?.home);
  const awayInj = mapInjuries(full.teamInjuries?.away);
  const hasInjuries = Boolean(full.teamInjuries);

  const h2hMatches = Array.isArray(full.h2h) ? full.h2h : [];
  const p = full.prediction;

  return {
    available: true,
    contextMode: full.contextMode ?? "full",
    odds: full.odds ?? null,
    prediction: {
      probs: p.probs,
      rawModelProbs: p.raw1x2,
      marketProbs: p.market1x2 ?? null,
      modelComponents: {
        poisson: p.poisson,
        elo: p.elo,
        form: p.form,
      },
      doubleChance: p.doubleChance,
      overUnder: p.overUnder ?? [],
      btts: p.btts,
      rawTotals: p.raw,
      topScores: p.topScores ?? [],
      firstGoalTiming: p.firstGoalTiming ?? [],
      firstGoalHeadline: p.firstGoalHeadline,
      firstToScore: p.firstToScore,
      handicap: p.handicap,
      teamTotals: p.teamTotals,
      expectedGoals: p.lambda,
      expectedGoalsCalibrated: p.lambdaCalibrated ?? null,
      confidence: p.confidence,
      confidenceLabel: p.confidenceLabel,
      valueBets: Array.isArray(p.valueBets) ? p.valueBets : [],
      oddsMovement: p.oddsMovement ?? null,
      recommendedBets: Array.isArray(p.recommendedBets)
        ? p.recommendedBets.map(mapRecommendedBet)
        : [],
      monteCarlo: p.mc ?? null,
    },
    h2h: {
      available: h2hMatches.length > 0,
      summary: full.h2hSummary ?? null,
      matches: h2hMatches,
    },
    context: {
      isDerby: Boolean(full.context?.isDerby),
      derbyLabel: full.context?.derbyLabel ?? null,
      stakesHome: full.context?.stakesHome ?? "Indisponible",
      stakesAway: full.context?.stakesAway ?? "Indisponible",
      weather: full.context?.weather ?? null,
      fatigueNoteHome: full.context?.fatigueNoteHome ?? null,
      fatigueNoteAway: full.context?.fatigueNoteAway ?? null,
      injuriesNoteHome: full.context?.injuriesNoteHome ?? null,
      injuriesNoteAway: full.context?.injuriesNoteAway ?? null,
    },
    lineups: {
      available: hasLineups,
      home: mapLineupTeam(lineupsRaw?.home),
      away: mapLineupTeam(lineupsRaw?.away),
    },
    injuries: {
      available: hasInjuries,
      home: homeInj,
      away: awayInj,
    },
  };
}

function mapMmaFullAnalysis(raw: unknown): StudioMmaFullAnalysis | null {
  if (!raw || typeof raw !== "object") return null;
  const full = raw as MmaFightDetail;
  if (!full.prediction || !full.fight) return null;

  return {
    available: true,
    fight: {
      weightClass: full.fight.weightClass ?? null,
      weightClassShort: full.fight.weightClassShort ?? null,
      rounds: full.fight.rounds ?? null,
      cardSegment: full.fight.cardSegment ?? null,
      winner: full.fight.winner ?? null,
      method: full.fight.method ?? null,
      prospect: Boolean(full.fight.prospect),
    },
    fighterA: full.fighterA as unknown as Record<string, unknown>,
    fighterB: full.fighterB as unknown as Record<string, unknown>,
    prediction: {
      available: full.prediction.available,
      unavailabilityReason: full.prediction.unavailabilityReason ?? null,
      probs: full.prediction.probs,
      favorite: full.prediction.favorite ?? null,
      marginLabel: full.prediction.marginLabel ?? null,
      confidence: full.prediction.confidence,
      confidenceLabel: full.prediction.confidenceLabel,
      dimensionsUsed: full.prediction.dimensionsUsed,
      dimensionsTotal: full.prediction.dimensionsTotal,
      missingDimensions: full.prediction.missingDimensions ?? [],
      method: full.prediction.method ?? null,
      byMethod: full.prediction.byMethod,
      roundFinish: full.prediction.roundFinish ?? [],
      goesToDecision: full.prediction.goesToDecision ?? null,
      totalRoundsExpected: full.prediction.totalRoundsExpected ?? null,
      roundModelNote: full.prediction.roundModelNote,
      recommendedBets: full.prediction.recommendedBets ?? [],
      keyFactors: full.prediction.keyFactors ?? [],
      watchOuts: full.prediction.watchOuts ?? [],
      modelVersion: full.prediction.modelVersion,
      notes: full.prediction.notes ?? [],
    },
    h2h: Array.isArray(full.h2h) ? full.h2h : [],
    dimensions: Array.isArray(full.dimensions) ? full.dimensions : [],
    limitations: Array.isArray(full.limitations) ? full.limitations : [],
  };
}

/* ------------------------------------------------------------------ */
/* Mapper liste : GET /api/studio/v1/matches                           */
/* ------------------------------------------------------------------ */

export function mapMatchListItem(
  row: StudioFixtureRow,
  includeAnalysis: boolean,
): StudioMatchListItem {
  const sport = normalizeSport(row.sport);
  const status = normalizeStatus(row.status);
  const engine = mapEngineInfo(row);

  if (sport === "foot") {
    const light = (row.data ?? null) as LightMatch | null;
    const homeName = light?.home?.name ?? "Équipe domicile";
    const awayName = light?.away?.name ?? "Équipe extérieur";
    const homeTeam: StudioTeamSummary = {
      id: light?.home?.id ?? "",
      name: homeName,
      shortName: light?.home?.shortName ?? homeName,
      logo: resolveTeamLogoPath(light?.home?.logo, homeName),
      score: light?.home?.score ?? null,
      form: light?.home?.form ?? null,
      record: light?.home?.record ?? null,
    };
    const awayTeam: StudioTeamSummary = {
      id: light?.away?.id ?? "",
      name: awayName,
      shortName: light?.away?.shortName ?? awayName,
      logo: resolveTeamLogoPath(light?.away?.logo, awayName),
      score: light?.away?.score ?? null,
      form: light?.away?.form ?? null,
      record: light?.away?.record ?? null,
    };

    return {
      id: row.id,
      externalId: light?.id ?? row.id.split(":").pop() ?? row.id,
      sport: "foot",
      title: `${homeName} vs ${awayName}`,
      competition: resolveCompetitionRef(row.leagueCode, light?.leagueName),
      kickoff: row.kickoff,
      status,
      statusDetail: light?.statusDetail ? light.statusDetail : null,
      venue: light?.venue ?? null,
      teams: { home: homeTeam, away: awayTeam },
      fighters: null,
      odds: mapOddsSummaryFromLight(light),
      engine,
      prediction: mapFootQuickPred(row.predQuick),
      analysis: includeAnalysis ? mapFootFullAnalysis(row.predFull) : null,
    };
  }

  /* MMA */
  const fight = (row.data ?? null) as MmaFight | null;
  const nameA = fight?.fighterA?.name ?? "Combattant A";
  const nameB = fight?.fighterB?.name ?? "Combattant B";
  const fighterA: StudioFighterSummary = {
    id: fight?.fighterA?.id ?? "",
    espnAthleteId: fight?.fighterA?.espnAthleteId ?? "",
    name: nameA,
    shortName: fight?.fighterA?.shortName ?? nameA,
    headshotUrl: fight?.fighterA?.headshotUrl ?? null,
    flagUrl: fight?.fighterA?.flagUrl ?? null,
    record: fight?.fighterA?.record ?? { wins: null, losses: null, draws: null },
    form: fight?.fighterA?.form ?? null,
    isWinner: fight?.fighterA?.isWinner ?? null,
  };
  const fighterB: StudioFighterSummary = {
    id: fight?.fighterB?.id ?? "",
    espnAthleteId: fight?.fighterB?.espnAthleteId ?? "",
    name: nameB,
    shortName: fight?.fighterB?.shortName ?? nameB,
    headshotUrl: fight?.fighterB?.headshotUrl ?? null,
    flagUrl: fight?.fighterB?.flagUrl ?? null,
    record: fight?.fighterB?.record ?? { wins: null, losses: null, draws: null },
    form: fight?.fighterB?.form ?? null,
    isWinner: fight?.fighterB?.isWinner ?? null,
  };

  return {
    id: row.id,
    externalId: fight?.id ?? row.id.split(":").pop() ?? row.id,
    sport: "mma",
    title: `${nameA} vs ${nameB}`,
    competition: resolveCompetitionRef(row.leagueCode, fight?.eventName ?? fight?.org),
    kickoff: row.kickoff,
    status,
    statusDetail: fight?.statusDetail ? fight.statusDetail : null,
    venue: fight?.venue ?? null,
    teams: null,
    fighters: { a: fighterA, b: fighterB },
    odds: null,
    engine,
    prediction: mapMmaQuickPred(row.predQuick),
    analysis: includeAnalysis ? mapMmaFullAnalysis(row.predFull) : null,
  };
}

/* ------------------------------------------------------------------ */
/* Mapper dossier complet : GET /api/studio/v1/matches/[id]            */
/* ------------------------------------------------------------------ */

function mapFootTeamDetail(
  summary: StudioTeamSummary,
  analysisTeam: TeamAnalysis | undefined,
): StudioFootTeamDetail {
  return {
    ...summary,
    logo: resolveTeamLogoPath(analysisTeam?.logo ?? summary.logo, summary.name),
    elo: analysisTeam ? analysisTeam.elo : null,
    ranking: analysisTeam
      ? {
          rank: analysisTeam.rank,
          points: analysisTeam.points,
          gamesPlayed: analysisTeam.gamesPlayed,
          gamesHome: analysisTeam.gamesHome ?? null,
          gamesAway: analysisTeam.gamesAway ?? null,
        }
      : null,
    recentForm: {
      summary: summary.form,
      formScore: analysisTeam ? analysisTeam.formScore : null,
      matches: Array.isArray(analysisTeam?.form) ? analysisTeam.form : [],
    },
    stats: analysisTeam
      ? {
          goalsForPerMatch: analysisTeam.goalsForPerMatch,
          goalsAgainstPerMatch: analysisTeam.goalsAgainstPerMatch,
          goalsForHome: analysisTeam.goalsForHome,
          goalsAgainstHome: analysisTeam.goalsAgainstHome,
          goalsForAway: analysisTeam.goalsForAway,
          goalsAgainstAway: analysisTeam.goalsAgainstAway,
          cleanSheetsPct: analysisTeam.cleanSheetsPct,
          failedToScorePct: analysisTeam.failedToScorePct,
          fatigueDaysSinceLast: analysisTeam.fatigueDaysSinceLast,
          matchesLast14Days: analysisTeam.matchesLast14Days,
          injuriesCount: analysisTeam.injuriesCount,
          injuriesKey: analysisTeam.injuriesKey,
        }
      : null,
  };
}

export function mapMatchDetail(row: StudioFixtureRow): StudioMatchDetailResponse {
  const sport = normalizeSport(row.sport);
  const status = normalizeStatus(row.status);
  const engine = mapEngineInfo(row);

  if (sport === "foot") {
    const light = (row.data ?? null) as LightMatch | null;
    const fullRaw = (row.predFull ?? null) as AnalyzeResult | null;
    const analysis = mapFootFullAnalysis(fullRaw);
    const quickPrediction = mapFootQuickPred(row.predQuick);

    const homeName = fullRaw?.home?.name ?? light?.home?.name ?? "Équipe domicile";
    const awayName = fullRaw?.away?.name ?? light?.away?.name ?? "Équipe extérieur";

    const homeSummary: StudioTeamSummary = {
      id: fullRaw?.home?.id ?? light?.home?.id ?? "",
      name: homeName,
      shortName: light?.home?.shortName ?? homeName,
      logo: resolveTeamLogoPath(fullRaw?.home?.logo ?? light?.home?.logo, homeName),
      score: fullRaw?.homeScore ?? light?.home?.score ?? null,
      form: light?.home?.form ?? null,
      record: light?.home?.record ?? null,
    };

    const awaySummary: StudioTeamSummary = {
      id: fullRaw?.away?.id ?? light?.away?.id ?? "",
      name: awayName,
      shortName: light?.away?.shortName ?? awayName,
      logo: resolveTeamLogoPath(fullRaw?.away?.logo ?? light?.away?.logo, awayName),
      score: fullRaw?.awayScore ?? light?.away?.score ?? null,
      form: light?.away?.form ?? null,
      record: light?.away?.record ?? null,
    };

    const odds = mapOddsSummaryFromLight(light);
    const h2h: StudioFootH2H | null = analysis?.h2h ?? null;

    return {
      match: {
        id: row.id,
        externalId: fullRaw?.matchId ?? light?.id ?? row.id.split(":").pop() ?? row.id,
        sport: "foot",
        title: `${homeName} vs ${awayName}`,
        competition: resolveCompetitionRef(
          row.leagueCode,
          fullRaw?.leagueName ?? light?.leagueName,
        ),
        kickoff: row.kickoff,
        status,
        statusDetail: fullRaw?.statusDetail || light?.statusDetail || null,
        score: {
          home: fullRaw?.homeScore ?? light?.home?.score ?? null,
          away: fullRaw?.awayScore ?? light?.away?.score ?? null,
        },
        venue: fullRaw?.venue ?? light?.venue ?? null,
        odds,
        engine,
        teams: {
          home: mapFootTeamDetail(homeSummary, fullRaw?.home),
          away: mapFootTeamDetail(awaySummary, fullRaw?.away),
        },
        fighters: null,
        quickPrediction,
        analysis,
        availability: {
          hasQuickPrediction: quickPrediction !== null,
          hasFullAnalysis: analysis !== null,
          hasLineups: Boolean(analysis?.lineups.available),
          hasInjuries: Boolean(
            analysis?.injuries.available &&
              (analysis.injuries.home.length > 0 || analysis.injuries.away.length > 0),
          ),
          hasH2H: Boolean(h2h?.available),
          hasOdds: Boolean(analysis?.odds?.hasOdds || odds?.hasOdds),
        },
      },
      meta: {
        generatedAt: new Date().toISOString(),
      },
    };
  }

  /* MMA */
  const fight = (row.data ?? null) as MmaFight | null;
  const fullRaw = (row.predFull ?? null) as MmaFightDetail | null;
  const analysis = mapMmaFullAnalysis(fullRaw);
  const quickPrediction = mapMmaQuickPred(row.predQuick);

  const nameA = fullRaw?.fighterA?.name ?? fight?.fighterA?.name ?? "Combattant A";
  const nameB = fullRaw?.fighterB?.name ?? fight?.fighterB?.name ?? "Combattant B";

  return {
    match: {
      id: row.id,
      externalId: fullRaw?.fightId ?? fight?.id ?? row.id.split(":").pop() ?? row.id,
      sport: "mma",
      title: `${nameA} vs ${nameB}`,
      competition: resolveCompetitionRef(row.leagueCode, fight?.eventName ?? fight?.org),
      kickoff: row.kickoff,
      status,
      statusDetail: fullRaw?.fight?.statusDetail ?? fight?.statusDetail ?? null,
      score: null,
      venue: fullRaw?.fight?.venue ?? fight?.venue ?? null,
      odds: null,
      engine,
      teams: null,
      fighters: {
        a: {
          id: fight?.fighterA?.id ?? fullRaw?.fighterA?.id ?? "",
          espnAthleteId:
            fight?.fighterA?.espnAthleteId ?? fullRaw?.fighterA?.espnAthleteId ?? "",
          name: nameA,
          shortName: fight?.fighterA?.shortName ?? fullRaw?.fighterA?.shortName ?? nameA,
          headshotUrl:
            fight?.fighterA?.headshotUrl ?? fullRaw?.fighterA?.headshotUrl ?? null,
          flagUrl: fight?.fighterA?.flagUrl ?? fullRaw?.fighterA?.flagUrl ?? null,
          record: fight?.fighterA?.record ??
            fullRaw?.fighterA?.record ?? { wins: null, losses: null, draws: null },
          form: fight?.fighterA?.form ?? fullRaw?.fighterA?.form ?? null,
          isWinner: fight?.fighterA?.isWinner ?? null,
        },
        b: {
          id: fight?.fighterB?.id ?? fullRaw?.fighterB?.id ?? "",
          espnAthleteId:
            fight?.fighterB?.espnAthleteId ?? fullRaw?.fighterB?.espnAthleteId ?? "",
          name: nameB,
          shortName: fight?.fighterB?.shortName ?? fullRaw?.fighterB?.shortName ?? nameB,
          headshotUrl:
            fight?.fighterB?.headshotUrl ?? fullRaw?.fighterB?.headshotUrl ?? null,
          flagUrl: fight?.fighterB?.flagUrl ?? fullRaw?.fighterB?.flagUrl ?? null,
          record: fight?.fighterB?.record ??
            fullRaw?.fighterB?.record ?? { wins: null, losses: null, draws: null },
          form: fight?.fighterB?.form ?? fullRaw?.fighterB?.form ?? null,
          isWinner: fight?.fighterB?.isWinner ?? null,
        },
      },
      quickPrediction,
      analysis,
      availability: {
        hasQuickPrediction: quickPrediction !== null,
        hasFullAnalysis: analysis !== null,
        hasLineups: false,
        hasInjuries: false,
        hasH2H: Boolean(analysis && analysis.h2h.length > 0),
        hasOdds: false,
      },
    },
    meta: {
      generatedAt: new Date().toISOString(),
    },
  };
}
