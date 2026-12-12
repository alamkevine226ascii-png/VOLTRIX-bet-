"use client";

import { useState } from "react";
import { AlertTriangle, ChevronRight } from "lucide-react";
import type { LineupPlayer, MatchLineups, TeamLineup } from "@/lib/foot/espn";

export interface PositionedPlayer {
  player: LineupPlayer;
  side: "home" | "away";
  xPct: number; // 0..100 (left to right on pitch)
  yPct: number; // 0..100 (top to bottom on pitch)
}

/* ---------- Mapping positions tactiques précises (live/post ESPN) ---------- */

// depth: 0 = gardien, 1 = avant-centre ; wing: 0 = aile gauche (perspective équipe), 1 = aile droite
const TACTICAL_COORDS: Record<string, { depth: number; wing: number }> = {
  G: { depth: 0, wing: 0.5 },
  GK: { depth: 0, wing: 0.5 },
  LB: { depth: 0.23, wing: 0.12 },
  LWB: { depth: 0.34, wing: 0.1 },
  "CD-L": { depth: 0.21, wing: 0.36 },
  LCB: { depth: 0.21, wing: 0.36 },
  CD: { depth: 0.2, wing: 0.5 },
  CB: { depth: 0.2, wing: 0.5 },
  "CD-R": { depth: 0.21, wing: 0.64 },
  RCB: { depth: 0.21, wing: 0.64 },
  RB: { depth: 0.23, wing: 0.88 },
  RWB: { depth: 0.34, wing: 0.9 },
  SW: { depth: 0.15, wing: 0.5 },
  "DM-L": { depth: 0.4, wing: 0.35 },
  LDM: { depth: 0.4, wing: 0.35 },
  DM: { depth: 0.4, wing: 0.5 },
  CDM: { depth: 0.4, wing: 0.5 },
  "DM-R": { depth: 0.4, wing: 0.65 },
  RDM: { depth: 0.4, wing: 0.65 },
  LM: { depth: 0.55, wing: 0.12 },
  "CM-L": { depth: 0.54, wing: 0.33 },
  LCM: { depth: 0.54, wing: 0.33 },
  CM: { depth: 0.54, wing: 0.5 },
  "CM-R": { depth: 0.54, wing: 0.67 },
  RCM: { depth: 0.54, wing: 0.67 },
  RM: { depth: 0.55, wing: 0.88 },
  "AM-L": { depth: 0.72, wing: 0.2 },
  LAM: { depth: 0.72, wing: 0.2 },
  AM: { depth: 0.72, wing: 0.5 },
  CAM: { depth: 0.72, wing: 0.5 },
  "AM-R": { depth: 0.72, wing: 0.8 },
  RAM: { depth: 0.72, wing: 0.8 },
  LW: { depth: 0.79, wing: 0.14 },
  LF: { depth: 0.8, wing: 0.22 },
  "CF-L": { depth: 0.88, wing: 0.36 },
  "CF-R": { depth: 0.88, wing: 0.64 },
  CF: { depth: 0.9, wing: 0.5 },
  ST: { depth: 0.9, wing: 0.5 },
  RF: { depth: 0.8, wing: 0.78 },
  RW: { depth: 0.79, wing: 0.86 },
};

// Ordre gauche->droite (perspective équipe) selon les numéros Opta/ESPN classiques
const OPTA_WING_BIAS: Record<number, number> = {
  3: 0.1,
  11: 0.14,
  6: 0.35,
  4: 0.42,
  1: 0.5,
  5: 0.58,
  9: 0.5,
  10: 0.52,
  8: 0.66,
  7: 0.86,
  2: 0.9,
};

// Biais vertical dans une même ligne (ex. séparer 4-2-3-1 en pivots 4/6/8 et offensifs 7/10/11)
const OPTA_DEPTH_BIAS: Record<number, number> = {
  2: 0.2,
  3: 0.2,
  5: 0.1,
  4: 0.18,
  6: 0.22,
  8: 0.32,
  7: 0.68,
  11: 0.68,
  10: 0.74,
  9: 0.9,
};

