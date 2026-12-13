"use client";

/* ============================================================
   VOLTRIX app — Détail match football (données réelles ESPN)
   Héro illustré par la photo du stade réel où se joue le match.
   Au défilement, le héros s'évacue et une barre compacte —
   logos + heure — prend le relais.
   Analyse 100 % locale : moteur Poisson/Elo/Forme du dépôt
   VOLTRIX-bet, alimenté en direct par ESPN (aucune base).
   ============================================================ */

import { useCallback, useEffect, useMemo, useState, type UIEvent } from "react";
import { motion } from "framer-motion";
import {
  ChevronDown,
  ChevronLeft,
  Loader2,
  MapPin,
  RefreshCw,
  TrendingUp,
  Umbrella,
} from "lucide-react";
import { oddsFmt, pct, timeLabel } from "@/lib/voltrix";
import { getFootballDetail, type FootballDetail } from "@/lib/fixtures-client";
import { stadiumImageFor } from "@/lib/stadiums";
import { loadBankroll } from "@/lib/bankroll";
import type { LightMatch } from "@/lib/voltrix-types";
import {
  fetchMatchLineups,
  type EspnInjury,
  type LineupPlayer,
  type MatchLineups,
} from "@/lib/foot/espn";
import { FootballPitch } from "./FootballPitch";
import { PlayerDetailModal, translateInjuryStatus, type SelectedPlayerInput } from "./PlayerDetailModal";
import { TeamBadge } from "./TeamBadge";
import {
  EdgeChip,
  ErrorPanel,
  FormDots,
  LoadingPanel,
  ProbBar,
  SectionTitle,
  confidenceStars,
} from "./ui-bits";

type TabId = "synthese" | "performance" | "marches" | "h2h" | "contexte";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "synthese", label: "Synthèse" },
  { id: "performance", label: "Performance" },
  { id: "marches", label: "Marchés" },
  { id: "h2h", label: "H2H" },
  { id: "contexte", label: "Contexte" },
];

function summarizeRecentForm(team: FootballDetail["home"]) {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let gf = 0;
  let ga = 0;
  for (const f of team.form) {
    if (f.result === "W") wins++;
    else if (f.result === "D") draws++;
    else losses++;
    const parts = f.score.split("-").map((n) => parseInt(n.trim(), 10));
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      gf += f.home ? parts[0] : parts[1];
      ga += f.home ? parts[1] : parts[0];
    }
  }
  return { count: team.form.length, wins, draws, losses, gf, ga };
}

/* Seuil de défilement (px) au-delà duquel le héros est considéré
   comme parti et la barre compacte apparaît. */
const COMPACT_THRESHOLD = 170;
/** hauteur de la barre compacte (décalage des onglets collants) */
const COMPACT_H = 52;

/* ---------- Bloc composante moteur ---------- */
function ComponentRow({ name, probs, note }: { name: string; probs: { home: number; draw: number; away: number }; note?: string }) {
  return (
    <div className="rounded-2xl bg-black/30 px-3.5 py-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-black uppercase tracking-widest text-white/70">{name}</span>
        {note ? <span className="text-[10.5px] font-semibold text-white/35">{note}</span> : null}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <ProbBar label="1" value={probs.home} compact />
        <ProbBar label="X" value={probs.draw} compact />
        <ProbBar label="2" value={probs.away} compact />
      </div>
    </div>
  );
}

