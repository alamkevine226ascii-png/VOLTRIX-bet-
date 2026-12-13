"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ChevronRight, User } from "lucide-react";
import type { LineupPlayer, MatchLineups, TeamLineup } from "@/lib/foot/espn";
import { fetchPlayerPhotos } from "@/lib/foot/player-photos";
import { TeamBadge } from "./TeamBadge";

export interface PositionedPlayer {
  player: LineupPlayer;
  side: "home" | "away";
  xPct: number; // 0..100 (left to right on pitch)
  yPct: number; // 0..100 (top to bottom on pitch)
}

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

// Biais vertical dans la ligne médiane (sépare pivots 4/6/8 des milieux avancés 7/10/11)
const OPTA_DEPTH_BIAS: Record<number, number> = {
  2: 0.05,
  3: 0.05,
  5: 0.02,
  4: 0.0,
  6: 0.05,
  8: 0.1,
  7: 0.25,
  11: 0.25,
  10: 0.3,
  9: 0.4,
};

function parseFormationRows(
  formation: string | null,
  outfieldCount: number,
  players: LineupPlayer[],
): number[] {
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
  const d = players.filter((p) => {
    const u = (p.position ?? "").toUpperCase();
    return u === "D" || u.includes("B") || u.startsWith("CD") || u === "SW";
  }).length;
  const f = players.filter((p) => {
    const u = (p.position ?? "").toUpperCase();
    return u === "F" || u.startsWith("CF") || u === "ST" || u === "LW" || u === "RW" || u === "LF" || u === "RF";
  }).length;
  const m = outfieldCount - d - f;
  if (d > 0 && m > 0 && f > 0) {
    if (m >= 5) return [d, 2, m - 2, f];
    return [d, m, f];
  }
  if (outfieldCount === 10) return [4, 3, 3];
  return [outfieldCount];
}

function depthTierOf(p: LineupPlayer): number {
  const u = (p.position ?? "").toUpperCase();
  if (u === "G" || u === "GK") return -1;
  if (u === "D" || u === "LB" || u === "RB" || u.startsWith("CD") || u === "CB" || u === "SW") {
    return 0;
  }
  if (u === "LWB" || u === "RWB") return 0.4;
  if (u.startsWith("DM") || u === "CDM") return 1.0;
  if (u === "M" || u.startsWith("CM") || u === "LM" || u === "RM") {
    return 1.5 + (OPTA_DEPTH_BIAS[p.formationPlace ?? 0] ?? 0.15);
  }
  if (u.startsWith("AM") || u === "CAM") return 2.2;
  if (u === "F" || u.startsWith("CF") || u === "ST" || u === "LW" || u === "RW" || u === "LF" || u === "RF") {
    return 3.0;
  }
  return 1.65;
}

function wingRankOf(p: LineupPlayer): number {
  const u = (p.position ?? "").toUpperCase();
  const fpBias = OPTA_WING_BIAS[p.formationPlace ?? 0] ?? 0.5;
  if (u === "LB" || u === "LWB" || u === "LW" || u === "LF" || u === "LM") return 0.1 + fpBias * 0.05;
  if (u.endsWith("-L") || u.startsWith("L")) return 0.3 + fpBias * 0.05;
  if (u.endsWith("-R") || u.startsWith("R")) {
    if (u === "RB" || u === "RWB" || u === "RW" || u === "RF" || u === "RM") return 0.85 + fpBias * 0.05;
    return 0.65 + fpBias * 0.05;
  }
  if (u === "CD" || u === "CB" || u === "DM" || u === "CM" || u === "AM" || u === "CF" || u === "ST" || u === "F") {
    return 0.45 + fpBias * 0.1;
  }
  return fpBias;
}

/**
 * Place les 11 titulaires par lignes tactiques de formation (ex. 4-2-3-1 → [4, 2, 3, 1]),
 * garantissant zéro chevauchement entre lignes ni entre joueurs d'une même ligne.
 * - Domicile : moitié basse (GK en bas à 93.5%, attaque à 55.5%), gauche→droite normal.
 * - Extérieur : moitié haute (GK en haut à 6.5%, attaque à 44.5%), miroir horizontal.
 */