function parseFormationRows(formation: string | null, outfieldCount: number, players: LineupPlayer[]): number[] {
  if (formation) {
    const parsed = formation
      .split(/[-–]/)
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
    const sum = parsed.reduce((a, b) => a + b, 0);
    if (parsed.length >= 2 && sum === outfieldCount) {
      return parsed;
    }
  }
  const d = players.filter((p) => (p.position ?? "").startsWith("D")).length;
  const m = players.filter((p) => (p.position ?? "").startsWith("M")).length;
  const f = players.filter((p) => (p.position ?? "").startsWith("F")).length;
  if (d + m + f === outfieldCount && d > 0 && m > 0 && f > 0) {
    if (m >= 5) return [d, 2, m - 2, f];
    return [d, m, f];
  }
  if (outfieldCount === 10) return [4, 3, 3];
  return [outfieldCount];
}

function tierOfPosition(pos: string | null): number {
  const u = (pos ?? "").toUpperCase();
  if (u === "G" || u === "GK") return -1;
  if (u === "D" || u.includes("B") || u.startsWith("CD") || u === "SW") return 0;
  if (u.startsWith("DM")) return 0.8;
  if (u === "M" || u.includes("M")) return 1.2;
  if (u.startsWith("AM")) return 1.7;
  if (u === "F" || u.startsWith("CF") || u === "ST" || u === "LW" || u === "RW" || u === "LF" || u === "RF") return 2.2;
  return 1.2;
}

function toPitchXY(depth: number, wing: number, side: "home" | "away"): { xPct: number; yPct: number } {
  const safeWing = Math.max(0.09, Math.min(0.91, wing));
  const safeDepth = Math.max(0, Math.min(0.94, depth));
  if (side === "home") {
    return {
      xPct: safeWing * 100,
      yPct: 92 - safeDepth * 39,
    };
  }
  return {
    xPct: (1 - safeWing) * 100,
    yPct: 8 + safeDepth * 39,
  };
}

