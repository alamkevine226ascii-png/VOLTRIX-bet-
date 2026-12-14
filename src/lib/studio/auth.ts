/**
 * VOLTRIX STUDIO API v1 — Authentification, en-têtes de sécurité et helpers HTTP.
 *
 * Serveur uniquement. Ne jamais importer dans un composant client.
 * La clé VOLTRIX_STUDIO_API_KEY reste exclusivement dans process.env côté serveur.
 */

import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import type { StudioErrorResponse } from "./types";

export const STUDIO_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function safeKeyEquals(provided: string, expected: string): boolean {
  const a = sha256(provided);
  const b = sha256(expected);
  return timingSafeEqual(a, b);
}

/**
 * Extrait la clé API depuis les en-têtes uniquement :
 *   - Authorization: Bearer <token>
 *   - x-api-key: <token>
 * Les query params (?api_key=...) sont volontairement ignorés pour éviter
 * toute fuite de secret dans les logs HTTP / proxies.
 */
export function extractStudioApiKey(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }
  const xApiKey = req.headers.get("x-api-key");
  if (xApiKey && xApiKey.trim().length > 0) {
    return xApiKey.trim();
  }
  return null;
}

export function studioJson<T>(data: T, status = 200): NextResponse<T> {
  return NextResponse.json(data, {
    status,
    headers: STUDIO_SECURITY_HEADERS,
  });
}

export function studioError(
  status: number,
  code: string,
  message: string,
): NextResponse<StudioErrorResponse> {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: STUDIO_SECURITY_HEADERS },
  );
}

/**
 * Vérifie la présence et la validité de VOLTRIX_STUDIO_API_KEY.
 * Retourne `null` si autorisé, ou une `NextResponse` d'erreur prête à renvoyer.
 * Fail-closed : sans clé serveur configurée ou sans clé client valide, accès refusé.
 */
export function requireStudioAuth(
  req: NextRequest,
): NextResponse<StudioErrorResponse> | null {
  const provided = extractStudioApiKey(req);
  if (!provided) {
    return studioError(
      401,
      "UNAUTHORIZED",
      "Authentification requise. Fournissez VOLTRIX_STUDIO_API_KEY via Authorization: Bearer <clé> ou x-api-key.",
    );
  }

  const expected = process.env.VOLTRIX_STUDIO_API_KEY?.trim();
  if (!expected) {
    return studioError(
      503,
      "STUDIO_API_NOT_CONFIGURED",
      "API VOLTRIX Studio non configurée côté serveur.",
    );
  }

  if (!safeKeyEquals(provided, expected)) {
    return studioError(
      401,
      "INVALID_API_KEY",
      "Clé API invalide.",
    );
  }

  return null;
}

/**
 * Handler commun pour les méthodes d'écriture / non-GET :
 * garantit un accès strictement en lecture seule (HTTP 405).
 */
export function studioMethodNotAllowed(): NextResponse<StudioErrorResponse> {
  return NextResponse.json(
    {
      error: {
        code: "METHOD_NOT_ALLOWED",
        message: "Accès exclusivement en lecture seule (GET uniquement).",
      },
    },
    {
      status: 405,
      headers: {
        ...STUDIO_SECURITY_HEADERS,
        Allow: "GET",
      },
    },
  );
}