export function placeTeamPlayers(lineup: TeamLineup, side: "home" | "away"): PositionedPlayer[] {
  const starters = lineup.starters;
  if (starters.length === 0) return [];

  const gkIdx = starters.findIndex(
    (p) =>
      (p.position ?? "").toUpperCase() === "G" ||
      (p.position ?? "").toUpperCase() === "GK" ||
      p.formationPlace === 1,
  );
  const gk = gkIdx >= 0 ? starters[gkIdx] : starters[0];
  const outfield = starters.filter((p) => p !== gk);

  const sortedOutfield = [...outfield].sort((a, b) => {
    const ta = depthTierOf(a);
    const tb = depthTierOf(b);
    if (Math.abs(ta - tb) > 0.02) return ta - tb;
    return (a.formationPlace ?? 99) - (b.formationPlace ?? 99);
  });

  const rows = parseFormationRows(lineup.formation, sortedOutfield.length, sortedOutfield);
  const gkY = side === "home" ? 93.5 : 6.5;

  const placed: PositionedPlayer[] = [
    {
      player: gk,
      side,
      xPct: 50,
      yPct: gkY,
    },
  ];

  let cursor = 0;
  const rowCount = rows.length;
  rows.forEach((count, rowIdx) => {
    const rowPlayers = sortedOutfield.slice(cursor, cursor + count);
    cursor += count;
    const t = rowCount <= 1 ? 0.5 : rowIdx / (rowCount - 1); // 0 = défense, 1 = attaque
    const yPct = side === "home" ? 83.5 - t * (83.5 - 55.5) : 16.5 + t * (44.5 - 16.5);

    const ordered = [...rowPlayers].sort((a, b) => {
      const wa = wingRankOf(a);
      const wb = wingRankOf(b);
      if (Math.abs(wa - wb) > 0.01) return wa - wb;
      return (a.formationPlace ?? 99) - (b.formationPlace ?? 99);
    });

    ordered.forEach((p, idx) => {
      let xHome: number;
      if (ordered.length === 1) {
        xHome = 50;
      } else if (ordered.length === 2) {
        xHome = idx === 0 ? 33 : 67;
      } else if (ordered.length === 3) {
        xHome = idx === 0 ? 18 : idx === 1 ? 50 : 82;
      } else if (ordered.length === 4) {
        xHome = 12.5 + idx * 25; // 12.5, 37.5, 62.5, 87.5
      } else {
        xHome = 11 + (idx / (ordered.length - 1)) * 78;
      }
      const xPct = side === "home" ? xHome : 100 - xHome;
      placed.push({ player: p, side, xPct, yPct });
    });
  });

  return placed;
}

function shortSurname(player: LineupPlayer): string {
  const base = (player.shortName || player.name).trim();
  const parts = base.split(/\s+/);
  if (parts.length <= 1) return base;
  // "B. Leno" -> "Leno", "C. Ronaldo" -> "Ronaldo", "A. Al-Amri" -> "Al-Amri"
  if (/^[A-ZÀ-Ÿ]\.$/.test(parts[0]) && parts.length > 1) {
    return parts.slice(1).join(" ");
  }
  return parts.length >= 2 && parts[0].length <= 3 ? base : parts[parts.length - 1];
}

