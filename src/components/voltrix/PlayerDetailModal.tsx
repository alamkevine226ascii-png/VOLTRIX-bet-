"use client";

import { useEffect, useState } from "react";
import { Activity, AlertCircle, Loader2, ShieldAlert, X } from "lucide-react";
import { fetchPlayerPhotos } from "@/lib/foot/player-photos";
import {
  fetchPlayerDetail,
  type EspnInjury,
  type PlayerDetail,
  type PlayerRecentMatchStat,
} from "@/lib/foot/espn";

export interface SelectedPlayerInput {
  id: string | null;
  name: string;
  teamName: string;
  jersey?: string | null;
  position?: string | null;
}

export function translateInjuryStatus(status: string | null | undefined): string {
  if (!status) return "Incertain";
  const lower = status.toLowerCase();
  if (lower === "out" || lower.includes("ruled out")) return "Forfait";
  if (lower.includes("doubtful")) return "Douteux";
  if (lower.includes("questionable") || lower.includes("day-to-day")) return "Incertain";
  if (lower.includes("suspend")) return "Suspendu";
  if (lower.includes("injured reserve") || lower === "ir") return "Blessé longue durée";
  return status;
}

function resultBadge(result: string): { label: string; cls: string } | null {
  const r = result.toUpperCase();
  if (r === "W") return { label: "V", cls: "bg-neon text-black" };
  if (r === "D") return { label: "N", cls: "bg-white/20 text-white" };
  if (r === "L") return { label: "D", cls: "bg-[#ff5d5d] text-white" };
  return null;
}

function matchStatPills(m: PlayerRecentMatchStat): Array<{ label: string; highlight?: boolean }> {
  const pills: Array<{ label: string; highlight?: boolean }> = [];
  if (m.goals != null && m.goals > 0) pills.push({ label: `⚽ ${m.goals} but${m.goals > 1 ? "s" : ""}`, highlight: true });
  if (m.assists != null && m.assists > 0) pills.push({ label: `🎯 ${m.assists} passe${m.assists > 1 ? "s" : ""}`, highlight: true });
  if (m.saves != null && m.saves > 0) pills.push({ label: `🧤 ${m.saves} arrêt${m.saves > 1 ? "s" : ""}` });
  if (m.cleanSheet != null && m.cleanSheet > 0) pills.push({ label: "Clean sheet", highlight: true });
  if (m.goalsConceded != null && m.saves != null) pills.push({ label: `${m.goalsConceded} encaissé${m.goalsConceded > 1 ? "s" : ""}` });
  if (m.shots != null && m.shots > 0) {
    pills.push({
      label: m.shotsOnTarget != null ? `${m.shots} tir${m.shots > 1 ? "s" : ""} (${m.shotsOnTarget} cadré${m.shotsOnTarget > 1 ? "s" : ""})` : `${m.shots} tir${m.shots > 1 ? "s" : ""}`,
    });
  }
  if (m.yellowCards != null && m.yellowCards > 0) pills.push({ label: `🟨 ${m.yellowCards}` });
  if (m.redCards != null && m.redCards > 0) pills.push({ label: `🟥 ${m.redCards}` });
  return pills;
}

