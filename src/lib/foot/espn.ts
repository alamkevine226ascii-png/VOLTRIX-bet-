"use client";

/* ============================================================
   VOLTRIX app — Adaptateur ESPN football (100 % navigateur)
   Portage client du dépôt VOLTRIX-bet (src/lib/espn.ts) :
   mêmes endpoints, mêmes mappages, mêmes TTL — mais appelés
   directement depuis le téléphone, sans serveur ni base de
   données (les endpoints publics ESPN ont un CORS ouvert).
   Cache + file de concurrence : réutilisés depuis src/lib/mma/espn.ts.
   ============================================================ */

import { espnFetch, mapLimited } from "../mma/espn";
import { isValidLeagueCode } from "./leagues";

/* Base ESPN — par défaut appelée DIRECTEMENT depuis le navigateur (CORS
   ouvert). Réseau verrouillé ? Voir NEXT_PUBLIC_ESPN_SITE_BASE + rewrites
   next.config.ts. */
const SITE_BASE = process.env.NEXT_PUBLIC_ESPN_SITE_BASE ?? "https://site.api.espn.com";
const SITEWEB_BASE = process.env.NEXT_PUBLIC_ESPN_SITEWEB_BASE ?? "https://site.web.api.espn.com";

const SITE = `${SITE_BASE}/apis/site/v2/sports/soccer`;
const SITEWEB = `${SITEWEB_BASE}/apis/common/v3/sports/soccer`;

export { SITE, SITEWEB };

const TTL_SUMMARY_PRE = 2 * 60 * 1000; // 2 min avant match (les compos tombent ~1h avant)
const TTL_SUMMARY_LIVE = 60 * 1000; // 1 min en direct
const TTL_SUMMARY_POST = 6 * 60 * 60 * 1000; // 6 h (même TTL que first-goal.ts)
const TTL_PLAYER_DETAIL = 60 * 60 * 1000; // 1 h

const TTL_SCOREBOARD_PRE = 10 * 60 * 1000; // 10 min — journée passée ou future
const TTL_SCOREBOARD_DAY = 60 * 1000; // 1 min — journée en cours (scores live frais)
const TTL_TEAM_SCHEDULE = 3 * 60 * 60 * 1000; // 3 h
const TTL_STANDINGS = 3 * 60 * 60 * 1000; // 3 h
const TTL_INJURIES = 6 * 60 * 60 * 1000; // 6 h

// ---------- Types publics (mêmes formes que le dépôt) ----------

export interface EspnTeam {
  id: string;
  name: string;
  displayName: string;
  shortDisplayName: string;
  abbreviation: string;
  logo: string | null;
}

export interface EspnCompetitor {
  homeAway: "home" | "away";
  team: EspnTeam;
  score: number | null;
  winner: boolean | null;
  form: string | null; // ex "WWDLW"
  recordSummary: string | null;
}

export interface EspnOdds {
  provider: string;
  overUnderLine: number | null;
  moneyline: {
    home: { open: number | null; close: number | null };
    draw: { open: number | null; close: number | null };
    away: { open: number | null; close: number | null };
  };
  total: {
    over: { line: number | null; openOdds: number | null; closeOdds: number | null };
    under: { line: number | null; openOdds: number | null; closeOdds: number | null };
  };
  hasOdds: boolean;
}

export interface EspnEvent {
  id: string;
  date: string; // ISO
  name: string;
  shortName: string;
  status: "pre" | "in" | "post";
  statusDetail: string;
  completed: boolean;
  venue: { name: string | null; city: string | null; country: string | null };
  home: EspnCompetitor | null;
  away: EspnCompetitor | null;
  odds: EspnOdds | null;
}

export interface EspnScoreboard {
  leagueCode: string;
  leagueName: string;
  seasonYear: number | null;
  events: EspnEvent[];
}

export interface EspnScheduleGame {
  eventId: string;
  date: string;
  opponentId: string;
  opponentName: string;
  homeAway: "home" | "away";
  teamScore: number | null;
  opponentScore: number | null;
  completed: boolean;
  leagueCode: string;
}

export interface EspnStandingsTeam {
  teamId: string;
  teamName: string;
  rank: number | null;
  gamesPlayed: number;
  wins: number;
  ties: number;
  losses: number;
  pointsFor: number; // buts pour
  pointsAgainst: number; // buts contre
  points: number;
}

export interface EspnInjury {
  teamId: string;
  athleteId?: string | null;
  playerName: string;
  position: string | null;
  status: string | null;
  detail?: string | null;
  date?: string | null;
}

export interface LineupPlayer {
  id: string | null;
  name: string;
  shortName: string;
  jersey: string | null;
  position: string | null;
  formationPlace: number | null;
  headshot?: string | null;
  starter: boolean;
  subbedIn: boolean;
  subbedOut: boolean;
  stats?: {
    goals?: number;
    assists?: number;
    yellowCards?: number;
    redCards?: number;
    saves?: number;
  } | null;
}

