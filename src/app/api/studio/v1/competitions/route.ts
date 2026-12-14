/**
 * VOLTRIX STUDIO API v1 — Compétitions disponibles (lecture seule).
 *
 * GET /api/studio/v1/competitions
 * Paramètres optionnels :
 *   - sport=foot|mma
 *   - region=europe|americas|asia|africa|international
 *   - onlyWithFixtures=true|false
 *   - q=<recherche>
 */

import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireStudioAuth, studioError, studioJson, studioMethodNotAllowed } from "@/lib/studio/auth";
import { buildCompetitionsCatalog } from "@/lib/studio/mapper";
import type { StudioCompetitionsResponse, StudioSport } from "@/lib/studio/types";

export const dynamic = "force-dynamic";

const ALLOWED_SPORTS = new Set<StudioSport>(["foot", "mma"]);
const ALLOWED_REGIONS = new Set(["europe", "americas", "asia", "africa", "international"]);

function parseBooleanParam(
  raw: string | null,
  name: string,
): { ok: true; value: boolean } | { ok: false; message: string } {
  if (raw === null) return { ok: true, value: false };
  if (raw === "true") return { ok: true, value: true };
  if (raw === "false") return { ok: true, value: false };
  return { ok: false, message: `Paramètre '${name}' invalide ('true' ou 'false' attendu).` };
}

export async function GET(req: NextRequest) {
  const authError = requireStudioAuth(req);
  if (authError) return authError;

  const sp = req.nextUrl.searchParams;

  const sportParam = sp.get("sport");
  if (sportParam !== null && !ALLOWED_SPORTS.has(sportParam as StudioSport)) {
    return studioError(400, "INVALID_SPORT", "Paramètre 'sport' invalide ('foot' ou 'mma' attendu).");
  }
  const sportFilter = sportParam as StudioSport | null;

  const regionParam = sp.get("region");
  if (regionParam !== null && !ALLOWED_REGIONS.has(regionParam)) {
    return studioError(
      400,
      "INVALID_REGION",
      "Paramètre 'region' invalide (europe, americas, asia, africa, international).",
    );
  }

  const onlyWithFixturesRes = parseBooleanParam(sp.get("onlyWithFixtures"), "onlyWithFixtures");
  if (!onlyWithFixturesRes.ok) {
    return studioError(400, "INVALID_PARAMETER", onlyWithFixturesRes.message);
  }
  const onlyWithFixtures = onlyWithFixturesRes.value;

  const qRaw = sp.get("q");
  if (qRaw !== null && qRaw.length > 64) {
    return studioError(400, "INVALID_PARAMETER", "Paramètre 'q' trop long (max 64 caractères).");
  }
  const query = qRaw?.trim().toLowerCase() ?? "";

  let countsByKey: Map<string, number> | null = null;
  let dbCountsAvailable = false;

  try {
    const grouped = await prisma.fixture.groupBy({
      by: ["sport", "leagueCode"],
      _count: { _all: true },
    });
    countsByKey = new Map<string, number>();
    for (const g of grouped) {
      countsByKey.set(`${g.sport}:${g.leagueCode}`, g._count._all);
    }
    dbCountsAvailable = true;
  } catch (e) {
    console.error("[studio/v1/competitions] db groupBy unavailable:", e instanceof Error ? e.message : "unknown");
    if (onlyWithFixtures) {
      return studioError(
        503,
        "DATABASE_UNAVAILABLE",
        "Base de données temporairement indisponible pour filtrer les compétitions actives.",
      );
    }
  }

  let competitions = buildCompetitionsCatalog(countsByKey);

  if (sportFilter) {
    competitions = competitions.filter((c) => c.sport === sportFilter);
  }
  if (regionParam) {
    competitions = competitions.filter((c) => c.region === regionParam);
  }
  if (onlyWithFixtures) {
    competitions = competitions.filter((c) => (c.activeFixturesCount ?? 0) > 0);
  }
  if (query) {
    competitions = competitions.filter(
      (c) =>
        c.id.toLowerCase().includes(query) ||
        c.name.toLowerCase().includes(query) ||
        c.shortName.toLowerCase().includes(query) ||
        (c.country !== null && c.country.toLowerCase().includes(query)),
    );
  }

  const body: StudioCompetitionsResponse = {
    competitions,
    meta: {
      total: competitions.length,
      dbCountsAvailable,
      generatedAt: new Date().toISOString(),
    },
  };

  return studioJson(body);
}

export const POST = studioMethodNotAllowed;
export const PUT = studioMethodNotAllowed;
export const PATCH = studioMethodNotAllowed;
export const DELETE = studioMethodNotAllowed;