export function placeTeamPlayers(lineup: TeamLineup, side: "home" | "away"): PositionedPlayer[] {
  const starters = lineup.starters;
  if (starters.length === 0) return [];

  // 1. Cas où ESPN fournit des codes tactiques précis (LB, CD-L, AM, CF...)
  const specificMatches = starters.filter((p) => {
    const code = (p.position ?? "").toUpperCase();
    return code in TACTICAL_COORDS && !["G", "GK", "D", "M", "F"].includes(code);
  }).length;

  if (specificMatches >= 3) {
    // Regrouper si deux joueurs partagent la même case (ex. deux "CD")
    const buckets = new Map<string, LineupPlayer[]>();
    for (const p of starters) {
      const code = (p.position ?? "CM").toUpperCase();
      const key = code in TACTICAL_COORDS ? code : tierOfPosition(code) === -1 ? "G" : tierOfPosition(code) < 0.5 ? "CD" : tierOfPosition(code) > 1.8 ? "CF" : "CM";
      const arr = buckets.get(key) ?? [];
      arr.push(p);
      buckets.set(key, arr);
    }
    const out: PositionedPlayer[] = [];
    for (const [key, group] of buckets.entries()) {
      const base = TACTICAL_COORDS[key] ?? { depth: 0.5, wing: 0.5 };
      const sorted = [...group].sort((a, b) => (OPTA_WING_BIAS[a.formationPlace ?? 5] ?? 0.5) - (OPTA_WING_BIAS[b.formationPlace ?? 5] ?? 0.5));
      sorted.forEach((p, idx) => {
        const offset = sorted.length === 1 ? 0 : (idx - (sorted.length - 1) / 2) * 0.16;
        const { xPct, yPct } = toPitchXY(base.depth, base.wing + offset, side);
        out.push({ player: p, side, xPct, yPct });
      });
    }
    return out;
  }

  // 2. Cas pré-match ESPN (G/D/M/F + formation + formationPlace Opta)
  const gkIdx = starters.findIndex(
    (p) => (p.position ?? "").toUpperCase() === "G" || (p.position ?? "").toUpperCase() === "GK" || p.formationPlace === 1,
  );
  const gk = gkIdx >= 0 ? starters[gkIdx] : starters[0];
  const outfield = starters.filter((p) => p !== gk);

  const sortedOutfield = [...outfield].sort((a, b) => {
    const ta = tierOfPosition(a.position);
    const tb = tierOfPosition(b.position);
    if (Math.abs(ta - tb) > 0.15) return ta - tb;
    const da = OPTA_DEPTH_BIAS[a.formationPlace ?? 0] ?? 0.45;
    const db = OPTA_DEPTH_BIAS[b.formationPlace ?? 0] ?? 0.45;
    if (da !== db) return da - db;
    return (a.formationPlace ?? 99) - (b.formationPlace ?? 99);
  });

  const rows = parseFormationRows(lineup.formation, sortedOutfield.length, sortedOutfield);
  const placed: PositionedPlayer[] = [
    {
      player: gk,
      side,
      ...toPitchXY(0, 0.5, side),
    },
  ];

  let cursor = 0;
  const rowCount = rows.length;
  rows.forEach((count, rowIdx) => {
    const rowPlayers = sortedOutfield.slice(cursor, cursor + count);
    cursor += count;
    const depth = rowCount === 1 ? 0.55 : 0.22 + (rowIdx / (rowCount - 1)) * 0.66;
    const ordered = [...rowPlayers].sort((a, b) => {
      const wa = OPTA_WING_BIAS[a.formationPlace ?? 0] ?? 0.5;
      const wb = OPTA_WING_BIAS[b.formationPlace ?? 0] ?? 0.5;
      if (wa !== wb) return wa - wb;
      return (a.formationPlace ?? 99) - (b.formationPlace ?? 99);
    });

    ordered.forEach((p, idx) => {
      const wing =
        ordered.length === 1
          ? 0.5
          : ordered.length === 2
            ? 0.34 + idx * 0.32
            : 0.12 + (idx / (ordered.length - 1)) * 0.76;
      const { xPct, yPct } = toPitchXY(depth, wing, side);
      placed.push({ player: p, side, xPct, yPct });
    });
  });

  return placed;
}

function shortSurname(player: LineupPlayer): string {
  const base = player.shortName || player.name;
  const parts = base.trim().split(/\s+/);
  if (parts.length <= 1) return base.slice(0, 11);
  // "B. Leno" -> "Leno" ; "S. van den Berg" -> "van den Berg" (tronqué si trop long)
  const rest = parts[0].endsWith(".") && parts.length > 1 ? parts.slice(1).join(" ") : parts[parts.length - 1];
  return rest.length > 11 ? rest.slice(0, 10) + "." : rest;
}