export interface TeamLineup {
  teamId: string;
  teamName: string;
  formation: string | null;
  starters: LineupPlayer[];
  subs: LineupPlayer[];
  source: "current" | "previous" | "unavailable";
  referenceMatchLabel?: string | null;
  referenceMatchDate?: string | null;
}

export interface MatchLineups {
  home: TeamLineup;
  away: TeamLineup;
  summaryInjuries: EspnInjury[];
}

export interface PlayerRecentMatchStat {
  eventId: string;
  date: string;
  opponent: string;
  opponentLogo: string | null;
  atVs: string;
  score: string;
  result: string;
  leagueName: string;
  appearance: string;
  goals: number | null;
  assists: number | null;
  shots: number | null;
  shotsOnTarget: number | null;
  yellowCards: number | null;
  redCards: number | null;
  saves: number | null;
  goalsConceded: number | null;
  cleanSheet: number | null;
}

export interface PlayerInjuryItem {
  status: string;
  detail: string | null;
  date: string | null;
  source: "profil" | "equipe" | "actu";
}

export interface PlayerDetail {
  id: string;
  name: string;
  position: string | null;
  jersey: string | null;
  age: number | null;
  citizenship: string | null;
  headshot: string | null;
  teamName: string | null;
  seasonStats: Array<{ label: string; value: string }>;
  recentMatches: PlayerRecentMatchStat[];
  injuries: PlayerInjuryItem[];
}

// ---------- Cotes ----------

export function americanToDecimal(american: number | null | undefined): number | null {
  if (american === null || american === undefined || Number.isNaN(american)) return null;
  if (american > 0) return Math.round((1 + american / 100) * 100) / 100;
  if (american < 0) return Math.round((1 + 100 / Math.abs(american)) * 100) / 100;
  return 1.0;
}

function parseAmerican(str: unknown): number | null {
  if (typeof str !== "string") return null;
  const n = parseInt(str.replace(/[+]/, ""), 10);
  if (Number.isNaN(n)) return null;
  return str.trim().startsWith("-") ? -Math.abs(n) : Math.abs(n);
}

function parseLine(line: unknown): number | null {
  if (typeof line !== "string") return null;
  const n = parseFloat(line.replace(/[ouOU]/, ""));
  return Number.isNaN(n) ? null : n;
}

// ---------- Types bruts ESPN ----------

interface RawScoreboard {
  leagues?: Array<{ id?: string; name?: string; abbreviation?: string; season?: { year?: number } }>;
  season?: { year?: number };
  events?: RawEvent[];
}

interface RawEvent {
  id: string;
  date: string;
  name: string;
  shortName: string;
  competitions?: RawCompetition[];
  status?: { type?: { state?: string; description?: string; completed?: boolean; detail?: string } };
}

interface RawCompetition {
  date?: string;
  status?: { type?: { state?: string; description?: string; completed?: boolean; detail?: string } };
  venue?: { fullName?: string; address?: { city?: string; country?: string } };
  competitors?: RawCompetitor[];
  odds?: RawOdds[];
}

interface RawCompetitor {
  homeAway?: string;
  form?: string;
  winner?: boolean;
  score?: { value?: number } | string | number;
  records?: Array<{ summary?: string; type?: string }>;
  team?: {
    id: string;
    displayName?: string;
    shortDisplayName?: string;
    name?: string;
    abbreviation?: string;
    logo?: string;
    logos?: Array<{ href: string; rel?: string[] }>;
  };
}

interface RawOdds {
  provider?: { name?: string };
  overUnder?: number;
  drawOdds?: { moneyLine?: number };
  moneyline?: {
    home?: { open?: { odds?: string }; close?: { odds?: string } };
    draw?: { open?: { odds?: string }; close?: { odds?: string } };
    away?: { open?: { odds?: string }; close?: { odds?: string } };
  };
  total?: {
    over?: { line?: string; open?: { line?: string; odds?: string }; close?: { line?: string; odds?: string } };
    under?: { line?: string; open?: { line?: string; odds?: string }; close?: { line?: string; odds?: string } };
  };
}

function parseScore(score: unknown): number | null {
  if (typeof score === "object" && score !== null && "value" in (score as Record<string, unknown>)) {
    const v = (score as { value?: number }).value;
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  }
  if (typeof score === "number" && Number.isFinite(score)) return score;
  if (typeof score === "string" && score.trim() !== "" && !Number.isNaN(parseInt(score, 10))) {
    return parseInt(score, 10);
  }
  return null;
}

function mapCompetitor(c: RawCompetitor | undefined, side: "home" | "away"): EspnCompetitor | null {
  if (!c?.team) return null;
  const scoreVal = parseScore(c.score);
  const logoArr = c.team.logos ?? [];
  const logo =
    c.team.logo ??
    logoArr.find((l) => l.rel?.includes("default"))?.href ??
    logoArr[0]?.href ??
    null;
  return {
    homeAway: side,
    team: {
      id: c.team.id,
      name: c.team.name ?? c.team.displayName ?? "",
      displayName: c.team.displayName ?? c.team.name ?? "",
      shortDisplayName: c.team.shortDisplayName ?? c.team.abbreviation ?? "",
      abbreviation: c.team.abbreviation ?? "",
      logo,
    },
    score: scoreVal,
    winner: c.winner ?? null,
    form: c.form ?? null,
    recordSummary: c.records?.[0]?.summary ?? null,
  };
}

