/**
 * VOLTRIX STUDIO API v1 — Contrats de sortie normalisés.
 *
 * Ces types définissent le schéma JSON public consommé par les agents
 * externes (ex. VOLTRIX VIDEO STUDIO). Aucun objet Prisma brut ni donnée
 * interne de connexion n'est exposé. Toute donnée absente est `null`
 * (ou explicitement marquée `available: false`) : aucune valeur inventée.
 */

export type StudioSport = "foot" | "mma";
export type StudioMatchStatus = "pre" | "in" | "post";

/* ------------------------------------------------------------------ */
/* Réponse erreur standardisée                                         */
/* ------------------------------------------------------------------ */

export interface StudioErrorResponse {
  error: {
    code: string;
    message: string;
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/studio/v1/competitions                                     */
/* ------------------------------------------------------------------ */

export interface StudioCompetition {
  id: string;
  name: string;
  shortName: string;
  sport: StudioSport;
  country: string | null;
  region: string;
  logo: string | null;
  priority: number;
  activeFixturesCount: number | null;
}

export interface StudioCompetitionsResponse {
  competitions: StudioCompetition[];
  meta: {
    total: number;
    dbCountsAvailable: boolean;
    generatedAt: string;
  };
}

/* ------------------------------------------------------------------ */
/* Blocs communs Match / Équipe / Pronostic                            */
/* ------------------------------------------------------------------ */

export interface StudioCompetitionRef {
  id: string;
  name: string;
  shortName: string;
  country: string | null;
  region: string;
  logo: string | null;
}

export interface StudioVenue {
  name: string | null;
  city: string | null;
  country: string | null;
}

export interface StudioEngineInfo {
  version: string;
  currentVersion: string;
  isCurrent: boolean;
  computedAt: string;
  oddsStamp: string | null;
}

export interface StudioTeamSummary {
  id: string;
  name: string;
  shortName: string;
  logo: string | null;
  score: number | null;
  form: string | null;
  record: string | null;
}

export interface StudioFighterSummary {
  id: string;
  espnAthleteId: string;
  name: string;
  shortName: string;
  headshotUrl: string | null;
  flagUrl: string | null;
  record: {
    wins: number | null;
    losses: number | null;
    draws: number | null;
  };
  form: string | null;
  isWinner: boolean | null;
}

export interface StudioRecommendedBet {
  market: string;
  pick: string;
  prob: number;
  note: string;
  odds: number | null;
  ev: number | null;
  oddsSource: "bookmaker" | "equitable" | null;
}

export interface StudioOddsSummary {
  hasOdds: boolean;
  provider: string | null;
  overUnderLine: number | null;
  moneyline: {
    home: number | null;
    draw: number | null;
    away: number | null;
  };
}

export interface StudioFootQuickPrediction {
  available: true;
  probs: { home: number; draw: number; away: number };
  expectedGoals: { home: number; away: number; total: number } | null;
  confidence: number;
  confidenceLabel: string;
  recommendedBets: StudioRecommendedBet[];
  overUnder: Array<{ line: number; over: number; under: number }>;
  btts: { yes: number; no: number };
  topScores: Array<{ score: string; prob: number }>;
  valueBetsCount: number;
  ouOdds: { line: number | null; over: number | null; under: number | null } | null;
  firstGoal: {
    expectedMinute: number | null;
    windows: number[];
    noGoal: number;
  } | null;
}

export interface StudioMmaQuickPrediction {
  available: boolean;
  favorite: "A" | "B" | null;
  probs: { a: number; b: number };
  level: "avantage net" | "avantage léger" | "indécis";
  basis: string;
  confidence: number;
  confidenceLabel: string;
}

/* ------------------------------------------------------------------ */
/* Dossier complet d'un match (football & MMA)                         */
/* ------------------------------------------------------------------ */

export interface StudioFootTeamDetail extends StudioTeamSummary {
  elo: number | null;
  ranking: {
    rank: number | null;
    points: number | null;
    gamesPlayed: number | null;
    gamesHome: number | null;
    gamesAway: number | null;
  } | null;
  recentForm: {
    summary: string | null;
    formScore: number | null;
    matches: Array<{
      result: "W" | "D" | "L";
      opponent: string;
      score: string;
      home: boolean;
      date: string;
    }>;
  };
  stats: {
    goalsForPerMatch: number;
    goalsAgainstPerMatch: number;
    goalsForHome: number;
    goalsAgainstHome: number;
    goalsForAway: number;
    goalsAgainstAway: number;
    cleanSheetsPct: number;
    failedToScorePct: number;
    fatigueDaysSinceLast: number | null;
    matchesLast14Days: number;
    injuriesCount: number;
    injuriesKey: number;
  } | null;
}

export interface StudioFootH2H {
  available: boolean;
  summary: {
    homeWins: number;
    draws: number;
    awayWins: number;
    total: number;
  } | null;
  matches: Array<{
    date: string;
    homeTeam: string;
    awayTeam: string;
    score: string;
    winner: "home" | "away" | "draw";
  }>;
}

export interface StudioFootLineupPlayer {
  id: string | null;
  name: string;
  shortName: string;
  jersey: string | null;
  position: string | null;
  formationPlace: number | null;
  headshot: string | null;
  starter: boolean;
  subbedIn: boolean;
  subbedOut: boolean;
  stats: {
    goals?: number;
    assists?: number;
    yellowCards?: number;
    redCards?: number;
    saves?: number;
  } | null;
}

export interface StudioFootTeamLineup {
  teamId: string;
  teamName: string;
  formation: string | null;
  source: "current" | "previous" | "unavailable";
  referenceMatchLabel: string | null;
  referenceMatchDate: string | null;
  starters: StudioFootLineupPlayer[];
  subs: StudioFootLineupPlayer[];
}

export interface StudioFootInjury {
  teamId: string;
  athleteId: string | null;
  playerName: string;
  position: string | null;
  status: string | null;
  detail: string | null;
  date: string | null;
}

export interface StudioFootFullAnalysis {
  available: true;
  contextMode: "full" | "mix";
  odds: {
    provider: string;
    hasOdds: boolean;
    moneyline: {
      home: { open: number | null; close: number | null };
      draw: { open: number | null; close: number | null };
      away: { open: number | null; close: number | null };
    };
    overUnderLine: number | null;
    total: {
      over: { line: number | null; openOdds: number | null; closeOdds: number | null };
      under: { line: number | null; openOdds: number | null; closeOdds: number | null };
    };
  } | null;
  prediction: {
    probs: { home: number; draw: number; away: number };
    rawModelProbs: { home: number; draw: number; away: number };
    marketProbs: { home: number; draw: number; away: number } | null;
    modelComponents: {
      poisson: { home: number; draw: number; away: number };
      elo: { home: number; draw: number; away: number };
      form: { home: number; draw: number; away: number };
    };
    doubleChance: {
      p1x: number;
      p12: number;
      px2: number;
      odds1x: number;
      odds12: number;
      oddsX2: number;
      source: "bookmaker" | "equitable";
    };
    overUnder: Array<{ line: number; over: number; under: number }>;
    btts: { yes: number; no: number };
    rawTotals: {
      overUnder: Array<{ line: number; over: number; under: number }>;
      btts: { yes: number; no: number };
    };
    topScores: Array<{ score: string; prob: number }>;
    firstGoalTiming: Array<{
      window: string;
      label: string;
      prob: number;
      basis: "equipes" | "ligue";
      sampleMatches: number;
    }>;
    firstGoalHeadline: {
      expectedMinute: number | null;
      bestWindow: number;
      medianWindow: number | null;
      bestWindowProb: number;
      noGoalProb: number;
      homeMedianMinute: number | null;
      awayMedianMinute: number | null;
      basis: "equipes" | "ligue";
      sampleMatches: number;
      lambdaScale: number;
    };
    firstToScore: { home: number; away: number; noGoal: number };
    handicap: {
      dnb: { home: number; away: number; oddsHome: number; oddsAway: number };
      ah: Array<{
        line: number;
        label: string;
        home: number;
        away: number;
        oddsHome: number;
        oddsAway: number;
      }>;
    };
    teamTotals: {
      home: Array<{
        line: number;
        over: number;
        under: number;
        oddsOver: number;
        oddsUnder: number;
      }>;
      away: Array<{
        line: number;
        over: number;
        under: number;
        oddsOver: number;
        oddsUnder: number;
      }>;
    };
    expectedGoals: { home: number; away: number; total: number };
    expectedGoalsCalibrated: { home: number; away: number; total: number } | null;
    confidence: number;
    confidenceLabel: string;
    valueBets: Array<{
      market: string;
      pick: string;
      code: string;
      modelProb: number;
      odds: number;
      edge: number;
      kelly: number;
    }>;
    oddsMovement: string | null;
    recommendedBets: StudioRecommendedBet[];
    monteCarlo: {
      model: "bivariate-poisson";
      rho: number;
      lambda3: number;
      iterations: number;
      seed: number;
      agreement: number;
      medianGoals: number;
      totalGoalsHist: number[];
      winToNil: { home: number; away: number };
    } | null;
  };
  h2h: StudioFootH2H;
  context: {
    isDerby: boolean;
    derbyLabel: string | null;
    stakesHome: string;
    stakesAway: string;
    weather: {
      description: string;
      tempC: number;
      windKmh: number;
      precipitationMm: number;
      impact: string;
    } | null;
    fatigueNoteHome: string | null;
    fatigueNoteAway: string | null;
    injuriesNoteHome: string | null;
    injuriesNoteAway: string | null;
  };
  lineups: {
    available: boolean;
    home: StudioFootTeamLineup | null;
    away: StudioFootTeamLineup | null;
  };
  injuries: {
    available: boolean;
    home: StudioFootInjury[];
    away: StudioFootInjury[];
  };
}

export interface StudioMmaFullAnalysis {
  available: true;
  fight: {
    weightClass: string | null;
    weightClassShort: string | null;
    rounds: number | null;
    cardSegment: string | null;
    winner: "A" | "B" | null;
    method: string | null;
    prospect: boolean;
  };
  fighterA: Record<string, unknown>;
  fighterB: Record<string, unknown>;
  prediction: {
    available: boolean;
    unavailabilityReason: string | null;
    probs: { a: number; b: number };
    favorite: "A" | "B" | null;
    marginLabel: string | null;
    confidence: number;
    confidenceLabel: string;
    dimensionsUsed: number;
    dimensionsTotal: number;
    missingDimensions: string[];
    method: {
      label: "KO/TKO" | "Soumission" | "Décision";
      share: number | null;
      detail: string;
    } | null;
    byMethod: {
      a: { ko: number | null; sub: number | null; dec: number | null };
      b: { ko: number | null; sub: number | null; dec: number | null };
    };
    roundFinish: Array<{ round: number; prob: number }>;
    goesToDecision: number | null;
    totalRoundsExpected: number | null;
    roundModelNote: string;
    recommendedBets: Array<{ market: string; pick: string; prob: number; note: string }>;
    keyFactors: Array<{ title: string; text: string }>;
    watchOuts: Array<{ title: string; text: string }>;
    modelVersion: string;
    notes: string[];
  };
  h2h: Array<{
    date: string;
    event: string;
    winner: string;
    method: string | null;
  }>;
  dimensions: Array<{
    key: string;
    label: string;
    scoreA: number | null;
    scoreB: number | null;
    advantage: "A" | "B" | "=" | null;
    detail: string;
    basis: string;
    available: boolean;
  }>;
  limitations: string[];
}

/* ------------------------------------------------------------------ */
/* GET /api/studio/v1/matches                                          */
/* ------------------------------------------------------------------ */

export interface StudioMatchListItem {
  id: string;
  externalId: string;
  sport: StudioSport;
  title: string;
  competition: StudioCompetitionRef;
  kickoff: string;
  status: StudioMatchStatus;
  statusDetail: string | null;
  venue: StudioVenue | null;
  teams: {
    home: StudioTeamSummary;
    away: StudioTeamSummary;
  } | null;
  fighters: {
    a: StudioFighterSummary;
    b: StudioFighterSummary;
  } | null;
  odds: StudioOddsSummary | null;
  engine: StudioEngineInfo;
  prediction: StudioFootQuickPrediction | StudioMmaQuickPrediction | null;
  analysis: StudioFootFullAnalysis | StudioMmaFullAnalysis | null;
}

export interface StudioMatchesResponse {
  matches: StudioMatchListItem[];
  meta: {
    date: string;
    totalMatching: number;
    returned: number;
    limit: number;
    filters: {
      competition: string[] | null;
      sport: StudioSport | null;
      status: StudioMatchStatus[] | null;
      minConfidence: number | null;
      onlyWithPrediction: boolean;
      onlyCurrentEngine: boolean;
      includeAnalysis: boolean;
    };
    currentEngines: {
      foot: string;
      mma: string;
    };
    generatedAt: string;
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/studio/v1/matches/[id]                                     */
/* ------------------------------------------------------------------ */

export interface StudioMatchDetailResponse {
  match: {
    id: string;
    externalId: string;
    sport: StudioSport;
    title: string;
    competition: StudioCompetitionRef;
    kickoff: string;
    status: StudioMatchStatus;
    statusDetail: string | null;
    score: { home: number | null; away: number | null } | null;
    venue: StudioVenue | null;
    odds: StudioOddsSummary | null;
    engine: StudioEngineInfo;
    teams: {
      home: StudioFootTeamDetail;
      away: StudioFootTeamDetail;
    } | null;
    fighters: {
      a: StudioFighterSummary;
      b: StudioFighterSummary;
    } | null;
    quickPrediction: StudioFootQuickPrediction | StudioMmaQuickPrediction | null;
    analysis: StudioFootFullAnalysis | StudioMmaFullAnalysis | null;
    availability: {
      hasQuickPrediction: boolean;
      hasFullAnalysis: boolean;
      hasLineups: boolean;
      hasInjuries: boolean;
      hasH2H: boolean;
      hasOdds: boolean;
    };
  };
  meta: {
    generatedAt: string;
  };
}