function PlayerAvatar({
  player,
  photoUrl,
  isHome,
  size = "pitch",
}: {
  player: LineupPlayer;
  photoUrl: string | null | undefined;
  isHome: boolean;
  size?: "pitch" | "bench";
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = player.headshot || photoUrl || null;
  const showImg = Boolean(src && failedSrc !== src);
  const dim = size === "pitch" ? "h-10 w-10 rounded-[14px]" : "h-8 w-8 rounded-xl";

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden shadow-[0_4px_12px_rgba(0,0,0,0.55)] ring-2 transition-transform duration-150 group-hover:scale-105 group-active:scale-95 ${dim} ${
        isHome ? "bg-[#1a2b20] ring-neon" : "bg-[#1c1f26] ring-[#ff6b6b]"
      }`}
    >
      {showImg ? (
        <img
          src={src!}
          alt={player.name}
          loading="lazy"
          onError={() => setFailedSrc(src)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <User
          size={size === "pitch" ? 20 : 16}
          className={isHome ? "text-neon/75" : "text-white/55"}
          strokeWidth={2}
        />
      )}
    </div>
  );
}

export function FootballPitch({
  lineups,
  homeName,
  awayName,
  homeLogo,
  awayLogo,
  onSelectPlayer,
}: {
  lineups: MatchLineups | null | undefined;
  homeName: string;
  awayName: string;
  homeLogo?: string | null;
  awayLogo?: string | null;
  onSelectPlayer: (player: LineupPlayer, teamName: string, side: "home" | "away") => void;
}) {
  const [benchTab, setBenchTab] = useState<"home" | "away">("home");
  const [photos, setPhotos] = useState<Record<string, string | null>>({});

  const allPlayerNames = useMemo(() => {
    if (!lineups) return [] as string[];
    const list = [
      ...lineups.home.starters,
      ...lineups.away.starters,
      ...lineups.home.subs,
      ...lineups.away.subs,
    ];
    return [...new Set(list.map((p) => p.name).filter(Boolean))];
  }, [lineups]);

  useEffect(() => {
    if (allPlayerNames.length === 0) return;
    let active = true;
    fetchPlayerPhotos(allPlayerNames)
      .then((map) => {
        if (active) setPhotos(map);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [allPlayerNames]);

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

      {/* Terrain complet (extérieur en haut, domicile en bas) */}
      <div className="overflow-hidden rounded-[22px] border border-white/10 bg-[#123320] shadow-[0_14px_32px_rgba(0,0,0,0.45)]">
        {/* Bandeau équipe extérieure (haut) */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#0d2417] px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <TeamBadge name={awayName} logo={awayLogo} size={22} />
            <span className="truncate text-[11px] font-black uppercase tracking-wide text-white">
              {awayName}
            </span>
          </div>
          {lineups.away.formation ? (
            <span className="shrink-0 rounded-full bg-[#ff6b6b]/20 px-2.5 py-0.5 text-[10px] font-black text-[#ff8e8e]">
              {lineups.away.formation}
            </span>
          ) : null}
        </div>

        {/* Pelouse haute (780px pour zéro collision sur 4-2-3-1 / 4-3-3) */}
        <div className="relative h-[780px] w-full">
          <svg
            viewBox="0 0 360 780"
            preserveAspectRatio="none"
            className="absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {Array.from({ length: 12 }).map((_, i) => (
              <rect
                key={i}
                x={0}
                y={i * 65}
                width={360}
                height={65}
                fill={i % 2 === 0 ? "#123421" : "#153b25"}
              />
            ))}
            <g stroke="rgba(255,255,255,0.22)" strokeWidth="1.4" fill="none">
              <rect x="12" y="10" width="336" height="760" rx="3" />
              <line x1="12" y1="390" x2="348" y2="390" />
              <circle cx="180" cy="390" r="44" />
              <circle cx="180" cy="390" r="2.5" fill="rgba(255,255,255,0.4)" />
              {/* Surface haut (extérieur) */}
              <rect x="86" y="10" width="188" height="86" />
              <rect x="132" y="10" width="96" height="32" />
              <path d="M 142 96 A 42 42 0 0 0 218 96" />
              {/* Surface bas (domicile) */}
              <rect x="86" y="684" width="188" height="86" />
              <rect x="132" y="738" width="96" height="32" />
              <path d="M 142 684 A 42 42 0 0 1 218 684" />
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
                  <PlayerAvatar
                    player={player}
                    photoUrl={photos[player.name]}
                    isHome={isHome}
                    size="pitch"
                  />
                  {/* Sorti sur remplacement */}
                  {player.subbedOut ? (
                    <span
                      className="absolute -left-2 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#e03131] text-[9px] font-black text-white shadow ring-1 ring-black/60"
                      title="Remplacé"
                    >
                      ↓
                    </span>
                  ) : null}
                  {/* Cartons */}
                  {rc > 0 ? (
                    <span className="absolute -right-1.5 -top-1 h-3.5 w-2.5 rounded-[2px] bg-[#ff4d4d] shadow ring-1 ring-black/80" />
                  ) : yc > 0 ? (
                    <span className="absolute -right-1.5 -top-1 h-3.5 w-2.5 rounded-[2px] bg-[#ffd43b] shadow ring-1 ring-black/80" />
                  ) : null}
                  {/* Buts */}
                  {goals > 0 ? (
                    <span className="absolute -bottom-1 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[8.5px] font-black text-black shadow ring-1 ring-black/50">
                      ⚽{goals > 1 ? goals : ""}
                    </span>
                  ) : null}
                  {/* Passes décisives */}
                  {assists > 0 ? (
                    <span className="absolute -bottom-1 -left-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-neon px-1 text-[8.5px] font-black text-black shadow ring-1 ring-black/50">
                      P{assists > 1 ? assists : ""}
                    </span>
                  ) : null}
                </div>

                {/* Numéro + Nom en une ligne compacte */}
                <span className="mt-1 inline-flex max-w-[82px] items-center gap-1 rounded-md bg-black/75 px-1.5 py-[2px] text-[9.5px] leading-tight shadow">
                  {player.jersey ? (
                    <span className={`shrink-0 font-black ${isHome ? "text-neon" : "text-[#ff8e8e]"}`}>
                      {player.jersey}
                    </span>
                  ) : null}
                  <span className="truncate font-bold text-white">{shortSurname(player)}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Bandeau équipe domicile (bas) */}
        <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-[#0d2417] px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <TeamBadge name={homeName} logo={homeLogo} size={22} />
            <span className="truncate text-[11px] font-black uppercase tracking-wide text-white">
              {homeName}
            </span>
          </div>
          {lineups.home.formation ? (
            <span className="shrink-0 rounded-full bg-neon/20 px-2.5 py-0.5 text-[10px] font-black text-neon">
              {lineups.home.formation}
            </span>
          ) : null}
        </div>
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
                    <PlayerAvatar
                      player={p}
                      photoUrl={photos[p.name]}
                      isHome={benchTab === "home"}
                      size="bench"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[10.5px] font-bold text-white/90">
                        {p.jersey ? <span className="mr-1 text-white/45">{p.jersey}</span> : null}
                        {p.shortName}
                      </p>
                      <p className="text-[9px] font-semibold uppercase text-white/40">
                        {p.position ?? "—"}
                        {p.subbedIn ? " · ↑ Entré" : ""}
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
