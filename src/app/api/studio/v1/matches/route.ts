/**
 * VOLTRIX STUDIO API v1 — Matchs & pronostics par date (lecture seule).
 *
 * GET /api/studio/v1/matches
 * Paramètres supportés :
 *   - date=YYYY-MM-DD (défaut : aujourd'hui UTC)
 *   - competition=<leagueCode[,leagueCode...]>
 *   - sport=foot|mma
 *   - status=pre|in|post (virgules acceptées)
 *   - minConfidence=1..5
 *   - onlyWithPrediction=true|false
 *   - onlyCurrentEngine=true|false
 *   - includeAnalysis=true|false
 *   - limit=1..100 (défaut : 50)
 */

import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { isValidLeagueCode } from "@/lib/foot/leagues";
import { FOOT_PARAMS_VERSION } from "@/lib/foot/league-params";
import { MODEL_VERSION } from "@/lib/mma/prediction";
import { requireStudioAuth, studioError, studioJson, studioMethodNotAllowed } from "@/lib/studio/auth";
import { mapMatchListItem, type StudioFixtureRow } from "@/lib/studio/mapper";
import type {
  StudioMatchesResponse,
  StudioMatchListItem,
  StudioMatchStatus,
  StudioSport,
} from "@/lib/studio/types";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_STATUSES = new Set<StudioMatchStatus>(["pre", "in", "post"]);
const ALLOWED_SPORTS = new Set<StudioSport>(["foot", "mma"]);
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

