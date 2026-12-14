/**
 * VOLTRIX STUDIO API v1 — Dossier complet d'un match (lecture seule).
 *
 * GET /api/studio/v1/matches/[id]
 * Ex. : /api/studio/v1/matches/foot%3Auefa.champions%3A401861146
 *       /api/studio/v1/matches/mma%3Aespn%3Acompetition%3A4017...
 */

import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireStudioAuth, studioError, studioJson, studioMethodNotAllowed } from "@/lib/studio/auth";
import { mapMatchDetail, type StudioFixtureRow } from "@/lib/studio/mapper";

export const dynamic = "force-dynamic";

const MATCH_ID_RE = /^(foot|mma):[a-zA-Z0-9_.:-]+$/;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const authError = requireStudioAuth(req);
  if (authError) return authError;

  const { id } = await context.params;
  let decoded: string;
  try {
    decoded = decodeURIComponent(id).trim();
  } catch {
    return studioError(400, "INVALID_MATCH_ID", "Identifiant de match encodé de manière invalide.");
  }

  if (!decoded || decoded.length > 128 || !MATCH_ID_RE.test(decoded)) {
    return studioError(
      400,
      "INVALID_MATCH_ID",
      "Identifiant de match invalide (format attendu : foot:<ligue>:<id> ou mma:<id>).",
    );
  }

  try {
    const row = await prisma.fixture.findUnique({
      where: { id: decoded },
      select: {
        id: true,
        sport: true,
        leagueCode: true,
        kickoff: true,
        status: true,
        data: true,
        predQuick: true,
        predFull: true,
        engineVersion: true,
        oddsStamp: true,
        computedAt: true,
      },
    });

    if (!row) {
      return studioError(404, "MATCH_NOT_FOUND", `Aucun match trouvé pour l'identifiant '${decoded}'.`);
    }

    return studioJson(mapMatchDetail(row as StudioFixtureRow));
  } catch (e) {
    console.error("[studio/v1/matches/:id] db error:", e instanceof Error ? e.message : "unknown");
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