export function FootballPitch({
  lineups,
  homeName,
  awayName,
  onSelectPlayer,
}: {
  lineups: MatchLineups | null | undefined;
  homeName: string;
  awayName: string;
  onSelectPlayer: (player: LineupPlayer, teamName: string, side: "home" | "away") => void;
}) {
  const [benchTab, setBenchTab] = useState<"home" | "away">("home");

  if (!lineups || (lineups.home.source === "unavailable" && lineups.away.source === "unavailable")) {
    return (
      <div className="rounded-2xl bg-ink-3 px-4 py-4 text-center">
        <p className="text-[11px] font-bold text-white/75">Compositions non encore publiées par ESPN</p>
        <p className="mt-1 text-[10px] leading-relaxed text-white/40">
          Les compositions officielles apparaissent environ 1 heure avant le coup d&apos;envoi (ou celles du dernier match disputé lorsqu&apos;elles sont disponibles).
        </p>
      </div>
    );
  }

  const homePlaced = placeTeamPlayers(lineups.home, "home");
  const awayPlaced = placeTeamPlayers(lineups.away, "away");
  const allPlaced = [...awayPlaced, ...homePlaced];

  const prevAlerts: string[] = [];
  if (lineups.home.source === "previous") {
    prevAlerts.push(
      `${homeName}${lineups.home.referenceMatchLabel ? ` (${lineups.home.referenceMatchLabel})` : ""}`,
    );
  }
  if (lineups.away.source === "previous") {
    prevAlerts.push(
      `${awayName}${lineups.away.referenceMatchLabel ? ` (${lineups.away.referenceMatchLabel})` : ""}`,
    );
  }

  const benchTeam = benchTab === "home" ? lineups.home : lineups.away;
  const benchTeamName = benchTab === "home" ? homeName : awayName;

  return (
    <div className="space-y-3">
      {/* Alerte repli match précédent */}
      {prevAlerts.length > 0 ? (
        <div className="flex items-start gap-2.5 rounded-2xl bg-[#ffb84d]/12 px-3.5 py-2.5 ring-1 ring-[#ffb84d]/35">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[#ffb84d]" />
          <div className="min-w-0 text-[10.5px] leading-relaxed text-[#ffd99b]">
            <span className="font-black uppercase tracking-wide text-[#ffb84d]">Composition provisoire : </span>
            le XI officiel de ce match n&apos;est pas encore disponible — affichage du dernier match pour{" "}
            <span className="font-bold text-white">{prevAlerts.join(" et ")}</span>.
          </div>
        </div>
      ) : null}

      {/* En-tête formations */}
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-ink-3 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-neon" />
          <span className="truncate text-[10.5px] font-black uppercase tracking-wide text-white">
            {homeName}
          </span>
          {lineups.home.formation ? (
            <span className="shrink-0 rounded bg-neon/15 px-1.5 py-0.5 text-[10px] font-black text-neon">
              {lineups.home.formation}
            </span>
          ) : null}
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2">
          {lineups.away.formation ? (
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-black text-white/80">
              {lineups.away.formation}
            </span>
          ) : null}
          <span className="truncate text-right text-[10.5px] font-black uppercase tracking-wide text-white/80">
            {awayName}
          </span>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#ff6b6b]" />
        </div>
      </div>

      {/* Terrain vertical interactif */}
      <div className="relative w-full overflow-hidden rounded-[22px] border border-white/10 bg-[#0d2417] shadow-[0_14px_32px_rgba(0,0,0,0.45)]" style={{ aspectRatio: "3 / 4.25" }}>
        {/* Pelouse & tracés SVG */}
        <svg
          viewBox="0 0 300 425"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {/* Bandes de pelouse */}
          {Array.from({ length: 10 }).map((_, i) => (
            <rect
              key={i}
              x={0}
              y={i * 42.5}
              width={300}
              height={42.5}
              fill={i % 2 === 0 ? "#0e2619" : "#112c1d"}
            />
          ))}
          {/* Lignes du terrain */}
          <g stroke="rgba(255,255,255,0.2)" strokeWidth="1.2" fill="none">
            <rect x="10" y="10" width="280" height="405" rx="3" />
            <line x1="10" y1="212.5" x2="290" y2="212.5" />
            <circle cx="150" cy="212.5" r="34" />
            <circle cx="150" cy="212.5" r="2" fill="rgba(255,255,255,0.35)" />
            {/* Surface haut (extérieur) */}
            <rect x="68" y="10" width="164" height="58" />
            <rect x="108" y="10" width="84" height="21" />
            <path d="M 118 68 A 34 34 0 0 0 182 68" />
            {/* Surface bas (domicile) */}
            <rect x="68" y="357" width="164" height="58" />
            <rect x="108" y="394" width="84" height="21" />
            <path d="M 118 357 A 34 34 0 0 1 182 357" />
          </g>
        </svg>

        {/* Joueurs positionnés */}
        {allPlaced.map(({ player, side, xPct, yPct }, idx) => {
          const isHome = side === "home";
          const teamLabel = isHome ? homeName : awayName;
          const goals = player.stats?.goals ?? 0;
          const assists = player.stats?.assists ?? 0;
          const yc = player.stats?.yellowCards ?? 0;
          const rc = player.stats?.redCards ?? 0;

          return (
            <button
              key={`${side}-${player.id ?? player.name}-${idx}`}
              type="button"
              onClick={() => onSelectPlayer(player, teamLabel, side)}
              style={{ left: `${xPct}%`, top: `${yPct}%` }}
              className="group absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center focus:outline-none"
              title={`${player.name} (${player.position ?? "—"}) — Voir stats et blessures`}
            >
              <div className="relative">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-black shadow-[0_3px_10px_rgba(0,0,0,0.55)] ring-2 transition-transform duration-150 group-hover:scale-110 group-active:scale-95 ${
                    isHome
                      ? "bg-neon text-black ring-black/60"
                      : "bg-[#191b22] text-white ring-[#ff6b6b]"
                  }`}
                >
                  {player.jersey ?? "•"}
                </span>
                {/* Badges buts / passes / cartons si live/terminé */}
                {goals > 0 ? (
                  <span className="absolute -right-2 -top-1.5 rounded-full bg-white px-1 text-[8px] font-black text-black shadow">
                    ⚽{goals > 1 ? goals : ""}
                  </span>
                ) : null}
                {assists > 0 ? (
                  <span className="absolute -left-2 -top-1.5 rounded-full bg-neon px-1 text-[8px] font-black text-black shadow">
                    P{assists > 1 ? assists : ""}
                  </span>
                ) : null}
                {rc > 0 ? (
                  <span className="absolute -bottom-0.5 -right-1 h-2.5 w-2 rounded-[2px] bg-[#ff4d4d] ring-1 ring-black" />
                ) : yc > 0 ? (
                  <span className="absolute -bottom-0.5 -right-1 h-2.5 w-2 rounded-[2px] bg-[#ffd43b] ring-1 ring-black" />
                ) : null}
              </div>
              <span className="mt-0.5 max-w-[64px] truncate rounded bg-black/75 px-1.5 py-[1px] text-[9px] font-bold leading-tight text-white shadow">
                {shortSurname(player)}
              </span>
            </button>
          );
        })}
      </div>

      <p className="text-center text-[10px] font-semibold text-white/40">
        Touchez un joueur pour voir ses performances et blessures récentes
      </p>

      {/* Remplaçants */}
      {lineups.home.subs.length > 0 || lineups.away.subs.length > 0 ? (
        <div className="rounded-2xl bg-ink-3 p-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-white/50">
              Banc des remplaçants
            </span>
            <div className="flex gap-1">
              {(["home", "away"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setBenchTab(s)}
                  className={`rounded-full px-2.5 py-1 text-[9.5px] font-black uppercase tracking-wide transition-colors ${
                    benchTab === s
                      ? s === "home"
                        ? "bg-neon text-black"
                        : "bg-white text-black"
                      : "bg-black/40 text-white/55 hover:text-white"
                  }`}
                >
                  {(s === "home" ? homeName : awayName).slice(0, 12)}
                </button>
              ))}
            </div>
          </div>
          {benchTeam.subs.length === 0 ? (
            <p className="text-[10.5px] font-semibold text-white/40">
              Aucun remplaçant renseigné par ESPN pour cette équipe.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {benchTeam.subs.map((p, i) => (
                <button
                  key={`${p.id ?? p.name}-${i}`}
                  type="button"
                  onClick={() => onSelectPlayer(p, benchTeamName, benchTab)}
                  className="flex items-center justify-between gap-2 rounded-xl bg-black/35 px-2.5 py-2 text-left transition-colors hover:bg-black/55"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 text-[9.5px] font-black text-white/80">
                      {p.jersey ?? "—"}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[10.5px] font-bold text-white/90">{p.shortName}</p>
                      <p className="text-[9px] font-semibold uppercase text-white/40">
                        {p.position ?? "—"}
                        {p.subbedIn ? " · Entré" : ""}
                      </p>
                    </div>
                  </div>
                  <ChevronRight size={12} className="shrink-0 text-white/30" />
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