function isRealCalendarDate(dateStr: string): boolean {
  if (!DATE_RE.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === dateStr;
}

function parseBoolParam(
  sp: URLSearchParams,
  name: string,
): { ok: true; value: boolean } | { ok: false; message: string } {
  if (!sp.has(name)) return { ok: true, value: false };
  const raw = sp.get(name);
  if (raw === "true") return { ok: true, value: true };
  if (raw === "false") return { ok: true, value: false };
  return { ok: false, message: `Paramètre '${name}' invalide ('true' ou 'false' attendu).` };
}

function getPredictionConfidence(item: StudioMatchListItem): number | null {
  if (!item.prediction) return null;
  if ("available" in item.prediction && !item.prediction.available) return null;
  return item.prediction.confidence;
}

function hasAvailablePrediction(item: StudioMatchListItem): boolean {
  if (!item.prediction) return false;
  if ("available" in item.prediction && !item.prediction.available) return false;
  return true;
}

export async function GET(req: NextRequest) {
  const authError = requireStudioAuth(req);
  if (authError) return authError;

  const sp = req.nextUrl.searchParams;

  /* 1. Validation de `date` */
  let date: string;
  if (sp.has("date")) {
    const rawDate = sp.get("date") ?? "";
    if (!isRealCalendarDate(rawDate)) {
      return studioError(
        400,
        "INVALID_DATE",
        "Paramètre 'date' invalide (format réel YYYY-MM-DD attendu, ex. 2026-11-18).",
      );
    }
    date = rawDate;
  } else {
    date = new Date().toISOString().slice(0, 10);
  }

  /* 2. Validation de `sport` */
  let sportFilter: StudioSport | null = null;
  if (sp.has("sport")) {
    const rawSport = sp.get("sport") ?? "";
    if (!ALLOWED_SPORTS.has(rawSport as StudioSport)) {
      return studioError(400, "INVALID_SPORT", "Paramètre 'sport' invalide ('foot' ou 'mma' attendu).");
    }
    sportFilter = rawSport as StudioSport;
  }

  /* 3. Validation de `competition` */
  let competitionFilter: string[] | null = null;
  if (sp.has("competition")) {
    const rawComp = sp.get("competition") ?? "";
    const parts = rawComp
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0 || parts.length > 20 || parts.some((c) => !isValidLeagueCode(c))) {
      return studioError(
        400,
        "INVALID_COMPETITION",
        "Paramètre 'competition' invalide (ex. uefa.champions ou fra.1,eng.1).",
      );
    }
    competitionFilter = Array.from(new Set(parts));
  }

  /* 4. Validation de `status` */
  let statusFilter: StudioMatchStatus[] | null = null;
  if (sp.has("status")) {
    const rawStatus = sp.get("status") ?? "";
    const parts = rawStatus
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0 || parts.some((s) => !ALLOWED_STATUSES.has(s as StudioMatchStatus))) {
      return studioError(
        400,
        "INVALID_STATUS",
        "Paramètre 'status' invalide (valeurs autorisées : pre, in, post).",
      );
    }
    statusFilter = Array.from(new Set(parts)) as StudioMatchStatus[];
  }

  /* 5. Validation de `minConfidence` */
  let minConfidence: number | null = null;
  if (sp.has("minConfidence")) {
    const rawConf = sp.get("minConfidence") ?? "";
    const n = Number(rawConf);
    if (!rawConf || !Number.isFinite(n) || n < 1 || n > 5) {
      return studioError(
        400,
        "INVALID_MIN_CONFIDENCE",
        "Paramètre 'minConfidence' invalide (nombre entre 1 et 5 attendu).",
      );
    }
    minConfidence = n;
  }

  /* 6. Validation des booléens */
  const onlyPredRes = parseBoolParam(sp, "onlyWithPrediction");
  if (!onlyPredRes.ok) return studioError(400, "INVALID_PARAMETER", onlyPredRes.message);
  const onlyWithPrediction = onlyPredRes.value;

  const onlyCurrRes = parseBoolParam(sp, "onlyCurrentEngine");
  if (!onlyCurrRes.ok) return studioError(400, "INVALID_PARAMETER", onlyCurrRes.message);
  const onlyCurrentEngine = onlyCurrRes.value;

  const includeAnaRes = parseBoolParam(sp, "includeAnalysis");
  if (!includeAnaRes.ok) return studioError(400, "INVALID_PARAMETER", includeAnaRes.message);
  const includeAnalysis = includeAnaRes.value;

  /* 7. Validation de `limit` */
  let limit = DEFAULT_LIMIT;
  if (sp.has("limit")) {
    const rawLimit = sp.get("limit") ?? "";
    if (!/^\d+$/.test(rawLimit)) {
      return studioError(
        400,
        "INVALID_LIMIT",
        `Paramètre 'limit' invalide (entier entre 1 et ${MAX_LIMIT} attendu).`,
      );
    }
    const parsed = parseInt(rawLimit, 10);
    if (parsed < 1 || parsed > MAX_LIMIT) {
      return studioError(
        400,
        "INVALID_LIMIT",
        `Paramètre 'limit' hors bornes (entier entre 1 et ${MAX_LIMIT} attendu).`,
      );
    }
    limit = parsed;
  }

  /* 8. Construction des requêtes Prisma (lecture seule) */
  const footCompetitions = competitionFilter?.filter((c) => c !== "ufc") ?? null;
  const includeFoot =
    sportFilter !== "mma" && (competitionFilter === null || (footCompetitions?.length ?? 0) > 0);
  const includeMma =
    sportFilter !== "foot" && (competitionFilter === null || competitionFilter.includes("ufc"));

  const selectFields = {
    id: true,
    sport: true,
    leagueCode: true,
    kickoff: true,
    status: true,
    data: true,
    predQuick: true,
    ...(includeAnalysis ? { predFull: true } : {}),
    engineVersion: true,
    oddsStamp: true,
    computedAt: true,
  };

  try {
    const dayStart = new Date(`${date}T00:00:00Z`);
    const dayEnd = new Date(`${date}T00:00:00Z`);
    dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

    const [footRows, mmaRows] = await Promise.all([
      includeFoot
        ? prisma.fixture.findMany({
            where: {
              sport: "foot",
              dayKeys: { has: date },
              ...(footCompetitions ? { leagueCode: { in: footCompetitions } } : {}),
              ...(statusFilter ? { status: { in: statusFilter } } : {}),
              ...(onlyWithPrediction ? { predQuick: { not: Prisma.DbNull } } : {}),
              ...(onlyCurrentEngine ? { engineVersion: FOOT_PARAMS_VERSION } : {}),
            },
            select: selectFields,
            orderBy: [{ kickoff: "asc" }, { id: "asc" }],
          })
        : Promise.resolve([]),
      includeMma
        ? prisma.fixture.findMany({
            where: {
              sport: "mma",
              kickoff: { gte: dayStart.toISOString(), lt: dayEnd.toISOString() },
              ...(statusFilter ? { status: { in: statusFilter } } : {}),
              ...(onlyWithPrediction ? { predQuick: { not: Prisma.DbNull } } : {}),
              ...(onlyCurrentEngine ? { engineVersion: MODEL_VERSION } : {}),
            },
            select: selectFields,
            orderBy: [{ kickoff: "asc" }, { id: "asc" }],
          })
        : Promise.resolve([]),
    ]);

    const combinedRows = [...footRows, ...mmaRows] as StudioFixtureRow[];
    let mapped = combinedRows.map((row) => mapMatchListItem(row, includeAnalysis));

    if (onlyWithPrediction) {
      mapped = mapped.filter(hasAvailablePrediction);
    }
    if (minConfidence !== null) {
      mapped = mapped.filter((item) => {
        const conf = getPredictionConfidence(item);
        return conf !== null && conf >= minConfidence;
      });
    }

    mapped.sort((a, b) => {
      if (a.kickoff < b.kickoff) return -1;
      if (a.kickoff > b.kickoff) return 1;
      return a.id.localeCompare(b.id);
    });

    const totalMatching = mapped.length;
    const matches = mapped.slice(0, limit);

    const body: StudioMatchesResponse = {
      matches,
      meta: {
        date,
        totalMatching,
        returned: matches.length,
        limit,
        filters: {
          competition: competitionFilter,
          sport: sportFilter,
          status: statusFilter,
          minConfidence,
          onlyWithPrediction,
          onlyCurrentEngine,
          includeAnalysis,
        },
        currentEngines: {
          foot: FOOT_PARAMS_VERSION,
          mma: MODEL_VERSION,
        },
        generatedAt: new Date().toISOString(),
      },
    };

    return studioJson(body);
  } catch (e) {
    console.error("[studio/v1/matches] db error:", e instanceof Error ? e.message : "unknown");
    return studioError(
      503,
      "DATABASE_UNAVAILABLE",
      "Base de données temporairement indisponible.",
    );
  }
}

export const POST = studioMethodNotAllowed;
export const PUT = studioMethodNotAllowed;
export const PATCH = studioMethodNotAllowed;
export const DELETE = studioMethodNotAllowed;