function mapOdds(raw: RawOdds | undefined): EspnOdds | null {
  if (!raw) return null;
  const ml = raw.moneyline;
  const total = raw.total;
  const hasML = !!(
    ml?.home?.close?.odds ||
    ml?.home?.open?.odds ||
    ml?.away?.close?.odds ||
    ml?.away?.open?.odds ||
    raw.drawOdds?.moneyLine !== undefined ||
    ml?.draw?.close?.odds ||
    ml?.draw?.open?.odds
  );
  const hasTotal = !!(
    total?.over?.close?.line ||
    total?.over?.open?.line ||
    total?.under?.close?.line ||
    total?.under?.open?.line ||
    raw.overUnder !== undefined
  );
  return {
    provider: raw.provider?.name ?? "Bookmaker",
    overUnderLine: raw.overUnder ?? parseLine(total?.over?.close?.line) ?? parseLine(total?.over?.open?.line) ?? null,
    moneyline: {
      home: {
        open: americanToDecimal(parseAmerican(ml?.home?.open?.odds)),
        close: americanToDecimal(parseAmerican(ml?.home?.close?.odds)),
      },
      draw: {
        open: americanToDecimal(parseAmerican(ml?.draw?.open?.odds)),
        close:
          americanToDecimal(parseAmerican(ml?.draw?.close?.odds)) ??
          americanToDecimal(raw.drawOdds?.moneyLine ?? null),
      },
      away: {
        open: americanToDecimal(parseAmerican(ml?.away?.open?.odds)),
        close: americanToDecimal(parseAmerican(ml?.away?.close?.odds)),
      },
    },
    total: {
      over: {
        line: parseLine(total?.over?.close?.line) ?? parseLine(total?.over?.open?.line),
        openOdds: americanToDecimal(parseAmerican(total?.over?.open?.odds)),
        closeOdds: americanToDecimal(parseAmerican(total?.over?.close?.odds)),
      },
      under: {
        line: parseLine(total?.under?.close?.line) ?? parseLine(total?.under?.open?.line),
        openOdds: americanToDecimal(parseAmerican(total?.under?.open?.odds)),
        closeOdds: americanToDecimal(parseAmerican(total?.under?.close?.odds)),
      },
    },
    hasOdds: hasML || hasTotal,
  };
}

// ---------- Scoreboard par ligue ----------