export function PlayerDetailModal({
  selected,
  leagueCode,
  extraInjuries = [],
  onClose,
}: {
  selected: SelectedPlayerInput;
  leagueCode: string;
  extraInjuries?: EspnInjury[];
  onClose: () => void;
}) {
  const [loaded, setLoaded] = useState<{ forId: string; data: PlayerDetail | null } | null>(null);
  const [wikiPhoto, setWikiPhoto] = useState<{ forName: string; url: string | null } | null>(null);
  const [failedImgUrl, setFailedImgUrl] = useState<string | null>(null);

  useEffect(() => {
    const targetName = selected.name;
    let active = true;
    fetchPlayerPhotos([targetName])
      .then((m) => {
        if (active) setWikiPhoto({ forName: targetName, url: m[targetName] ?? null });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selected.name]);

  useEffect(() => {
    const targetId = selected.id;
    if (!targetId) return;
    let active = true;
    fetchPlayerDetail(leagueCode, targetId, extraInjuries)
      .then((res) => {
        if (active) setLoaded({ forId: targetId, data: res });
      })
      .catch(() => {
        if (active) setLoaded({ forId: targetId, data: null });
      });
    return () => {
      active = false;
    };
  }, [leagueCode, selected.id, extraInjuries]);

  const loading = Boolean(selected.id) && loaded?.forId !== selected.id;
  const data = selected.id && loaded?.forId === selected.id ? loaded.data : null;
  const photoSrc = data?.headshot ?? (wikiPhoto?.forName === selected.name ? wikiPhoto.url : null);
  const imgFailed = Boolean(photoSrc && failedImgUrl === photoSrc);

  const fallbackInjuries = extraInjuries.map((inj) => ({
    status: inj.status ?? "Absent / Incertain",
    detail: inj.detail ?? null,
    date: inj.date ?? null,
    source: "equipe" as const,
  }));

  const injuries = data ? data.injuries : fallbackInjuries;
  const displayName = data?.name ?? selected.name;
  const displayJersey = data?.jersey ?? selected.jersey;
  const displayPos = data?.position ?? selected.position;
  const displayTeam = data?.teamName ?? selected.teamName;

  return (
    <div
      className="absolute inset-0 z-50 flex flex-col justify-end bg-black/75 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Fiche joueur ${displayName}`}
    >
      <div
        className="no-scrollbar max-h-[86%] overflow-y-auto rounded-t-[28px] border-t border-white/10 bg-ink-2 px-5 pb-8 pt-4 shadow-[0_-16px_40px_rgba(0,0,0,0.65)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Poignée & bouton fermer */}
        <div className="mb-3 flex items-center justify-between">
          <div className="h-1 w-10 rounded-full bg-white/15" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fiche joueur"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-ink-3 text-white/70 transition-colors hover:bg-neon hover:text-black"
          >
            <X size={16} strokeWidth={2.5} />
          </button>
        </div>

        {/* En-tête joueur */}
        <div className="flex items-center gap-3.5 rounded-2xl bg-ink-3 p-3.5">
          {photoSrc && !imgFailed ? (
            <img
              src={photoSrc}
              alt={displayName}
              onError={() => setFailedImgUrl(photoSrc)}
              className="h-14 w-14 shrink-0 rounded-2xl bg-black/40 object-cover object-top ring-1 ring-white/15"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-neon font-display text-[22px] text-black">
              {displayJersey ?? "•"}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[20px] leading-tight tracking-wide text-white">
              {displayName}
            </p>
            <p className="mt-0.5 truncate text-[11px] font-bold text-neon">
              {displayTeam}
              {displayJersey ? ` · #${displayJersey}` : ""}
              {displayPos ? ` · ${displayPos}` : ""}
            </p>
            {(data?.age != null || data?.citizenship) ? (
              <p className="mt-0.5 text-[10px] font-semibold text-white/45">
                {[data?.age != null ? `${data.age} ans` : null, data?.citizenship].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-white/60">
            <Loader2 size={16} className="animate-spin text-neon" />
            <span className="text-[11px] font-bold uppercase tracking-wider">Chargement des stats ESPN…</span>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Blessures récentes & indisponibilités */}
            <div>
              <div className="mb-2 flex items-center gap-2">
                <ShieldAlert size={13} className="text-[#ffb84d]" />
                <h3 className="text-[10.5px] font-black uppercase tracking-[0.16em] text-white/60">
                  Blessures &amp; disponibilité récentes
                </h3>
              </div>
              {injuries.length === 0 ? (
                <div className="rounded-2xl bg-ink-3 px-3.5 py-2.5 text-[11px] font-semibold text-white/55">
                  Aucune blessure récente signalée dans les données ESPN.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {injuries.map((inj, i) => (
                    <div
                      key={i}
                      className="rounded-2xl bg-[#ffb84d]/10 px-3.5 py-2.5 ring-1 ring-[#ffb84d]/25"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-[#ffb84d] px-2 py-0.5 text-[9.5px] font-black uppercase text-black">
                          {translateInjuryStatus(inj.status)}
                        </span>
                        {inj.date ? (
                          <span className="text-[10px] font-semibold text-white/45">
                            {new Date(inj.date).toLocaleDateString("fr-FR", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                        ) : null}
                      </div>
                      {inj.detail ? (
                        <p className="mt-1.5 text-[11px] font-semibold leading-snug text-white/85">
                          {inj.detail}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Stats saison */}
            {data && data.seasonStats.length > 0 ? (
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <Activity size={13} className="text-neon" />
                  <h3 className="text-[10.5px] font-black uppercase tracking-[0.16em] text-white/60">
                    Bilan de la saison
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {data.seasonStats.map((st) => (
                    <div key={st.label} className="rounded-2xl bg-ink-3 px-3 py-2 text-center">
                      <p className="truncate text-[9.5px] font-bold uppercase tracking-wider text-white/40">
                        {st.label}
                      </p>
                      <p className="mt-1 font-display text-[17px] leading-none text-white">{st.value}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Performances récentes match par match */}
            <div>
              <div className="mb-2 flex items-center gap-2">
                <span className="h-[3px] w-3.5 rounded-full bg-neon" />
                <h3 className="text-[10.5px] font-black uppercase tracking-[0.16em] text-white/60">
                  Performances récentes
                </h3>
              </div>
              {!selected.id ? (
                <div className="flex items-center gap-2 rounded-2xl bg-ink-3 px-3.5 py-3 text-[11px] font-semibold text-white/50">
                  <AlertCircle size={14} className="shrink-0 text-white/40" />
                  Historique match par match indisponible sans identifiant joueur ESPN.
                </div>
              ) : !data || data.recentMatches.length === 0 ? (
                <div className="rounded-2xl bg-ink-3 px-3.5 py-3 text-[11px] font-semibold text-white/50">
                  Aucun match récent enregistré pour ce joueur sur ESPN.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {data.recentMatches.map((m) => {
                    const rb = resultBadge(m.result);
                    const pills = matchStatPills(m);
                    return (
                      <div key={m.eventId} className="rounded-2xl bg-ink-3 px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[11.5px] font-bold text-white">
                              {m.atVs} {m.opponent}{" "}
                              <span className="ml-1 rounded bg-black/50 px-1.5 py-0.5 font-display text-[11.5px] text-neon">
                                {m.score}
                              </span>
                            </p>
                            <p className="mt-0.5 truncate text-[10px] font-semibold text-white/40">
                              {m.date
                                ? new Date(m.date).toLocaleDateString("fr-FR", {
                                    day: "2-digit",
                                    month: "short",
                                  })
                                : "—"}
                              {m.leagueName ? ` · ${m.leagueName}` : ""}
                              {` · ${m.appearance}`}
                            </p>
                          </div>
                          {rb ? (
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-black ${rb.cls}`}>
                              {rb.label}
                            </span>
                          ) : null}
                        </div>
                        {pills.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {pills.map((pl, idx) => (
                              <span
                                key={idx}
                                className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                                  pl.highlight
                                    ? "bg-neon/15 text-neon"
                                    : "bg-black/40 text-white/75"
                                }`}
                              >
                                {pl.label}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
