/**
 * Tests unitaires & d'intégration pour :
 *  1. Le classement gains/risque « Prono du moteur » (pickAdvantageousBets & runEngine)
 *  2. Le placement des 11 titulaires sur le terrain (placeTeamPlayers)
 */
import { pickAdvantageousBets, runEngine } from "../src/lib/foot/prediction";
import { placeTeamPlayers } from "../src/components/voltrix/FootballPitch";
import type { EspnScheduleGame, TeamLineup } from "../src/lib/foot/espn";

let failures = 0;
function check(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "✓" : "✗ FAIL"} — ${name}${detail ? ` (${detail})` : ""}`);
  if (!cond) failures++;
}

// 1. Cas exact utilisateur : Real Madrid vs Roma (74% @ 1.07 vs BTTS 60% @ 1.50)
const realRoma = pickAdvantageousBets([
  {
    market: "1X2",
    family: "1X2",
    pick: "Victoire Real Madrid",
    prob: 0.74,
    odds: 1.07,
    oddsSource: "bookmaker",
    note: "Favori écrasant",
  },
  {
    market: "Double chance",
    family: "DC",
    pick: "1X (Dom ou nul)",
    prob: 0.91,
    odds: 1.04,
    oddsSource: "bookmaker",
    note: "Très sûr mais cote plancher",
  },
  {
    market: "BTTS",
    family: "BTTS",
    pick: "Les deux équipes marquent",
    prob: 0.6,
    odds: 1.5,
    oddsSource: "equitable",
    note: "Meilleur rapport gains/risque",
  },
]);
check(
  "Real vs Roma : BTTS 60 % @ 1.50 passe devant Victoire Real 74 % @ 1.07",
  realRoma[0]?.market === "BTTS" && realRoma[0]?.pick === "Les deux équipes marquent",
  `top = ${realRoma[0]?.market}: ${realRoma[0]?.pick} @ ${realRoma[0]?.odds}`,
);

// 2. Risque excessif (25% @ 4.50) ne doit pas battre un pari équilibré (60% @ 1.55)
const noLongshot = pickAdvantageousBets([
  {
    market: "1X2",
    family: "1X2",
    pick: "Victoire Outsider",
    prob: 0.25,
    odds: 4.5,
    oddsSource: "bookmaker",
    note: "Grosse cote risquée",
  },
  {
    market: "BTTS",
    family: "BTTS",
    pick: "Les deux équipes marquent",
    prob: 0.6,
    odds: 1.55,
    oddsSource: "equitable",
    note: "Solide",
  },
]);
check(
  "Longshot risqué (25 % @ 4.50) ne passe pas devant 60 % @ 1.55",
  noLongshot[0]?.market === "BTTS",
  `top = ${noLongshot[0]?.pick}`,
);

// 3. Favori bien coté (74 % @ 1.42) reste légitimement en tête
const wellPricedFav = pickAdvantageousBets([
  {
    market: "1X2",
    family: "1X2",
    pick: "Victoire Favori",
    prob: 0.74,
    odds: 1.42,
    oddsSource: "bookmaker",
    note: "Forte value",
  },
  {
    market: "BTTS",
    family: "BTTS",
    pick: "Les deux équipes marquent",
    prob: 0.58,
    odds: 1.55,
    oddsSource: "equitable",
    note: "Classique",
  },
]);
check(
  "Favori bien payé (74 % @ 1.42) reste devant 58 % @ 1.55",
  wellPricedFav[0]?.market === "1X2",
  `top = ${wellPricedFav[0]?.pick} @ ${wellPricedFav[0]?.odds}`,
);

// 4. Intégration runEngine complète avec cotes façon Real vs Roma (Real @ 1.07)
const now = Date.now();
const mkGames = (teamHome: boolean, scores: Array<[number, number]>): EspnScheduleGame[] =>
  scores.map(([gf, ga], i) => ({
    eventId: `${teamHome ? "h" : "a"}-${i}`,
    date: new Date(now - (scores.length - i) * 7 * 86400_000).toISOString(),
    opponentId: `opp-${i}`,
    opponentName: `Opp ${i}`,
    homeAway: i % 2 === 0 ? "home" : "away",
    teamScore: gf,
    opponentScore: ga,
    completed: true,
    leagueCode: "esp.1",
  }));

const eng = runEngine({
  homeTeam: {
    id: "real",
    name: "Real Madrid",
    logo: null,
    schedule: mkGames(true, [[3, 1], [2, 1], [4, 1], [2, 0], [3, 2], [2, 1]]),
    standings: { teamId: "real", teamName: "Real Madrid", rank: 1, gamesPlayed: 20, wins: 16, ties: 3, losses: 1, pointsFor: 48, pointsAgainst: 18, points: 51 },
  },
  awayTeam: {
    id: "roma",
    name: "AS Roma",
    logo: null,
    schedule: mkGames(false, [[1, 2], [2, 1], [1, 1], [1, 3], [2, 2], [1, 2]]),
    standings: { teamId: "roma", teamName: "AS Roma", rank: 7, gamesPlayed: 20, wins: 8, ties: 5, losses: 7, pointsFor: 28, pointsAgainst: 27, points: 29 },
  },
  injuries: [],
  odds: {
    provider: "TestBook",
    overUnderLine: 2.5,
    moneyline: {
      home: { open: 1.08, close: 1.07 },
      draw: { open: 9.0, close: 9.5 },
      away: { open: 19.0, close: 21.0 },
    },
    total: {
      over: { line: 2.5, openOdds: 1.48, closeOdds: 1.45 },
      under: { line: 2.5, openOdds: 2.6, closeOdds: 2.65 },
    },
    hasOdds: true,
  },
  isDerby: false,
  weatherImpact: null,
  nowMs: now,
  leagueTeamsCount: 20,
});
check(
  "runEngine : pas de 1.07 sélectionné en tête quand d'autres paris >= 1.25 existent",
  (eng.prediction.recommendedBets[0]?.odds ?? 0) >= 1.25 && eng.prediction.recommendedBets[0]?.market !== "1X2",
  `top = ${eng.prediction.recommendedBets[0]?.market} (${eng.prediction.recommendedBets[0]?.pick}) ${Math.round((eng.prediction.recommendedBets[0]?.prob ?? 0) * 100)}% @ ${eng.prediction.recommendedBets[0]?.odds}`,
);

// 5. Placement sur le terrain : pré-match 4-2-3-1 générique + post-match 3-4-2-1 tactique
const home4231: TeamLineup = {
  teamId: "370",
  teamName: "Fulham",
  formation: "4-2-3-1",
  source: "current",
  subs: [],
  starters: [
    { id: "1", name: "Leno", shortName: "B. Leno", jersey: "1", position: "G", formationPlace: 1, starter: true, subbedIn: false, subbedOut: false },
    { id: "2", name: "Tete", shortName: "K. Tete", jersey: "2", position: "D", formationPlace: 2, starter: true, subbedIn: false, subbedOut: false },
    { id: "3", name: "Robinson", shortName: "A. Robinson", jersey: "33", position: "D", formationPlace: 3, starter: true, subbedIn: false, subbedOut: false },
    { id: "4", name: "Cuenca", shortName: "J. Cuenca", jersey: "4", position: "D", formationPlace: 6, starter: true, subbedIn: false, subbedOut: false },
    { id: "5", name: "Affengruber", shortName: "D. Affengruber", jersey: "22", position: "D", formationPlace: 5, starter: true, subbedIn: false, subbedOut: false },
    { id: "6", name: "Berge", shortName: "S. Berge", jersey: "16", position: "M", formationPlace: 8, starter: true, subbedIn: false, subbedOut: false },
    { id: "7", name: "Palacios", shortName: "C. Palacios", jersey: "8", position: "M", formationPlace: 4, starter: true, subbedIn: false, subbedOut: false },
    { id: "8", name: "Charles", shortName: "S. Charles", jersey: "19", position: "M", formationPlace: 7, starter: true, subbedIn: false, subbedOut: false },
    { id: "9", name: "Iwobi", shortName: "A. Iwobi", jersey: "17", position: "M", formationPlace: 10, starter: true, subbedIn: false, subbedOut: false },
    { id: "10", name: "Kevin", shortName: "Kevin", jersey: "11", position: "M", formationPlace: 11, starter: true, subbedIn: false, subbedOut: false },
    { id: "11", name: "Muniz", shortName: "R. Muniz", jersey: "9", position: "F", formationPlace: 9, starter: true, subbedIn: false, subbedOut: false },
  ],
};

const placedHome = placeTeamPlayers(home4231, "home");
const uniqueCoordsHome = new Set(placedHome.map((p) => `${Math.round(p.xPct)}-${Math.round(p.yPct)}`));
check("placeTeamPlayers 4-2-3-1 place exactement 11 joueurs sans collision", placedHome.length === 11 && uniqueCoordsHome.size === 11);
check("placeTeamPlayers domicile reste dans la moitié inférieure (y > 50)", placedHome.every((p) => p.yPct > 50 && p.yPct <= 95 && p.xPct >= 8 && p.xPct <= 92));

const robinson = placedHome.find((p) => p.player.name === "Robinson")!;
const tete = placedHome.find((p) => p.player.name === "Tete")!;
check("placeTeamPlayers place LB (Robinson #33) à gauche de RB (Tete #2)", robinson.xPct < tete.xPct, `LB x=${robinson.xPct.toFixed(0)} < RB x=${tete.xPct.toFixed(0)}`);

const away3421: TeamLineup = {
  ...home4231,
  teamId: "363",
  teamName: "Chelsea",
  formation: "3-4-2-1",
  starters: home4231.starters.map((p, i) => ({
    ...p,
    position: ["G", "RB", "LB", "CD-L", "CD-R", "CM-L", "CM-R", "RM", "AM", "LM", "CF"][i],
  })),
};
const placedAway = placeTeamPlayers(away3421, "away");
check("placeTeamPlayers extérieur tactique dans la moitié supérieure (y < 50)", placedAway.length === 11 && placedAway.every((p) => p.yPct >= 5 && p.yPct < 50));

// 6. Cas réel Al Nassr (4-2-3-1 avec pivots LM/RM fp=4/8 + AM-L/AM/AM-R + F)
const alNassr: TeamLineup = {
  teamId: "19784",
  teamName: "Al Nassr",
  formation: "4-2-3-1",
  source: "current",
  subs: [],
  starters: [
    { id: "301748", name: "Bento", shortName: "Bento", jersey: "24", position: "G", formationPlace: 1, starter: true, subbedIn: false, subbedOut: false },
    { id: "256667", name: "Abdulelah Al-Amri", shortName: "A. Al-Amri", jersey: "5", position: "CD-L", formationPlace: 6, starter: true, subbedIn: false, subbedOut: false },
    { id: "277306", name: "Mohamed Simakan", shortName: "M. Simakan", jersey: "3", position: "CD-R", formationPlace: 5, starter: true, subbedIn: false, subbedOut: false },
    { id: "379993", name: "Awad Aman", shortName: "A. Aman", jersey: "70", position: "LB", formationPlace: 3, starter: true, subbedIn: false, subbedOut: false },
    { id: "331918", name: "Nawaf Boushal", shortName: "N. Boushal", jersey: "12", position: "RB", formationPlace: 2, starter: true, subbedIn: false, subbedOut: false },
    { id: "276350", name: "João Félix", shortName: "J. Félix", jersey: "79", position: "AM", formationPlace: 10, starter: true, subbedIn: false, subbedOut: false },
    { id: "183466", name: "Samú Costa", shortName: "S. Costa", jersey: "11", position: "LM", formationPlace: 4, starter: true, subbedIn: false, subbedOut: false },
    { id: "404665", name: "Rakan Al Ghamdi", shortName: "R. Al Ghamdi", jersey: "56", position: "RM", formationPlace: 8, starter: true, subbedIn: false, subbedOut: false },
    { id: "22774", name: "Cristiano Ronaldo", shortName: "C. Ronaldo", jersey: "7", position: "F", formationPlace: 9, starter: true, subbedIn: false, subbedOut: false },
    { id: "169797", name: "Sadio Mané", shortName: "S. Mané", jersey: "10", position: "AM-L", formationPlace: 11, starter: true, subbedIn: false, subbedOut: false },
    { id: "309275", name: "Ângelo Gabriel", shortName: "Â. Gabriel", jersey: "20", position: "AM-R", formationPlace: 7, starter: true, subbedIn: false, subbedOut: false },
  ],
};
const placedNsr = placeTeamPlayers(alNassr, "home");
const costa = placedNsr.find((p) => p.player.jersey === "11")!;
const ghamdi = placedNsr.find((p) => p.player.jersey === "56")!;
const felix = placedNsr.find((p) => p.player.jersey === "79")!;
const ronaldo = placedNsr.find((p) => p.player.jersey === "7")!;
const mane = placedNsr.find((p) => p.player.jersey === "10")!;

check(
  "Al Nassr 4-2-3-1 : pivots (Costa & Al Ghamdi) sont sur la même ligne sous les 3 AM",
  Math.abs(costa.yPct - ghamdi.yPct) < 0.01 && costa.yPct > felix.yPct + 7,
  `pivots y=${costa.yPct.toFixed(1)}% vs Félix y=${felix.yPct.toFixed(1)}%`,
);
check(
  "Al Nassr 4-2-3-1 : Ronaldo est nettement devant Félix (écart >= 7% verticalement)",
  ronaldo.yPct < felix.yPct - 7,
  `Ronaldo y=${ronaldo.yPct.toFixed(1)}% vs Félix y=${felix.yPct.toFixed(1)}%`,
);
check(
  "Al Nassr 4-2-3-1 : Mané (AM-L) à gauche de Félix (AM), Gabriel à droite",
  mane.xPct < felix.xPct && felix.xPct < (placedNsr.find((p) => p.player.jersey === "20")!.xPct),
);

// Vérifie distance minimale entre tous les joueurs (en px sur terrain 360×780)
let minDistPx = Infinity;
for (let i = 0; i < placedNsr.length; i++) {
  for (let j = i + 1; j < placedNsr.length; j++) {
    const dx = ((placedNsr[i].xPct - placedNsr[j].xPct) / 100) * 360;
    const dy = ((placedNsr[i].yPct - placedNsr[j].yPct) / 100) * 780;
    minDistPx = Math.min(minDistPx, Math.hypot(dx, dy));
  }
}
check(
  "Al Nassr 4-2-3-1 : distance minimale entre joueurs >= 70px (zéro chevauchement)",
  minDistPx >= 70,
  `minDist=${minDistPx.toFixed(1)}px`,
);

if (failures > 0) {
  process.exit(1);
}

console.log("\n=== TOUS LES TESTS AVANTAGEUX & COMPOSITION PASSENT ===");