export async function fetchScoreboard(leagueCode: string, dateISO?: string): Promise<EspnScoreboard | null> {
  if (!isValidLeagueCode(leagueCode)) return null;
  const url = dateISO
    ? `${SITE}/${leagueCode}/scoreboard?dates=${dateISO.replace(/-/g, "")}`
    : `${SITE}/${leagueCode}/scoreboard`;
  /* TTL : 60 s pour la JOURNÉE EN COURSE (les scores en direct doivent
     rester frais), 10 min pour toute autre journée (passée : figée ;
     future : quasi stable). Le scan d'une journée au retour dans
     l'App reste ainsi quasi gratuit, sans recalcul du moteur. */
  const isToday = (() => {
    const now = new Date();
    const today = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-${String(now.getUTCDate()).padStart(2, "0")}`;
    return !dateISO || dateISO === today;
  })();
  const ttl = isToday ? TTL_SCOREBOARD_DAY : TTL_SCOREBOARD_PRE;
  const raw = await espnFetch<RawScoreboard>(url, {
    cacheKey: `foot:sb:${leagueCode}:${dateISO ?? "today"}`,
    ttlMs: ttl,
  }).catch(() => null);
  if (!raw) return null;

  const events: EspnEvent[] = (raw.events ?? []).map((ev) => {
    const comp = ev.competitions?.[0];
    const competitors = comp?.competitors ?? [];
    const homeRaw = competitors.find((c) => c.homeAway === "home") ?? competitors[0];
    const awayRaw = competitors.find((c) => c.homeAway === "away") ?? competitors[1];
    const statusType = comp?.status?.type ?? ev.status?.type;
    return {
      id: ev.id,
      date: comp?.date ?? ev.date,
      name: ev.name,
      shortName: ev.shortName,
      status: (statusType?.state as "pre" | "in" | "post") ?? "pre",
      statusDetail: statusType?.detail ?? statusType?.description ?? "",
      completed: statusType?.completed ?? false,
      venue: {
        name: comp?.venue?.fullName ?? null,
        city: comp?.venue?.address?.city ?? null,
        country: comp?.venue?.address?.country ?? null,
      },
      home: mapCompetitor(homeRaw, "home"),
      away: mapCompetitor(awayRaw, "away"),
      odds: mapOdds(comp?.odds?.[0]),
    };
  });

  return {
    leagueCode,
    leagueName: raw.leagues?.[0]?.name ?? leagueCode,
    seasonYear: raw.season?.year ?? raw.leagues?.[0]?.season?.year ?? null,
    events,
  };
}

// ---------- Calendrier équipe (historique) ----------

interface RawSchedule {
  team?: { id?: string; displayName?: string };
  events?: Array<{
    id: string;
    date?: string;
    competitions?: Array<{
      date?: string;
      competitors?: Array<{
        homeAway?: string;
        team?: { id?: string; displayName?: string };
        score?: { value?: number } | number;
      }>;
      status?: { type?: { completed?: boolean } };
    }>;
  }>;
}

export async function fetchTeamSchedule(
  leagueCode: string,
  teamId: string,
  seasons: number[],
): Promise<EspnScheduleGame[]> {
  if (!isValidLeagueCode(leagueCode)) return [];
  const games: EspnScheduleGame[] = [];
  await Promise.all(
    seasons.map(async (season) => {
      const raw = await espnFetch<RawSchedule>(
        `${SITE}/${leagueCode}/teams/${teamId}/schedule?season=${season}`,
        { cacheKey: `foot:sched:${leagueCode}:${teamId}:${season}`, ttlMs: TTL_TEAM_SCHEDULE },
      ).catch(() => null);
      if (!raw?.events) return;
      for (const ev of raw.events) {
        const comp = ev.competitions?.[0];
        if (!comp) continue;
        const comps = comp.competitors ?? [];
        const own = comps.find((c) => c.team?.id === teamId);
        const opp = comps.find((c) => c.team?.id !== teamId);
        if (!own || !opp?.team?.id) continue;
        const ownScore = parseScore(own.score);
        const oppScore = parseScore(opp.score);
        games.push({
          eventId: ev.id,
          date: comp.date ?? ev.date ?? "",
          opponentId: opp.team.id,
          opponentName: opp.team.displayName ?? "",
          homeAway: (own.homeAway as "home" | "away") ?? "home",
          teamScore: ownScore,
          opponentScore: oppScore,
          completed: comp.status?.type?.completed ?? false,
          leagueCode,
        });
      }
    }),
  );
  games.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return games;
}

// ---------- Classement ----------

interface RawStandings {
  children?: Array<{
    standings?: {
      entries?: Array<{
        team?: { id?: string; displayName?: string };
        stats?: Array<{ name?: string; value?: number }>;
      }>;
    };
  }>;
}

export async function fetchStandings(leagueCode: string, season: number): Promise<EspnStandingsTeam[]> {
  if (!isValidLeagueCode(leagueCode)) return [];
  const raw = await espnFetch<RawStandings>(
    `${SITE_BASE}/apis/v2/sports/soccer/${leagueCode}/standings?season=${season}`,
    { cacheKey: `foot:stand:${leagueCode}:${season}`, ttlMs: TTL_STANDINGS },
  ).catch(() => null);
  const entries = raw?.children?.[0]?.standings?.entries ?? [];
  const out: EspnStandingsTeam[] = [];
  for (const e of entries) {
    if (!e.team?.id) continue;
    const stats = new Map<string, number | null>();
    for (const s of e.stats ?? []) {
      stats.set(s.name ?? "", s.value ?? null);
    }
    out.push({
      teamId: e.team.id,
      teamName: e.team.displayName ?? "",
      rank: stats.get("rank") ?? null,
      gamesPlayed: stats.get("gamesPlayed") ?? 0,
      wins: stats.get("wins") ?? 0,
      ties: stats.get("ties") ?? 0,
      losses: stats.get("losses") ?? 0,
      pointsFor: stats.get("pointsFor") ?? 0,
      pointsAgainst: stats.get("pointsAgainst") ?? 0,
      points: stats.get("points") ?? 0,
    });
  }
  return out;
}

// ---------- Blessures ----------

interface RawInjuryEntry {
  athlete?: { id?: string; displayName?: string; position?: { abbreviation?: string } };
  status?: string;
  type?: { description?: string; abbreviation?: string };
  details?: { type?: string; detail?: string; returnDate?: string };
  shortComment?: string;
  longComment?: string;
  date?: string;
}

interface RawInjuries {
  injuries?: Array<{
    team?: { id?: string };
    injuries?: RawInjuryEntry[];
  }>;
}

function mapRawInjuries(groups: RawInjuries["injuries"]): EspnInjury[] {
  const out: EspnInjury[] = [];
  for (const group of groups ?? []) {
    const teamId = group.team?.id ?? "";
    for (const inj of group.injuries ?? []) {
      const name = inj.athlete?.displayName ?? "";
      if (!name) continue;
      out.push({
        teamId,
        athleteId: inj.athlete?.id ?? null,
        playerName: name,
        position: inj.athlete?.position?.abbreviation ?? null,
        status: inj.status ?? inj.type?.description ?? null,
        detail: inj.details?.type ?? inj.details?.detail ?? inj.shortComment ?? inj.longComment ?? null,
        date: inj.date ?? inj.details?.returnDate ?? null,
      });
    }
  }
  return out;
}

export async function fetchInjuries(leagueCode: string): Promise<EspnInjury[]> {
  if (!isValidLeagueCode(leagueCode)) return [];
  const raw = await espnFetch<RawInjuries>(`${SITE}/${leagueCode}/injuries`, {
    cacheKey: `foot:inj:${leagueCode}`,
    ttlMs: TTL_INJURIES,
  }).catch(() => null);
  return mapRawInjuries(raw?.injuries);
}

// ---------- Compositions (summary ESPN + repli match précédent) ----------

interface RawSummaryRosterItem {
  starter?: boolean;
  active?: boolean;
  jersey?: string;
  formationPlace?: string | number;
  subbedIn?: boolean;
  subbedOut?: boolean;
  position?: { abbreviation?: string; displayName?: string };
  athlete?: { id?: string; displayName?: string; shortName?: string; headshot?: { href?: string } };
  stats?: Array<{ name?: string; value?: number }>;
}

interface RawSummaryRosterTeam {
  team?: { id?: string; displayName?: string };
  homeAway?: string;
  formation?: string;
  roster?: RawSummaryRosterItem[];
}

interface RawMatchSummary {
  rosters?: RawSummaryRosterTeam[];
  injuries?: RawInjuries["injuries"];
}

function mapRosterPlayer(p: RawSummaryRosterItem): LineupPlayer | null {
  const name = p.athlete?.displayName ?? p.athlete?.shortName ?? "";
  if (!name) return null;
  const fpRaw = typeof p.formationPlace === "number" ? p.formationPlace : parseInt(String(p.formationPlace ?? ""), 10);
  const formationPlace = Number.isFinite(fpRaw) && fpRaw > 0 ? fpRaw : null;
  const statMap = new Map<string, number>();
  for (const s of p.stats ?? []) {
    if (s.name && typeof s.value === "number" && Number.isFinite(s.value)) {
      statMap.set(s.name, s.value);
    }
  }
  const hasMatchStats = statMap.size > 0;
  return {
    id: p.athlete?.id ?? null,
    name,
    shortName: p.athlete?.shortName ?? name,
    jersey: p.jersey ? String(p.jersey) : null,
    position: p.position?.abbreviation ?? null,
    formationPlace,
    headshot: p.athlete?.headshot?.href ?? null,
    starter: Boolean(p.starter),
    subbedIn: Boolean(p.subbedIn),
    subbedOut: Boolean(p.subbedOut),
    stats: hasMatchStats
      ? {
          goals: statMap.get("totalGoals") ?? 0,
          assists: statMap.get("goalAssists") ?? 0,
          yellowCards: statMap.get("yellowCards") ?? 0,
          redCards: statMap.get("redCards") ?? 0,
          saves: statMap.get("saves") ?? 0,
        }
      : null,
  };
}

function extractTeamLineup(
  summary: RawMatchSummary | null,
  teamId: string,
  teamName: string,
  side: "home" | "away",
  source: "current" | "previous",
  refMatch?: { label: string; date: string },
): TeamLineup | null {
  if (!summary?.rosters?.length) return null;
  const group =
    summary.rosters.find((r) => r.team?.id === teamId) ??
    (source === "current" ? summary.rosters.find((r) => r.homeAway === side) : undefined);
  if (!group?.roster?.length) return null;

  const players = group.roster.map(mapRosterPlayer).filter((p): p is LineupPlayer => p !== null);
  const starters = players.filter((p) => p.starter);
  const subs = players.filter((p) => !p.starter);
  if (starters.length === 0) return null;

  return {
    teamId,
    teamName: group.team?.displayName ?? teamName,
    formation: group.formation ?? null,
    starters,
    subs,
    source,
    referenceMatchLabel: refMatch?.label ?? null,
    referenceMatchDate: refMatch?.date ?? null,
  };
}

async function resolveTeamLineup(
  leagueCode: string,
  currentSummary: RawMatchSummary | null,
  matchId: string,
  matchDateISO: string,
  teamId: string,
  teamName: string,
  side: "home" | "away",
  schedule: EspnScheduleGame[],
): Promise<TeamLineup> {
  const current = extractTeamLineup(currentSummary, teamId, teamName, side, "current");
  if (current) return current;

  const cutoffMs = Number.isFinite(new Date(matchDateISO).getTime())
    ? new Date(matchDateISO).getTime()
    : Date.now();
  const prevCandidates = schedule
    .filter((g) => g.completed && g.eventId !== matchId && new Date(g.date).getTime() <= cutoffMs)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 3);

  for (const prev of prevCandidates) {
    const prevSummary = await espnFetch<RawMatchSummary>(
      `${SITE}/${prev.leagueCode || leagueCode}/summary?event=${prev.eventId}`,
      {
        cacheKey: `foot:summary:${prev.leagueCode || leagueCode}:${prev.eventId}`,
        ttlMs: TTL_SUMMARY_POST,
      },
    ).catch(() => null);
    const scorePart =
      prev.teamScore !== null && prev.opponentScore !== null
        ? ` (${prev.teamScore}-${prev.opponentScore})`
        : "";
    const label = `${prev.homeAway === "home" ? "vs" : "@"} ${prev.opponentName}${scorePart}`;
    const fallback = extractTeamLineup(prevSummary, teamId, teamName, prev.homeAway, "previous", {
      label,
      date: prev.date,
    });
    if (fallback) return fallback;
  }

  return {
    teamId,
    teamName,
    formation: null,
    starters: [],
    subs: [],
    source: "unavailable",
  };
}

export async function fetchMatchLineups(
  leagueCode: string,
  matchId: string,
  homeTeamId: string,
  homeTeamName: string,
  awayTeamId: string,
  awayTeamName: string,
  homeSchedule: EspnScheduleGame[],
  awaySchedule: EspnScheduleGame[],
  matchStatus: "pre" | "in" | "post",
  matchDateISO: string,
): Promise<MatchLineups | null> {
  if (!isValidLeagueCode(leagueCode)) return null;
  const ttl =
    matchStatus === "post"
      ? TTL_SUMMARY_POST
      : matchStatus === "in"
        ? TTL_SUMMARY_LIVE
        : TTL_SUMMARY_PRE;

  const currentSummary = await espnFetch<RawMatchSummary>(
    `${SITE}/${leagueCode}/summary?event=${matchId}`,
    {
      cacheKey: `foot:summary:${leagueCode}:${matchId}`,
      ttlMs: ttl,
    },
  ).catch(() => null);

  const [home, away] = await Promise.all([
    resolveTeamLineup(
      leagueCode,
      currentSummary,
      matchId,
      matchDateISO,
      homeTeamId,
      homeTeamName,
      "home",
      homeSchedule,
    ),
    resolveTeamLineup(
      leagueCode,
      currentSummary,
      matchId,
      matchDateISO,
      awayTeamId,
      awayTeamName,
      "away",
      awaySchedule,
    ),
  ]);

  return {
    home,
    away,
    summaryInjuries: mapRawInjuries(currentSummary?.injuries),
  };
}

// ---------- Détail joueur (profil, stats récentes, blessures) ----------

interface RawAthleteProfile {
  athlete?: {
    id?: string;
    displayName?: string;
    fullName?: string;
    jersey?: string;
    age?: number;
    citizenship?: string;
    position?: { displayName?: string; abbreviation?: string };
    headshot?: { href?: string };
    team?: { displayName?: string };
    injuries?: RawInjuryEntry[];
    statsSummary?: {
      statistics?: Array<{
        name?: string;
        displayName?: string;
        shortDisplayName?: string;
        displayValue?: string;
        value?: number;
      }>;
    };
  };
}

interface RawAthleteOverview {
  statistics?: {
    labels?: string[];
    names?: string[];
    splits?: Array<{
      displayName?: string;
      leagueSlug?: string;
      stats?: string[];
    }>;
  };
  gameLog?: {
    statistics?: Array<{
      labels?: string[];
      names?: string[];
      events?: Array<{ eventId?: string; stats?: string[] }>;
    }>;
    events?: Record<
      string,
      {
        atVs?: string;
        gameDate?: string;
        score?: string;
        gameResult?: string;
        leagueName?: string;
        leagueShortName?: string;
        leagueAbbreviation?: string;
        opponent?: { displayName?: string; abbreviation?: string; logo?: string };
      }
    >;
  };
  injuries?: RawInjuryEntry[];
  news?: Array<{
    headline?: string;
    description?: string;
    published?: string;
  }>;
}

const STAT_LABEL_FR: Record<string, string> = {
  "starts-subIns": "Titul. (Rempl.)",
  starts: "Titularisations",
  totalGoals: "Buts",
  goalAssists: "Passes décisives",
  totalTackles: "Tacles",
  totalShots: "Tirs",
  shotsOnTarget: "Tirs cadrés",
  yellowCards: "Cartons jaunes",
  redCards: "Cartons rouges",
  saves: "Arrêts",
  cleanSheet: "Clean sheets",
  goalsConceded: "Buts encaissés",
  foulsCommitted: "Fautes commises",
  foulsSuffered: "Fautes subies",
  offsides: "Hors-jeu",
};

const INJURY_NEWS_REGEX =
  /injur|hurt|sprain|strain|hamstring|knee|ankle|thigh|groin|calf|shoulder|back|concussion|illness|suspend|sidelined|fitness|recovery|blessur|forfait|entorse|ischio|genou|cheville|cuisse|mollet/i;

function numStat(map: Map<string, string>, key: string): number | null {
  const v = map.get(key);
  if (v == null || v === "" || v === "-") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function frAppearance(raw: string | undefined): string {
  if (!raw) return "—";
  const lower = raw.toLowerCase();
  if (lower === "started" || lower === "start") return "Titulaire";
  if (lower.includes("sub")) return "Remplaçant";
  if (lower === "dnp" || lower.includes("unused")) return "Sur le banc";
  return raw;
}

export async function fetchPlayerDetail(
  leagueCode: string,
  athleteId: string,
  extraInjuries: EspnInjury[] = [],
): Promise<PlayerDetail | null> {
  if (!/^\d+$/.test(athleteId)) return null;
  const lg = isValidLeagueCode(leagueCode) ? leagueCode : "all";

  const [profileRaw, overviewRawPrimary] = await Promise.all([
    espnFetch<RawAthleteProfile>(`${SITEWEB}/${lg}/athletes/${athleteId}`, {
      cacheKey: `foot:pl:${lg}:${athleteId}`,
      ttlMs: TTL_PLAYER_DETAIL,
    }).catch(() => null),
    espnFetch<RawAthleteOverview>(`${SITEWEB}/${lg}/athletes/${athleteId}/overview`, {
      cacheKey: `foot:plov:${lg}:${athleteId}`,
      ttlMs: TTL_PLAYER_DETAIL,
    }).catch(() => null),
  ]);

  const overviewRaw =
    overviewRawPrimary ??
    (lg !== "all"
      ? await espnFetch<RawAthleteOverview>(`${SITEWEB}/all/athletes/${athleteId}/overview`, {
          cacheKey: `foot:plov:all:${athleteId}`,
          ttlMs: TTL_PLAYER_DETAIL,
        }).catch(() => null)
      : null);

  const a = profileRaw?.athlete;
  if (!a && !overviewRaw) return null;

  const seasonStats: Array<{ label: string; value: string }> = [];
  const seenLabels = new Set<string>();
  for (const s of a?.statsSummary?.statistics ?? []) {
    const label = STAT_LABEL_FR[s.name ?? ""] ?? s.displayName ?? s.shortDisplayName ?? s.name ?? "";
    const val = s.displayValue ?? (s.value != null ? String(s.value) : "");
    if (!label || !val || seenLabels.has(label)) continue;
    seenLabels.add(label);
    seasonStats.push({ label, value: val });
  }

  const split =
    overviewRaw?.statistics?.splits?.find((sp) => sp.leagueSlug === leagueCode) ??
    overviewRaw?.statistics?.splits?.[0];
  const statNames = overviewRaw?.statistics?.names ?? [];
  if (split?.stats && statNames.length) {
    statNames.forEach((name, idx) => {
      const label = STAT_LABEL_FR[name] ?? overviewRaw?.statistics?.labels?.[idx] ?? name;
      const val = split.stats?.[idx];
      if (!label || val == null || val === "" || seenLabels.has(label)) return;
      seenLabels.add(label);
      seasonStats.push({ label, value: String(val) });
    });
  }

  const glGroup = overviewRaw?.gameLog?.statistics?.[0];
  const glNames = glGroup?.names ?? [];
  const glEventsMap = overviewRaw?.gameLog?.events ?? {};
  const recentMatches: PlayerRecentMatchStat[] = [];

  for (const evStat of glGroup?.events ?? []) {
    const eventId = evStat.eventId ?? "";
    const meta = glEventsMap[eventId];
    if (!eventId || !meta) continue;
    const vals = new Map<string, string>();
    glNames.forEach((name, idx) => {
      if (evStat.stats?.[idx] != null) vals.set(name, String(evStat.stats[idx]));
    });
    recentMatches.push({
      eventId,
      date: meta.gameDate ?? "",
      opponent: meta.opponent?.displayName ?? meta.opponent?.abbreviation ?? "Adversaire",
      opponentLogo: meta.opponent?.logo ?? null,
      atVs: meta.atVs ?? "vs",
      score: meta.score ?? "—",
      result: meta.gameResult ?? "",
      leagueName: meta.leagueShortName || meta.leagueAbbreviation || meta.leagueName || "",
      appearance: frAppearance(vals.get("appearances")),
      goals: numStat(vals, "totalGoals"),
      assists: numStat(vals, "goalAssists"),
      shots: numStat(vals, "totalShots"),
      shotsOnTarget: numStat(vals, "shotsOnTarget"),
      yellowCards: numStat(vals, "yellowCards"),
      redCards: numStat(vals, "redCards"),
      saves: numStat(vals, "saves"),
      goalsConceded: numStat(vals, "goalsConceded"),
      cleanSheet: numStat(vals, "cleanSheet"),
    });
  }
  recentMatches.sort((x, y) => new Date(y.date).getTime() - new Date(x.date).getTime());

  const injuries: PlayerInjuryItem[] = [];
  const seenInj = new Set<string>();
  const pushInj = (status: string | null | undefined, detail: string | null | undefined, date: string | null | undefined, source: PlayerInjuryItem["source"]) => {
    const st = (status ?? "").trim();
    const dt = (detail ?? "").trim() || null;
    if (!st && !dt) return;
    const key = `${st.toLowerCase()}|${(dt ?? "").toLowerCase()}`;
    if (seenInj.has(key)) return;
    seenInj.add(key);
    injuries.push({ status: st || "Signalement", detail: dt, date: date ?? null, source });
  };

  for (const inj of extraInjuries) {
    pushInj(inj.status, inj.detail, inj.date, "equipe");
  }
  for (const inj of a?.injuries ?? []) {
    pushInj(inj.status ?? inj.type?.description, inj.details?.type ?? inj.shortComment ?? inj.longComment, inj.date ?? inj.details?.returnDate, "profil");
  }
  for (const inj of overviewRaw?.injuries ?? []) {
    pushInj(inj.status ?? inj.type?.description, inj.details?.type ?? inj.shortComment ?? inj.longComment, inj.date ?? inj.details?.returnDate, "profil");
  }
  for (const n of overviewRaw?.news ?? []) {
    const text = `${n.headline ?? ""} ${n.description ?? ""}`;
    if (INJURY_NEWS_REGEX.test(text) && n.headline) {
      pushInj("Actualité médicale", n.headline, n.published ?? null, "actu");
    }
  }

  return {
    id: athleteId,
    name: a?.displayName ?? a?.fullName ?? "Joueur",
    position: a?.position?.displayName ?? a?.position?.abbreviation ?? null,
    jersey: a?.jersey ? String(a.jersey) : null,
    age: typeof a?.age === "number" ? a.age : null,
    citizenship: a?.citizenship ?? null,
    headshot: a?.headshot?.href ?? null,
    teamName: a?.team?.displayName ?? null,
    seasonStats: seasonStats.slice(0, 8),
    recentMatches: recentMatches.slice(0, 8),
    injuries,
  };
}

// ---------- Météo (Open-Meteo — gratuit, sans clé, CORS ouvert) ----------

export interface WeatherInfo {
  description: string;
  tempC: number;
  windKmh: number;
  precipitationMm: number;
  impact: string;
  goalsFactor: number;
}

const WEATHER_CODES: Record<number, string> = {
  0: "Ciel dégagé",
  1: "Plutôt dégagé",
  2: "Partiellement nuageux",
  3: "Couvert",
  45: "Brouillard",
  48: "Brouillard givrant",
  51: "Bruine légère",
  53: "Bruine",
  55: "Bruine dense",
  61: "Pluie légère",
  63: "Pluie",
  65: "Forte pluie",
  71: "Neige légère",
  73: "Neige",
  75: "Fortes chutes de neige",
  80: "Averses légères",
  81: "Averses",
  82: "Fortes averses",
  95: "Orage",
  96: "Orage avec grêle",
  99: "Orage violent avec grêle",
};

interface GeoResponse {
  results?: Array<{ name: string; latitude: number; longitude: number; country?: string }>;
}

interface ForecastResponse {
  current?: {
    temperature_2m?: number;
    wind_speed_10m?: number;
    precipitation?: number;
    weather_code?: number;
  };
}

function weatherImpact(code: number, wind: number, precip: number): { impact: string; goalsFactor: number } {
  if (code >= 95 || precip > 4 || wind > 45)
    return { impact: "Conditions difficiles — jeu ralenti, buts moins nombreux", goalsFactor: 0.88 };
  if (precip > 1 || wind > 30)
    return { impact: "Vent/pluie sensibles — rythme légèrement réduit", goalsFactor: 0.95 };
  return { impact: "Conditions neutres pour le jeu", goalsFactor: 1.0 };
}

export async function fetchWeather(city: string | null, country: string | null): Promise<WeatherInfo | null> {
  if (!city) return null;
  const geo = await espnFetch<GeoResponse>(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=fr&format=json`,
    { cacheKey: `foot:geo:${city}:${country ?? ""}`, ttlMs: 30 * 24 * 60 * 60 * 1000 },
  ).catch(() => null);
  const loc = geo?.results?.[0];
  if (!loc) return null;
  const fc = await espnFetch<ForecastResponse>(
    `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,wind_speed_10m,precipitation,weather_code`,
    { cacheKey: `foot:wx:${loc.latitude}:${loc.longitude}`, ttlMs: 6 * 60 * 60 * 1000 },
  ).catch(() => null);
  const cur = fc?.current;
  if (!cur) return null;
  const code = cur.weather_code ?? 0;
  const wind = Math.round(cur.wind_speed_10m ?? 0);
  const precip = cur.precipitation ?? 0;
  const { impact, goalsFactor } = weatherImpact(code, wind, precip);
  return {
    description: WEATHER_CODES[code] ?? "—",
    tempC: Math.round(cur.temperature_2m ?? 0),
    windKmh: wind,
    precipitationMm: precip,
    impact,
    goalsFactor,
  };
}

export { mapLimited };