/* ---------- Écran ---------- */
export function MatchScreen({
  matchId,
  leagueCode,
  date,
  light,
  onBack,
}: {
  matchId: string;
  leagueCode: string;
  date: string;
  light?: LightMatch;
  onBack: () => void;
}) {
  const [detail, setDetail] = useState<FootballDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("synthese");
  const [selectedPlayer, setSelectedPlayer] = useState<SelectedPlayerInput | null>(null);
  const [liveLineups, setLiveLineups] = useState<MatchLineups | null | undefined>(undefined);
  /* héros parti → barre compacte visible */
  const [compact, setCompact] = useState(false);
  const handleScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    setCompact(e.currentTarget.scrollTop > COMPACT_THRESHOLD);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getFootballDetail(matchId, leagueCode, date);
      if (!res) throw new Error("Match introuvable dans les données ESPN.");
      setDetail(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analyse indisponible");
    } finally {
      setLoading(false);
    }
  }, [matchId, leagueCode, date]);

  useEffect(() => {
    setLiveLineups(undefined);
    void load();
  }, [load]);

  useEffect(() => {
    if (!detail) return;
    const existing = detail.lineups;
    const matchMs = new Date(detail.matchDate).getTime();
    const nearOrStarted =
      detail.status !== "pre" ||
      (Number.isFinite(matchMs) && Date.now() > matchMs - 2 * 60 * 60 * 1000);
    const missingCurrent =
      !existing ||
      (nearOrStarted && (existing.home.source !== "current" || existing.away.source !== "current"));
    if (!missingCurrent) return;

    let active = true;
    fetchMatchLineups(
      detail.leagueCode,
      detail.matchId,
      detail.home.id,
      detail.home.name,
      detail.away.id,
      detail.away.name,
      [],
      [],
      detail.status,
      detail.matchDate,
    )
      .then((fresh) => {
        if (!active || !fresh) return;
        if (!existing) {
          setLiveLineups(fresh);
          return;
        }
        setLiveLineups({
          home: fresh.home.source === "current" ? fresh.home : existing.home,
          away: fresh.away.source === "current" ? fresh.away : existing.away,
          summaryInjuries:
            fresh.summaryInjuries.length > 0 ? fresh.summaryInjuries : existing.summaryInjuries,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [detail]);

  const selectedPlayerInjuries = useMemo(() => {
    if (!selectedPlayer || !detail) return [] as EspnInjury[];
    return [...(detail.teamInjuries?.home ?? []), ...(detail.teamInjuries?.away ?? [])].filter(
      (inj) =>
        (selectedPlayer.id && inj.athleteId === selectedPlayer.id) ||
        inj.playerName.trim().toLowerCase() === selectedPlayer.name.trim().toLowerCase(),
    );
  }, [selectedPlayer, detail]);

  const pred = detail?.prediction;
  const bestPick = useMemo(() => pred?.recommendedBets[0] ?? null, [pred]);

  /* Bankroll (v3.0) : mise Kelly ¼ du value bet. `kelly` publié par le
   * moteur est la fraction Kelly COMPLÈTE plafonnée (edge/(cote−1)) —
   * on applique le quart (variance réduite) et le plafond 10 %. */
  const bankrollAmount = useMemo(() => loadBankroll().amount, []);
  const stakeFmt = useCallback(
    (kelly: number) => {
      const f = Math.min(kelly / 4, 0.1);
      const s = Math.round(bankrollAmount * (Number.isFinite(f) && f > 0 ? f : 0));
      return `${s.toLocaleString("fr-FR")}`;
    },
    [bankrollAmount],
  );

  /* Premier but : fenêtre surlignée = celle qui CONTIENT la minute
   * médiane annoncée en titre (medianWindow). Avant v2.3 la barre
   * néon marquait la fenêtre la plus probable (mode), qui peut être
   * différente — l'écran semblait alors se contredire (« 30e minute »
   * avec la fenêtre 0-15 ou 61-75 allumée). Repli : mode. */
  const highlightWindow = useMemo(() => {
    const fg = pred?.firstGoalHeadline;
    if (!fg) return 0;
    const idx = fg.medianWindow ?? fg.bestWindow;
    return idx >= 0 && idx <= 5 ? idx : 0;
  }, [pred]);

  const live = detail?.status === "in" || light?.status === "in";
  /* ESPN peut renvoyer un score 0 pour un match à venir : un score ne
     s'affiche que si le coup d'envoi est donné. */
  const hasScore = detail && detail.status !== "pre" && detail.homeScore != null && detail.awayScore != null;

  const homeName = detail?.home.name ?? light?.home.name ?? "?";
  const awayName = detail?.away.name ?? light?.away.name ?? "?";
  const homeShort = (light?.home.shortName ?? detail?.home.name ?? "Domicile").slice(0, 10);
  const awayShort = (light?.away.shortName ?? detail?.away.name ?? "Extérieur").slice(0, 10);

  /* Photo du stade où se joue le match : stade de l'équipe domicile */
  const stadiumImg = useMemo(
    () =>
      stadiumImageFor(
        detail?.venue.name ?? light?.venue.name,
        homeName,
        light?.home.shortName,
      ),
    [detail?.venue.name, light?.venue.name, homeName, light?.home.shortName],
  );

  /* heure/score affiché dans la barre compacte */
  const compactCenter = hasScore
    ? `${detail!.homeScore} : ${detail!.awayScore}`
    : detail
      ? timeLabel(detail.matchDate)
      : light
        ? timeLabel(light.date)
        : "--:--";

  /* Segments 1X2 pour la barre unique */
  const segments = useMemo(() => {
    if (!pred) return [];
    return [
      {
        id: "home" as const,
        value: pred.probs.home,
        label: homeShort,
        odds: light?.mlHome ?? detail?.odds?.moneyline.home.close ?? null,
      },
      {
        id: "draw" as const,
        value: pred.probs.draw,
        label: "Nul",
        odds: light?.mlDraw ?? detail?.odds?.moneyline.draw.close ?? null,
      },
      {
        id: "away" as const,
        value: pred.probs.away,
        label: awayShort,
        odds: light?.mlAway ?? detail?.odds?.moneyline.away.close ?? null,
      },
    ];
  }, [pred, light, detail, homeShort, awayShort]);

  const teamBlock = (t: NonNullable<FootballDetail["home"]>) => (
    <div className="rounded-2xl bg-ink-3 p-3.5">
      <div className="flex items-center gap-2.5">
        <TeamBadge name={t.name} logo={t.logo} size={38} />
        <div className="min-w-0">
          <p className="truncate text-[12px] font-black uppercase tracking-wide text-white">{t.name}</p>
          <p className="text-[10.5px] font-bold text-white/40">
            Elo {t.elo} {t.rank ? `· ${t.rank}e` : ""} {t.points ? `· ${t.points} pts` : ""}
          </p>
        </div>
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10.5px]">
        {[
          ["Forme", `${Math.round(t.formScore * 100)}/100`],
          ["Buts/match", t.goalsForPerMatch.toFixed(2)],
          ["Encaissés/match", t.goalsAgainstPerMatch.toFixed(2)],
          ["Clean sheets", `${t.cleanSheetsPct}%`],
          ["Sans marquer", `${t.failedToScorePct}%`],
          ["Blessés (clés)", `${t.injuriesCount} (${t.injuriesKey})`],
          ["Matchs/14 j", String(t.matchesLast14Days)],
          ["Dernier match", t.fatigueDaysSinceLast != null ? `il y a ${t.fatigueDaysSinceLast} j` : "—"],
        ].map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-1 border-b border-white/5 pb-1">
            <span className="text-white/40">{k}</span>
            <span className="font-bold text-white/85">{v}</span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-widest text-white/35">Forme</span>
        <FormDots form={t.form.map((f) => f.result).join("")} />
      </div>
    </div>
  );

  const backBtn = (
    <button
      onClick={onBack}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink-3/95 text-white backdrop-blur transition-colors hover:bg-neon hover:text-black"
      aria-label="Retour"
    >
      <ChevronLeft size={18} strokeWidth={2.4} />
    </button>
  );

  const refreshBtn = (
    <button
      onClick={() => void load()}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink-3/95 text-white backdrop-blur transition-colors hover:bg-neon hover:text-black"
      aria-label="Réanalyser"
    >
      <RefreshCw size={15} strokeWidth={2.2} className={loading ? "animate-spin" : ""} />
    </button>
  );

  return (
    <div className="relative flex h-full flex-col bg-ink">
      {/* ============ BARRE COMPACTE — apparaît quand le héros a défilé ============ */}
      <div
        aria-hidden={!compact}
        className={`absolute inset-x-0 top-0 z-40 transition-transform duration-300 ease-out ${
          compact ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        <div
          className="flex items-center gap-2.5 border-b border-white/10 bg-ink/95 px-4 pb-2 backdrop-blur"
          style={{ paddingTop: "max(env(safe-area-inset-top), 8px)" }}
        >
          {backBtn}
          <TeamBadge name={homeName} logo={light?.home.logo ?? detail?.home.logo ?? null} size={30} />
          <div className="min-w-0 flex-1 text-center">
            <p className="font-display text-[17px] leading-none tracking-wide text-white">{compactCenter}</p>
            <p className="mt-0.5 truncate text-[10.5px] font-bold uppercase tracking-widest text-white/40">
              {detail?.leagueName ?? light?.leagueName ?? leagueCode}
              {live ? " · Live" : ""}
            </p>
          </div>
          <TeamBadge name={awayName} logo={light?.away.logo ?? detail?.away.logo ?? null} size={30} />
          {refreshBtn}
        </div>
      </div>

      {/* ============ ZONE DÉFILANTE UNIQUE : héros puis contenu ============ */}
      <div onScroll={handleScroll} className="no-scrollbar flex-1 overflow-y-auto">
        {/* ---------- HÉROS : photo du stade du match + voile sombre ---------- */}
        <div className="relative shrink-0">
          <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={stadiumImg}
              alt=""
              className="h-full w-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-ink/75 via-ink/40 to-ink" />
          </div>

          {/* barre supérieure */}
          <header className="relative flex items-center justify-between px-5 pt-6">
            {backBtn}
            <div className="flex min-w-0 items-center gap-2">
              <span className="max-w-[150px] truncate text-[10px] font-black uppercase tracking-widest text-white/80">
                {detail?.leagueName ?? light?.leagueName ?? leagueCode}
              </span>
              {live ? (
                <span className="flex items-center gap-1 rounded-full bg-neon px-2.5 py-1 text-[10.5px] font-black uppercase text-black">
                  <span className="live-dot h-1.5 w-1.5 rounded-full bg-black" />
                  Live
                </span>
              ) : (
                <span className="rounded-full bg-ink-3/90 px-2.5 py-1 text-[10.5px] font-black uppercase tracking-wide text-white/70 backdrop-blur">
                  {detail?.status === "post" ? "Terminé" : "À venir"}
                </span>
              )}
            </div>
            {refreshBtn}
          </header>

          {/* équipes + score */}
          <div className="relative mt-2 grid grid-cols-[1fr_auto_1fr] items-center px-6 pb-4 pt-1">
            <div className="flex flex-col items-center gap-1.5">
              <TeamBadge name={homeName} logo={light?.home.logo ?? detail?.home.logo ?? null} size={56} />
              <span className="max-w-[104px] text-center text-[10px] font-extrabold leading-[1.3] tracking-wide text-white">
                {homeName.toUpperCase()}
              </span>
            </div>
            <div className="mx-3 min-w-[88px] px-1 text-center">
              {hasScore ? (
                <>
                  <span className="font-display text-[36px] leading-none tracking-wide text-white">
                    {detail!.homeScore}:{detail!.awayScore}
                  </span>
                  <span className="mt-1 block text-[10px] font-semibold uppercase tracking-widest text-white/50">
                    {detail?.statusDetail || (detail?.status === "post" ? "FT" : "")}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-display text-[28px] leading-none tracking-wide text-white">
                    {detail ? timeLabel(detail.matchDate) : light ? timeLabel(light.date) : "--:--"}
                  </span>
                  <span className="mt-1 block text-[10px] font-semibold uppercase tracking-widest text-white/50">
                    Coup d&apos;envoi
                  </span>
                </>
              )}
            </div>
            <div className="flex flex-col items-center gap-1.5">
              <TeamBadge name={awayName} logo={light?.away.logo ?? detail?.away.logo ?? null} size={56} />
              <span className="max-w-[104px] text-center text-[10px] font-extrabold leading-[1.3] tracking-wide text-white">
                {awayName.toUpperCase()}
              </span>
            </div>
          </div>

          {/* lieu */}
          <div className="relative flex justify-center pb-3">
            <span className="inline-flex max-w-[85%] items-center gap-1.5 rounded-full bg-ink-3/80 px-3 py-1 text-[10.5px] font-bold uppercase tracking-wide text-white/70 backdrop-blur">
              <MapPin size={10} strokeWidth={2.4} className="shrink-0 text-neon" />
              <span className="truncate">
                {detail?.venue.name ?? light?.venue.name ?? "Stade"}
                {detail?.venue.city ? ` · ${detail.venue.city}` : ""}
              </span>
            </span>
          </div>
        </div>

        {/* ---------- CONTENU ---------- */}
        {loading ? (
          <LoadingPanel label="Le moteur VOLTRIX analyse le match…" />
        ) : error || !detail || !pred ? (
          <ErrorPanel message={error ?? "Analyse indisponible"} onRetry={() => void load()} />
        ) : (
          <main className="px-5 pb-14">
            {/* ---------- PRONO DU MOTEUR : meilleur rapport gains/risque ---------- */}
            <section className="rounded-[26px] bg-neon px-5 pb-4 pt-4 text-black">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10.5px] font-black uppercase tracking-[0.2em] text-black/50">
                  Prono du moteur · Gains / risque
                </p>
                <span className="flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-black/70">
                  <span title={`Confiance ${pred.confidence}/5`}>{confidenceStars(pred.confidence)}</span>
                  {pred.confidenceLabel}
                </span>
              </div>
              <p className="mt-1 font-display text-[25px] leading-tight tracking-wide text-black">
                {bestPick ? bestPick.pick.toUpperCase() : "—"}
              </p>
              <p className="mt-0.5 text-[10.5px] font-bold text-black/70">
                {bestPick
                  ? `${bestPick.market} · probabilité ${pct(bestPick.prob)}${
                      bestPick.odds != null
                        ? ` · cote ${bestPick.odds.toFixed(2)}${bestPick.oddsSource === "equitable" ? " (équit.)" : ""}`
                        : ""
                    }`
                  : ""}
              </p>
              {bestPick?.note ? (
                <p className="mt-0.5 text-[10px] font-semibold text-black/55">{bestPick.note}</p>
              ) : null}

              {/* barre 1X2 segmentée : largeur = probabilité */}
              <div
                className="mt-3.5 flex h-[46px] overflow-hidden rounded-2xl bg-black/15"
                role="img"
                aria-label={`Probabilités : ${homeShort} ${Math.round(pred.probs.home * 100)} %, nul ${Math.round(pred.probs.draw * 100)} %, ${awayShort} ${Math.round(pred.probs.away * 100)} %`}
              >
                {segments.map((s, i) => {
                  const best = s.value >= Math.max(...segments.map((x) => x.value));
                  return (
                    <div
                      key={s.id}
                      className={`flex min-w-0 flex-col items-center justify-center gap-[3px] border-black/10 px-1 ${
                        i > 0 ? "border-l" : ""
                      } ${best ? "bg-black text-neon" : "text-black/75"}`}
                      style={{ flexGrow: Math.max(0.09, s.value) }}
                    >
                      <span className="w-full truncate text-center text-[10.5px] font-bold uppercase tracking-wider opacity-70">
                        {s.odds != null ? `${s.label} ${s.odds.toFixed(2)}` : s.label}
                      </span>
                      <span className="text-[14px] font-black leading-none">{Math.round(s.value * 100)}%</span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* ---------- onglets (décalés sous la barre compacte quand visible) ---------- */}
            <div
              className={`no-scrollbar sticky z-20 -mx-5 mt-4 flex gap-1.5 overflow-x-auto bg-ink/95 px-5 py-2 backdrop-blur transition-[top] duration-300 ease-out ${
                compact ? "" : "top-0"
              }`}
              style={compact ? { top: `${COMPACT_H}px` } : undefined}
            >
              {TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  aria-pressed={tab === t.id}
                  className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wide transition-colors ${
                    tab === t.id ? "bg-neon text-black" : "bg-ink-3 text-white/60 hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
              {/* ---------------- SYNTHÈSE ---------------- */}
              {tab === "synthese" ? (
                <div>
                  {/* Retouche design 2026-11-20 : « En bref » remplacée par
                      la Double chance — marché parieur clé en tête de la
                      synthèse (déplacée depuis l'onglet Marchés). */}
                  <SectionTitle>Double chance</SectionTitle>
                  {pred.doubleChance ? (
                    <div className="space-y-1.5">
                      {[
                        { label: `1X — ${homeShort} ou nul`, p: pred.doubleChance.p1x, o: pred.doubleChance.odds1x },
                        { label: "12 — pas de nul", p: pred.doubleChance.p12, o: pred.doubleChance.odds12 },
                        { label: `X2 — ${awayShort} ou nul`, p: pred.doubleChance.px2, o: pred.doubleChance.oddsX2 },
                      ].map((dc) => (
                        <div key={dc.label} className="flex items-center gap-3 rounded-2xl bg-ink-3 px-3.5 py-2">
                          <span className="w-[132px] text-[10.5px] font-bold text-white/60">{dc.label}</span>
                          <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-black/50">
                            <div
                              className="h-full rounded-full bg-neon"
                              style={{ width: `${Math.min(100, dc.p * 100)}%` }}
                            />
                          </div>
                          <span className="w-11 text-right text-[11px] font-black text-white/80">{pct(dc.p, 1)}</span>
                          <span className="w-11 text-right font-display text-[12px] font-black text-white/90">
                            {dc.o.toFixed(2)}
                          </span>
                        </div>
                      ))}
                      <p className="mt-1 text-[10px] leading-relaxed text-white/35">
                        Cotes{" "}
                        {pred.doubleChance.source === "bookmaker"
                          ? "dérivées du 1X2 réel du bookmaker (dé-marge puis marge bornée 3-8 %)"
                          : "équitables (1/proba, marge 7 %) — ESPN ne publie pas ce marché"}{" "}
                        · probabilités = 1X2 calé marché.
                      </p>
                    </div>
                  ) : null}

                  {/* Retouche design 2026-11-20 : « Scores exacts les plus
                      probables » remplacée par les pronostics BTTS Oui/Non
                      (déplacée depuis l'onglet Marchés). Le BTTS est LE
                      marché parieur après 1X2/DC — cotes équitables
                      1/p − marge 7 %, plafond 20 (ESPN non publié). */}
                  <SectionTitle>Les deux équipes marquent</SectionTitle>
                  <div className="grid grid-cols-2 gap-2">
                    {(() => {
                      const fq = (p: number) =>
                        Math.min(20, Math.max(1.04, Math.round((1 / Math.min(p, 0.97)) * 0.93 * 100) / 100));
                      return (
                        <>
                          <ProbBar label="BTTS Oui" value={pred.btts.yes} odds={fq(pred.btts.yes)} />
                          <ProbBar label="BTTS Non" value={pred.btts.no} odds={fq(pred.btts.no)} />
                        </>
                      );
                    })()}
                  </div>
                  {(() => {
                    const fq = (p: number) => Math.min(20, Math.max(1.04, Math.round((1 / Math.min(p, 0.97)) * 0.93 * 100) / 100));
                    return (
                      <p className="mt-1 text-[10px] font-bold text-white/45">
                        Cotes équitables : Oui {fq(pred.btts.yes).toFixed(2)} · Non {fq(pred.btts.no).toFixed(2)}
                        <span className="text-white/30"> (1/proba − marge 7 %, marché non publié par ESPN)</span>
                      </p>
                    );
                  })()}

                  <SectionTitle>Premier but</SectionTitle>
                  {/* ---- carte titre : minute attendue (moteur dédié) ---- */}
                  {pred.firstGoalHeadline ? (
                    <div className="mb-3 rounded-2xl bg-ink-3 px-3.5 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10.5px] font-black uppercase tracking-widest text-white/40">
                          1er but attendu
                        </p>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-black uppercase tracking-wide ${
                            pred.firstGoalHeadline.basis === "equipes"
                              ? "bg-neon/15 text-neon"
                              : "bg-white/10 text-white/50"
                          }`}
                        >
                          {pred.firstGoalHeadline.basis === "equipes"
                            ? `${pred.firstGoalHeadline.sampleMatches} matchs réels`
                            : "profil de ligue"}
                        </span>
                      </div>
                      {pred.firstGoalHeadline.expectedMinute != null ? (
                        <>
                          <p className="mt-1 font-display text-[30px] leading-none tracking-wide text-white">
                            <span className="text-neon">{pred.firstGoalHeadline.expectedMinute}</span>
                            <span className="ml-1 text-[14px] font-bold text-white/60">
                              e minute
                            </span>
                          </p>
                          <p className="mt-1 text-[10.5px] font-semibold text-white/50">
                            Fenêtre attendue : {pred.firstGoalTiming[highlightWindow]?.label} (
                            {pct(pred.firstGoalTiming[highlightWindow]?.prob ?? 0, 1)})
                          </p>
                        </>
                      ) : (
                        <p className="mt-1 text-[12px] font-bold leading-snug text-white/80">
                          Match très fermé : {pct(pred.firstGoalHeadline.noGoalProb)} de risque de 0-0 —
                          le 1er but n&apos;est pas garanti.
                        </p>
                      )}
                      {pred.firstGoalHeadline.basis === "equipes" &&
                      (pred.firstGoalHeadline.homeMedianMinute != null || pred.firstGoalHeadline.awayMedianMinute != null) ? (
                        <div className="mt-2.5 grid grid-cols-2 gap-2">
                          {[
                            { name: detail.home.name, med: pred.firstGoalHeadline.homeMedianMinute },
                            { name: detail.away.name, med: pred.firstGoalHeadline.awayMedianMinute },
                          ].map((t) => (
                            <div key={t.name} className="rounded-xl bg-black/40 px-2.5 py-2">
                              <p className="truncate text-[10.5px] font-bold uppercase tracking-wider text-white/35">
                                {t.name}
                              </p>
                              <p className="mt-0.5 text-[10.5px] font-black text-white/85">
                                {t.med != null ? (
                                  <>
                                    1er but médian <span className="text-neon">{t.med}e</span>
                                  </>
                                ) : (
                                  "—"
                                )}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    {pred.firstGoalTiming.map((w, i) => (
                      <div
                        key={w.window}
                        className={`flex items-center gap-3 rounded-2xl px-3.5 py-2 ${
                          i === highlightWindow
                            ? "bg-ink-3 ring-1 ring-neon/40"
                            : "bg-ink-3"
                        }`}
                      >
                        <span className="w-[110px] text-[10.5px] font-bold text-white/60">{w.label}</span>
                        <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-black/50">
                          <div
                            className={`h-full rounded-full ${i === highlightWindow ? "bg-neon" : "bg-white/70"}`}
                            style={{ width: `${Math.min(100, w.prob * 300)}%` }}
                          />
                        </div>
                        <span className="w-11 text-right text-[11px] font-black text-white/80">{pct(w.prob, 1)}</span>
                      </div>
                    ))}
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {[
                        { k: detail.home.name, v: pred.firstToScore.home },
                        { k: "Aucun but", v: pred.firstToScore.noGoal },
                        { k: detail.away.name, v: pred.firstToScore.away },
                      ].map((x) => (
                        <div key={x.k} className="rounded-2xl bg-ink-3 px-2 py-2 text-center">
                          <p className="truncate text-[10px] font-bold uppercase tracking-wider text-white/40">{x.k}</p>
                          <p className="mt-1 text-[14px] font-black text-white">{pct(x.v)}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* détail du calcul : replié par défaut */}
                  <details className="group mt-6 rounded-2xl bg-ink-3">
                    <summary className="flex cursor-pointer select-none list-none items-center justify-between px-4 py-3 [&::-webkit-details-marker]:hidden">
                      <span className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.14em] text-white/70">
                        <span className="h-[3px] w-3.5 rounded-full bg-neon" aria-hidden="true" />
                        Détail du calcul
                      </span>
                      <ChevronDown size={15} strokeWidth={2.6} className="shrink-0 text-white/50 transition-transform duration-200 group-open:rotate-180" />
                    </summary>
                    <div className="space-y-2.5 px-3 pb-3">
                      <ComponentRow
                        name="VOLTRIX (affiché)"
                        probs={pred.probs}
                        note={pred.market1x2 ? "calé marché 65/35" : "sans cotes"}
                      />
                      {pred.raw1x2 ? (
                        <ComponentRow
                          name="Modèle brut"
                          probs={pred.raw1x2}
                          note="value / écarts vs marché"
                        />
                      ) : null}
                      {pred.market1x2 ? (
                        <ComponentRow
                          name="Marché dé-margé"
                          probs={pred.market1x2}
                          note="cotes bookmaker"
                        />
                      ) : null}
                      <ComponentRow name="Poisson" probs={pred.poisson} note={pred.mc ? "bivarié + MC" : "buts attendus"} />
                      <ComponentRow name="Elo" probs={pred.elo} note="force relative" />
                      <ComponentRow name="Forme" probs={pred.form} note="5 derniers" />
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { k: detail.home.name, v: pred.lambda.home },
                          { k: "Total", v: pred.lambda.total },
                          { k: detail.away.name, v: pred.lambda.away },
                        ].map((x) => (
                          <div key={x.k} className="rounded-2xl bg-black/30 px-2 py-2.5 text-center">
                            <p className="truncate text-[10px] font-bold uppercase tracking-wider text-white/40">{x.k}</p>
                            <p className="mt-1 text-[17px] font-black text-neon">λ {x.v.toFixed(2)}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </details>
                </div>
              ) : null}

              {/* ---------------- PERFORMANCE (forme récente + compo terrain + absents) ---------------- */}
              {tab === "performance" ? (
                <div>
                  <SectionTitle>Performances récentes</SectionTitle>
                  {(() => {
                    const homeRec = summarizeRecentForm(detail.home);
                    const awayRec = summarizeRecentForm(detail.away);
                    const cards = [
                      { team: detail.home, rec: homeRec, isHome: true },
                      { team: detail.away, rec: awayRec, isHome: false },
                    ];
                    return (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {cards.map(({ team, rec, isHome }) => (
                          <div key={team.id} className="rounded-2xl bg-ink-3 p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <TeamBadge name={team.name} logo={team.logo} size={30} />
                                <div className="min-w-0">
                                  <p className="truncate text-[11.5px] font-black uppercase tracking-wide text-white">
                                    {team.name}
                                  </p>
                                  <p className="text-[9.5px] font-bold text-white/40">
                                    {rec.count > 0 ? `${rec.count} derniers matchs` : "Historique indisponible"}
                                  </p>
                                </div>
                              </div>
                              <span
                                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                  isHome ? "bg-neon" : "bg-[#ff6b6b]"
                                }`}
                              />
                            </div>

                            {/* Bilan V / N / D */}
                            <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                              <div className="rounded-xl bg-neon/15 px-2 py-1.5">
                                <p className="text-[9px] font-black uppercase text-neon/80">Victoires</p>
                                <p className="font-display text-[18px] leading-tight text-neon">{rec.wins}</p>
                              </div>
                              <div className="rounded-xl bg-white/10 px-2 py-1.5">
                                <p className="text-[9px] font-black uppercase text-white/55">Nuls</p>
                                <p className="font-display text-[18px] leading-tight text-white">{rec.draws}</p>
                              </div>
                              <div className="rounded-xl bg-[#ff5d5d]/15 px-2 py-1.5">
                                <p className="text-[9px] font-black uppercase text-[#ff8e8e]">Défaites</p>
                                <p className="font-display text-[18px] leading-tight text-[#ff6b6b]">{rec.losses}</p>
                              </div>
                            </div>

                            {/* Buts marqués / encaissés (récent + moyenne saison) */}
                            <div className="mt-2 grid grid-cols-2 gap-1.5 text-center">
                              <div className="rounded-xl bg-black/35 px-2.5 py-1.5">
                                <p className="text-[9px] font-bold uppercase text-white/40">Buts marqués</p>
                                <p className="text-[13px] font-black text-white">
                                  {rec.gf}{" "}
                                  <span className="text-[10px] font-semibold text-white/45">
                                    ({team.goalsForPerMatch.toFixed(2)}/m)
                                  </span>
                                </p>
                              </div>
                              <div className="rounded-xl bg-black/35 px-2.5 py-1.5">
                                <p className="text-[9px] font-bold uppercase text-white/40">Buts encaissés</p>
                                <p className="text-[13px] font-black text-white">
                                  {rec.ga}{" "}
                                  <span className="text-[10px] font-semibold text-white/45">
                                    ({team.goalsAgainstPerMatch.toFixed(2)}/m)
                                  </span>
                                </p>
                              </div>
                            </div>

                            {/* Détail des derniers matchs */}
                            {team.form.length > 0 ? (
                              <div className="mt-2.5 space-y-1 border-t border-white/5 pt-2">
                                {team.form.map((g, i) => (
                                  <div key={i} className="flex items-center justify-between gap-2 text-[10px]">
                                    <span className="min-w-0 truncate text-white/65">
                                      <span className="text-white/35">{g.home ? "Dom" : "Ext"} · </span>
                                      {g.opponent}
                                    </span>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span className="font-bold text-white/85">{g.score}</span>
                                      <span
                                        className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-black ${
                                          g.result === "W"
                                            ? "bg-neon text-black"
                                            : g.result === "D"
                                              ? "bg-white/20 text-white"
                                              : "bg-[#ff5d5d] text-white"
                                        }`}
                                      >
                                        {g.result === "W" ? "V" : g.result === "D" ? "N" : "D"}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  <SectionTitle>Compositions sur le terrain</SectionTitle>
                  <FootballPitch
                    lineups={liveLineups !== undefined ? liveLineups : detail.lineups}
                    homeName={detail.home.name}
                    awayName={detail.away.name}
                    homeLogo={detail.home.logo}
                    awayLogo={detail.away.logo}
                    onSelectPlayer={(player: LineupPlayer, teamName: string) =>
                      setSelectedPlayer({
                        id: player.id,
                        name: player.name,
                        teamName,
                        jersey: player.jersey,
                        position: player.position,
                      })
                    }
                  />

                  <SectionTitle>Absents &amp; joueurs incertains</SectionTitle>
                  {(() => {
                    const homeInj = detail.teamInjuries?.home ?? [];
                    const awayInj = detail.teamInjuries?.away ?? [];
                    const renderTeamInj = (teamName: string, list: EspnInjury[], fallbackNote: string | null) => (
                      <div className="rounded-2xl bg-ink-3 p-3.5">
                        <p className="mb-2 text-[10.5px] font-black uppercase tracking-wider text-white/75">
                          {teamName}
                        </p>
                        {list.length === 0 ? (
                          <p className="text-[10.5px] font-semibold text-white/45">
                            {fallbackNote ?? "Aucun absent signalé par ESPN."}
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {list.map((inj, i) => {
                              const clickable = Boolean(inj.athleteId);
                              return (
                                <button
                                  key={`${inj.playerName}-${i}`}
                                  type="button"
                                  disabled={!clickable}
                                  onClick={() => {
                                    if (!clickable) return;
                                    setSelectedPlayer({
                                      id: inj.athleteId ?? null,
                                      name: inj.playerName,
                                      teamName,
                                      position: inj.position,
                                    });
                                  }}
                                  className={`flex w-full items-center justify-between gap-2 rounded-xl bg-black/35 px-3 py-2 text-left ${
                                    clickable ? "transition-colors hover:bg-black/55" : "cursor-default"
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-[11px] font-bold text-white">
                                      {inj.playerName}
                                      {inj.position ? (
                                        <span className="ml-1.5 text-[9.5px] font-semibold text-white/40">
                                          ({inj.position})
                                        </span>
                                      ) : null}
                                    </p>
                                    {inj.detail ? (
                                      <p className="truncate text-[9.5px] font-semibold text-white/45">{inj.detail}</p>
                                    ) : null}
                                  </div>
                                  <span className="shrink-0 rounded-full bg-[#ffb84d]/20 px-2 py-0.5 text-[9.5px] font-black uppercase text-[#ffb84d]">
                                    {translateInjuryStatus(inj.status)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                    return (
                      <div className="space-y-2">
                        {renderTeamInj(detail.home.name, homeInj, detail.context.injuriesNoteHome)}
                        {renderTeamInj(detail.away.name, awayInj, detail.context.injuriesNoteAway)}
                      </div>
                    );
                  })()}
                </div>
              ) : null}

              {/* ---------------- MARCHÉS (value bets d'abord) ---------------- */}
              {tab === "marches" ? (
                <div>
                  <SectionTitle
                    right={
                      pred.valueBets.length ? (
                        <span className="rounded-full bg-neon px-2 py-0.5 text-[10px] font-black uppercase text-black">
                          {pred.valueBets.length} value
                        </span>
                      ) : undefined
                    }
                  >
                    Value bets (edge / Kelly)
                  </SectionTitle>
                  {pred.valueBets.length === 0 ? (
                    <p className="rounded-2xl bg-ink-3 px-4 py-3 text-[10.5px] font-semibold text-white/45">
                      {detail.odds?.hasOdds
                        ? "Aucune value bet détectée — le marché est aligné avec le modèle."
                        : "Pas de cotes publiées par ESPN pour ce match : les value bets nécessitent une cote de référence."}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {pred.valueBets.map((vb, i) => (
                        <div key={i} className="rounded-2xl bg-ink-3 px-3.5 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block truncate text-[12px] font-black text-white">{vb.pick}</span>
                              <span className="text-[10.5px] font-bold uppercase tracking-wider text-white/40">
                                {vb.market} · modèle {pct(vb.modelProb)} · cote {oddsFmt(vb.odds)}
                              </span>
                              <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-black text-white/70">
                                Mise conseillée {stakeFmt(vb.kelly)} (Kelly ¼)
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              <EdgeChip edge={vb.edge} />
                              <span className="rounded-full bg-black/60 px-2 py-0.5 text-[10.5px] font-black text-white/70">
                                K {Math.round(vb.kelly * 100)}%
                              </span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <SectionTitle>Plus/Moins — échelle du moteur</SectionTitle>
                  <div className="space-y-2">
                    {pred.overUnder.map((ou) => {
                      const oddsOver = detail.odds?.total.over.line === ou.line ? detail.odds.total.over.closeOdds : null;
                      const oddsUnder = detail.odds?.total.under.line === ou.line ? detail.odds.total.under.closeOdds : null;
                      return (
                        <div key={ou.line} className="rounded-2xl bg-ink-3 px-3.5 py-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black text-white">Ligne {ou.line.toFixed(1)}</span>
                            {ou.line === 2.5 ? (
                              <span className="rounded-full bg-neon px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-black">
                                {ou.over >= 0.5 ? "Plus de 2.5" : "Moins de 2.5"} · {pct(Math.max(ou.over, ou.under))}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <ProbBar label={`Over ${oddsOver ? oddsFmt(oddsOver) : ""}`} value={ou.over} compact />
                            <ProbBar label={`Under ${oddsUnder ? oddsFmt(oddsUnder) : ""}`} value={ou.under} compact />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Distribution du total de buts — Poisson bivarié + Monte Carlo (nov. 2026) */}
                  {pred.mc ? (
                    <div className="rounded-2xl bg-ink-3 px-3.5 py-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-black text-white">Distribution des buts</span>
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-white/35">
                          {pred.mc.iterations.toLocaleString("fr-FR")} sim. MC · écart {pct(pred.mc.agreement, 1)}
                        </span>
                      </div>
                      <div className="mt-2.5 flex h-14 items-end gap-1">
                        {(() => {
                          const hist = pred.mc.totalGoalsHist;
                          const max = Math.max(...hist);
                          return hist.map((p, t) => (
                            <div
                              key={t}
                              className="flex-1 rounded-t-[3px] bg-neon/85"
                              style={{ height: `${Math.max(3, (p / max) * 100)}%` }}
                              title={`${t} but${t > 1 ? "s" : ""} : ${pct(p, 1)}`}
                            />
                          ));
                        })()}
                      </div>
                      <div className="mt-1 flex gap-1">
                        {pred.mc.totalGoalsHist.map((_, t) => (
                          <span key={t} className="flex-1 text-center text-[10.5px] font-bold text-white/35">
                            {t}
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-[10.5px] leading-relaxed text-white/40">
                        Poisson bivarié (λ³ {pred.mc.lambda3.toFixed(2)} · seed {pred.mc.seed}) · médiane {pred.mc.medianGoals} buts · victoire sans encaisser :{" "}
                        {pct(pred.mc.winToNil.home, 1)} / {pct(pred.mc.winToNil.away, 1)}
                      </p>
                    </div>
                  ) : null}

                  {/* Double chance + BTTS Oui/Non : déplacés en tête de
                      l'onglet Synthèse (retouche design 2026-11-20) —
                      plus de doublon ici. */}

                  {/* v2.5 — handicap (DNB + AH) : marchés parieurs exacts de
                      la grille calibrée, cotes équitables (ESPN ne publie pas). */}
                  {pred.handicap ? (
                    <>
                      <SectionTitle>Handicap</SectionTitle>
                      <div className="space-y-1.5">
                        <div className="grid grid-cols-2 gap-2">
                          <ProbBar
                            label={`DNB ${homeShort}`}
                            value={pred.handicap.dnb.home}
                            odds={pred.handicap.dnb.oddsHome}
                          />
                          <ProbBar
                            label={`DNB ${awayShort}`}
                            value={pred.handicap.dnb.away}
                            odds={pred.handicap.dnb.oddsAway}
                          />
                        </div>
                        {pred.handicap.ah.map((h) => (
                          <div key={h.line} className="flex items-center gap-3 rounded-2xl bg-ink-3 px-3.5 py-2">
                            <span className="w-[104px] text-[10.5px] font-bold text-white/60">{h.label}</span>
                            <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-black/50">
                              <div className="h-full rounded-full bg-neon" style={{ width: `${Math.min(100, h.home * 100)}%` }} />
                            </div>
                            <span className="w-11 text-right text-[11px] font-black text-white/80">{pct(h.home, 1)}</span>
                            <span className="w-11 text-right font-display text-[12px] font-black text-white/90">
                              {h.oddsHome.toFixed(2)}
                            </span>
                          </div>
                        ))}
                        <p className="mt-1 text-[10px] leading-relaxed text-white/35">
                          DNB = victoire hors nul (remboursé si nul) · AH ±0.5/±1.5 : la probabilité affichée est celle
                          du favori couvrant le handicap. Probabilités exactes de la grille Poisson bivariée calée sur la
                          cote O/U réelle — cotes équitables (1/proba − marge 7 %), ESPN ne publie pas ces marchés.
                        </p>
                      </div>
                    </>
                  ) : null}

                  {/* v2.5 — totaux PAR ÉQUIPE (marginaux exacts de la grille). */}
                  {pred.teamTotals ? (
                    <>
                      <SectionTitle>Totaux par équipe</SectionTitle>
                      <div className="space-y-2">
                        {[
                          { name: detail.home.name, short: homeShort, tt: pred.teamTotals.home },
                          { name: detail.away.name, short: awayShort, tt: pred.teamTotals.away },
                        ].map((t) => (
                          <div key={t.name} className="rounded-2xl bg-ink-3 px-3.5 py-2.5">
                            <p className="text-[10px] font-black uppercase tracking-wider text-white/45">{t.name}</p>
                            <div className="mt-1.5 space-y-1">
                              {t.tt.map((e) => (
                                <div key={e.line} className="flex items-center gap-3">
                                  <span className="w-[64px] text-[10.5px] font-bold text-white/60">
                                    {e.line.toFixed(1)} buts+
                                  </span>
                                  <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-black/50">
                                    <div className="h-full rounded-full bg-neon" style={{ width: `${Math.min(100, e.over * 100)}%` }} />
                                  </div>
                                  <span className="w-11 text-right text-[11px] font-black text-white/80">{pct(e.over, 1)}</span>
                                  <span className="w-11 text-right font-display text-[12px] font-black text-white/90">
                                    {e.oddsOver.toFixed(2)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                        <p className="mt-1 text-[10px] leading-relaxed text-white/35">
                          Probabilité que chaque équipe marque plus de 0.5 / 1.5 but — marginaux EXACTS de la grille
                          bivariée calée marché. Cotes équitables (marché non publié par ESPN).
                        </p>
                      </div>
                    </>
                  ) : null}
                  {pred.raw ? (
                    <p className="mt-2 text-[10.5px] leading-relaxed text-white/35">
                      Probabilités brutes (pré-calibrage marché) : Over {pct(pred.raw.overUnder[0]?.over, 1)} · BTTS Oui {pct(pred.raw.btts.yes, 1)}. La calibration marché s&apos;applique aux totals.
                    </p>
                  ) : null}

                  {pred.oddsMovement ? (
                    <div className="mt-4 flex items-start gap-2 rounded-2xl bg-black/50 px-3.5 py-3 ring-1 ring-white/10">
                      <TrendingUp size={14} className="mt-0.5 shrink-0 text-neon" />
                      <p className="text-[10px] font-semibold leading-relaxed text-white/65">{pred.oddsMovement}</p>
                    </div>
                  ) : null}

                  {detail.odds ? (
                    <p className="mt-3 text-center text-[10.5px] font-semibold uppercase tracking-widest text-white/30">
                      Cotes {detail.odds.provider} · open/close capturées à la prédiction
                    </p>
                  ) : null}
                </div>
              ) : null}

              {/* ---------------- H2H ---------------- */}
              {tab === "h2h" ? (
                <div>
                  <SectionTitle>Confrontations</SectionTitle>
                  <div className="mb-3 grid grid-cols-3 gap-2">
                    {[
                      { k: detail.home.name, v: detail.h2hSummary.homeWins, tone: "bg-neon text-black" },
                      { k: "Nuls", v: detail.h2hSummary.draws, tone: "bg-white/15 text-white" },
                      { k: detail.away.name, v: detail.h2hSummary.awayWins, tone: "bg-[#ff5d5d]/80 text-white" },
                    ].map((x) => (
                      <div key={x.k} className={`rounded-2xl px-2 py-3 text-center ${x.tone}`}>
                        <p className="truncate text-[10px] font-bold uppercase tracking-wider opacity-70">{x.k}</p>
                        <p className="mt-1 font-display text-[22px] leading-none">{x.v}</p>
                      </div>
                    ))}
                  </div>
                  {detail.h2h.length === 0 ? (
                    <p className="rounded-2xl bg-ink-3 px-4 py-3 text-[10.5px] font-semibold text-white/45">
                      Aucune confrontation sur les deux dernières saisons (calendriers ESPN).
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {detail.h2h.map((h, i) => (
                        <div key={i} className="flex items-center justify-between rounded-2xl bg-ink-3 px-3.5 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-bold text-white">
                              {h.homeTeam} <span className="mx-1 rounded bg-black/50 px-1.5 py-0.5 font-display text-[12px] text-neon">{h.score}</span> {h.awayTeam}
                            </p>
                            <p className="text-[10.5px] font-semibold text-white/35">
                              {new Date(h.date).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" })}
                            </p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                            h.winner === "home" ? "bg-neon text-black" : h.winner === "away" ? "bg-[#ff5d5d] text-white" : "bg-white/15 text-white/70"
                          }`}>
                            {h.winner === "draw" ? "Nul" : "Victoire"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="mt-3 text-[10.5px] leading-relaxed text-white/30">
                    Historique lu dans les calendriers ESPN des deux équipes (2 saisons) — comptage par identifiant d&apos;équipe, les deux ordres domicile/extérieur.
                  </p>
                </div>
              ) : null}

              {/* ---------------- CONTEXTE ---------------- */}
              {tab === "contexte" ? (
                <div>
                  {detail.context.isDerby ? (
                    <div className="mt-4 flex items-center gap-2 rounded-2xl bg-neon px-3.5 py-3 text-black">
                      <span className="text-[16px]">🔥</span>
                      <p className="text-[11px] font-black uppercase tracking-wide">{detail.context.derbyLabel ?? "Derby"}</p>
                    </div>
                  ) : null}

                  <SectionTitle>Enjeux</SectionTitle>
                  <div className="space-y-2">
                    <div className="rounded-2xl bg-ink-3 px-3.5 py-3">
                      <p className="text-[10.5px] font-black uppercase tracking-widest text-white/40">{detail.home.name}</p>
                      <p className="mt-1 text-[11px] font-semibold leading-relaxed text-white/80">{detail.context.stakesHome}</p>
                    </div>
                    <div className="rounded-2xl bg-ink-3 px-3.5 py-3">
                      <p className="text-[10.5px] font-black uppercase tracking-widest text-white/40">{detail.away.name}</p>
                      <p className="mt-1 text-[11px] font-semibold leading-relaxed text-white/80">{detail.context.stakesAway}</p>
                    </div>
                  </div>

                  {detail.context.weather ? (
                    <>
                      <SectionTitle>Météo</SectionTitle>
                      <div className="flex items-center gap-3 rounded-2xl bg-ink-3 px-3.5 py-3">
                        <Umbrella size={18} className="shrink-0 text-neon" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[11.5px] font-black text-white">
                            {detail.context.weather.description} · {detail.context.weather.tempC}°C · vent {detail.context.weather.windKmh} km/h
                          </p>
                          <p className="text-[10.5px] font-semibold text-white/45">Impact moteur : {detail.context.weather.impact}</p>
                        </div>
                      </div>
                    </>
                  ) : null}

                  <SectionTitle>Alertes effectifs &amp; fatigue</SectionTitle>
                  <div className="space-y-1.5">
                    {[
                      { team: detail.home.name, inj: detail.context.injuriesNoteHome, fat: detail.context.fatigueNoteHome },
                      { team: detail.away.name, inj: detail.context.injuriesNoteAway, fat: detail.context.fatigueNoteAway },
                    ].map((x) => (
                      <div key={x.team} className="rounded-2xl bg-ink-3 px-3.5 py-3">
                        <p className="text-[10px] font-black uppercase tracking-wide text-white/70">{x.team}</p>
                        <p className="mt-1 text-[10.5px] font-semibold text-white/60">🚑 {x.inj ?? "—"}</p>
                        <p className="mt-0.5 text-[10.5px] font-semibold text-white/60">⏱ {x.fat ?? "—"}</p>
                      </div>
                    ))}
                  </div>

                  <SectionTitle>Profils équipes</SectionTitle>
                  <div className="grid gap-2.5">
                    {teamBlock(detail.home)}
                    {teamBlock(detail.away)}
                  </div>

                  {/* carte stade illustrée — même photo que le héros */}
                  <SectionTitle>Stade</SectionTitle>
                  <div className="overflow-hidden rounded-2xl bg-ink-3">
                    <div className="relative h-24">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={stadiumImg}
                        alt={detail.venue.name ?? "Stade du match"}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-ink-3 via-ink-3/30 to-transparent" />
                    </div>
                    <div className="px-3.5 pb-3 pt-1">
                      <p className="text-[11.5px] font-black text-white">
                        {detail.venue.name ?? "Stade inconnu"}
                      </p>
                      <p className="mt-0.5 text-[10.5px] font-semibold text-white/45">
                        {[detail.venue.city, detail.venue.country].filter(Boolean).join(", ") || "Lieu non communiqué"}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}
            </motion.div>
          </main>
        )}
      </div>

      {selectedPlayer && detail ? (
        <PlayerDetailModal
          selected={selectedPlayer}
          leagueCode={detail.leagueCode}
          extraInjuries={selectedPlayerInjuries}
          onClose={() => setSelectedPlayer(null)}
        />
      ) : null}

      {loading ? (
        <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/70 px-3.5 py-2 ring-1 ring-white/10">
          <Loader2 size={12} className="animate-spin text-neon" />
          <span className="text-[10.5px] font-bold uppercase tracking-widest text-white/60">Analyse…</span>
        </div>
      ) : null}
    </div>
  );
}
