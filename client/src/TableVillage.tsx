// Le village sur la table : le vidéoprojecteur est au-dessus de la table
// et projette Thiercelieux vu du dessus, comme une carte de jeu de rôle
// vivante. Pour placer les joueurs, l'interface ne change pas : on touche
// une maison sur ce même village, elle se sélectionne, puis on la glisse
// à la place du joueur autour de la table ; la maison de chaque joueur se
// dresse juste devant lui, vers la place du village. Le jour, les
// villageois se baladent sur la place et les morts y dérivent en
// fantômes translucides — jamais sous leur forme de vivant, jamais
// leur rôle — puis s'effacent à la tombée de la nuit ; à la tombée
// de la nuit les vivants
// rentrent chez eux, fenêtres allumées — un temps entier les montre tous
// à leur maison, avant que le premier rôle ne sorte — puis, quand vient
// le tour d'un personnage, son villageois sort de sa maison, les loups
// sous forme de loups-garous, chacun au pelage de son rôle.
// Entre chaque rôle, un temps vide s'intercale :
// Voyante, « Suivant », personne dehors (tout le monde est rentré, rien
// ne se montre), « Suivant », les Loups sortent — et entre la nuit et
// le jour, un dernier temps « personne dehors » avant l'aube. Il n'y a
// aucun écran de narrateur sur la table : un bouton discret « Suivant »
// fait avancer le village d'un temps à l'autre, avec juste à côté une
// petite étiquette qui dit où on en est dans la partie (« Nuit 2 ·
// Tous chez eux », « Nuit 2 · Personne dehors », « Jour 2 · Vote »…).
//
// Tout se joue en touchant les maisons : élection du Maire, Voyante
// (la carte sondée se dévoile en grand devant la maison concernée —
// une seule carte par nuit : une fois retournée, toucher un autre
// joueur ne dévoile rien),
// loups qui désignent leur victime, Cupidon qui lie deux personnages,
// Renard qui clique un personnage (logo validé si un loup est à sa
// droite ou à sa gauche, non validé sinon), Corbeau (sa carte se pose
// devant la maison du suspect jusqu'après le vote), Salvateur, Enfant
// Sauvage, Joueur de Flûte, Grand Méchant Loup, Loup Blanc, Chasseur,
// succession du Maire, vote. Les cartes du Voleur, du Comédien et de
// la Gitane s'affichent au milieu du village — la Gitane désigne en
// plus son Spirite en touchant sa maison, avant ou après sa carte —,
// le Chien-Loup choisit son
// camp, la Sorcière a ses boutons Vie / Mort, l'Infect Père des Loups
// décide d'infecter ou non, le Juge Bègue a son bouton « vote
// supplémentaire » au vote, et le Bouc Émissaire désigne qui votera
// double ou ne votera pas. Le Comédien est rappelé à l'appel du rôle
// emprunté même si le vrai rôle est absent ou mort — son villageois
// sort seul de sa maison — et si le vrai rôle est en vie, ils sortent
// ensemble et partagent un seul pouvoir (une seule carte sondée, des
// potions communes) ; un rôle sans appel de nuit lui donne son pouvoir
// passif jusqu'à la nuit suivante. Au vote, les joueurs en vie s'affichent
// aussi en liste : on touche celui qui est éliminé et son rôle
// s'affiche en grand jusqu'au « Suivant » suivant — sauf si une
// Servante Dévouée éligible est en vie : avant d'éliminer, la table lui
// demande si elle prend la place du condamné, et si oui la révélation
// dit l'échange sans jamais dévoiler la carte du mort. Le tir du
// Chasseur, lui, ne se franchit jamais au « Suivant » : quand il meurt,
// une plaque de désignation (même forme que celle du vote) demande qui
// meurt avec lui — ou s'il renonce à tirer, le tir étant facultatif —
// et la partie n'avance qu'une fois la cible touchée (plaque ou
// maison, un seul toucher, le tir part aussitôt) ou le renoncement
// touché. Seuls les
// prénoms s'affichent sur les maisons, jamais les rôles — sauf ceux que
// le jeu révèle (carte de la Voyante, cartes du centre, rôle de
// l'éliminé au vote). Les désignations notées sur le téléphone du
// narrateur se montrent aussi dans le village.

import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { preventPublicContextMenu, useFocusRescue, useIdleCursor, useLiveAnnouncement, useModalDialog, useRovingTabIndex } from "./ui";
import { Bird, Check, ChevronLeft, ChevronRight, Crown, Heart, Moon, Move, PawPrint, Plus, RotateCcw, Shield, Skull, Sparkles, Star, Volume2, VolumeX, X } from "lucide-react";
import type { GameState, Player } from "./game";
import {
aliveRolePowerHolders,
BORROWED_STEP_KEYS,
bearGrowlPlayers, comedienBorrowNote,
fluteCandidates,
fluteTurnDone,
foxTrio,
foxVerdict,
canJudgeDemandSecondVote,
cupidonCanLink,
cupidonLinkState,
gitaneCardsOf,
isMayorSuccessorEligible,
isPackWolf,
isWolfRole,
journal,
nightSteps,
nightWithGmlVictim,
nightWithWolfVictim,
playerHasRolePower,
voteInstanceKey,
restartGameState,
roleOf,
witchPoisonWastedReason,
witchSaveWastedReason,
ROLE_MAP,
winnerLabel
} from "./game";
import {
continueFlow,
dawnFromNight,
goToStepState,
hunterShotState,
hunterSkipState,
isRevealAnnouncement,
mayorSuccessionState,
startNight,
voleurExchangeState,
voteEliminationState,
} from "./Play";
import { OrnamentRule, SafeImage } from "./icons";
import { roleArt, roleArtSrcSet, roleArtThumb } from "./roleArt";
import { spaceTarget } from "./spaceTarget";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";
import { subscribePageLifecycle, useDisarmOnHide } from "./lifecycle";
import { middleEllipsis } from "./text";
import { Village3D } from "./Village3D";
import { tableSfx, type MovementSoundSource, type TableSoundEvent } from "./tableSfx";
import type { WolfKind } from "./characters3d";
import type { ChatPair } from "./villageSocial";

type Pt = { x: number; y: number };
type Save = (next: GameState) => void;

/** La place du village, au centre de la table : sans plaque de narrateur,
 *  le village occupe toute la surface projetée. */
const CENTER: Pt = { x: 0.5, y: 0.45 };

const ROOF_COLORS = ["#8a4a32", "#7c3f2e", "#96603a", "#6e4a3a", "#855038", "#75452f", "#8f5a3d", "#7a4636"];
const CLOAK_COLORS = ["#7a4a8c", "#3f6d8e", "#8c4a4a", "#4a7a52", "#b07a35", "#54608c", "#8c6a3f", "#6d8c3f", "#9c5468", "#3f8c84"];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Prénom tel qu'il tient sur une étiquette de maison en très grande
 *  partie : au-delà de 36 joueurs, les places du haut et du bas de
 *  l'ellipse sont trop serrées pour un prénom long entier — on garde
 *  le début ET la fin (« Joueur01…long-01 »), qui distinguent les
 *  prénoms à préfixe commun, là où une troncature simple les rendait
 *  identiques. Le prénom complet reste dans le libellé accessible de
 *  la maison, la liste du vote et l'écran du narrateur. */
function houseLabelName(name: string, count: number): string {
  if (count <= 36) return name;
  // Coupe en graphèmes, jamais en unités UTF-16 : un emoji ou un
  // accent combinant à la frontière ne devient pas un demi-caractère.
  return middleEllipsis(name, 9, 7);
}
const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Deterministic pseudo-random in [0,1) from a seed — decor never jumps. */
function hash01(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** Automatic seat: evenly around an ellipse, first player at the top. */
function autoSeat(index: number, count: number): Pt {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / Math.max(1, count);
  return {
    x: clamp(CENTER.x + Math.cos(angle) * 0.44, 0.045, 0.955),
    y: clamp(CENTER.y + Math.sin(angle) * 0.44, 0.04, 0.96),
  };
}

function seatOf(game: GameState, player: Player, index: number): Pt {
  const placed = game.tableLayout.find((l) => l.playerId === player.id);
  return placed ? { x: placed.x, y: placed.y } : autoSeat(index, game.players.length);
}

/** La place telle qu'elle est dessinée : le village entier tient dans une
 *  zone sûre, loin des petits boutons des coins et de la marge d'overscan
 *  des TV — une maison ou un prénom n'est jamais recouvert. Le placement,
 *  lui, travaille en coordonnées brutes. */
function renderSeatOf(game: GameState, player: Player, index: number): Pt {
  const seat = seatOf(game, player, index);
  return { x: 0.06 + seat.x * 0.88, y: 0.08 + seat.y * 0.84 };
}

/** The house stands just in front of its player, toward the plaza. */
function houseOf(seat: Pt): Pt {
  return lerpPt(seat, CENTER, 0.2);
}
function doorOf(seat: Pt): Pt {
  return lerpPt(seat, CENTER, 0.38);
}

type Lighting = "day" | "dawn" | "night";

function lightingOf(game: GameState): Lighting {
  if (game.phase === "night") return "night";
  if (game.phase === "dawn") return "dawn";
  if (game.phase === "game_over") return game.winner === "loups" || game.winner === "loup_blanc" ? "night" : "day";
  return "day";
}

/** Le temps vide entre deux sorties de la nuit : l'index pointe déjà le
 *  prochain rôle à sortir, mais sur la table personne n'est dehors. À la
 *  première étape, c'est la tombée de la nuit (« tous chez eux » : les
 *  villageois sont rentrés dans leur maison, pas dehors) ; entre chaque
 *  rôle ensuite, c'est « personne dehors » : tout le monde est rentré
 *  dans sa maison, rien ne se montre — Voyante, Suivant, rien, Suivant,
 *  Loups. Le « Suivant » de la table lève ce temps et fait sortir le
 *  rôle suivant ; avancer depuis un autre écran le lève aussi (voir
 *  goToStepState). */
function isEmptyNightBeat(game: GameState): boolean {
  return game.phase === "night" && game.nightfallAllHomePending;
}

/** La tombée de la nuit, avant la sortie du premier rôle : tous chez
 *  eux, rentrés dans leur maison, pas dehors. L'index est à la
 *  première étape et la clé d'étape est bien celle du premier rôle —
 *  si le premier rôle a disparu de la liste après avoir joué (Voleur
 *  après l'échange), le temps vide qui suit est « personne dehors »,
 *  pas un retour à la tombée de la nuit. */
function isAllHomeBeat(game: GameState): boolean {
  if (!isEmptyNightBeat(game) || game.nightStepIndex !== 0) return false;
  if (!game.nightStepKey) return true;
  return nightSteps(game)[0]?.key === game.nightStepKey;
}

/** Le temps vide entre deux rôles — et entre la nuit et le jour :
 *  personne dehors, rien à montrer. */
function isPersonneDehorsBeat(game: GameState): boolean {
  return isEmptyNightBeat(game) && !isAllHomeBeat(game);
}

/** L'étape qui vient de jouer a disparu de la liste recalculée (Voleur
 *  après l'échange, Chien-Loup devenu loup, Comédien sans carte) :
 *  l'index pointe déjà le rôle suivant, mais c'est le « Suivant » qui
 *  doit l'amener, après le temps « personne dehors ». En attendant,
 *  personne ne sort et l'étiquette garde le rôle qui vient de jouer. */
function isVanishedStep(game: GameState): boolean {
  if (game.phase !== "night" || isEmptyNightBeat(game) || !game.nightStepKey) return false;
  const steps = nightSteps(game);
  return steps[game.nightStepIndex]?.key !== game.nightStepKey;
}

/** Où on en est dans la partie, en une courte étiquette posée à côté du
 *  bouton « Suivant » — rien de plus : pas d'écran de narrateur, juste le
 *  temps en cours (nuit et rôle appelé, aube, débats, vote…). */
function tableBeatLabel(game: GameState): string {
  // La révélation du vote reste affichée par-dessus l'enchaînement
  // (nuit suivante, tir du Chasseur…) jusqu'au « Suivant » suivant :
  // l'étiquette dit toujours le vote, avec son jour d'origine.
  if (game.voteReveal) return `Jour ${game.voteReveal.round} · Vote`;
  switch (game.phase) {
    case "setup_players":
      return "Préparation · Joueurs";
    case "setup_roles":
      return "Préparation · Personnages";
    case "assign":
      return "Préparation · Attribution";
    case "mayor_election":
      return `Jour ${game.round} · Élection du Maire`;
    case "night": {
      if (isAllHomeBeat(game)) return `Nuit ${game.round} · Tous chez eux`;
      if (isPersonneDehorsBeat(game)) return `Nuit ${game.round} · Personne dehors`;
      if (isVanishedStep(game)) {
        const title =
          game.nightStepKey && BORROWED_STEP_KEYS.has(game.nightStepKey)
            ? "Le Comédien"
            : game.nightStepPlan.find((e) => e.key === game.nightStepKey)?.title;
        return title ? `Nuit ${game.round} · ${title}` : `Nuit ${game.round}`;
      }
      const steps = nightSteps(game);
      const step = steps[Math.min(game.nightStepIndex, Math.max(0, steps.length - 1))];
      return step ? `Nuit ${game.round} · ${step.title}` : `Nuit ${game.round} · Tout le monde dort`;
    }
    case "dawn":
      return `Jour ${game.round} · Aube`;
    case "hunter_shot":
      return `Jour ${game.round} · Tir du Chasseur`;
    case "mayor_succession":
      return `Jour ${game.round} · Succession du Maire`;
    case "day_debate":
      return `Jour ${game.round} · Débats`;
    case "day_vote":
      return `Jour ${game.round} · Vote`;
    case "game_over":
      return "Partie terminée";
  }
}

interface AwakeInfo {
  /** playerId -> true when the token walks out in wolf form. */
  awake: Map<string, boolean>;
  /** The house the awake characters gather before, when one is designated. */
  targetId: string | null;
  stepKey: string | null;
}

function awakeOf(game: GameState): AwakeInfo {
  const awake = new Map<string, boolean>();
  // La révélation du vote tient l'écran : le Chasseur ou le premier
  // rôle de la nuit suivante ne sortent qu'une fois le rôle affiché
  // masqué par le « Suivant » suivant.
  if (game.voteReveal) return { awake, targetId: null, stepKey: null };
  if (game.phase === "hunter_shot" && game.pendingHunterId) {
    awake.set(game.pendingHunterId, false);
    return { awake, targetId: null, stepKey: null };
  }
  if (game.phase !== "night") return { awake, targetId: null, stepKey: null };
  // Temps vide : tombée de la nuit (tous chez eux) ou entre deux rôles
  // (personne dehors) — ni personnage éveillé, ni désignation, ni carte
  // de la Voyante. Le rôle qui vient de jouer est rentré, le suivant
  // n'est pas encore sorti.
  if (isEmptyNightBeat(game)) return { awake, targetId: null, stepKey: null };
  // Le rôle qui vient de jouer a disparu de la liste (échange du
  // Voleur…) : personne ne sort avant le « Suivant » et le temps
  // « personne dehors » qui suit.
  if (isVanishedStep(game)) return { awake, targetId: null, stepKey: game.nightStepKey };
  const steps = nightSteps(game);
  const step = steps[Math.min(game.nightStepIndex, Math.max(0, steps.length - 1))];
  if (!step) return { awake, targetId: null, stepKey: null };
  const alive = game.players.filter((p) => p.alive);
  const night = game.night;
  let targetId: string | null = null;
  switch (step.key) {
    case "loups":
      alive.filter((p) => isWolfRole(p.roleId)).forEach((p) => awake.set(p.id, true));
      targetId = night.wolfVictimId;
      break;
    case "loup_blanc":
    case "gml":
    case "infect":
      alive.filter((p) => roleOf(p)?.id === step.roleId).forEach((p) => awake.set(p.id, true));
      targetId = step.key === "loup_blanc" ? night.whiteWolfVictimId : step.key === "gml" ? night.gmlVictimId : night.wolfVictimId;
      break;
    case "amoureux":
      alive.filter((p) => p.loverId).forEach((p) => awake.set(p.id, false));
      break;
    case "charmes":
      alive.filter((p) => game.charmedIds.includes(p.id)).forEach((p) => awake.set(p.id, false));
      break;
    case "voyante":
      alive.filter((p) => roleOf(p)?.id === "voyante").forEach((p) => awake.set(p.id, false));
      targetId = night.seerTargetId;
      break;
    case "salvateur":
      alive.filter((p) => roleOf(p)?.id === "salvateur").forEach((p) => awake.set(p.id, false));
      targetId = night.guardTargetId;
      break;
    case "corbeau":
      alive.filter((p) => roleOf(p)?.id === "corbeau").forEach((p) => awake.set(p.id, false));
      targetId = game.crowTargetId;
      break;
    case "gitane":
      alive.filter((p) => roleOf(p)?.id === "gitane").forEach((p) => awake.set(p.id, false));
      targetId = night.spiriteId;
      break;
    case "enfant_sauvage":
      alive.filter((p) => roleOf(p)?.id === "enfant_sauvage").forEach((p) => awake.set(p.id, false));
      targetId = game.enfantModeleId;
      break;
    case "sorciere":
      alive.filter((p) => roleOf(p)?.id === "sorciere").forEach((p) => awake.set(p.id, false));
      targetId = night.wolfVictimId;
      break;
    case "renard":
      alive.filter((p) => roleOf(p)?.id === "renard").forEach((p) => awake.set(p.id, false));
      targetId = night.foxTargetId;
      break;
    default:
      if (step.roleId) {
        alive.filter((p) => roleOf(p)?.id === step.roleId).forEach((p) => awake.set(p.id, false));
      }
      break;
  }
  // Le Comédien qui a emprunté ce rôle cette nuit est rappelé à cet
  // appel : son villageois sort aussi de sa maison — seul si le vrai
  // rôle est absent ou mort, avec le vrai titulaire s'il est en vie
  // (un seul pouvoir partagé). Pour son tour personnel (Voleur ou
  // Chien-Loup emprunté, pouvoir passif), lui seul sort : le vrai
  // titulaire ne se réveille pas pour un choix qui n'est pas le sien.
  if (step.key !== "comedien" && step.roleId && game.comedienBorrowedRoleId === step.roleId) {
    const personalTurn =
      step.key === "voleur_emprunt" || step.key === "chien_loup_emprunt" || step.key === "emprunt_passif";
    if (personalTurn) awake.clear();
    alive
      .filter((p) => p.roleId === "comedien")
      .forEach((p) => awake.set(p.id, isWolfRole(step.roleId) ? true : (awake.get(p.id) ?? false)));
  }
  return { awake, targetId, stepKey: step.key };
}

type MarkerKind = "claw" | "shield" | "heart" | "bird" | "moon" | "star" | "skull" | "save" | "candle";

function markersOf(game: GameState, stepKey: string | null): { playerId: string; kind: MarkerKind }[] {
  const out: { playerId: string; kind: MarkerKind }[] = [];
  // Révélation du vote affichée : aucun marqueur de l'enchaînement.
  if (game.voteReveal) return out;
  const add = (id: string | null | undefined, kind: MarkerKind) => {
    // Un seul marqueur par maison et par genre : un ancien état où la
    // meute et le Grand Méchant Loup auraient désigné la même victime
    // ne dessine pas deux griffes superposées devant sa maison.
    if (
      id &&
      game.players.some((p) => p.id === id) &&
      !out.some((m) => m.playerId === id && m.kind === kind)
    ) {
      out.push({ playerId: id, kind });
    }
  };
  const night = game.night;
  if (game.phase === "night" && stepKey) {
    if (stepKey === "loups" || stepKey === "infect") add(night.wolfVictimId, "claw");
    if (stepKey === "gml") {
      add(night.wolfVictimId, "claw");
      add(night.gmlVictimId, "claw");
    }
    if (stepKey === "loup_blanc") add(night.whiteWolfVictimId, "claw");
    if (stepKey === "sorciere") {
      add(night.wolfVictimId, "claw");
      add(night.gmlVictimId, "claw");
      add(night.witchPoisonId, "skull");
      add(night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null), "save");
    }
    if (stepKey === "salvateur") add(night.guardTargetId, "shield");
    // Le Corbeau a sa carte posée devant la maison du suspect (CrowCard),
    // pas un badge.
    if (stepKey === "gitane") add(night.spiriteId, "moon");
    if (stepKey === "enfant_sauvage") add(game.enfantModeleId, "star");
    if (stepKey === "cupidon" || stepKey === "amoureux") {
      // Cœurs seulement sur les amoureux en vie : un ancien couple
      // mort ne doit pas être appelé ni marqué.
      game.players.filter((p) => p.alive && p.loverId).forEach((p) => add(p.id, "heart"));
    }
  }
  if (game.phase === "night" && (stepKey === "flute" || stepKey === "charmes")) {
    game.charmedIds.forEach((id) => add(id, "moon"));
  }
  if (game.phase === "dawn") game.lastNightDeaths.forEach((id) => add(id, "candle"));
  return out;
}

/* ------------------------------------------------------------ figurines */

/** A little storybook villager: hooded cloak with folds and a gold-trimmed
 *  hem, scarf, rosy cheeks and a lantern when awake at night. Hair, skin
 *  and scarf vary per player so neighbours never look like clones. In
 *  werewolf form: biped, mane, muzzle and fangs, long clawed arms, tail
 *  and glowing eyes — coat and build depend on which wolf he is, exactly
 *  as on the 3D table. */
const HAIR_COLORS = ["#4a3220", "#2e2018", "#8a5a2e", "#c9a24b", "#6e3b28", "#3a3a44", "#a86a3a", "#5c4632"];
const SKIN_TONES = ["#f0cda6", "#e8c39a", "#d9a878", "#c68e5e", "#f4d8b8", "#b57e52"];
const SCARF_COLORS = ["#c9a24b", "#a83226", "#ece1c6", "#3f8c84", "#9c5468", "#e3c169", "#54608c", "#b07a35"];

/** Pelages des quatre loups-garous, mêmes couleurs qu'en 3D
    (WOLF_KINDS dans characters3d.ts) ; sx/sy = carrure dans la
    figurine, l'Infect gris étant le plus grand. */
const WOLF_FIGURES: Record<
  WolfKind,
  { fur: string; dark: string; light: string; eye: string; sx: number; sy: number }
> = {
  loup_garou: { fur: "#7a5a3c", dark: "#4d3826", light: "#c2a37c", eye: "#ffb84d", sx: 1.05, sy: 1 },
  grand_mechant_loup: { fur: "#2e3038", dark: "#1b1c23", light: "#5d6270", eye: "#ff5040", sx: 1.14, sy: 1.07 },
  infect_pere_des_loups: { fur: "#9aa1ab", dark: "#666e79", light: "#dde2e8", eye: "#ffd34d", sx: 1.22, sy: 1.12 },
  loup_blanc: { fur: "#eef0ea", dark: "#c3c9d2", light: "#ffffff", eye: "#8fd4ff", sx: 0.98, sy: 1.02 },
};

function TokenFigure({
  color,
  wolf,
  wolfKind = null,
  ghost = false,
  lantern,
  variant = 0,
}: {
  color: string;
  wolf: boolean;
  wolfKind?: WolfKind | null;
  ghost?: boolean;
  lantern: boolean;
  variant?: number;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const hair = HAIR_COLORS[variant % HAIR_COLORS.length] ?? "#4a3220";
  const skin = SKIN_TONES[variant % SKIN_TONES.length] ?? "#e8c39a";
  const scarf = SCARF_COLORS[(variant * 3 + 1) % SCARF_COLORS.length] ?? "#c9a24b";
  const hairStyle = variant % 3;
  if (ghost) {
    // Le fantôme du village vectoriel : drap translucide bleu pâle,
    // ourlet ondulé, yeux sombres — le même pour tous les morts.
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full drop-shadow-[0_0_10px_rgba(160,190,255,0.65)]" aria-hidden>
        <defs>
          <linearGradient id={`ghost${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(240,246,255,0.92)" />
            <stop offset="60%" stopColor="rgba(205,222,252,0.78)" />
            <stop offset="100%" stopColor="rgba(170,196,240,0.55)" />
          </linearGradient>
        </defs>
        <ellipse cx="32" cy="58" rx="11" ry="3.2" fill="rgba(42,58,94,0.30)" />
        {/* petits bras relevés */}
        <path d="M17 34 Q9 32 8 25 Q14 24 18.5 29 Z" fill={`url(#ghost${uid})`} />
        <path d="M47 34 Q55 32 56 25 Q50 24 45.5 29 Z" fill={`url(#ghost${uid})`} />
        {/* drap à ourlet ondulé, sans pieds */}
        <path
          d="M32 5 Q47 5 47.5 22 Q47.8 38 46 52 L41 46.5 L36.5 53 L32 47 L27.5 53 L23 46.5 L18 52 Q16.2 38 16.5 22 Q17 5 32 5 Z"
          fill={`url(#ghost${uid})`}
        />
        <path d="M22 16 Q24 9 32 8.5" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="2.2" strokeLinecap="round" />
        <ellipse cx="26" cy="24" rx="2.5" ry="3.6" fill="#26304d" opacity="0.88" />
        <ellipse cx="38" cy="24" rx="2.5" ry="3.6" fill="#26304d" opacity="0.88" />
        <ellipse cx="32" cy="33" rx="2.3" ry="3.1" fill="#26304d" opacity="0.82" />
        <ellipse cx="21.5" cy="31" rx="3" ry="1.9" fill="rgba(169,194,242,0.55)" />
        <ellipse cx="42.5" cy="31" rx="3" ry="1.9" fill="rgba(169,194,242,0.55)" />
      </svg>
    );
  }
  if (wolf) {
    // Loup-garou bipède du village vectoriel, au pelage et à la
    // taille de son rôle — les mêmes que sur la table 3D : brun
    // pour le simple Loup-Garou, noir pour le Grand Méchant Loup,
    // gris et plus grand pour l'Infect Père des Loups, blanc pour
    // le Loup-Garou Blanc.
    const figure = WOLF_FIGURES[wolfKind ?? "loup_garou"];
    return (
      <svg viewBox="0 0 64 64" className="h-full w-full drop-shadow-[0_4px_6px_rgba(0,0,0,0.55)]" aria-hidden>
        <defs>
          <linearGradient id={`fur${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={figure.fur} />
            <stop offset="100%" stopColor={figure.dark} />
          </linearGradient>
          <radialGradient id={`eye${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={figure.eye} stopOpacity="0.85" />
            <stop offset="100%" stopColor={figure.eye} stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="32" cy="57.5" rx="15" ry="4.2" fill="rgba(0,0,0,0.38)" />
        <g transform={`translate(32 57) scale(${figure.sx} ${figure.sy}) translate(-32 -57)`}>
          {/* queue touffue derrière lui */}
          <path d="M43 41 Q60 40 59 25 Q55 37 46 35 Q54 32 52 23 Q47 33 41 35 Z" fill={figure.dark} />
          {/* jambes et pieds griffus */}
          <path d="M23.5 39 L29.5 39 L28.5 52 L22.5 52 Z" fill={figure.dark} />
          <path d="M34.5 39 L40.5 39 L41.5 52 L35.5 52 Z" fill={figure.dark} />
          <ellipse cx="25" cy="54.5" rx="5.2" ry="3.1" fill={figure.dark} />
          <ellipse cx="39" cy="54.5" rx="5.2" ry="3.1" fill={figure.dark} />
          <path d="M21.5 55.5 l-1.6 2 M25 56 l-0.6 2.2 M28.5 55.5 l0.6 2 M35.5 55.5 l-0.6 2 M39 56 l0.6 2.2 M42.5 55.5 l1.6 2" stroke="#e8e0cc" strokeWidth="1.2" strokeLinecap="round" fill="none" />
          {/* bras longs, pattes et griffes */}
          <path d="M21 24 Q12.5 29 13 43 L18.5 44 Q19 33 24 28 Z" fill={`url(#fur${uid})`} />
          <path d="M43 24 Q51.5 29 51 43 L45.5 44 Q45 33 40 28 Z" fill={`url(#fur${uid})`} />
          <ellipse cx="15.5" cy="45.5" rx="3.6" ry="3.2" fill={figure.dark} />
          <ellipse cx="48.5" cy="45.5" rx="3.6" ry="3.2" fill={figure.dark} />
          <path d="M12.8 47.5 l-1.4 3.4 M15.5 48.2 l-0.3 3.8 M18.2 47.5 l1 3.4 M45.8 47.5 l-1 3.4 M48.5 48.2 l0.3 3.8 M51.2 47.5 l1.4 3.4" stroke="#e8e0cc" strokeWidth="1.3" strokeLinecap="round" fill="none" />
          {/* torse large et poitrail clair en zigzag */}
          <path d="M19.5 24 Q32 17.5 44.5 24 L42.5 41 Q32 45.5 21.5 41 Z" fill={`url(#fur${uid})`} />
          <path d="M25 25 L29 30 L32 26 L35 30 L39 25 L37.5 38 Q32 41 26.5 38 Z" fill={figure.light} opacity="0.92" />
          {/* pagne déchiré */}
          <path d="M21.5 39.5 L42.5 39.5 L44.5 47 L38 44.2 L32 48.2 L26 44.2 L19.5 47 Z" fill="#4a3423" />
          {/* oreilles dressées */}
          <path d="M21.5 16.5 L17 7 L28.5 12 Z" fill={figure.dark} />
          <path d="M42.5 16.5 L47 7 L35.5 12 Z" fill={figure.dark} />
          <path d="M22 14.5 L19.8 9.8 L25.8 12.6 Z" fill={figure.light} opacity="0.75" />
          <path d="M42 14.5 L44.2 9.8 L38.2 12.6 Z" fill={figure.light} opacity="0.75" />
          {/* tête et joues en pointe */}
          <path d="M20 18 Q32 11 44 18 L46.5 27 L42 26 L44.5 32.5 L38 31 Q32 36.5 26 31 L19.5 32.5 L22 26 L17.5 27 Z" fill={`url(#fur${uid})`} />
          {/* museau, truffe et crocs */}
          <ellipse cx="32" cy="29.5" rx="7" ry="5.4" fill={figure.light} />
          <ellipse cx="32" cy="26.6" rx="2.9" ry="2.1" fill="#1d2029" />
          <circle cx="31" cy="25.9" r="0.8" fill="rgba(255,255,255,0.65)" />
          <path d="M32 28.6 v1.8 M32 30.4 Q29.5 32.2 27.2 31.4 M32 30.4 Q34.5 32.2 36.8 31.4" fill="none" stroke="rgba(20,18,24,0.55)" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M26.6 32 L29 32 L27.8 35.8 Z M35 32 L37.4 32 L36.2 35.8 Z" fill="#f6efdc" />
          {/* yeux luisants, arcades froncées */}
          <circle cx="25.8" cy="21" r="4.6" fill={`url(#eye${uid})`} />
          <circle cx="38.2" cy="21" r="4.6" fill={`url(#eye${uid})`} />
          <ellipse cx="25.8" cy="21" rx="1.9" ry="2.2" fill={figure.eye} />
          <ellipse cx="38.2" cy="21" rx="1.9" ry="2.2" fill={figure.eye} />
          <ellipse cx="25.8" cy="21" rx="0.7" ry="1.6" fill="#241a08" />
          <ellipse cx="38.2" cy="21" rx="0.7" ry="1.6" fill="#241a08" />
          <path d="M22.3 17.2 Q25.8 15.8 29.2 17.6 M34.8 17.6 Q38.2 15.8 41.7 17.2" fill="none" stroke={figure.dark} strokeWidth="1.7" strokeLinecap="round" />
        </g>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="h-full w-full drop-shadow-[0_4px_6px_rgba(0,0,0,0.5)]" aria-hidden>
      <defs>
        <linearGradient id={`cloak${uid}`} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
          <stop offset="42%" stopColor="rgba(255,255,255,0)" />
          <stop offset="100%" stopColor="rgba(0,0,0,0.34)" />
        </linearGradient>
        <radialGradient id={`lamp${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(255,217,138,0.95)" />
          <stop offset="45%" stopColor="rgba(255,205,110,0.42)" />
          <stop offset="100%" stopColor="rgba(255,205,110,0)" />
        </radialGradient>
      </defs>
      <ellipse cx="32" cy="58" rx="14" ry="4.2" fill="rgba(0,0,0,0.34)" />
      {/* chaussures */}
      <ellipse cx="25.5" cy="56.5" rx="4.6" ry="2.6" fill="#4a3423" />
      <ellipse cx="38.5" cy="56.5" rx="4.6" ry="2.6" fill="#4a3423" />
      {/* cape en cloche, plis et ourlet doré */}
      <path d="M32 19 Q47 25 48.5 53 Q40 57.5 32 57.5 Q24 57.5 15.5 53 Q17 25 32 19 Z" fill={color} />
      <path d="M32 19 Q47 25 48.5 53 Q40 57.5 32 57.5 Q24 57.5 15.5 53 Q17 25 32 19 Z" fill={`url(#cloak${uid})`} />
      <path d="M24 30 Q22.5 42 23.5 53 M40 30 Q41.5 42 40.5 53 M32 34 V54" fill="none" stroke="rgba(0,0,0,0.20)" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M17.5 50.5 Q32 55.5 46.5 50.5" fill="none" stroke="rgba(227,193,105,0.75)" strokeWidth="1.7" strokeLinecap="round" />
      {/* manches et mains */}
      <path d="M19 32 Q13.5 38 15 45 Q18.5 46.5 20.5 43 Q20 36 21.5 31 Z" fill={color} />
      <path d="M45 32 Q50.5 38 49 45 Q45.5 46.5 43.5 43 Q44 36 42.5 31 Z" fill={color} />
      <path d="M19 32 Q13.5 38 15 45 Q18.5 46.5 20.5 43 Q20 36 21.5 31 Z M45 32 Q50.5 38 49 45 Q45.5 46.5 43.5 43 Q44 36 42.5 31 Z" fill="rgba(0,0,0,0.16)" />
      <circle cx="16.8" cy="45.8" r="2.7" fill={skin} />
      {!lantern && <circle cx="47.2" cy="45.8" r="2.7" fill={skin} />}
      {/* ceinture corde et bourse */}
      <path d="M21 42.5 Q32 45.5 43 42.5" fill="none" stroke="rgba(236,225,198,0.65)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M38.5 44.5 q3.5 0.5 3 4 q-0.4 3 -3.2 3 q-2.8 0 -3 -3 q-0.2 -3.5 3.2 -4 Z" fill="#8a6a42" stroke="rgba(0,0,0,0.3)" strokeWidth="0.8" />
      {/* capuche */}
      <path d="M32 4.5 Q45 4.5 45.5 17 Q45.8 26 38 29.5 L26 29.5 Q18.2 26 18.5 17 Q19 4.5 32 4.5 Z" fill={color} />
      <path d="M32 4.5 Q45 4.5 45.5 17 Q45.8 26 38 29.5 L26 29.5 Q18.2 26 18.5 17 Q19 4.5 32 4.5 Z" fill={`url(#cloak${uid})`} />
      <ellipse cx="32" cy="18" rx="10.6" ry="10.2" fill="rgba(0,0,0,0.30)" />
      {/* visage */}
      <circle cx="32" cy="18.6" r="8.6" fill={skin} />
      {hairStyle === 0 && <path d="M23.8 16.5 Q24.5 9.8 32 9.8 Q39.5 9.8 40.2 16.5 Q36.5 12.8 32 13.4 Q27.5 12.8 23.8 16.5 Z" fill={hair} />}
      {hairStyle === 1 && (
        <>
          <path d="M23.6 20 Q23 10 32 9.8 Q41 10 40.4 20 L38.2 20 Q38.8 13.5 32 13.2 Q25.2 13.5 25.8 20 Z" fill={hair} />
          <path d="M24.2 19 q-1 6 1.2 8.5 q1.8 -3.5 0.8 -8.5 Z M39.8 19 q1 6 -1.2 8.5 q-1.8 -3.5 -0.8 -8.5 Z" fill={hair} />
        </>
      )}
      {hairStyle === 2 && (
        <>
          <circle cx="32" cy="8.6" r="3.6" fill={hair} />
          <path d="M24 15.8 Q26 10.4 32 10.4 Q38 10.4 40 15.8 Q35.8 12.6 32 13 Q28.2 12.6 24 15.8 Z" fill={hair} />
        </>
      )}
      <circle cx="26.6" cy="21.6" r="1.9" fill="rgba(232,130,110,0.55)" />
      <circle cx="37.4" cy="21.6" r="1.9" fill="rgba(232,130,110,0.55)" />
      <ellipse cx="28.9" cy="18.8" rx="1.05" ry="1.3" fill="#33241a" />
      <ellipse cx="35.1" cy="18.8" rx="1.05" ry="1.3" fill="#33241a" />
      <circle cx="29.25" cy="18.35" r="0.36" fill="#fff8ea" />
      <circle cx="35.45" cy="18.35" r="0.36" fill="#fff8ea" />
      <path d="M27.2 16.4 Q28.9 15.7 30.6 16.4 M33.4 16.4 Q35.1 15.7 36.8 16.4" fill="none" stroke={hair} strokeWidth="1.1" strokeLinecap="round" />
      <path d="M29.6 22.6 Q32 24.4 34.4 22.6" fill="none" stroke="#8a5a44" strokeWidth="1.25" strokeLinecap="round" />
      {/* écharpe et broche */}
      <path d="M24.5 27.5 Q32 31 39.5 27.5 L38.6 31.5 Q32 34.2 25.4 31.5 Z" fill={scarf} />
      <path d="M36.5 30.5 q3 4.5 1.6 9 l-3.4 -1.2 q0.8 -4.2 -0.6 -7 Z" fill={scarf} opacity="0.88" />
      <circle cx="32" cy="36.5" r="2.1" fill="#e3c169" stroke="rgba(90,64,10,0.7)" strokeWidth="0.8" />
      <circle cx="32" cy="36.5" r="0.95" fill="#a83226" />
      {lantern && (
        <g>
          <circle cx="51" cy="43" r="12" fill={`url(#lamp${uid})`} className="lamp-glow" />
          <path d="M45 36 Q51 31.5 51 37" fill="none" stroke="#3a2c18" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="46.8" y="37" width="8.4" height="11" rx="2" fill="#3a2c18" />
          <rect x="48.5" y="38.8" width="5" height="7.4" rx="1.4" fill="#ffd98a" />
          <path d="M51 40.2 q1.7 2.2 0 4.2 q-1.7 -2 0 -4.2 Z" fill="#ffab4a" />
          <rect x="46.2" y="47.2" width="9.6" height="1.9" rx="0.9" fill="#2c2012" />
          <circle cx="46.6" cy="43.5" r="2.6" fill={skin} />
        </g>
      )}
    </svg>
  );
}

/** A cottage seen from above: two roof slopes, ridge, chimney, lit
 *  windows at night, door on the plaza side. Rotated so the door faces
 *  the village centre. */
function HouseFigure({
  index,
  alive,
  night,
  rotation,
}: {
  index: number;
  alive: boolean;
  night: boolean;
  rotation: number;
}) {
  const roof = ROOF_COLORS[index % ROOF_COLORS.length] ?? "#8a4a32";
  const win = !alive ? "#23202c" : night ? "#ffd98a" : "#a9c3cc";
  return (
    <div
      className="relative h-full w-full"
      style={{ transform: `rotate(${rotation}deg)`, filter: alive ? undefined : "grayscale(0.85) brightness(0.62)" }}
    >
      <svg viewBox="0 0 100 88" className="h-full w-full drop-shadow-[0_6px_8px_rgba(0,0,0,0.45)]" aria-hidden>
        <ellipse cx="50" cy="80" rx="42" ry="7" fill="rgba(0,0,0,0.30)" />
        <rect x="12" y="16" width="76" height="62" rx="4" fill="#d9c9a8" />
        <rect x="12" y="16" width="76" height="62" rx="4" fill="none" stroke="#8a7550" strokeWidth="2" />
        <polygon points="6,44 50,10 94,44 88,78 50,50 12,78" fill={roof} />
        <polygon points="6,44 50,10 50,50 12,78" fill="rgba(255,255,255,0.10)" />
        <polygon points="50,10 94,44 88,78 50,50" fill="rgba(0,0,0,0.16)" />
        <line x1="50" y1="10" x2="50" y2="50" stroke="rgba(0,0,0,0.35)" strokeWidth="2.4" />
        {[22, 34].map((y) => (
          <path key={y} d={`M14 ${y + 14} Q50 ${y - 4} 86 ${y + 14}`} fill="none" stroke="rgba(0,0,0,0.16)" strokeWidth="1.6" />
        ))}
        <rect x="66" y="14" width="10" height="14" rx="1.5" fill="#9a8a76" stroke="#6e5f4a" strokeWidth="1.4" />
        <rect x="64.5" y="11.5" width="13" height="4.5" rx="1.4" fill="#7c6c56" />
        <rect x="21" y="60" width="11" height="11" rx="1.6" fill={win} stroke="#6e5f4a" strokeWidth="1.4" />
        <rect x="68" y="60" width="11" height="11" rx="1.6" fill={win} stroke="#6e5f4a" strokeWidth="1.4" />
        {night && alive && (
          <>
            <circle cx="26.5" cy="65.5" r="11" fill="rgba(255,205,110,0.30)" />
            <circle cx="73.5" cy="65.5" r="11" fill="rgba(255,205,110,0.30)" />
          </>
        )}
        <path d="M43 78 L43 64 Q50 58 57 64 L57 78 Z" fill="#5d4230" stroke="#3f2c1f" strokeWidth="1.6" />
        <circle cx="53.5" cy="71" r="1.5" fill="#e3c169" />
      </svg>
      {alive && index % 2 === 0 && (
        <>
          <span aria-hidden className="smoke-puff absolute block rounded-full bg-white/55 blur-[2px]" style={{ left: "68%", top: "4%", width: "13%", height: "13%" }} />
          <span aria-hidden className="smoke-puff absolute block rounded-full bg-white/45 blur-[2px]" style={{ left: "70%", top: "2%", width: "10%", height: "10%", animationDelay: "2.3s" }} />
        </>
      )}
      {!alive && (
        <svg viewBox="0 0 24 24" aria-hidden className="absolute" style={{ left: "44%", top: "-16%", width: "15%", height: "15%" }}>
          <path d="M10 2 h4 v6 h6 v4 h-6 v10 h-4 V12 H4 V8 h6 Z" fill="#cfc8b8" stroke="#5c5546" strokeWidth="1" />
        </svg>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ le décor */

const TREE_SPOTS: [number, number, number][] = [
  [4, 8, 30], [11, 4, 24], [20, 7, 27], [82, 5, 26], [91, 9, 32], [96, 20, 25],
  [3, 26, 24], [97, 38, 28], [2, 52, 27], [97, 62, 24], [5, 78, 30], [14, 92, 25],
  [30, 95, 28], [70, 95, 26], [87, 90, 31], [95, 80, 24], [38, 4, 22], [63, 3.5, 24],
  [7, 40, 20], [93, 50, 20], [24, 90, 20], [78, 88, 21],
];

function VillageBackdrop({ game, lighting }: { game: GameState; lighting: Lighting }) {
  const houses = game.players.map((p, i) => houseOf(renderSeatOf(game, p, i)));
  const night = lighting === "night";
  return (
    <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
      <defs>
        <radialGradient id="tv-grass" cx="50%" cy="44%" r="75%">
          <stop offset="0%" stopColor={night ? "#2c4a34" : "#5d8a4c"} />
          <stop offset="55%" stopColor={night ? "#223c2a" : "#4c7a40"} />
          <stop offset="100%" stopColor={night ? "#16281d" : "#38602f"} />
        </radialGradient>
        <radialGradient id="tv-plaza" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={night ? "#8a7a5e" : "#c9b088"} />
          <stop offset="80%" stopColor={night ? "#77684f" : "#b39a72"} />
          <stop offset="100%" stopColor={night ? "#66573f" : "#a0875f"} />
        </radialGradient>
      </defs>
      <rect width="1000" height="1000" fill="url(#tv-grass)" />
      {/* champs et prairies */}
      <g opacity="0.5">
        <rect x="-40" y="640" width="300" height="190" rx="26" transform="rotate(-14 110 735)" fill={night ? "#3d4a26" : "#7a9a4a"} />
        <rect x="760" y="90" width="290" height="180" rx="26" transform="rotate(12 905 180)" fill={night ? "#44512a" : "#8aa854"} />
        <rect x="60" y="60" width="240" height="150" rx="24" transform="rotate(9 180 135)" fill={night ? "#2e4a38" : "#67975a"} />
        <rect x="720" y="720" width="300" height="190" rx="26" transform="rotate(-9 870 815)" fill={night ? "#2e4a38" : "#67975a"} />
      </g>
      {/* mare */}
      <ellipse cx="118" cy="862" rx="86" ry="52" fill={night ? "#1d3550" : "#5d94b8"} opacity="0.85" />
      <ellipse cx="96" cy="848" rx="40" ry="20" fill={night ? "#2a4a6e" : "#8ab8d4"} opacity="0.7" />
      {/* chemins de chaque maison vers la place */}
      {houses.map((h, i) => (
        <line
          key={i}
          x1={CENTER.x * 1000}
          y1={CENTER.y * 1000}
          x2={h.x * 1000}
          y2={h.y * 1000}
          stroke={night ? "#6e5f45" : "#bfa87e"}
          strokeWidth={game.players.length > 18 ? 9 : 13}
          strokeLinecap="round"
          opacity="0.75"
        />
      ))}
      {/* la place du village */}
      <ellipse cx={CENTER.x * 1000} cy={CENTER.y * 1000} rx="188" ry="142" fill="url(#tv-plaza)" />
      {[0.82, 0.62, 0.42].map((k) => (
        <ellipse
          key={k}
          cx={CENTER.x * 1000}
          cy={CENTER.y * 1000}
          rx={188 * k}
          ry={142 * k}
          fill="none"
          stroke="rgba(90,72,44,0.35)"
          strokeWidth="3"
        />
      ))}
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i * Math.PI) / 6;
        return (
          <line
            key={i}
            x1={CENTER.x * 1000 + Math.cos(a) * 52}
            y1={CENTER.y * 1000 + Math.sin(a) * 40}
            x2={CENTER.x * 1000 + Math.cos(a) * 184}
            y2={CENTER.y * 1000 + Math.sin(a) * 138}
            stroke="rgba(90,72,44,0.22)"
            strokeWidth="3"
          />
        );
      })}
      {/* le puits */}
      <g>
        <circle cx={CENTER.x * 1000} cy={CENTER.y * 1000} r="34" fill={night ? "#5c5546" : "#8a7a5e"} />
        <circle cx={CENTER.x * 1000} cy={CENTER.y * 1000} r="24" fill={night ? "#14263c" : "#3f6d8e"} />
        <circle cx={CENTER.x * 1000 - 7} cy={CENTER.y * 1000 - 6} r="8" fill={night ? "#274a6e" : "#7ab0cc"} opacity="0.8" />
        <polygon
          points={`${CENTER.x * 1000 - 42},${CENTER.y * 1000 - 30} ${CENTER.x * 1000},${CENTER.y * 1000 - 62} ${CENTER.x * 1000 + 42},${CENTER.y * 1000 - 30}`}
          fill="#7c3f2e"
          opacity="0.92"
        />
      </g>
      {/* étals du marché */}
      {[
        [330, 330, -18, "#a83226"],
        [672, 318, 16, "#3f6d8e"],
        [318, 548, 14, "#b07a35"],
        [684, 556, -14, "#4a7a52"],
      ].map(([x, y, r, c], i) => (
        <g key={i} transform={`rotate(${r} ${x} ${y})`}>
          <rect x={Number(x) - 34} y={Number(y) - 16} width="68" height="34" rx="4" fill="#8a6a48" />
          {[0, 1, 2, 3].map((s) => (
            <rect key={s} x={Number(x) - 34 + s * 17} y={Number(y) - 20} width="9" height="42" fill={s % 2 ? "#ece1c6" : String(c)} opacity="0.92" />
          ))}
        </g>
      ))}
      {/* arbres */}
      {TREE_SPOTS.map(([x, y, s], i) => (
        <g key={i}>
          <circle cx={x * 10 + 4} cy={y * 10 + 6} r={s} fill="rgba(0,0,0,0.28)" />
          <circle cx={x * 10} cy={y * 10} r={s} fill={night ? "#1e3d28" : "#33663a"} />
          <circle cx={x * 10 - s * 0.35} cy={y * 10 - s * 0.3} r={s * 0.55} fill={night ? "#2a5236" : "#47824c"} />
          <circle cx={x * 10 + s * 0.3} cy={y * 10 + s * 0.25} r={s * 0.45} fill={night ? "#24452e" : "#3d7745"} />
        </g>
      ))}
      {/* fleurs et herbes */}
      {Array.from({ length: 46 }, (_, i) => {
        const x = hash01(i * 3 + 1) * 1000;
        const y = hash01(i * 3 + 2) * 1000;
        const dx = (x - 500) / 230;
        const dy = (y - 440) / 185;
        if (dx * dx + dy * dy < 1) return null;
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={2.6 + hash01(i) * 2.4}
            fill={["#e8d98a", "#d98aa5", "#ece1c6", "#b8a8e0"][i % 4]}
            opacity={night ? 0.35 : 0.8}
          />
        );
      })}
    </svg>
  );
}

const LAMP_SPOTS: Pt[] = [
  { x: 0.345, y: 0.33 },
  { x: 0.655, y: 0.33 },
  { x: 0.325, y: 0.45 },
  { x: 0.675, y: 0.45 },
  { x: 0.355, y: 0.57 },
  { x: 0.645, y: 0.57 },
];

/** Les objets de la place, en coordonnées d'écran : puits, étals,
 *  réverbères. Une destination de balade qui tomberait dedans est
 *  repoussée au bord — les villageois se tiennent à côté des objets,
 *  jamais dedans (en 3D, l'itinéraire contourne en plus chaque
 *  objet du village, maisons et arbres compris). */
const PLAZA_OBJECTS: { pt: Pt; rx: number; ry: number }[] = [
  { pt: CENTER, rx: 0.052, ry: 0.044 },
  { pt: { x: 0.33, y: 0.33 }, rx: 0.048, ry: 0.038 },
  { pt: { x: 0.672, y: 0.318 }, rx: 0.048, ry: 0.038 },
  { pt: { x: 0.318, y: 0.548 }, rx: 0.048, ry: 0.038 },
  { pt: { x: 0.684, y: 0.556 }, rx: 0.048, ry: 0.038 },
  ...LAMP_SPOTS.map((pt) => ({ pt, rx: 0.02, ry: 0.018 })),
];

function avoidPlazaObjects(pt: Pt): Pt {
  let { x, y } = pt;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const object of PLAZA_OBJECTS) {
      const dx = (x - object.pt.x) / object.rx;
      const dy = (y - object.pt.y) / object.ry;
      const d = Math.hypot(dx, dy);
      if (d >= 1) continue;
      if (d < 0.0001) {
        x = object.pt.x + object.rx;
        y = object.pt.y;
      } else {
        x = object.pt.x + (dx / d) * object.rx;
        y = object.pt.y + (dy / d) * object.ry;
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { x: clamp(x, 0.06, 0.94), y: clamp(y, 0.08, 0.9) };
}

function MarkerBadge({ kind }: { kind: MarkerKind }) {
  const common = "flex h-full w-full items-center justify-center rounded-full border shadow-[0_6px_16px_rgba(0,0,0,0.6)]";
  switch (kind) {
    case "claw":
      return (
        <span className={`${common} border-[#e88a80]/70 bg-[#4a140f]/88`}>
          <svg viewBox="0 0 24 24" className="h-[68%] w-[68%]" aria-hidden>
            <path d="M5 3 Q8 12 6.5 21 M12 2.5 Q14.5 12 13 21.5 M19 3 Q20.5 12 19.5 21" fill="none" stroke="#f0b3aa" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </span>
      );
    case "shield":
      return <span className={`${common} border-emerald-300/60 bg-[#12351f]/88 text-emerald-200`}><Shield className="h-[62%] w-[62%]" aria-hidden /></span>;
    case "heart":
      return <span className={`${common} border-pink-300/60 bg-[#45182a]/88 text-pink-200`}><Heart className="h-[62%] w-[62%] fill-current" aria-hidden /></span>;
    case "bird":
      return <span className={`${common} border-[#cdbcf2]/60 bg-[#241a45]/88 text-[#d9cdf5]`}><Bird className="h-[62%] w-[62%]" aria-hidden /></span>;
    case "moon":
      return <span className={`${common} border-[#cdbcf2]/60 bg-[#241a45]/88 text-[#d9cdf5]`}><Moon className="h-[62%] w-[62%]" aria-hidden /></span>;
    case "star":
      return <span className={`${common} border-[#e3c169]/70 bg-[#3a2c10]/88 text-[#ffe9ad]`}><Star className="h-[62%] w-[62%] fill-current" aria-hidden /></span>;
    case "skull":
      return <span className={`${common} border-emerald-300/50 bg-[#0f2e1e]/90 text-emerald-100`}><Skull className="h-[62%] w-[62%]" aria-hidden /></span>;
    case "save":
      return <span className={`${common} border-[#ffe9ad]/70 bg-[#3a2c10]/88 text-[#ffe9ad]`}><Sparkles className="h-[62%] w-[62%]" aria-hidden /></span>;
    case "candle":
      return (
        <span className={`${common} border-[#e3c169]/60 bg-black/70`}>
          <svg viewBox="0 0 24 24" className="h-[68%] w-[68%]" aria-hidden>
            <path d="M12 2.5 Q15 6.5 12 10 Q9 6.5 12 2.5Z" fill="#ffd98a" />
            <rect x="9" y="11" width="6" height="9" rx="1" fill="#ece1c6" />
          </svg>
        </span>
      );
  }
}

/** La carte du joueur sondé, posée devant lui, qui se retourne. */
function SeerCard({ game, target }: { game: GameState; target: Player }) {
  const role = roleOf(target);
  const index = game.players.findIndex((p) => p.id === target.id);
  const seat = renderSeatOf(game, target, Math.max(0, index));
  const pos = lerpPt(houseOf(seat), CENTER, 0.34);
  const art = roleArt(role?.id);
  if (!role) return null;
  return (
    <div
      key={`${game.round}:${target.id}`}
      className="pointer-events-none absolute z-40"
      style={{
        left: `${pos.x * 100}%`,
        top: `${pos.y * 100}%`,
        width: "clamp(116px, 20vmin, 208px)",
        aspectRatio: "3 / 4.15",
        transform: "translate(-50%, -50%)",
        perspective: "900px",
      }}
      role="img"
      aria-label={`La carte de ${target.name} se retourne : ${role.name}`}
    >
      <div className="relative h-full w-full">
        {/* dos de la carte */}
        <div className="seer-card-back absolute inset-0 flex flex-col items-center justify-center rounded-[10px] border-2 border-[#c9a24b] bg-[#1d1836] shadow-[0_18px_40px_rgba(0,0,0,0.75)]">
          <svg viewBox="0 0 24 24" className="h-[38%] w-[38%] text-[#e3c169]" aria-hidden>
            <path d="M20 13.6A8.4 8.4 0 1 1 10.4 4a6.8 6.8 0 0 0 9.6 9.6Z" fill="currentColor" opacity="0.9" />
            <path d="M17.2 3.2l.85 1.95 1.95.85-1.95.85-.85 1.95-.85-1.95-1.95-.85 1.95-.85Z" fill="currentColor" />
          </svg>
          <span className="font-sc mt-1 px-1 text-center text-[10px] uppercase tracking-[0.18em] text-[#e9d9a8]">Thiercelieux</span>
        </div>
        {/* face : le rôle */}
        <div className="seer-card-front absolute inset-0 overflow-hidden rounded-[10px] border-2 border-[#e3c169] bg-[#141126] shadow-[0_18px_40px_rgba(0,0,0,0.8)]">
          {art && <SafeImage src={art} alt="" className="absolute inset-0 h-full w-full object-cover" />}
          <div aria-hidden className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/92 via-black/72 to-transparent px-2 pb-2 pt-7 text-center">
            <p className="font-display text-[clamp(13px,2.2vmin,19px)] leading-tight text-[#f5edd6]">{target.name}</p>
            <p className="font-sc text-[clamp(10px,1.7vmin,14px)] uppercase tracking-wide text-[#ffe9ad]">est {role.name}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** La carte du Corbeau, posée devant la maison du suspect : elle y
 *  reste du matin jusqu'après le vote, puis disparaît. */
function CrowCard({ game, target }: { game: GameState; target: Player }) {
  const index = game.players.findIndex((p) => p.id === target.id);
  const seat = renderSeatOf(game, target, Math.max(0, index));
  const pos = lerpPt(houseOf(seat), CENTER, 0.34);
  // Carte de 54 à 92 px : la vignette 192 px suffit largement.
  const art = roleArtThumb("corbeau");
  return (
    <div
      className="pointer-events-none absolute z-40"
      style={{
        left: `${pos.x * 100}%`,
        top: `${pos.y * 100}%`,
        width: "clamp(54px, 9vmin, 92px)",
        aspectRatio: "3 / 4.15",
        transform: "translate(-50%, -50%) rotate(-5deg)",
      }}
      role="img"
      aria-label={`La carte du Corbeau est posée devant la maison de ${target.name} : il part avec deux voix de plus contre lui au vote`}
    >
      <div className="rise-in relative h-full w-full overflow-hidden rounded-[8px] border-2 border-[#9a86d6] bg-[#241a45] shadow-[0_14px_32px_rgba(0,0,0,0.75)]">
        {art && <SafeImage src={art} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <div aria-hidden className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/92 via-black/70 to-transparent px-1 pb-1.5 pt-5 text-center">
          <p className="font-sc text-[clamp(9px,1.5vmin,13px)] uppercase tracking-wide text-[#e9e1ff]">+2 voix</p>
        </div>
      </div>
    </div>
  );
}

/** Au réveil du village, l'ours du Montreur d'Ours grogne si un loup
 *  vivant est l'un de ses voisins : « grrrr », en grand au centre du
 *  village. Jamais devant sa maison : le grognement est public, mais
 *  l'identité du Montreur — et donc lesquels de ses voisins sont
 *  suspects — reste le secret du narrateur, comme autour de la vraie
 *  table où le meneur grogne sans désigner personne. */
function BearGrowl() {
  return (
    <div
      className="pointer-events-none absolute z-40 -translate-x-1/2 -translate-y-1/2"
      style={{ left: "50%", top: "64%" }}
      role="status"
      aria-label="L’ours du Montreur d’Ours grogne : un Loup-Garou est parmi ses voisins"
    >
      <div className="rise-in flex items-center gap-2.5 rounded-full border-2 border-[#e3c169]/80 bg-black/78 px-5 py-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
        <PawPrint aria-hidden className="h-[clamp(20px,3.4vmin,32px)] w-[clamp(20px,3.4vmin,32px)] text-[#ffe9ad]" />
        <span className="font-display text-[clamp(1.4rem,4.4vmin,2.6rem)] italic leading-none text-[#f5edd6]">
          Grrrr…
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------- placement sur place */

/** Depuis le téléphone du narrateur, « Placer les joueurs » ouvre le même
 *  village que celui projeté sur la table, déjà en mode placement : on y
 *  touche une maison pour la sélectionner, puis on la glisse à sa place.
 *  « Terminé » referme et rend la main à l'onglet du narrateur. Sur
 *  l'écran projeté, le bouton « Placer les joueurs » active ce même mode
 *  sans changer d'interface. */
export function TablePlacementOverlay({
  game,
  save,
  onClose,
}: {
  game: GameState;
  save: Save;
  onClose: () => void;
}) {
  // Échap est déjà géré par le village (finishPlacing) ; la modale
  // fige l'arrière-plan, piège la tabulation et rend le focus au
  // bouton « Placer les joueurs » à la fermeture.
  const dialogRef = useModalDialog<HTMLDivElement>();
  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      onContextMenu={preventPublicContextMenu}
      className="public-surface no-print-portal fixed inset-0 z-[70] bg-[#24401f]"
      role="dialog"
      aria-modal="true"
      aria-label="Placer les joueurs : touche une maison du village pour la sélectionner, puis glisse-la à sa place"
    >
      <TableProjection game={game} save={save} initialPlacing onPlacingDone={onClose} publicScreen={false} />
    </div>,
    document.body,
  );
}

/** Une carte de rôle posée au milieu du village, à toucher pour la
 *  choisir : les deux cartes du Voleur, les trois du Comédien, le camp
 *  du Chien-Loup. Le portrait peint et le nom du rôle, en grand. */
function CentreRoleCard({
  roleId,
  actionLabel,
  onPick,
  disabled = false,
}: {
  roleId: string;
  actionLabel: string;
  onPick: () => void;
  disabled?: boolean;
}) {
  const role = ROLE_MAP[roleId];
  const art = roleArt(roleId);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={actionLabel}
      onClick={onPick}
      className="group relative block w-[clamp(96px,17vmin,168px)] shrink-0 overflow-hidden rounded-[12px] border-2 border-[#e3c169] bg-[#141126] text-center shadow-[0_20px_44px_rgba(0,0,0,0.8)] transition enabled:hover:scale-[1.04] enabled:active:scale-[0.98] disabled:opacity-45 focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
      style={{ aspectRatio: "3 / 4.15" }}
    >
      {/* Carte de 96 à 168 px selon l'écran : 192/512 en srcSet, le
          navigateur choisit selon la densité (sizes suit le clamp). */}
      {art && (
        <SafeImage
          src={art}
          srcSet={roleArtSrcSet(roleId)}
          sizes="17vmin"
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <span aria-hidden className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/94 via-black/72 to-transparent px-2 pb-2.5 pt-8">
        <span className="font-display block text-[clamp(0.95rem,2.4vmin,1.35rem)] leading-tight text-[#f5edd6]">
          {role?.name ?? roleId}
        </span>
      </span>
    </button>
  );
}

/* ------------------------------------------------------ écran de table */

/**
 * Le bouton discret « Suivant » : il fait avancer le village d'un temps à
 * l'autre, sans demander de désignation sur la table — les choix se font
 * en physique, autour de la table (et le narrateur peut les noter sur son
 * téléphone s'il veut que le village les montre et que l'aube les
 * résolve). Élection du Maire → tombée de la nuit, tous chez eux →
 * premier rôle qui sort, puis entre chaque rôle un temps vide :
 * Voyante → Suivant → personne dehors → Suivant → Loups, et ainsi de
 * suite jusqu'à l'aube ; aube → débats ; débats → vote. Au vote, les
 * joueurs en vie s'affichent sur la table : toucher celui qui est
 * éliminé l'élimine pour de bon et affiche son rôle en grand, que le
 * « Suivant » suivant masque avant de reprendre l'enchaînement (nuit
 * suivante, tir du Chasseur, succession, second vote, verdict). Le
 * « Suivant » du vote, lui, franchit toujours le vote sans rien
 * enregistrer, pour les parties menées entièrement en physique. La
 * succession du Maire est elle aussi simplement franchie : le journal
 * note qu'elle a été gérée en physique, sans successeur enregistré.
 * Le tir du Chasseur, en revanche, ne se franchit jamais au
 * « Suivant » : quand le Chasseur meurt, il désigne un joueur qui
 * meurt avec lui, ou renonce explicitement à tirer (le tir est
 * facultatif) — la plaque de désignation tient l'écran et « Suivant »
 * disparaît jusqu'au tir ou au renoncement (voir plus bas), comme sur
 * le téléphone et la projection classique. Au rythme des « Suivant »
 * de la nuit, on ne peut donc plus sauter sa dernière volonté en
 * silence, ni la forcer.
 * Renvoie null quand il n'y a rien à avancer (préparation, tir du
 * Chasseur en attente de désignation, partie finie sans révélation de
 * vote à masquer).
 */
/** L'aube depuis la table : si aucune désignation de la nuit n'a été
 *  notée dans l'application, la nuit s'est jouée en physique et l'aube ne
 *  doit pas annoncer « personne n'a disparu » à la place du narrateur.
 *  L'annonce ne s'affiche que lorsque l'application sait ce que la nuit
 *  a fait. */
function dawnFromTableNight(game: GameState): GameState {
  const dawn = dawnFromNight(game);
  const n = game.night;
  const recorded =
    n.wolfVictimId !== null ||
    n.gmlVictimId !== null ||
    n.whiteWolfVictimId !== null ||
    n.witchPoisonId !== null ||
    n.witchSaved ||
    n.witchSavedVictimId !== null ||
    n.infect ||
    n.guardTargetId !== null ||
    n.spiriteId !== null ||
    game.rustDeathIds.length > 0;
  return recorded ? dawn : { ...dawn, announcement: null };
}

export function advanceTableBeat(game: GameState): GameState | null {
  // Le rôle de l'éliminé du vote est affiché : ce « Suivant » le masque,
  // et seulement lui — l'enchaînement déjà enregistré (nuit suivante,
  // tir du Chasseur, succession, second vote, verdict) attend derrière.
  // L'annonce de révélation restée derrière la plaque part avec elle,
  // sinon elle réapparaissait aussitôt sur le tir ou la succession.
  // Le verdict, lui, reste : son titre n'est pas celui d'une révélation.
  if (game.voteReveal) {
    return {
      ...game,
      voteReveal: null,
      announcement: isRevealAnnouncement(game) ? null : game.announcement,
    };
  }
  // Révélation arrivée d'une autre surface ou d'un autre mode
  // (projection classique basculée en table, tir du Chasseur noté sur
  // le téléphone) : ce « Suivant » la masque d'abord, au lieu de
  // franchir en silence le tir, la succession ou le second vote
  // qu'elle recouvre, ou de faire sortir le premier rôle de la nuit
  // avant que le village ait lu la révélation. Aux débats, en
  // revanche, « Suivant » garde son sens : passer au vote, annonce
  // comprise.
  if (
    isRevealAnnouncement(game) &&
    (game.phase === "night" ||
      game.phase === "mayor_succession" ||
      game.phase === "day_vote")
  ) {
    return { ...game, announcement: null };
  }
  // Même protection pour l'annonce d'aube restée affichée sur la
  // succession du Maire : sa plaque recouvre les maisons du haut du
  // village, et le premier « Suivant » doit la masquer pour dégager
  // les maisons — pas franchir la succession en physique avant même
  // qu'on ait pu toucher un successeur. Le franchissement physique
  // reste possible au « Suivant » suivant. Sur le tir du Chasseur,
  // l'annonce est simplement masquée par la plaque de désignation,
  // qui tient l'écran jusqu'au tir.
  if (game.announcement && game.phase === "mayor_succession") {
    return { ...game, announcement: null };
  }
  switch (game.phase) {
    case "mayor_election": {
      const mayor = game.players.find((p) => p.id === game.mayorId);
      return startNight(
        {
          ...game,
          journal: journal(
            game,
            mayor
              ? `${mayor.name} est élu Maire du village (sélectionné sur la table).`
              : "Élection du Maire menée en physique, autour de la table.",
          ),
        },
        game.round,
      );
    }
    case "night": {
      const steps = nightSteps(game);
      // Temps vide — tombée de la nuit, tous chez eux, entre deux
      // rôles ou entre la nuit et le jour, personne dehors : ce
      // « Suivant » fait sortir le rôle suivant, ou lève le jour quand
      // le dernier rôle est rentré (index au-delà de la liste).
      if (isEmptyNightBeat(game)) {
        if (steps.length === 0 || game.nightStepIndex >= steps.length) return dawnFromTableNight(game);
        const index = Math.min(game.nightStepIndex, steps.length - 1);
        return { ...goToStepState(game, index), nightfallAllHomePending: false };
      }
      // Avance par clé d'étape, pas par index brut : le rôle qui vient
      // de jouer a pu disparaître de la liste recalculée (Voleur après
      // l'échange, Chien-Loup devenu loup, Comédien sans carte) — le
      // rôle suivant a alors glissé à sa place, et un index+1 le
      // sauterait. La clé de l'étape jouée reste en place pendant le
      // temps vide, pour distinguer « tous chez eux » de « personne
      // dehors » ; elle sera reposée à la sortie du temps vide.
      const pos = game.nightStepKey ? steps.findIndex((st) => st.key === game.nightStepKey) : -1;
      const nextIndex = pos >= 0 ? pos + 1 : Math.min(game.nightStepIndex, steps.length);
      // Le rôle qui vient de jouer rentre chez lui : avant le rôle
      // suivant — et avant le jour, quand c'était le dernier — un temps
      // où personne n'est dehors. L'index pointe déjà la suite, mais le
      // drapeau garde le village vide et la scène générique, pour ne
      // rien annoncer d'avance.
      return {
        ...game,
        nightStepIndex: nextIndex,
        nightfallAllHomePending: true,
        scene: "night",
        sceneText: "Tout le monde dort… Personne dehors.",
        voteReveal: null,
      };
    }
    case "dawn":
      return continueFlow(game, "debate");
    case "hunter_shot":
      // Le Chasseur mort désigne qui meurt avec lui : pas de
      // franchissement en physique, pas de « Suivant » — la plaque de
      // désignation (ou la maison touchée) fait partir le tir, un
      // Chasseur à la fois, dans l'ordre des morts.
      return null;
    case "mayor_succession":
      return continueFlow(
        {
          ...game,
          pendingMayorDeath: false,
          announcement: null,
          journal: journal(game, "Succession du Maire gérée en physique, autour de la table."),
        },
        game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate",
      );
    case "day_debate":
      return {
        ...game,
        phase: "day_vote",
        scene: "vote",
        sceneText: "Le village passe au vote. Qui sera condamné ?",
        announcement: null,
      };
    case "day_vote": {
      // Vote franchi en physique alors qu'une succession attendait
      // derrière : la succession a lieu avant la nuit, elle ne doit
      // pas dormir jusqu'à l'aube suivante. Un second vote du Juge
      // encore en attente est PRÉSERVÉ : il s'ouvrira après la
      // succession, au lieu d'être consommé en silence par ce
      // « Suivant ».
      if (game.pendingMayorDeath) {
        return {
          ...game,
          phase: "mayor_succession",
          chainFrom: "vote",
          boucDesignationPending: false,
          announcement: null,
          voteReveal: null,
          scene: "dawn",
          sceneText: "Le Maire désigne son successeur…",
          journal: journal(game, "Vote du village géré en physique (élimination non enregistrée dans l’application)."),
        };
      }
      // Second vote du Juge en attente : ce « Suivant » franchit le
      // premier vote (mené en physique) et OUVRE le second, au lieu
      // de le consommer sans l'ouvrir et de filer vers la nuit.
      if (game.secondVotePending) {
        return {
          ...game,
          phase: "day_vote",
          chainFrom: "vote",
          secondVotePending: false,
          boucDesignationPending: false,
          announcement: null,
          voteReveal: null,
          scene: "vote",
          sceneText: "Le Juge Bègue exige un second vote. Le village revote, sans débattre.",
          journal: journal(game, "Vote du village géré en physique (élimination non enregistrée dans l’application). Le Juge Bègue exige un second vote."),
        };
      }
      return startNight(
        {
          ...game,
          secondVotePending: false,
          boucDesignationPending: false,
          journal: journal(game, "Vote du village géré en physique (élimination non enregistrée dans l’application)."),
        },
        game.round + 1,
      );
    }
    default:
      return null;
  }
}

/**
 * La Servante Dévouée qui peut prendre la place du condamné : en vie,
 * pas amoureuse (la règle le lui interdit), et ce n'est pas elle la
 * condamnée. Null dans tous les autres cas — morte, amoureuse, absente,
 * ou condamnée elle-même : le vote de la table reste alors en un seul
 * toucher, comme demandé.
 */
function eligibleServante(game: GameState, targetId: string): Player | null {
  return (
    game.players.find(
      (p) => p.alive && playerHasRolePower(game, p, "servante") && !p.loverId && p.id !== targetId,
    ) ?? null
  );
}

/**
 * Le vote sur la table, dans sa forme la plus simple : les joueurs en
 * vie s'affichent, on touche celui qui est éliminé, et son rôle
 * s'affiche en grand. L'élimination passe par le moteur ordinaire
 * (`voteEliminationState` : mort en chaîne de l'amoureux, grâce de
 * l'Idiot, tir du Chasseur, succession du Maire, second vote du Juge
 * Bègue noté sur le téléphone, victoire, nuit suivante), puis la
 * révélation est reposée par-dessus l'enchaînement, où elle reste
 * jusqu'au « Suivant » suivant. Le rôle n'est nommé que si l'option
 * « révéler le rôle des joueurs éliminés » est cochée — l'Idiot gracié,
 * lui, retourne toujours sa carte. Ni comptage des voix ni couronne du
 * Maire ici : juste les joueurs, puis le rôle. Une seule question peut
 * s'intercaler, quand une Servante Dévouée éligible est en vie (voir
 * `eligibleServante`) et que le condamné n'est pas l'Idiot gracié :
 * prend-elle sa place ? Si oui (`servanteSwap`), la révélation dit
 * l'échange sans révéler ni la carte du mort ni son nouveau rôle — ni
 * « X était … », ni portrait du mort, ni ligne de l'Ancien tombé qui le
 * dévoilerait ; les morts en chaîne, elles, restent annoncées.
 */
export function tableVoteElimination(
  game: GameState,
  targetId: string,
  servanteSwap = false,
): GameState | null {
  if (game.phase !== "day_vote" || game.voteReveal) return null;
  const target = game.players.find((p) => p.id === targetId && p.alive);
  if (!target) return null;
  const idiotGrace = playerHasRolePower(game, target, "idiot") && !target.idiotRevealed;
  const reveal = game.options.revealRoleOnDeath;
  // L'échange n'a lieu que si la Servante est bien éligible et que le
  // condamné a une carte à endosser — exactement les conditions du
  // moteur, pour que la révélation ci-dessous dise vrai.
  const swapApplied = servanteSwap && !idiotGrace && Boolean(target.roleId) && eligibleServante(game, targetId) !== null;
  const next = voteEliminationState(
    game,
    targetId,
    `Le village condamne ${target.name} (${roleOf(target)?.name ?? "rôle inconnu"}) au vote, sélectionné sur la table.`,
    swapApplied,
  );
  // Le moteur a déjà composé la page de révélation (la même que pour
  // un vote prononcé sur le téléphone ou la projection classique) :
  // on la garde telle quelle. Le repli ci-dessous ne sert plus qu'en
  // sécurité, si un ancien état arrivait sans elle.
  if (next.voteReveal) return next;
  const lines: string[] = [];
  if (idiotGrace) {
    lines.push("Il retourne sa carte : il est gracié, mais il ne votera plus.");
  } else {
    if (swapApplied) {
      lines.push("La carte du mort n’est pas révélée — elle endosse son rôle en secret.");
    }
    // Les suites de l'élimination : l'amoureux mort de chagrin, et les
    // pouvoirs du village perdus avec l'Ancien — cette dernière ligne
    // est tue quand la Servante prend sa place, elle dévoilerait la
    // carte du mort (le moteur, lui, retire bien les pouvoirs).
    game.players
      .filter((p) => p.alive && p.id !== target.id)
      .filter((p) => next.players.find((x) => x.id === p.id)?.alive === false)
      .forEach((p) => {
        const role = roleOf(p);
        lines.push(
          reveal && role
            ? `${p.name} meurt de chagrin. C’était : ${role.name}.`
            : `${p.name} meurt de chagrin.`,
        );
      });
    if (!swapApplied && playerHasRolePower(game, target, "ancien") && reveal) {
      lines.push("L’Ancien est tombé : tous les villageois perdent leurs pouvoirs.");
    }
  }
  return {
    ...next,
    voteReveal: {
      playerId: target.id,
      name: target.name,
      // Grâce via l'Idiot emprunté du Comédien : portrait du rôle
      // réel, la carte empruntée ne se nomme pas en public.
      roleId: idiotGrace
        ? target.roleId === "comedien"
          ? "comedien"
          : "idiot"
        : swapApplied
          ? null
          : reveal
            ? target.roleId
            : null,
      servanteSwap: swapApplied,
      title: "Le village a tranché",
      lines: lines.slice(0, 6),
      round: game.round,
    },
  };
}

/* ------------------------------------------------------------ sons
 * Chaque événement de la partie a son son sur la table (voir
 * tableSfx.ts) : ambiances jour/nuit en fondu, signature de chaque
 * rôle de nuit, aube, vote, victoires… On écoute les transitions
 * d'état plutôt que les touchers : une désignation notée sur le
 * téléphone du narrateur ou la projection classique sonne donc aussi
 * sur la table, et le premier rendu (montage, rechargement,
 * reconnexion) reste silencieux — on ne rejoue jamais l'événement
 * en cours. Les pas, eux, suivent la marche réelle des personnages
 * (voir footsteps.ts) : balade du jour, sortie et retour des rôles,
 * loups plus lourds, silence quand ils s'arrêtent ou discutent.
 *
 * Secret : les sons sont audibles par tout le village, yeux fermés.
 * Aucun son ne distingue une issue secrète — potion de vie ou de mort,
 * verdict du Renard, camp du Chien-Loup, infection ou non, échange du
 * Voleur, bascule de l'Enfant Sauvage : silence, ou son neutre
 * identique dans les deux cas. Seuls le moment du tour, déjà annoncé
 * par le narrateur, et les événements publics ont une signature.
 * Exception demandée par Hugo : un loup seul a le bruit d'un seul loup,
 * plusieurs loups sortis celui de la meute — on passe donc aux sons de
 * loups le nombre de loups-garous effectivement dehors (wolvesOut),
 * Comédien emprunteur compris quand il sort sous forme de loup. */

interface SoundSnapshot {
  /** Révision de l'état : un saut de plusieurs révisions après un
   *  arrière-plan dit que des temps entiers ont été manqués. */
  revision: number;
  phase: GameState["phase"];
  beat: string;
  stepKey: string | null;
  /** Loups-garous effectivement dehors au tour en cours (forme de loup) :
   *  un seul doit sonner comme un seul loup, plusieurs comme la meute. */
  wolvesOut: number;
  /** Loups de meute encore en vie (victoire des loups : un seul survivant
   *  hurle seul, plusieurs hurlent en meute). */
  packAlive: number;
  voteRevealKey: string | null;
  announcementKey: string | null;
  winner: string | null;
  mayorId: string | null;
  secondVotePending: boolean;
  boucPending: boolean;
  seer: string | null;
  wolfVictim: string | null;
  gmlVictim: string | null;
  whiteVictim: string | null;
  guard: string | null;
  crow: string | null;
  spirite: string | null;
  fox: string | null;
  enfantModele: string | null;
  loversKey: string;
  charmedTonight: number;
  chagrinKey: string;
  doubleVoteId: string | null;
  noVoteKey: string;
}

function soundSnapshot(game: GameState): SoundSnapshot {
  const reveal = game.voteReveal;
  const awakeInfo =
    !reveal && game.phase === "night" && !isEmptyNightBeat(game) && !isVanishedStep(game)
      ? awakeOf(game)
      : null;
  const stepKey = awakeInfo?.stepKey ?? null;
  const beat = reveal
    ? "reveal"
    : game.phase === "night"
      ? isAllHomeBeat(game)
        ? "all-home"
        : isPersonneDehorsBeat(game)
          ? "personne-dehors"
          : `step:${stepKey ?? game.nightStepKey ?? ""}`
      : game.phase;
  return {
    revision: game.revision ?? 0,
    phase: game.phase,
    beat,
    stepKey,
    wolvesOut: awakeInfo ? [...awakeInfo.awake.values()].filter(Boolean).length : 0,
    packAlive: game.players.filter((p) => p.alive && isPackWolf(p.roleId)).length,
    voteRevealKey: reveal ? `${reveal.round}|${reveal.playerId}|${reveal.title}` : null,
    announcementKey: game.announcement
      ? `${game.announcement.title}|${game.announcement.lines.join("~")}`
      : null,
    winner: !reveal && game.phase === "game_over" ? game.winner : null,
    mayorId: game.mayorId,
    secondVotePending: game.secondVotePending,
    boucPending: game.boucDesignationPending,
    seer: game.night.seerTargetId,
    wolfVictim: game.night.wolfVictimId,
    gmlVictim: game.night.gmlVictimId,
    whiteVictim: game.night.whiteWolfVictimId,
    guard: game.night.guardTargetId,
    crow: game.crowTargetId,
    spirite: game.night.spiriteId,
    fox: game.night.foxTargetId,
    enfantModele: game.enfantModeleId,
    loversKey: game.players
      .filter((p) => p.loverId)
      .map((p) => p.id)
      .sort()
      .join(","),
    charmedTonight: game.night.charmedTonightIds.length,
    chagrinKey: game.players
      .filter((p) => !p.alive && (p.deathCause ?? "").includes("chagrin"))
      .map((p) => p.id)
      .sort()
      .join(","),
    doubleVoteId: game.doubleVoteId,
    noVoteKey: [...game.noVoteIds].sort().join(","),
  };
}

const WAKE_SOUND: Record<string, TableSoundEvent> = {
  voleur: "voleur-wake",
  voleur_emprunt: "comedien-wake",
  comedien: "comedien-wake",
  cupidon: "cupidon-wake",
  voyante: "voyante-wake",
  renard: "renard-wake",
  amoureux: "amoureux-wake",
  juge_begue: "juge-wake",
  deux_soeurs: "soeurs-freres-wake",
  trois_freres: "soeurs-freres-wake",
  enfant_sauvage: "enfant-wake",
  corbeau: "corbeau-wake",
  pyromane: "pyromane-wake",
  salvateur: "salvateur-wake",
  chien_loup: "chien-loup-wake",
  chien_loup_emprunt: "comedien-wake",
  loups: "loups-wake",
  loup_blanc: "loup-blanc-wake",
  infect: "infect-wake",
  gml: "gml-wake",
  sorciere: "sorciere-wake",
  gitane: "gitane-wake",
  flute: "flute-wake",
  charmes: "charmes-wake",
};

const VICTORY_SOUND: Record<string, TableSoundEvent> = {
  village: "victory-village",
  loups: "victory-loups",
  loup_blanc: "victory-loup-blanc",
  amoureux: "victory-amoureux",
  ange: "victory-ange",
  joueur_de_flute: "victory-flute",
  sectaire: "victory-sectaire",
  aucun: "victory-aucun",
};

function useTableSounds(game: GameState | null, publicScreen: boolean, chatCount: number): void {
  const prevRef = useRef<SoundSnapshot | null>(null);
  const timersRef = useRef<number[]>([]);
  const lastDiscussionRef = useRef(0);
  // Passage en arrière-plan : le sondage s'arrête, la partie peut
  // avancer de plusieurs temps sur un autre écran. Au retour, le
  // premier état relu sert de nouvelle référence silencieuse (comme
  // le premier rendu) : on ne rejoue ni le temps manqué ni une
  // cascade de sons hors de leur moment, seule l'ambiance suit la
  // lumière actuelle. Les sons différés programmés avant l'arrière-
  // plan (cloche du Bouc, corbeau…) sont annulés au départ : leur
  // minuteur, gelé ou bridé, les aurait fait sonner au retour.
  const wasHiddenRef = useRef(false);
  useEffect(
    () =>
      subscribePageLifecycle(() => {
        wasHiddenRef.current = true;
        timersRef.current.forEach((t) => window.clearTimeout(t));
        timersRef.current = [];
      }),
    [],
  );

  const later = (event: TableSoundEvent, delayMs: number, wolves?: number) => {
    const t = window.setTimeout(() => {
      // Tiré : il sort du tableau de suivi (sinon il grossit toute la
      // partie et clearTimeout parcourt des minuteurs morts).
      timersRef.current = timersRef.current.filter((x) => x !== t);
      tableSfx.play(event, { wolves });
    }, delayMs);
    timersRef.current.push(t);
  };

  // L'audio ne naît qu'au premier geste (règle des navigateurs) : le
  // premier toucher ou la première touche sur la table débloque tout,
  // l'ambiance du moment démarre alors. Sur le téléphone du narrateur
  // (placement), la table reste muette.
  useEffect(() => {
    if (!publicScreen) return;
    const unlock = () => tableSfx.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [publicScreen]);

  useEffect(
    () => () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
      tableSfx.suspend();
    },
    [],
  );

  // Discussions du jour : un murmure de 2 secondes quand une paire se
  // met à discuter, jamais en rafale si les discussions s'enchaînent.
  useEffect(() => {
    if (!publicScreen || chatCount === 0) return;
    const now = performance.now();
    if (now - lastDiscussionRef.current < 7000) return;
    lastDiscussionRef.current = now;
    tableSfx.play("discussion");
  }, [chatCount, publicScreen]);

  useEffect(() => {
    if (!game) {
      tableSfx.setScene(publicScreen ? "night" : "off");
      return;
    }
    const lighting = lightingOf(game);
    const ghosts = lighting !== "night" && game.players.some((p) => !p.alive);
    tableSfx.setScene(publicScreen ? lighting : "off", ghosts);
    if (!publicScreen) {
      prevRef.current = soundSnapshot(game);
      return;
    }
    const snap = soundSnapshot(game);
    const prev = prevRef.current;
    prevRef.current = snap;
    // Premier rendu : référence silencieuse, on ne rejoue rien.
    if (!prev) return;
    if (wasHiddenRef.current) {
      wasHiddenRef.current = false;
      // Plusieurs temps manqués pendant l'arrière-plan : référence
      // silencieuse. Un seul temps (ou l'action locale qui vient
      // d'être faite sur cette table) sonne normalement.
      if (Math.abs(snap.revision - prev.revision) > 1) return;
    }

    const play = (event: TableSoundEvent, wolves?: number) => tableSfx.play(event, { wolves });
    const chagrinNew =
      snap.chagrinKey !== prev.chagrinKey &&
      snap.chagrinKey.split(",").some((id) => id && !prev.chagrinKey.split(",").includes(id));

    // Révélation du vote : le verdict sonne à son apparition, même si
    // la phase derrière (nuit, Chasseur, fin de partie) a déjà avancé ;
    // elle sonnera quand la révélation sera masquée.
    if (snap.voteRevealKey && snap.voteRevealKey !== prev.voteRevealKey) {
      const reveal = game.voteReveal;
      if (reveal?.servanteSwap) play("servante-swap");
      else if (reveal?.roleId === "idiot" || reveal?.lines.some((l) => l.includes("gracié")))
        play("idiot-pardon");
      else play("vote-reveal");
      if (chagrinNew) later("lover-death", 1600);
      return;
    }
    if (snap.beat === "reveal") return;

    // Verdict de fin de partie, une fois la dernière révélation masquée.
    // Victoire des loups : un seul loup de meute en vie hurle seul,
    // plusieurs hurlent en meute ; le Loup Blanc gagne toujours seul.
    if (snap.winner && snap.winner !== prev.winner) {
      play(
        VICTORY_SOUND[snap.winner] ?? "victory-aucun",
        snap.winner === "loups" ? snap.packAlive : snap.winner === "loup_blanc" ? 1 : undefined,
      );
      if (chagrinNew) later("lover-death", 1800);
      return;
    }

    // Le Chasseur a tiré : l'annonce porte le coup de feu. Le
    // renoncement (« Le Chasseur renonce à tirer ») ne sonne pas
    // comme un tir : seul le titre exact du tir déclenche le son.
    if (
      snap.announcementKey &&
      snap.announcementKey !== prev.announcementKey &&
      game.announcement?.title === "Le Chasseur a tiré !"
    ) {
      play("hunter-shot");
      if (chagrinNew) later("lover-death", 1500);
      return;
    }

    // Changements de phase (y compris ceux qui attendaient derrière la
    // révélation du vote : prev.phase est la phase d'alors).
    if (snap.phase !== prev.phase || prev.beat === "reveal") {
      switch (snap.phase) {
        case "night":
          if (snap.beat === "all-home" || prev.phase !== "night") {
            play("nightfall");
            // Le premier rôle appelé garde sa signature, sans porte :
            // les portes ne grincent qu'à la tombée de la nuit et à
            // l'aube. Un tour sans signature (Comédien passif) ne
            // s'entend qu'à ses pas réels.
            const wake = snap.stepKey ? WAKE_SOUND[snap.stepKey] : undefined;
            if (wake) later(wake, 1100, snap.wolvesOut);
          }
          break;
        case "dawn":
          play(game.lastNightDeaths.length > 0 ? "dawn-deaths" : "dawn-peaceful");
          if (bearGrowlPlayers(game).length > 0) later("bear-growl", 2300);
          if (game.crowTargetId) later("crow-card", 3400);
          if (chagrinNew) later("lover-death", 1900);
          break;
        case "day_debate":
          if (prev.phase === "dawn" || prev.phase === "mayor_succession" || prev.phase === "hunter_shot")
            play("debate");
          break;
        case "day_vote":
          play("vote-start");
          break;
        case "hunter_shot":
          play("hunter-wake");
          break;
        case "mayor_succession":
          play("mayor-succession");
          break;
        case "mayor_election":
          play("mayor-election");
          break;
        default:
          break;
      }
    }

    // Temps de la nuit : un rôle sort, ou tout le monde rentre.
    // Le retour « personne dehors » n'a plus de son d'événement :
    // pas de porte entre deux rôles, seuls les pas réels du retour
    // pressé s'entendent. Un rôle qui sort garde sa signature ; un
    // tour sans signature (Comédien passif) ne s'entend qu'à ses pas.
    if (
      snap.phase === "night" &&
      snap.beat !== prev.beat &&
      prev.phase === "night" &&
      snap.stepKey &&
      snap.beat.startsWith("step:")
    ) {
      const wake = WAKE_SOUND[snap.stepKey];
      if (wake) play(wake, snap.wolvesOut);
    }

    // Désignations du tour en cours. Le son dit le moment, jamais la
    // cible ni l'issue secrète (voir l'en-tête de ce bloc).
    if (snap.stepKey && snap.stepKey === prev.stepKey) {
      if (snap.stepKey === "voyante" && snap.seer && snap.seer !== prev.seer) play("voyante-reveal");
      if (snap.stepKey === "loups" && snap.wolfVictim && !prev.wolfVictim)
        play("loups-designate", snap.wolvesOut);
      if (snap.stepKey === "gml" && snap.gmlVictim && !prev.gmlVictim)
        play("gml-designate", snap.wolvesOut);
      if (snap.stepKey === "loup_blanc" && snap.whiteVictim && !prev.whiteVictim)
        play("loup-blanc-designate", snap.wolvesOut);
      if (snap.stepKey === "salvateur" && snap.guard && snap.guard !== prev.guard)
        play("salvateur-designate");
      if (snap.stepKey === "corbeau" && snap.crow && snap.crow !== prev.crow) play("corbeau-designate");
      if (snap.stepKey === "gitane" && snap.spirite && snap.spirite !== prev.spirite)
        play("gitane-designate");
      if (snap.stepKey === "renard" && snap.fox && snap.fox !== prev.fox) play("renard-designate");
      if (snap.stepKey === "enfant_sauvage" && snap.enfantModele && snap.enfantModele !== prev.enfantModele)
        play("enfant-designate");
      if (snap.stepKey === "flute" && snap.charmedTonight > prev.charmedTonight) play("flute-designate");
    }
    if (snap.loversKey && snap.loversKey !== prev.loversKey && !prev.loversKey) play("cupidon-designate");

    // Maire élu ou successeur désigné.
    if (snap.mayorId && snap.mayorId !== prev.mayorId) {
      if (snap.phase === "mayor_election" || prev.phase === "mayor_election" || prev.phase === "mayor_succession")
        play("mayor-elected");
    }

    // Juge Bègue : le signe est public, le marteau sonne quand il le fait.
    if (snap.secondVotePending && !prev.secondVotePending) play("juge-second-vote");

    // Bouc Émissaire : bêlement quand sa désignation s'ouvre (après la
    // révélation du vote), petit bêlement à chaque joueur désigné.
    if (snap.boucPending && !prev.boucPending) play("bouc");
    if (
      snap.boucPending &&
      ((snap.doubleVoteId && snap.doubleVoteId !== prev.doubleVoteId) ||
        (snap.noVoteKey && snap.noVoteKey !== prev.noVoteKey))
    )
      play("bouc-designate");

    // Mort de chagrin hors aube / vote / tir (déjà sonnés plus haut).
    if (chagrinNew && snap.phase !== "dawn") play("lover-death");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, publicScreen]);
}

/** Le bouton son de la table, en bas à gauche (le haut à droite est
 *  occupé par les boutons du cadre sur téléphone) : icône seule, sans
 *  texte — les sons de la partie se coupent et se relancent d'un
 *  toucher, le choix reste sur l'appareil du projecteur. */
function TableSoundToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      data-no-click-sound=""
      aria-pressed={on}
      aria-label={on ? "Couper les sons de la table" : "Activer les sons de la table"}
      title={on ? "Couper les sons de la table" : "Activer les sons de la table"}
      onClick={onToggle}
      className="absolute bottom-safe-offset-3 left-safe-offset-3 z-50 flex h-11 w-11 items-center justify-center rounded-full border border-[#ece1c6]/25 bg-black/60 text-[#ece1c6] backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:bottom-8 tv:left-12 tv:h-14 tv:w-14"
    >
      {on ? <Volume2 size={19} aria-hidden /> : <VolumeX size={19} aria-hidden />}
    </button>
  );
}

export function TableProjection({
  game,
  save,
  initialPlacing = false,
  onPlacingDone,
  publicScreen = true,
}: {
  game: GameState | null;
  save?: Save;
  /** Ouvre directement en mode placement (depuis le téléphone du narrateur). */
  initialPlacing?: boolean;
  /** Appelé quand le narrateur termine le placement, s'il doit refermer l'écran. */
  onPlacingDone?: () => void;
  /** Écran public projeté (curseur qui s'efface) ; faux dans le
      placement ouvert depuis le téléphone du narrateur. */
  publicScreen?: boolean;
}) {
  // Le placement se fait sur place, sans changer d'interface : « Placer
  // les joueurs » rend simplement les maisons touchables sur ce même
  // village. On touche une maison, elle se sélectionne, on la glisse.
  const [placing, setPlacing] = useState(initialPlacing);
  // Village 3D stylisé façon peint ; si WebGL est absent ou perdu sur
  // l'appareil du projecteur, l'ancien village vectoriel reprend la main
  // sans que la partie s'interrompe.
  const [use3d, setUse3d] = useState(true);
  // Étiquettes des villageois éveillés : la scène 3D donne leur position
  // écran à chaque image, on déplace le DOM directement, sans re-rendu.
  const tokenLabelRefs = useRef(new Map<string, HTMLDivElement>());
  // Discussions du jour entre villageois qui se croisent : la scène 3D
  // signale les paires en train de discuter (bulles affichées 2 s),
  // on ne re-rend qu'au début et à la fin de chaque discussion ; la
  // position des bulles suit les têtes en DOM direct, comme les
  // étiquettes.
  const [chatPairs, setChatPairs] = useState<ChatPair[]>([]);
  // Sons de la partie sur la table (voir useTableSounds) : activés par
  // défaut, coupables d'un toucher en bas à gauche, choix mémorisé sur
  // l'appareil. Le placement depuis le téléphone reste muet.
  const [soundsOn, setSoundsOn] = useState(() => tableSfx.isEnabled());
  useTableSounds(game, publicScreen, chatPairs.length);
  const toggleSounds = () => {
    const next = tableSfx.setEnabled(!soundsOn);
    setSoundsOn(next);
    if (next) tableSfx.play("ui-select");
  };
  const chatBubbleRefs = useRef(new Map<string, HTMLDivElement>());
  const [selectedHouseId, setSelectedHouseId] = useState<string | null>(null);
  // Places en cours de déplacement, avant que la sauvegarde ne revienne :
  // la maison suit le doigt sans attendre le serveur.
  const [draftLayout, setDraftLayout] = useState<Record<string, Pt> | null>(null);
  const [wander, setWander] = useState<Record<string, Pt>>({});
  // Sens de marche de chaque figurine (1 = vers la droite, -1 = vers la
  // gauche) : elle se retourne en douceur quand elle change de direction.
  const [facing, setFacing] = useState<Record<string, 1 | -1>>({});
  const prevTokenPosRef = useRef<Record<string, Pt>>({});
  // Village vectoriel de secours : destinations des figurines, pour
  // estimer leur vitesse de glissement et leur donner les mêmes pas
  // ambiants qu'en 3D (voir l'effet plus bas).
  const fallbackTokensRef = useRef<{
    tokenVmin: number;
    tokens: {
      id: string;
      pos: Pt;
      visible: boolean;
      wolf: boolean;
      wolfKind: WolfKind | null;
      ghost: boolean;
      awake: boolean;
    }[];
  }>({ tokenVmin: 6.8, tokens: [] });
  // La question de la Servante Dévouée, ouverte en touchant le condamné
  // quand elle peut prendre sa place. État purement local, lié à cette
  // instance précise du vote (jour + journal + joueurs en vie) : si le
  // vote se termine depuis un autre écran pendant que la question est
  // ouverte — élimination au téléphone, second vote du Juge Bègue, nuit
  // suivante — la signature change, la question disparaît et ne peut pas
  // réapparaître au vote suivant.
  const [servanteQuestion, setServanteQuestion] = useState<{ targetId: string; voteKey: string } | null>(null);
  const voteKey = game
    ? `${game.round}|${game.journal.length}|${game.players.filter((p) => p.alive).map((p) => p.id).join(",")}`
    : "";
  useEffect(() => {
    if (servanteQuestion && servanteQuestion.voteKey !== voteKey) setServanteQuestion(null);
  }, [servanteQuestion, voteKey]);
  // Échap referme la question de la Servante comme le bouton Retour :
  // retour à la liste des joueurs, aucune élimination enregistrée.
  // Fermeture de la question (Retour, Échap) : le focus revient au
  // nom du condamné dans la liste du vote, au lieu de tomber sur le
  // corps de la page quand la plaque se referme.
  const [servanteRestoreId, setServanteRestoreId] = useState<string | null>(null);
  const [lastFocusedHouseId, setLastFocusedHouseId] = useState<string | null>(null);
  const closeServanteQuestion = () => {
    if (servanteQuestion) setServanteRestoreId(servanteQuestion.targetId);
    setServanteQuestion(null);
  };
  useEffect(() => {
    if (!servanteRestoreId || servanteQuestion) return;
    document.getElementById(`table-vote-${servanteRestoreId}`)?.focus({ preventScroll: true });
    setServanteRestoreId(null);
  }, [servanteRestoreId, servanteQuestion]);
  useEffect(() => {
    if (!servanteQuestion) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeServanteQuestion();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // closeServanteQuestion lit servanteQuestion du rendu courant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servanteQuestion]);
  // Interactions de la table, purement locales : le premier personnage
  // touché quand il en faut deux (Cupidon, Joueur de Flûte), le mode
  // « potion de mort » de la Sorcière (le prochain toucher de maison
  // empoisonne), la note de confirmation d'un choix scellé (Chien-Loup,
  // Voleur, Comédien, Gitane), et le joueur désigné par le Bouc
  // Émissaire en attente du choix vote double / pas de vote.
  const [firstPickId, setFirstPickId] = useState<string | null>(null);
  const [witchPoisonMode, setWitchPoisonMode] = useState(false);
  const [sealedNote, setSealedNote] = useState<string | null>(null);
  const [boucPickId, setBoucPickId] = useState<string | null>(null);
  // Recommencer efface le verdict : confirmation en deux touchers,
  // désarmée seule après quelques secondes ou à Échap.
  const [confirmRestart, setConfirmRestart] = useState(false);
  useEffect(() => {
    if (!confirmRestart) return;
    const t = window.setTimeout(() => setConfirmRestart(false), 8000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmRestart(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [confirmRestart]);
  useDisarmOnHide(confirmRestart, () => setConfirmRestart(false));
  const beatSignature = game
    ? `${game.phase}|${game.round}|${game.nightStepKey ?? ""}|${game.nightfallAllHomePending ? "vide" : "plein"}`
    : "";
  useEffect(() => {
    setFirstPickId(null);
    setWitchPoisonMode(false);
    setSealedNote(null);
    setBoucPickId(null);
  }, [beatSignature]);
  // La désignation du Bouc Émissaire peut être résolue depuis un autre
  // écran (téléphone, projection) pendant qu'un nom est touché ici :
  // beatSignature ne change pas entre les deux votes du Juge Bègue, donc
  // sans ceci le nom touché fuirait dans la nouvelle désignation qui
  // s'ouvre au second vote. On efface le choix dès que la désignation
  // se referme, et à chaque nouvelle instance de vote.
  const boucVoteKey = game ? voteInstanceKey(game) : "";
  const boucPending = Boolean(game?.boucDesignationPending);
  useEffect(() => {
    if (!boucPending) setBoucPickId(null);
  }, [boucPending, boucVoteKey]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Village projeté : le pointeur souris s'efface après quelques
  // secondes d'immobilité, jamais pendant un glisser de maison.
  useIdleCursor(rootRef, publicScreen);
  // Maisons d'action au clavier / D-pad : un seul arrêt Tab pour
  // toutes les maisons éligibles, flèches pour passer de maison en
  // maison dans l'ordre des places — la plaque de prénoms a déjà le
  // sien, on ne tabule plus deux fois chaque joueur. En placement,
  // les maisons gardent leurs arrêts propres : les flèches y
  // déplacent la maison sélectionnée, pas le focus.
  const housesRovingRef = useRovingTabIndex<HTMLDivElement>("[data-table-house]", {
    scrollIntoView: false,
  });
  const dragRef = useRef<{
    playerId: string;
    pointerId: number;
    startPointer: Pt;
    startSeat: Pt;
    startLayout: Record<string, Pt>;
    // Dernier brouillon connu du glisser, tenu en ref : l'état React
    // peut accuser un rendu de retard au pointerup d'un geste rapide,
    // et la maison doit rester là où on la lâche, pas là où le dernier
    // rendu l'avait dessinée.
    lastLayout: Record<string, Pt>;
    moved: boolean;
  } | null>(null);
  // Places enregistrées au moment où le brouillon est né : si l'état
  // revient avec d'autres places que l'origine ET que le brouillon
  // (conflit de sauvegarde resynchronisé, placement depuis un autre
  // écran), le brouillon est périmé et l'état enregistré reprend la
  // main, au lieu de masquer les vraies places indéfiniment.
  const draftOriginRef = useRef<Record<string, Pt> | null>(null);
  const draftPlayersKeyRef = useRef<string>("");
  const draftRevisionRef = useRef<number | null>(null);

  const finishPlacing = () => {
    setPlacing(false);
    setSelectedHouseId(null);
    onPlacingDone?.();
  };

  // Échap termine le placement, comme le bouton « Terminé ».
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finishPlacing();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing]);

  // Une fois la sauvegarde revenue avec les mêmes places, le brouillon
  // local n'a plus lieu d'être : l'état enregistré redevient la source.
  // Si l'état revient avec des places différentes de l'origine du
  // brouillon comme du brouillon lui-même — conflit de sauvegarde
  // resynchronisé sur l'état du serveur, ou placement fait depuis un
  // autre écran pendant que celui-ci gardait son brouillon — le
  // brouillon est périmé : on l'abandonne au lieu de laisser des
  // maisons fantômes masquer les places réelles. Un changement de
  // partie (autres joueurs) l'abandonne aussi.
  useEffect(() => {
    if (!game || !draftLayout || dragRef.current) return;
    const playersKey = game.players.map((p) => p.id).join(",");
    if (draftPlayersKeyRef.current && draftPlayersKeyRef.current !== playersKey) {
      draftOriginRef.current = null;
      setDraftLayout(null);
      return;
    }
    const sameLayout = (layout: Record<string, Pt>) =>
      game.players.every((p, i) => {
        const pt = layout[p.id];
        if (!pt) return true;
        const seat = seatOf(game, p, i);
        return Math.abs(seat.x - pt.x) < 0.0005 && Math.abs(seat.y - pt.y) < 0.0005;
      });
    if (sameLayout(draftLayout)) {
      draftOriginRef.current = null;
      setDraftLayout(null);
      return;
    }
    const origin = draftOriginRef.current;
    // Révision avancée sans le brouillon : notre sauvegarde a été
    // refusée (conflit) ou un autre écran a fait avancer la partie
    // avant elle — dans les deux cas le brouillon ne sera jamais
    // enregistré tel quel, les places du serveur font foi.
    const revisionMoved =
      draftRevisionRef.current !== null && (game.revision ?? 0) !== draftRevisionRef.current;
    if ((origin && !sameLayout(origin)) || revisionMoved) {
      draftOriginRef.current = null;
      draftRevisionRef.current = null;
      setDraftLayout(null);
    }
  }, [game, draftLayout]);

  // Origine du brouillon : les places enregistrées quand il naît.
  useEffect(() => {
    if (!game) return;
    if (!draftLayout) {
      draftOriginRef.current = null;
      draftPlayersKeyRef.current = "";
      draftRevisionRef.current = null;
      return;
    }
    if (!draftOriginRef.current) {
      const origin: Record<string, Pt> = {};
      game.players.forEach((p, i) => {
        origin[p.id] = seatOf(game, p, i);
      });
      draftOriginRef.current = origin;
      draftPlayersKeyRef.current = game.players.map((p) => p.id).join(",");
      draftRevisionRef.current = game.revision ?? 0;
    }
  }, [game, draftLayout]);

  const lighting = game ? lightingOf(game) : "night";
  // La révélation du vote tient l'écran même si la nuit suivante a
  // commencé : les fantômes continuent d'y dériver.
  const isDaytime = lighting !== "night" || Boolean(game?.voteReveal);
  const { awake, targetId, stepKey } = useMemo(
    () => (game ? awakeOf(game) : { awake: new Map<string, boolean>(), targetId: null, stepKey: null }),
    [game],
  );
  const markers = useMemo(() => (game ? markersOf(game, stepKey) : []), [game, stepKey]);

  // Le jour, les villageois se baladent et les fantômes des morts
  // dérivent avec eux : à chaque battement, seule une partie d'entre
  // eux choisit une nouvelle destination, proche de là où ils sont —
  // ils dérivent autour de la place sans jamais tous changer de
  // direction en même temps, et le jeton y glisse en douceur (le
  // fantôme plus lentement, voir characters3d.ts). La nuit, les
  // vivants rentrent et les fantômes s'effacent.
  const strollKey = game
    ? game.players.map((p) => `${p.id}:${p.alive ? 1 : 0}`).join(",")
    : "";
  useEffect(() => {
    if (!game || !isDaytime) return;
    const stroll = () => {
      // Mouvement réduit relu à chaque battement : basculé en
      // pleine journée, la balade s'arrête là où elle est — sans
      // ce contrôle, les destinations continuaient de changer et
      // les figurines, privées de transition, sautaient de place
      // en place toutes les 2,4 secondes.
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      // Onglet caché (projecteur passé sur autre chose, téléphone
      // verrouillé) : les villageois ne se baladent pas pour personne,
      // pas de re-rendu du village toutes les 2,4 secondes.
      if (document.hidden) return;
      setWander((prev) => {
        const next = { ...prev };
        const firstStroll = Object.keys(prev).length === 0;
        game.players.forEach((p, i) => {
            const seat = renderSeatOf(game, p, game.players.findIndex((x) => x.id === p.id));
            const door = doorOf(seat);
            if (firstStroll) {
              // À l'aube, chacun sort et gagne un point de la place.
              const angle = Math.random() * Math.PI * 2;
              const radius = 0.08 + Math.random() * 0.16;
              next[p.id] = avoidPlazaObjects({
                x: clamp(CENTER.x + Math.cos(angle) * radius * 1.25 + (i % 3 - 1) * 0.012, 0.06, 0.94),
                y: clamp(CENTER.y + Math.sin(angle) * radius, 0.08, 0.9),
              });
              return;
            }
            const roll = Math.random();
            if (roll < 0.42) return; // il continue son chemin, ou flâne sur place
            if (roll < 0.54) {
              next[p.id] = door; // petit retour devant sa maison
              return;
            }
            const here = prev[p.id] ?? door;
            const angle = Math.random() * Math.PI * 2;
            const step = 0.045 + Math.random() * 0.085;
            let target = {
              x: clamp(here.x + Math.cos(angle) * step * 1.2, 0.06, 0.94),
              y: clamp(here.y + Math.sin(angle) * step, 0.08, 0.9),
            };
            // Rester autour de la place : si la dérive s'éloigne trop du
            // centre, la destination est ramenée vers le puits.
            const dx = (target.x - CENTER.x) / 1.25;
            const dy = target.y - CENTER.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 0.27) {
              const k = 0.27 / dist;
              target = { x: CENTER.x + dx * k * 1.25, y: CENTER.y + dy * k };
            }
            next[p.id] = avoidPlazaObjects(target);
          });
        return next;
      });
    };
    stroll();
    const timer = window.setInterval(stroll, 2400);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDaytime, strollKey, game?.phase]);

  // Pas ambiants du village vectoriel de secours (WebGL absent) :
  // les figurines glissent en transition CSS (4,2 s en balade, 1,7 s
  // au retour pressé, voir .token-move) ; on rejoue cette transition
  // ici pour connaître leur vitesse réelle à chaque instant et
  // alimenter le même planificateur de pas qu'en 3D. Arrêtée, la
  // figurine se tait ; fantôme, elle ne pose jamais le pied.
  useEffect(() => {
    if (use3d || !publicScreen) return;
    interface FallbackMotion {
      from: Pt;
      to: Pt;
      start: number;
      duration: number;
      visible: boolean;
      presenceFrom: number;
    }
    const motions = new Map<string, FallbackMotion>();
    // cubic-bezier(0.45, 0.05, 0.35, 1) de .token-move, inversée
    // par Newton : le temps écoulé donne l'avancement réel.
    const eased = (x: number): number => {
      const cx = clamp(x, 0, 1);
      let u = cx;
      for (let i = 0; i < 5; i++) {
        const v = 1 - u;
        const px = 3 * v * v * u * 0.45 + 3 * v * u * u * 0.35 + u * u * u;
        const dx = 3 * v * v * 0.45 + 6 * v * u * (0.35 - 0.45) + 3 * u * u * (1 - 0.35);
        if (Math.abs(dx) < 1e-6) break;
        u = clamp(u - (px - cx) / dx, 0, 1);
      }
      const v = 1 - u;
      return 3 * v * v * u * 0.05 + 3 * v * u * u + u * u * u;
    };
    const posAt = (m: FallbackMotion, now: number): Pt => {
      const p = eased((now - m.start) / m.duration);
      return { x: m.from.x + (m.to.x - m.from.x) * p, y: m.from.y + (m.to.y - m.from.y) * p };
    };
    const presenceAt = (m: FallbackMotion, now: number): number => {
      const target = m.visible ? 1 : 0;
      const p = clamp((now - m.start) / (m.visible ? 1200 : 700), 0, 1);
      return m.presenceFrom + (target - m.presenceFrom) * p;
    };
    let raf = 0;
    let lastSent = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - lastSent < 50) return;
      lastSent = now;
      const { tokens, tokenVmin } = fallbackTokensRef.current;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const seen = new Set<string>();
      const sources: MovementSoundSource[] = tokens.map((token) => {
        seen.add(token.id);
        let motion = motions.get(token.id);
        const currentPos = motion ? posAt(motion, now) : token.pos;
        const currentPresence = motion ? presenceAt(motion, now) : token.visible ? 1 : 0;
        if (
          !motion ||
          Math.hypot(token.pos.x - motion.to.x, token.pos.y - motion.to.y) > 0.0005 ||
          token.visible !== motion.visible
        ) {
          const snap =
            !motion ||
            reduced ||
            Math.hypot(token.pos.x - currentPos.x, token.pos.y - currentPos.y) > 0.35;
          motion = {
            from: snap ? token.pos : currentPos,
            to: token.pos,
            start: now,
            duration: token.visible ? 4200 : 1700,
            visible: token.visible,
            presenceFrom: snap ? (token.visible ? 1 : 0) : currentPresence,
          };
          motions.set(token.id, motion);
        }
        const progress = clamp((now - motion.start) / motion.duration, 0, 1);
        const pos = posAt(motion, now);
        // Vitesse du glissement, convertie en unités personnage :
        // la figurine fait tokenVmin de haut pour 1,24 unité.
        let speed = 0;
        if (!reduced && progress < 1) {
          const span = 0.002;
          const derivative =
            (eased(Math.min(1, progress + span)) - eased(Math.max(0, progress - span))) /
            (Math.min(1, progress + span) - Math.max(0, progress - span));
          const vx = ((motion.to.x - motion.from.x) * derivative) / (motion.duration / 1000);
          const vy = ((motion.to.y - motion.from.y) * derivative) / (motion.duration / 1000);
          const unitPx =
            ((tokenVmin / 100) * Math.min(window.innerWidth, window.innerHeight)) / 1.24;
          speed =
            Math.hypot(vx * window.innerWidth, vy * window.innerHeight) /
            Math.max(1, unitPx);
        }
        const wolfScale =
          token.wolfKind === "infect_pere_des_loups"
            ? 1.28
            : token.wolfKind === "grand_mechant_loup"
              ? 1.16
              : token.wolfKind === "loup_blanc"
                ? 1.11
                : 1.08;
        return {
          id: token.id,
          speed,
          presence: presenceAt(motion, now),
          wolf: token.wolf,
          ghost: token.ghost,
          pan: clamp((pos.x - 0.5) / 0.38, -0.8, 0.8),
          stepLength: token.wolf ? 0.224 * wolfScale : 0.224,
          weight: token.wolf ? 0.92 + wolfScale * 0.22 : 1,
          audibility: clamp(0.72 + pos.y * 0.48, 0.72, 1.2),
          priority: token.awake ? 3 : token.visible ? 1 : 2,
        };
      });
      for (const id of [...motions.keys()]) {
        if (!seen.has(id)) motions.delete(id);
      }
      tableSfx.updateMovement(sources);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      tableSfx.updateMovement([]);
    };
  }, [use3d, publicScreen]);

  // Annonce live du texte public seulement (aube, verdict, révélation
  // du vote, étiquette du temps) — jamais un choix secret de nuit,
  // comme sur la projection. Et reprise de focus clavier/TV quand
  // l'étape change et que le bouton focalisé disparaît : premier
  // bouton de plaque, sinon « Suivant » — jamais une maison.
  const publicAnnouncement = !publicScreen || !game
    ? null
    : game.voteReveal
      ? `${game.voteReveal.name} — ${game.voteReveal.title}`
      : game.announcement
        ? [game.announcement.title, ...game.announcement.lines].join(". ")
        : tableBeatLabel(game);
  useLiveAnnouncement(publicAnnouncement);
  useFocusRescue(
    game
      ? `${game.phase}|${game.round}|${game.nightStepKey ?? ""}|${game.nightfallAllHomePending ? "vide" : "plein"}|${game.voteReveal ? "reveal" : ""}|${game.announcement?.title ?? ""}|${placing ? "placing" : ""}`
      : "none",
    () =>
      rootRef.current?.querySelector<HTMLElement>("[data-table-plaque] button:not([disabled])") ??
      rootRef.current?.querySelector<HTMLElement>("[data-table-next]") ??
      null,
    spaceTarget === "tv",
  );

  if (!game) {
    fallbackTokensRef.current = { tokenVmin: 6.8, tokens: [] };
    return (
      <div onContextMenu={preventPublicContextMenu} className="public-surface fixed inset-0 overflow-hidden bg-[#16281d] text-[var(--text)]">
        {use3d && (
          <Village3D
            houses={[]}
            tokens={[]}
            lighting="night"
            center={CENTER}
            houseVmin={15.5}
            tokenVmin={6.8}
            onFail={() => setUse3d(false)}
          />
        )}
        {publicScreen && <TableSoundToggle on={soundsOn} onToggle={toggleSounds} />}
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-8 text-center">
          <Moon size={34} aria-hidden className="text-[#e9d9a8]" />
          <p className="font-display mt-4 text-[clamp(1.6rem,5vw,3rem)] italic text-[#f5edd6]">
            Le village de Thiercelieux vous attend…
          </p>
        </div>
      </div>
    );
  }

  const count = game.players.length;
  const houseVmin = count <= 8 ? 15.5 : count <= 12 ? 12.5 : count <= 18 ? 10 : count <= 26 ? 8.2 : count <= 36 ? 6.6 : 5.4;
  // Étiquettes de maisons en très grande partie : à 47 joueurs, les
  // places voisines sont à ~4 % de la largeur l'une de l'autre — une
  // étiquette de 22 vw en recouvrait trois. On resserre police et
  // largeur par paliers (le prénom complet reste dans le libellé
  // accessible de la maison et dans la liste du vote).
  const labelFontSize = count > 36 ? "clamp(8px, 1.15vmin, 11px)" : count > 26 ? "clamp(9px, 1.4vmin, 13px)" : "clamp(10px, 1.7vmin, 16px)";
  const labelMaxWidthVw = count > 36 ? 13 : count > 26 ? 16 : 22;
  const labelMaxWidth = `${labelMaxWidthVw}vw`;
  // Demi-largeur de l'étiquette la plus large possible (+ marge) : son
  // centre reste à au moins cette distance des bords, pour qu'un
  // prénom long sur une maison au bord ne soit jamais coupé par
  // l'écran — à 22 vw, l'ancien clamp à 8,5 % laissait 2,5 vw dehors.
  const labelHalf = labelMaxWidthVw / 200 + 0.01;
  const tokenVmin = Math.max(3.4, houseVmin * 0.44);
  const voteReveal = game.voteReveal;
  // Le Chasseur qui vient de mourir désigne qui meurt avec lui : sa
  // plaque de désignation tient l'écran (même forme que celle du
  // vote), l'annonce de l'aube ou du tir précédent attend derrière, et
  // « Suivant » disparaît — la partie n'avance qu'une fois la cible
  // touchée, sur la plaque ou sur sa maison.
  const hunterPlayer =
    !voteReveal && !placing && save && game.phase === "hunter_shot" && game.pendingHunterId
      ? game.players.find((p) => p.id === game.pendingHunterId && !p.alive)
      : undefined;
  const hunterTargets = hunterPlayer
    ? game.players.filter((p) => p.alive && p.id !== hunterPlayer.id)
    : null;
  // Pendant la révélation du vote, l'annonce de l'enchaînement (tir du
  // Chasseur, succession, verdict…) attend derrière : seul le rôle de
  // l'éliminé tient l'écran, jusqu'au « Suivant » qui le masque.
  const announcement = voteReveal || hunterTargets ? null : game.announcement;
  const winner = !voteReveal && game.phase === "game_over" ? game.winner : null;
  // Le temps « tous chez eux » entre la tombée de la nuit et le premier
  // rôle, et l'étiquette qui dit où on en est, à côté du « Suivant ».
  // Entre deux rôles (« personne dehors »), les villageois restent dans
  // leur maison : rien à dessiner de plus, le village est vide.
  const allHome = isAllHomeBeat(game);
  const beatLabel = tableBeatLabel(game);
  // Le seul contrôle de la table, hors placement et hors vote : le
  // bouton discret « Suivant », présent dès que la partie peut avancer
  // d'un temps — y compris en fin de partie, pour masquer le rôle de
  // l'éliminé du dernier vote avant le verdict. Il disparaît pendant
  // le tir du Chasseur : sa dernière volonté se joue sur la plaque —
  // cible touchée ou renoncement explicite, le tir étant facultatif —
  // rien ne doit permettre de la sauter en silence.
  const canAdvance =
    Boolean(save) &&
    !placing &&
    (Boolean(voteReveal) ||
      (game.phase !== "setup_players" &&
        game.phase !== "setup_roles" &&
        game.phase !== "assign" &&
        game.phase !== "hunter_shot" &&
        game.phase !== "game_over"));
  const seerTarget =
    !voteReveal && game.phase === "night" && stepKey === "voyante" && game.night.seerTargetId
      ? game.players.find((p) => p.id === game.night.seerTargetId)
      : undefined;
  // Au vote, juste les joueurs en vie à sélectionner — rien d'autre.
  const votePlayers =
    !placing && save && game.phase === "day_vote" && !voteReveal
      ? game.players.filter((p) => p.alive)
      : null;
  // Le condamné pour lequel la question de la Servante est ouverte, si
  // elle l'est encore pour ce vote-ci et que l'échange reste possible
  // (Servante éligible, pas l'Idiot gracié : sans mort, pas d'échange).
  const servanteQuestionTarget =
    votePlayers && servanteQuestion && servanteQuestion.voteKey === voteKey
      ? (votePlayers.find(
          (p) =>
            p.id === servanteQuestion.targetId &&
            !(playerHasRolePower(game, p, "idiot") && !p.idiotRevealed) &&
            eligibleServante(game, p.id) !== null,
        ) ?? null)
      : null;
  const voteRevealRole = voteReveal?.roleId ? (ROLE_MAP[voteReveal.roleId] ?? null) : null;
  // Quand la Servante a pris la place du mort, c'est son portrait qui
  // tient la plaque — jamais celui de la carte secrète qu'elle endosse.
  const voteRevealArt = voteReveal?.servanteSwap ? roleArt("servante") : roleArt(voteReveal?.roleId);
  // Portrait de plaque, 96 à 144 px : 192/512 en srcSet selon la
  // densité de l'écran (la pleine taille reste le repli).
  const voteRevealArtSrcSet = roleArtSrcSet(voteReveal?.servanteSwap ? "servante" : voteReveal?.roleId);
  const targetPlayer = targetId ? game.players.find((p) => p.id === targetId) : undefined;
  const awakeList = [...awake.keys()];

  /* ------------------------------------------------ toucher une maison
   * Selon le temps de la partie, toucher la maison d'un joueur fait
   * l'action du moment : élire le Maire, désigner la victime des loups,
   * sonder un personnage pour la Voyante, lier les amoureux de Cupidon,
   * flairer pour le Renard, poser la carte du Corbeau, protéger pour le
   * Salvateur, choisir le modèle de l'Enfant Sauvage, charmer pour le
   * Joueur de Flûte, tirer pour le Chasseur, voter… Seuls les prénoms
   * sont affichés sur les maisons, jamais les rôles. « Suivant » reste
   * là pour mener le temps en physique, sans rien enregistrer — sauf
   * au tir du Chasseur, où la dernière volonté (tir ou renoncement)
   * se joue sur la plaque.
   * La division du Sectaire, elle, ne se fait jamais ici : le groupe
   * détesté est le secret du narrateur, désigné en privé sur son
   * téléphone — la table projetée ne doit rien en montrer, ni maisons
   * touchables ni anneau, pendant la préparation comme ensuite.
   */
  const emptyBeat = isEmptyNightBeat(game);
  const vanished = isVanishedStep(game);
  const alivePlayers = game.players.filter((p) => p.alive);
  const nameOfPlayer = (id: string | null | undefined) => game.players.find((p) => p.id === id)?.name ?? "";
  // Au vote, toucher un joueur (maison ou nom dans la liste) : la
  // question de la Servante d'abord quand elle peut prendre sa place,
  // sinon l'élimination et la révélation du rôle, en un seul toucher.
  const pickCondemned = (p: Player) => {
    if (!save) return;
    // Élimination en un toucher : armer le garde pour que le second
    // toucher d'un double-toucher ne réponde pas tout seul à la
    // question de la Servante, ni ne masque aussitôt la révélation du
    // rôle via « Suivant » si le nom touché était près de lui.
    armAdvanceGuard();
    if (!(playerHasRolePower(game, p, "idiot") && !p.idiotRevealed) && eligibleServante(game, p.id) !== null) {
      setServanteQuestion({ targetId: p.id, voteKey });
      return;
    }
    const next = tableVoteElimination(game, p.id);
    if (next) save(next);
  };

  interface HouseAction {
    verb: (p: Player) => string;
    eligible: (p: Player) => boolean;
    pick: (p: Player) => void;
  }
  let houseAction: HouseAction | null = null;
  if (save && !placing && !voteReveal && !servanteQuestionTarget) {
    if (game.phase === "mayor_election") {
      houseAction = {
        verb: (p) => `Élire ${p.name} Maire`,
        eligible: (p) => p.alive,
        pick: (p) =>
          save({ ...game, mayorId: p.id, players: game.players.map((x) => ({ ...x, isMayor: x.id === p.id })) }),
      };
    } else if (game.phase === "mayor_succession") {
      houseAction = {
        verb: (p) => `Désigner ${p.name} comme nouveau Maire`,
        eligible: (p) => isMayorSuccessorEligible(p),
        // Désignation immédiate : gardée contre le double-toucher,
        // qui retomberait sur l'écran suivant au même endroit.
        pick: (p) => {
          if (claimAdvance()) save(mayorSuccessionState(game, p.id));
        },
      };
    } else if (game.phase === "hunter_shot" && game.pendingHunterId) {
      houseAction = {
        verb: (p) => `Le Chasseur abat ${p.name}`,
        eligible: (p) => p.alive && p.id !== game.pendingHunterId,
        // Tir immédiat et irréversible : gardé contre le
        // double-toucher, qui retomberait sur la phase suivante.
        pick: (p) => {
          if (claimAdvance()) save(hunterShotState(game, p.id));
        },
      };
    } else if (game.phase === "day_vote") {
      if (game.boucDesignationPending) {
        houseAction = {
          verb: (p) => `Le Bouc Émissaire désigne ${p.name}`,
          eligible: (p) => p.alive && !p.idiotRevealed,
          pick: (p) => setBoucPickId(p.id),
        };
      } else {
        houseAction = {
          verb: (p) => `Éliminer ${p.name}`,
          eligible: (p) => p.alive,
          pick: pickCondemned,
        };
      }
    } else if (game.phase === "night" && !emptyBeat && !vanished && stepKey) {
      const night = game.night;
      const setNight = (patch: Partial<GameState["night"]>) => save({ ...game, night: { ...night, ...patch } });
      switch (stepKey) {
        case "voyante":
          // Une seule carte par nuit : dès qu'un personnage est sondé,
          // sa carte est retournée et les maisons ne répondent plus —
          // toucher un autre joueur ne dévoile rien d'autre cette nuit.
          houseAction = {
            verb: (p) => `La Voyante sonde ${p.name}`,
            eligible: (p) => p.alive && !night.seerTargetId,
            pick: (p) => {
              if (!night.seerTargetId) setNight({ seerTargetId: p.id });
            },
          };
          break;
        case "loups":
          // Les loups ne dévorent jamais un des leurs : la maison d'un
          // joueur de rôle loup ne répond pas. Et si, en revenant en
          // arrière, la meute change sa victime pour celle déjà choisie
          // par le Grand Méchant Loup, sa seconde victime est effacée.
          houseAction = {
            verb: (p) => `Les loups mangent ${p.name}`,
            eligible: (p) => p.alive && !isWolfRole(p.roleId),
            pick: (p) => save({ ...game, night: nightWithWolfVictim(night, p.id) }),
          };
          break;
        case "gml":
          // Seconde victime, jamais un loup, jamais la victime déjà
          // choisie par la meute : leurs maisons ne répondent pas.
          houseAction = {
            verb: (p) => `Le Grand Méchant Loup mange ${p.name}`,
            eligible: (p) => p.alive && !isWolfRole(p.roleId) && p.id !== night.wolfVictimId,
            pick: (p) => save({ ...game, night: nightWithGmlVictim(night, p.id) }),
          };
          break;
        case "gitane":
          // La Gitane désigne aussi un Spirite, en touchant sa maison —
          // comme sur le téléphone : toucher une autre maison change la
          // désignation, retoucher la même l'annule. Optionnel, et
          // possible avant comme après le choix de la carte numérotée
          // (le panneau des cartes ne bloque pas les maisons). Même
          // tour si le Comédien a emprunté la Gitane : l'étape est la
          // même, le marqueur lune se pose devant la maison du Spirite.
          houseAction = {
            verb: (p) =>
              night.spiriteId === p.id
                ? `Annuler la désignation de ${p.name} comme Spirite`
                : `La Gitane désigne ${p.name} comme Spirite`,
            eligible: (p) => p.alive,
            pick: (p) => setNight({ spiriteId: night.spiriteId === p.id ? null : p.id }),
          };
          break;
        case "loup_blanc":
          houseAction = {
            verb: (p) => `Le Loup-Garou Blanc élimine ${p.name}`,
            eligible: (p) => p.alive && isPackWolf(p.roleId),
            pick: (p) => setNight({ whiteWolfVictimId: night.whiteWolfVictimId === p.id ? null : p.id }),
          };
          break;
        case "corbeau":
          houseAction = {
            verb: (p) => `Le Corbeau suspecte ${p.name}`,
            eligible: (p) => p.alive,
            pick: (p) => save({ ...game, crowTargetId: p.id }),
          };
          break;
        case "salvateur": {
          const prev = game.prevGuardTargetId;
          houseAction = {
            verb: (p) => `Le Salvateur protège ${p.name}`,
            eligible: (p) => p.alive && p.id !== prev,
            pick: (p) => setNight({ guardTargetId: p.id }),
          };
          break;
        }
        case "enfant_sauvage": {
          const enfantHolders = aliveRolePowerHolders(game, "enfant_sauvage");
          houseAction = {
            verb: (p) => `L’Enfant Sauvage prend ${p.name} pour modèle`,
            eligible: (p) => p.alive && !enfantHolders.some((h) => h.id === p.id),
            pick: (p) =>
              save({
                ...game,
                enfantModeleId: p.id,
                journal: journal(game, `L’Enfant Sauvage a choisi son modèle : ${p.name}.`),
              }),
          };
          break;
        }
        case "cupidon": {
          // Comme sur le téléphone et la projection : les maisons
          // répondent dès qu'aucun couple de deux vivants n'existe
          // (Cupidon emprunté ou renouvelé, ancien couple mort) et
          // pour la Servante devenue Cupidon ; un couple vivant déjà
          // lié verrouille le tour (voir game.ts).
          const loversLinked = !cupidonCanLink(game);
          houseAction = {
            verb: (p) => `Cupidon désigne ${p.name}`,
            eligible: (p) => !loversLinked && p.alive && p.id !== firstPickId,
            pick: (p) => {
              if (loversLinked) return;
              if (!firstPickId) {
                setFirstPickId(p.id);
                return;
              }
              save(cupidonLinkState(game, firstPickId, p.id));
              setFirstPickId(null);
            },
          };
          break;
        }
        case "flute": {
          const flutistHolders = aliveRolePowerHolders(game, "joueur_de_flute");
          // Deux charmes par nuit, pas un de plus : dès que les deux
          // sont posés — ou qu'il ne reste aucun candidat non charmé —
          // les maisons ne répondent plus. S'il ne reste qu'un charme
          // à poser cette nuit (un déjà posé depuis un autre écran, ou
          // un seul candidat encore non charmé), un seul toucher valide.
          const charmedTonight = night.charmedTonightIds;
          const candidates = fluteCandidates(game);
          const done = fluteTurnDone(game);
          const single = charmedTonight.length === 1 || candidates.length === 1;
          const charm = (ids: string[]) => {
            const fresh = ids.filter((id) => !game.charmedIds.includes(id));
            if (fresh.length === 0) return;
            save({
              ...game,
              charmedIds: [...new Set([...game.charmedIds, ...fresh])],
              night: { ...night, charmedTonightIds: [...charmedTonight, ...fresh] },
              journal: journal(
                game,
                `Le Joueur de Flûte charme ${fresh.map((id) => nameOfPlayer(id)).join(" et ")}.`,
              ),
            });
            setFirstPickId(null);
          };
          houseAction = {
            verb: (p) => `Le Joueur de Flûte charme ${p.name}`,
            eligible: (p) =>
              !done &&
              p.alive &&
              !flutistHolders.some((f) => f.id === p.id) &&
              (p.id !== firstPickId || single) &&
              !game.charmedIds.includes(p.id),
            pick: (p) => {
              if (done) return;
              if (single) {
                charm([p.id]);
                return;
              }
              if (!firstPickId) {
                setFirstPickId(p.id);
                return;
              }
              charm([firstPickId, p.id]);
            },
          };
          break;
        }
        case "renard": {
          // Un seul flair par nuit : dès le premier verdict, les
          // maisons ne répondent plus — on ne re-flaire pas jusqu'à
          // trouver un trio avec loup. `foxLostPower` seul (flairé
          // depuis un autre écran avant que le centre soit conservé)
          // verrouille aussi.
          const sniffed = Boolean(night.foxTargetId) || night.foxLostPower;
          houseAction = {
            verb: (p) => `Le Renard flaire ${p.name} et ses voisins`,
            eligible: (p) => !sniffed && p.alive,
            pick: (p) => {
              if (sniffed) return;
              const trio = foxTrio(game, p.id);
              const hasWolf = foxVerdict(game, p.id);
              save({
                ...game,
                night: { ...night, foxTargetId: p.id, foxLostPower: !hasWolf },
                journal: journal(
                  game,
                  `Le Renard flaire ${trio.map((x) => x.name).join(", ")} : ${hasWolf ? "un loup rôde parmi eux, il garde son pouvoir." : "aucun loup — il perd son pouvoir."}`,
                ),
              });
            },
          };
          break;
        }
        case "pyromane": {
          // Vieille partie avec Pyromane (retiré des nouvelles en
          // attendant les bâtiments) : toucher la maison d'un joueur
          // vivant désigne le bâtiment et son occupant, retoucher la
          // même maison confirme — une seule fois dans la partie, d'où
          // la confirmation en deux touchers ; toucher une autre maison
          // change la désignation. « Suivant » sans confirmer : il ne
          // brûle rien ce soir et garde son pouvoir. Les suites
          // (occupant Vagabond, loup carbonisé) sont gérées par le
          // narrateur, comme sur téléphone et projection classique.
          const designated = firstPickId ? game.players.find((x) => x.id === firstPickId && x.alive) : undefined;
          houseAction = {
            verb: (p) =>
              designated?.id === p.id
                ? `Confirmer l’incendie de la maison de ${p.name}`
                : designated
                  ? `Le Pyromane désigne plutôt la maison de ${p.name} à incendier`
                  : `Le Pyromane désigne la maison de ${p.name} à incendier`,
            eligible: (p) => p.alive,
            pick: (p) => {
              if (designated?.id !== p.id) {
                setFirstPickId(p.id);
                return;
              }
              save({
                ...game,
                pyromaneUsed: true,
                journal: journal(
                  game,
                  `Le Pyromane incendie la maison de ${p.name} : au matin, le bâtiment sera retiré et ${p.name} deviendra Vagabond (suites gérées par le narrateur).`,
                ),
              });
              // firstPickId reste posé : la maison brûlée garde son
              // anneau jusqu'au « Suivant » qui referme le tour.
            },
          };
          break;
        }
        case "sorciere":
          if (witchPoisonMode) {
            houseAction = {
              verb: (p) => `La Sorcière empoisonne ${p.name}`,
              eligible: (p) => p.alive && witchPoisonWastedReason(game, p.id) === null,
              pick: (p) => {
                setNight({ witchPoisonId: p.id });
                setWitchPoisonMode(false);
              },
            };
          }
          break;
        default:
          break;
      }
    }
  }

  /* Placement sur place : les places affichées tiennent compte du
   * brouillon en cours de glisser, pour que maisons, chemins, prénoms et
   * villageois bougent ensemble, sous le doigt. */
  const effectiveLayout: Record<string, Pt> = {};
  game.players.forEach((p, i) => {
    effectiveLayout[p.id] = draftLayout?.[p.id] ?? seatOf(game, p, i);
  });
  const viewGame: GameState = draftLayout
    ? {
        ...game,
        tableLayout: game.players.map((p, i) => {
          const pt = effectiveLayout[p.id] ?? seatOf(game, p, i);
          return { playerId: p.id, x: pt.x, y: pt.y };
        }),
      }
    : game;

  const clampSeat = (pt: Pt): Pt => ({ x: clamp(pt.x, 0.02, 0.98), y: clamp(pt.y, 0.03, 0.97) });

  const persistLayout = (layout: Record<string, Pt>) => {
    if (!save) return;
    save({
      ...game,
      tableLayout: game.players.map((p, i) => {
        const pt = clampSeat(layout[p.id] ?? seatOf(game, p, i));
        return { playerId: p.id, x: pt.x, y: pt.y };
      }),
    });
  };

  // Maison focalisée devenue inéligible après un choix (Cupidon,
  // Flûte, Renard, Voyante…) : son bouton devient un simple décor et
  // le focus tomberait sur le corps de la page. On le repose sur la
  // première maison encore éligible, sinon sur « Suivant » — sans
  // jamais le voler si l'utilisateur est allé ailleurs entre-temps.
  const eligibleHouseIds = houseAction
    ? game.players.filter((p) => houseAction.eligible(p)).map((p) => p.id)
    : [];
  const eligibleHouseKey = eligibleHouseIds.join(",");
  useEffect(() => {
    if (!lastFocusedHouseId) return;
    if (eligibleHouseIds.includes(lastFocusedHouseId)) return;
    if (document.activeElement !== document.body) return;
    const target =
      document.querySelector<HTMLElement>("[data-table-house]") ??
      document.querySelector<HTMLElement>("[data-table-next]");
    target?.focus({ preventScroll: true });
    // eligibleHouseKey résume eligibleHouseIds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibleHouseKey, lastFocusedHouseId]);

  /** Position du pointeur en coordonnées de l'écran projeté (0..1). */
  const pointerPt = (e: ReactPointerEvent): Pt => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0.5, y: 0.5 };
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  };

  /** La place du joueur pour que sa maison tombe exactement au point
   *  touché : chemin inverse de renderSeatOf puis de houseOf. */
  const seatForHouseAt = (houseRender: Pt): Pt =>
    clampSeat({
      x: ((houseRender.x - 0.2 * CENTER.x) / 0.8 - 0.06) / 0.88,
      y: ((houseRender.y - 0.2 * CENTER.y) / 0.8 - 0.08) / 0.84,
    });

  /** Maison la plus proche du point touché, parmi les éligibles.
   *  À très grande partie (47 joueurs), les maisons voisines sont à
   *  ~25 px l'une de l'autre sur un téléphone : les zones tactiles
   *  invisibles de 44 px se recouvrent forcément, et l'ordre du DOM
   *  désignait la mauvaise maison — y compris en touchant le centre
   *  exact de sa voisine. Le toucher est donc attribué à la maison
   *  dont le centre est le plus proche du doigt (distances en pixels
   *  écran, pas en proportions : l'ellipse n'est pas un cercle) :
   *  zone de 44 px conservée, ambiguïté supprimée. Au clavier / à la
   *  télécommande (clic sans coordonnées), la maison focalisée reste
   *  celle qui répond. */
  const nearestHousePlayer = (
    clientX: number,
    clientY: number,
    eligible: (p: Player) => boolean,
  ): Player | null => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    let best: Player | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    viewGame.players.forEach((candidate, i) => {
      if (!eligible(candidate)) return;
      const house = houseOf(renderSeatOf(viewGame, candidate, i));
      const dx = clientX - (rect.left + house.x * rect.width);
      const dy = clientY - (rect.top + house.y * rect.height);
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = candidate;
      }
    });
    return best;
  };

  // Toucher une maison la sélectionne et commence aussitôt le glisser :
  // elle suit le doigt sans sauter, le point de prise est conservé.
  const beginHouseDrag = (p: Player, e: ReactPointerEvent) => {
    // Zone tactile recouvrant les voisines : c'est la maison la plus
    // proche du doigt qui se saisit, pas celle du bouton touché.
    p = nearestHousePlayer(e.clientX, e.clientY, () => true) ?? p;
    if (!placing || !save) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setSelectedHouseId(p.id);
    dragRef.current = {
      playerId: p.id,
      pointerId: e.pointerId,
      startPointer: pointerPt(e),
      startSeat: effectiveLayout[p.id] ?? { x: 0.5, y: 0.5 },
      startLayout: { ...effectiveLayout },
      lastLayout: { ...effectiveLayout },
      moved: false,
    };
  };

  // Une maison sélectionnée, toucher la table la pose à cet endroit et
  // le glisser peut continuer pour ajuster.
  const beginGroundDrag = (e: ReactPointerEvent) => {
    if (!placing || !save || !selectedHouseId) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const pt = pointerPt(e);
    const seat = seatForHouseAt(pt);
    const layout = { ...effectiveLayout, [selectedHouseId]: seat };
    setDraftLayout(layout);
    dragRef.current = {
      playerId: selectedHouseId,
      pointerId: e.pointerId,
      startPointer: pt,
      startSeat: seat,
      startLayout: { ...effectiveLayout },
      lastLayout: layout,
      moved: true,
    };
  };

  const dragSeatAt = (drag: NonNullable<typeof dragRef.current>, e: ReactPointerEvent): Pt => {
    const pt = pointerPt(e);
    // La maison (à 20 % du chemin vers la place) suit le doigt au pixel :
    // la place du joueur avance donc un peu plus vite qu'elle.
    return clampSeat({
      x: drag.startSeat.x + (pt.x - drag.startPointer.x) / (0.8 * 0.88),
      y: drag.startSeat.y + (pt.y - drag.startPointer.y) / (0.8 * 0.84),
    });
  };

  // Le brouillon ne se re-rend qu'une fois par image pendant le
  // glisser : les pointermove arrivent bien plus vite que l'écran.
  const dragFrameRef = useRef<number | null>(null);
  // Démontage en plein glisser (placement refermé depuis un autre
  // écran, retour à l'accueil…) : l'image en attente ne doit pas
  // rappeler setDraftLayout après coup, ni garder le glisser vivant.
  useEffect(
    () => () => {
      if (dragFrameRef.current !== null) cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
      dragRef.current = null;
    },
    [],
  );
  const cancelDragFrame = () => {
    if (dragFrameRef.current !== null) {
      cancelAnimationFrame(dragFrameRef.current);
      dragFrameRef.current = null;
    }
  };
  const moveDrag = (e: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const seat = dragSeatAt(drag, e);
    if (seat.x !== drag.startSeat.x || seat.y !== drag.startSeat.y) drag.moved = true;
    drag.lastLayout = { ...drag.lastLayout, [drag.playerId]: seat };
    if (dragFrameRef.current === null) {
      dragFrameRef.current = requestAnimationFrame(() => {
        dragFrameRef.current = null;
        if (dragRef.current) setDraftLayout(dragRef.current.lastLayout);
      });
    }
  };

  const endDrag = (e: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    cancelDragFrame();
    dragRef.current = null;
    // Position finale lue au lâcher même, pas au dernier rendu : un
    // geste rapide finit souvent entre deux pointermove, et la maison
    // doit rester exactement là où le doigt la lâche.
    const seat = dragSeatAt(drag, e);
    const layout = { ...drag.lastLayout, [drag.playerId]: seat };
    if (seat.x !== drag.startSeat.x || seat.y !== drag.startSeat.y) drag.moved = true;
    if (drag.moved) {
      setDraftLayout(layout);
      persistLayout(layout);
    }
  };

  const cancelDrag = (e: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    cancelDragFrame();
    dragRef.current = null;
    setDraftLayout(drag.startLayout);
  };

  // Au clavier (et à la télécommande), les flèches déplacent la maison
  // sélectionnée pas à pas.
  const nudgeHouse = (p: Player, dx: number, dy: number) => {
    const current = effectiveLayout[p.id] ?? { x: 0.5, y: 0.5 };
    const layout = { ...effectiveLayout, [p.id]: clampSeat({ x: current.x + dx, y: current.y + dy }) };
    setSelectedHouseId(p.id);
    setDraftLayout(layout);
    persistLayout(layout);
  };

  const autoCircle = () => {
    const layout: Record<string, Pt> = {};
    game.players.forEach((p, i) => {
      layout[p.id] = autoSeat(i, game.players.length);
    });
    setDraftLayout(layout);
    persistLayout(layout);
  };

  const tokenPos = (
    p: Player,
    index: number,
  ): { pos: Pt; visible: boolean; wolf: boolean; wolfKind: WolfKind | null; ghost: boolean } => {
    const seat = renderSeatOf(viewGame, p, index);
    const house = houseOf(seat);
    const isAwake = awake.has(p.id);
    const wolfForm =
      awake.get(p.id) === true ||
      ((winner === "loups" || winner === "loup_blanc") && isWolfRole(p.roleId));
    // Quel loup-garou il est : son rôle, ou celui que le Comédien
    // a emprunté cette nuit — pelage et carrure suivent le rôle
    // joué (Loup Blanc en blanc, Infect Père des Loups gris et
    // plus grand…). Un infecté, un Chien-Loup ou un Enfant
    // Sauvage devenu loup est un simple Loup-Garou brun.
    const wolfKind: WolfKind | null = !wolfForm
      ? null
      : isWolfRole(p.roleId)
        ? (p.roleId as WolfKind)
        : p.roleId === "comedien" && isWolfRole(game.comedienBorrowedRoleId)
          ? (game.comedienBorrowedRoleId as WolfKind)
          : "loup_garou";
    // Un mort ne se balade plus sous sa forme de vivant : le jour
    // (et pendant la révélation du vote, même si la nuit suivante a
    // déjà commencé derrière la carte), il dérive en fantôme —
    // forme générique, ni personnage ni loup, donc aucun rôle ne
    // se devine. La nuit, le fantôme s'efface et reste chez lui.
    // Seule exception : le Chasseur mort qui tire sort en humain
    // pour son dernier tir (isAwake), puis redevient fantôme.
    const ghost = !p.alive && !isAwake;
    if (ghost && lighting === "night" && !voteReveal) {
      return { pos: house, visible: false, wolf: false, wolfKind: null, ghost: true };
    }
    // Tombée de la nuit : chaque villageois en vie rentre chez lui, pas
    // dehors — il marche jusqu'à sa maison et s'efface à l'intérieur ;
    // il ne reste que les maisons, fenêtres allumées, et les prénoms.
    // Au « Suivant » suivant, le premier rôle sort. Entre deux rôles
    // (« personne dehors »), personne n'est éveillé : le rôle qui vient
    // de jouer rentre en s'effaçant dans sa maison, comme les autres,
    // et le village reste vide jusqu'au « Suivant » suivant.
    if (allHome && !ghost) return { pos: house, visible: false, wolf: false, wolfKind: null, ghost };
    if (isAwake) {
      if (targetPlayer && targetPlayer.id !== p.id) {
        const tIndex = game.players.findIndex((x) => x.id === targetPlayer.id);
        const tSeat = renderSeatOf(viewGame, targetPlayer, tIndex);
        const base = lerpPt(houseOf(tSeat), CENTER, 0.42);
        const slot = awakeList.indexOf(p.id);
        const spread = (slot - (awakeList.length - 1) / 2) * 0.055;
        const dx = CENTER.x - tSeat.x;
        const dy = CENTER.y - tSeat.y;
        const len = Math.hypot(dx, dy) || 1;
        return {
          pos: { x: clamp(base.x + (-dy / len) * spread, 0.04, 0.96), y: clamp(base.y + (dx / len) * spread, 0.05, 0.94) },
          visible: true,
          wolf: wolfForm,
          wolfKind,
          ghost: false,
        };
      }
      if (awakeList.length > 1) {
        const slot = awakeList.indexOf(p.id);
        const angle = -Math.PI / 2 + (slot * 2 * Math.PI) / awakeList.length;
        return {
          pos: { x: CENTER.x + Math.cos(angle) * 0.105, y: CENTER.y + Math.sin(angle) * 0.085 },
          visible: true,
          wolf: wolfForm,
          wolfKind,
          ghost: false,
        };
      }
      return { pos: doorOf(seat), visible: true, wolf: wolfForm, wolfKind, ghost: false };
    }
    if (lighting === "night" && !voteReveal)
      return { pos: house, visible: false, wolf: false, wolfKind: null, ghost };
    // Le jour, vivants en balade et fantômes en dérive partagent la
    // place ; pendant la révélation du vote, les fantômes restent
    // dehors même si la nuit a commencé derrière la carte.
    return {
      pos: wander[p.id] ?? doorOf(seat),
      visible: true,
      wolf: ghost ? false : wolfForm,
      wolfKind: ghost ? null : wolfKind,
      ghost,
    };
  };

  const tokenPositions = game.players.map((p, i) => tokenPos(p, i));
  const tokenSignature = tokenPositions
    .map((t, i) => `${game.players[i]?.id ?? i}:${t.pos.x.toFixed(3)},${t.pos.y.toFixed(3)},${t.visible ? 1 : 0}`)
    .join("|");
  useEffect(() => {
    const prev = prevTokenPosRef.current;
    const nextPrev: Record<string, Pt> = {};
    const turns: Record<string, 1 | -1> = {};
    game.players.forEach((p, i) => {
      const t = tokenPositions[i];
      if (!t) return;
      nextPrev[p.id] = t.pos;
      const before = prev[p.id];
      if (before && t.visible) {
        const dx = t.pos.x - before.x;
        if (dx > 0.004) turns[p.id] = 1;
        else if (dx < -0.004) turns[p.id] = -1;
      }
    });
    prevTokenPosRef.current = nextPrev;
    if (Object.keys(turns).length > 0) {
      setFacing((current) => {
        const merged = { ...current, ...turns };
        return Object.keys(turns).some((id) => current[id] !== turns[id]) ? merged : current;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenSignature]);

  // Ce que la scène 3D dessine : les maisons aux mêmes endroits que les
  // boutons DOM qui les rendent touchables, les villageois vers les mêmes
  // destinations que les anciennes figurines.
  const houses3d = game.players.map((p, i) => ({
    id: p.id,
    index: i,
    pt: houseOf(renderSeatOf(viewGame, p, i)),
    alive: p.alive,
    selected: placing && selectedHouseId === p.id,
    picked:
      !placing &&
      (firstPickId === p.id ||
        boucPickId === p.id ||
        (game.phase === "mayor_election" && game.mayorId === p.id) ||
        (stepKey === "voyante" && game.night.seerTargetId === p.id) ||
        (stepKey === "gitane" && game.night.spiriteId === p.id)),
  }));
  const tokens3d = game.players.map((p, i) => {
    const t = tokenPositions[i] ?? tokenPos(p, i);
    return {
      id: p.id,
      index: i,
      pt: t.pos,
      homePt: doorOf(renderSeatOf(viewGame, p, i)),
      visible: t.visible,
      wolf: t.wolf,
      wolfKind: t.wolfKind,
      awake: awake.has(p.id),
      ghost: t.ghost,
    };
  });
  // Mêmes destinations pour les pas du village vectoriel de secours.
  fallbackTokensRef.current = {
    tokenVmin,
    tokens: game.players.map((p, i) => {
      const t = tokenPositions[i] ?? tokenPos(p, i);
      return {
        id: p.id,
        pos: t.pos,
        visible: t.visible,
        wolf: t.wolf,
        wolfKind: t.wolfKind,
        ghost: t.ghost,
        awake: awake.has(p.id),
      };
    }),
  };
  // Partenaire de discussion de chacun, pour la bulle et son libellé.
  const chatPartnerById = new Map<string, string>();
  for (const pair of chatPairs) {
    chatPartnerById.set(pair.aId, pair.bId);
    chatPartnerById.set(pair.bId, pair.aId);
  }

  return (
    <div
      ref={(el) => {
        rootRef.current = el;
        housesRovingRef(el);
      }}
      onContextMenu={preventPublicContextMenu}
      onClickCapture={(e) => {
        // Petit clic bois sur les boutons de la table ; les maisons et
        // « Suivant » ont leur propre son, le bouton son aussi.
        if (!publicScreen) return;
        const btn = (e.target as HTMLElement).closest("button");
        if (btn && !btn.hasAttribute("data-no-click-sound")) tableSfx.play("ui-click");
      }}
      className="public-surface fixed inset-0 overflow-hidden bg-[#24401f] text-[var(--text)]"
    >
      {publicScreen && <TableSoundToggle on={soundsOn} onToggle={toggleSounds} />}
      {use3d ? (
        <Village3D
          houses={houses3d}
          tokens={tokens3d}
          lighting={lighting}
          center={CENTER}
          houseVmin={houseVmin}
          tokenVmin={tokenVmin}
          onFail={() => setUse3d(false)}
          onChatChange={setChatPairs}
          onMovement={
            publicScreen
              ? (sources) => tableSfx.updateMovement(sources)
              : undefined
          }
          onTokenScreen={(id, xPct, yPct) => {
            const el = tokenLabelRefs.current.get(id);
            if (el) {
              el.style.left = `${xPct}%`;
              el.style.top = `${yPct}%`;
            }
            const bubble = chatBubbleRefs.current.get(id);
            if (bubble) {
              bubble.style.left = `${xPct}%`;
              bubble.style.top = `${yPct}%`;
            }
          }}
        />
      ) : (
        <VillageBackdrop game={viewGame} lighting={lighting} />
      )}

      {/* voile de nuit / d'aube du village vectoriel ; en 3D, la lumière
          de la scène fait le travail et il ne reste qu'un vignettage
          discret, comme le bord d'une peinture */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-10 transition-all duration-[2600ms]"
        style={{
          background: use3d
            ? "radial-gradient(ellipse 96% 92% at 50% 44%, rgba(0,0,0,0) 62%, rgba(8,8,24,0.28) 100%)"
            : lighting === "night"
              ? "radial-gradient(ellipse 90% 80% at 50% 42%, rgba(10,14,44,0.20) 0%, rgba(5,8,32,0.46) 100%)"
              : lighting === "dawn"
                ? "linear-gradient(180deg, rgba(255,166,88,0.20) 0%, rgba(255,190,120,0.05) 45%, rgba(60,40,80,0.14) 100%)"
                : "radial-gradient(ellipse 95% 85% at 50% 40%, rgba(255,244,200,0.10) 0%, rgba(0,0,0,0) 60%)",
        }}
      />
      {!use3d && lighting === "night" && (
        <>
          {Array.from({ length: 42 }, (_, i) => (
            <span
              key={i}
              aria-hidden
              className="star-twinkle pointer-events-none absolute z-10 block rounded-full bg-[#e8ecff]"
              style={{
                left: `${hash01(i * 7 + 1) * 100}%`,
                top: `${hash01(i * 7 + 2) * 46}%`,
                width: 2 + hash01(i) * 2.4,
                height: 2 + hash01(i) * 2.4,
                animationDelay: `${hash01(i * 3) * 3.6}s`,
              }}
            />
          ))}
          <div aria-hidden className="pointer-events-none absolute right-[6%] top-[4%] z-10">
            <div className="moon-pulse h-[7vmin] w-[7vmin] rounded-full bg-[#f2ead2] shadow-[0_0_60px_24px_rgba(232,236,255,0.35)]" />
          </div>
          {Array.from({ length: 14 }, (_, i) => (
            <span
              key={i}
              aria-hidden
              className="firefly pointer-events-none absolute z-30 block h-[5px] w-[5px] rounded-full bg-[#ffe9a8] shadow-[0_0_10px_3px_rgba(255,220,130,0.55)]"
              style={{
                left: `${8 + hash01(i * 11 + 1) * 84}%`,
                top: `${16 + hash01(i * 11 + 2) * 66}%`,
                animationDelay: `${hash01(i * 5) * 6}s`,
                animationDuration: `${5.5 + hash01(i * 13) * 4}s`,
              }}
            />
          ))}
        </>
      )}

      {/* réverbères de la place (en 3D, ce sont de vrais lampadaires) */}
      {!use3d && LAMP_SPOTS.map((spot, i) => (
        <div
          key={i}
          aria-hidden
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
        >
          {lighting !== "day" && (
            <span className="lamp-glow absolute left-1/2 top-1/2 block h-[9vmin] w-[9vmin] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,205,110,0.42)_0%,rgba(255,205,110,0)_68%)]" />
          )}
          <span className={`relative block h-[1.5vmin] w-[1.5vmin] min-h-[7px] min-w-[7px] rounded-full border border-[#3a2c18] ${lighting === "day" ? "bg-[#d9c9a8]" : "bg-[#ffd98a]"}`} />
        </div>
      ))}

      {/* En placement, la table elle-même reçoit le toucher : une maison
          sélectionnée se pose là où l'on touche, sans changer d'écran.
          Les maisons, au-dessus, restent touchables directement. */}
      {placing && save && (
        <div
          aria-hidden
          onPointerDown={beginGroundDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={cancelDrag}
          className="absolute inset-0 z-[15] touch-none select-none"
          style={{ cursor: selectedHouseId ? "pointer" : "default" }}
        />
      )}

      {/* maisons + étiquettes des joueurs */}
      {game.players.map((p, i) => {
        const seat = renderSeatOf(viewGame, p, i);
        const house = houseOf(seat);
        const rotation = (Math.atan2(CENTER.y - house.y, CENTER.x - house.x) * 180) / Math.PI - 90;
        const labelPos = { x: clamp(seat.x, labelHalf, 1 - labelHalf), y: clamp(seat.y, 0.06, 0.94) };
        const selected = placing && selectedHouseId === p.id;
        // Maison touchable pour l'action du moment (élection, désignation,
        // vote…) : anneau doré discret, plus fort quand elle est déjà
        // choisie (premier personnage de Cupidon, Maire élu, désigné du
        // Bouc Émissaire). Le groupe détesté du Sectaire n'est jamais
        // marqué ici : c'est le secret du narrateur.
        const action = houseAction && houseAction.eligible(p) ? houseAction : null;
        const pickedHouse =
          firstPickId === p.id ||
          boucPickId === p.id ||
          (game.phase === "mayor_election" && game.mayorId === p.id) ||
          // La maison sondée par la Voyante reste marquée, même si les
          // maisons ne répondent plus une fois sa carte retournée.
          (stepKey === "voyante" && game.night.seerTargetId === p.id) ||
          // La maison du Spirite désigné par la Gitane, en plus du
          // marqueur lune posé devant elle.
          (stepKey === "gitane" && game.night.spiriteId === p.id);
        const houseStyle = {
          left: `${house.x * 100}%`,
          top: `${house.y * 100}%`,
          width: `${houseVmin}vmin`,
          height: `${houseVmin * 0.88}vmin`,
          transform: `translate(-50%, -50%) scale(${selected ? 1.08 : 1})`,
        };
        const houseInner = (
          <>
            {placing && (
              <span
                aria-hidden
                className={`pointer-events-none absolute -inset-[7%] rounded-full border-2 ${
                  selected
                    ? "border-[#ffe9ad] shadow-[0_0_0_3px_rgba(201,162,75,0.45),0_0_34px_rgba(227,193,105,0.55)]"
                    : "border-[#ece1c6]/35"
                }`}
              />
            )}
            {selected && (
              <span
                aria-hidden
                className="marker-ring pointer-events-none absolute left-1/2 top-1/2 block h-[116%] w-[116%] rounded-full border-[3px] border-[#ffe9ad]/90"
              />
            )}
            {!placing && action && (
              <span
                aria-hidden
                className={`pointer-events-none absolute -inset-[6%] rounded-full border-2 transition ${
                  pickedHouse
                    ? "border-[#ffe9ad] shadow-[0_0_0_3px_rgba(201,162,75,0.45),0_0_34px_rgba(227,193,105,0.55)]"
                    : "border-[#ece1c6]/30"
                }`}
              />
            )}
            {!placing && pickedHouse && (
              <span
                aria-hidden
                className="marker-ring pointer-events-none absolute left-1/2 top-1/2 block h-[116%] w-[116%] rounded-full border-[3px] border-[#ffe9ad]/90"
              />
            )}
            {!use3d && (
              <HouseFigure index={i} alive={p.alive} night={lighting === "night"} rotation={rotation} />
            )}
          </>
        );
        // La zone tactile déborde la maison dessinée (pseudo-élément
        // invisible, 44 px minimum) : à 34–47 joueurs, la maison tombe
        // à ~21–26 px sur un téléphone ou une petite projection,
        // intouchable au doigt. Ces zones se recouvrent alors entre
        // voisines : le toucher est attribué à la maison la plus
        // proche du doigt (nearestHousePlayer), jamais à l'ordre du
        // DOM — toucher le centre d'une maison désigne cette maison.
        return (
          <div key={p.id}>
            {placing && save ? (
              <button
                type="button"
                aria-label={`Maison de ${p.name}${p.alive ? "" : " (éliminé)"} — toucher pour sélectionner, glisser pour déplacer`}
                aria-pressed={selected}
                onPointerDown={(e) => beginHouseDrag(p, e)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={cancelDrag}
                data-no-click-sound=""
                onClick={(e) => {
                  if (publicScreen) tableSfx.play("place-house");
                  // Même désambiguïsation qu'au pointerdown : le clic
                  // part du bouton recouvert, la sélection doit rester
                  // sur la maison la plus proche du doigt.
                  const target =
                    e.detail > 0 ? (nearestHousePlayer(e.clientX, e.clientY, () => true) ?? p) : p;
                  setSelectedHouseId(target.id);
                }}
                onKeyDown={(e) => {
                  const step = e.shiftKey ? 0.05 : 0.02;
                  if (e.key === "ArrowLeft") { e.preventDefault(); nudgeHouse(p, -step, 0); }
                  else if (e.key === "ArrowRight") { e.preventDefault(); nudgeHouse(p, step, 0); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); nudgeHouse(p, 0, -step); }
                  else if (e.key === "ArrowDown") { e.preventDefault(); nudgeHouse(p, 0, step); }
                }}
                className="absolute z-20 min-h-0 cursor-grab touch-none select-none bg-transparent p-0 outline-none transition-transform duration-150 before:absolute before:left-1/2 before:top-1/2 before:h-[max(100%,44px)] before:w-[max(100%,44px)] before:-translate-x-1/2 before:-translate-y-1/2 before:content-[''] focus-visible:ring-4 focus-visible:ring-[#ffe9ad] active:cursor-grabbing"
                style={houseStyle}
              >
                {houseInner}
              </button>
            ) : action ? (
              <button
                type="button"
                aria-label={action.verb(p)}
                data-table-house={p.id}
                data-no-click-sound=""
                onFocus={() => setLastFocusedHouseId(p.id)}
                onClick={(e) => {
                  if (e.detail > 0) setLastFocusedHouseId(null);
                  if (publicScreen) tableSfx.play("ui-select");
                  // Zones de 44 px recouvrantes à très grande partie :
                  // la maison éligible la plus proche du doigt répond.
                  const target =
                    e.detail > 0
                      ? (nearestHousePlayer(e.clientX, e.clientY, (c) => action.eligible(c)) ?? p)
                      : p;
                  action.pick(target);
                }}
                className="absolute z-20 min-h-0 cursor-pointer touch-manipulation select-none bg-transparent p-0 outline-none transition-transform duration-150 before:absolute before:left-1/2 before:top-1/2 before:h-[max(100%,44px)] before:w-[max(100%,44px)] before:-translate-x-1/2 before:-translate-y-1/2 before:content-[''] hover:scale-[1.04] focus-visible:ring-4 focus-visible:ring-[#ffe9ad] active:scale-[0.98]"
                style={houseStyle}
              >
                {houseInner}
              </button>
            ) : (
              <div
                className="absolute z-20"
                style={houseStyle}
                role="img"
                aria-label={`Maison de ${p.name}${p.alive ? "" : " (éliminé)"}`}
              >
                {houseInner}
              </div>
            )}
            <div
              aria-hidden
              className={`pointer-events-none absolute z-30 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 backdrop-blur-[2px] ${
                selected
                  ? "border-[#ffe9ad] bg-[#c9a24b] font-semibold text-[#221806]"
                  : p.alive
                    ? "border-[#ece1c6]/35 bg-black/55 text-[#f5edd6]"
                    : "border-white/20 bg-black/70 text-[#c9c0aa] line-through"
              }`}
              style={{
                left: `${labelPos.x * 100}%`,
                top: `${labelPos.y * 100}%`,
                fontSize: labelFontSize,
                maxWidth: labelMaxWidth,
              }}
            >
              {/* Mort : barré, et étiquette assez sombre/claire pour rester
                  lisible sur le sol clair du village le jour (pas seulement
                  « plus grise » que celle des vivants). */}
              {p.isMayor && p.alive && <Crown size={13} aria-hidden className={`shrink-0 ${selected ? "text-[#221806]" : "text-[var(--accent-hi)]"}`} />}
              <span className="font-display truncate">{houseLabelName(p.name, count)}</span>
            </div>
          </div>
        );
      })}

      {/* marqueurs de désignation */}
      {markers.map((m, i) => {
        const idx = game.players.findIndex((p) => p.id === m.playerId);
        const target = game.players[idx];
        if (!target) return null;
        const seat = renderSeatOf(viewGame, target, idx);
        const pos = lerpPt(houseOf(seat), CENTER, 0.3);
        return (
          <div
            key={`${m.playerId}-${m.kind}-${i}`}
            className="pointer-events-none absolute z-[35]"
            style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, width: "clamp(30px, 5vmin, 48px)", height: "clamp(30px, 5vmin, 48px)", transform: "translate(-50%, -50%)" }}
            role="img"
            aria-label={
              m.kind === "claw"
                ? `Maison de ${target.name} désignée par les loups`
                : m.kind === "shield"
                  ? `Maison de ${target.name} protégée`
                  : `Maison de ${target.name} désignée`
            }
          >
            <span
              aria-hidden
              className={`marker-ring absolute left-1/2 top-1/2 block h-full w-full rounded-full border-2 ${
                m.kind === "claw" || m.kind === "skull" ? "border-[#e88a80]/80" : "border-[#ffe9ad]/80"
              }`}
            />
            <MarkerBadge kind={m.kind} />
          </div>
        );
      })}

      {/* villageois / loups */}
      {game.players.map((p, i) => {
        const { pos, visible, wolf, wolfKind, ghost } = tokenPositions[i] ?? tokenPos(p, i);
        const isAwake = awake.has(p.id);
        if (use3d) {
          // Le villageois lui-même marche dans la scène 3D ; il ne reste
          // en DOM que son prénom quand il est éveillé, et sa bulle
          // quand il discute avec un voisin croisé le jour — collés
          // au-dessus de sa tête par la scène à chaque image.
          const chatPartnerId = chatPartnerById.get(p.id);
          const chatPartner = chatPartnerId
            ? game.players.find((x) => x.id === chatPartnerId)
            : undefined;
          return (
            <div key={p.id}>
              <div
                ref={(el) => {
                  if (el) tokenLabelRefs.current.set(p.id, el);
                  else tokenLabelRefs.current.delete(p.id);
                }}
                className="pointer-events-none absolute z-[26] -translate-x-1/2 -translate-y-full"
                style={{
                  left: `${pos.x * 100}%`,
                  top: `${pos.y * 100}%`,
                  opacity: visible && isAwake ? 1 : 0,
                  transition: "opacity 0.5s ease",
                }}
                role="img"
                aria-label={
                  ghost && visible
                    ? `${p.name}, éliminé, dérive en fantôme dans le village`
                    : wolf
                      ? `${p.name} rôde sous forme de loup-garou`
                      : chatPartner && visible
                        ? `${p.name} discute avec ${chatPartner.name}`
                        : isAwake
                          ? `${p.name} est sorti de sa maison`
                          : allHome && p.alive
                            ? `${p.name} est chez lui`
                            : undefined
                }
                aria-hidden={!visible}
              >
                <span
                  aria-hidden
                  className="font-display block max-w-[34vw] truncate whitespace-nowrap rounded-full bg-black/65 px-2 py-px text-[#ffe9ad]"
                  style={{ fontSize: "clamp(9px, 1.5vmin, 14px)" }}
                >
                  {houseLabelName(p.name, count)}
                </span>
              </div>
              {chatPartner && visible && (
                <div
                  ref={(el) => {
                    if (el) chatBubbleRefs.current.set(p.id, el);
                    else chatBubbleRefs.current.delete(p.id);
                  }}
                  aria-hidden
                  className="chat-bubble pointer-events-none absolute z-[38] flex items-center justify-center gap-[0.32em]"
                  style={{
                    left: `${pos.x * 100}%`,
                    top: `${pos.y * 100}%`,
                    width: "clamp(40px, 6.2vmin, 58px)",
                    height: "clamp(26px, 4vmin, 38px)",
                    fontSize: "clamp(5px, 0.85vmin, 8px)",
                  }}
                >
                  <span className="chat-dot" />
                  <span className="chat-dot" style={{ animationDelay: "0.18s" }} />
                  <span className="chat-dot" style={{ animationDelay: "0.36s" }} />
                </div>
              )}
            </div>
          );
        }
        return (
          <div
            key={p.id}
            className={`token-move pointer-events-none absolute z-[26] ${visible ? "" : "token-return-home"}`}
            style={{
              left: `${pos.x * 100}%`,
              top: `${pos.y * 100}%`,
              width: `${tokenVmin}vmin`,
              height: `${tokenVmin}vmin`,
              transform: "translate(-50%, -72%)",
              opacity: visible ? 1 : 0,
            }}
            role="img"
            aria-label={
              ghost && visible
                ? `${p.name}, éliminé, dérive en fantôme dans le village`
                : wolf
                  ? `${p.name} rôde sous forme de loup-garou`
                  : isAwake
                    ? `${p.name} est sorti de sa maison`
                    : allHome && p.alive
                      ? `${p.name} est chez lui`
                      : undefined
            }
            aria-hidden={!visible}
          >
            {isAwake && lighting === "night" && (
              <span aria-hidden className="absolute left-1/2 top-1/2 block h-[190%] w-[190%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,214,140,0.34)_0%,rgba(255,214,140,0)_68%)]" />
            )}
            <div
              className="token-facing relative h-full w-full"
              style={{ transform: `scaleX(${facing[p.id] ?? 1})` }}
            >
              {/* Aucun balancement propre : la figurine glisse, point.
                  Le dandinement d'avant se lisait comme un tremblement
                  de haut en bas, comme sur la table 3D. */}
              <div className={`relative h-full w-full ${ghost ? "ghost-float" : ""}`}>
                <TokenFigure
                  color={CLOAK_COLORS[i % CLOAK_COLORS.length] ?? "#7a4a8c"}
                  wolf={wolf}
                  wolfKind={wolfKind}
                  ghost={ghost}
                  lantern={isAwake && lighting === "night" && !wolf && !ghost}
                  variant={i}
                />
              </div>
            </div>
            {isAwake && (
              <span
                aria-hidden
                className="font-display absolute left-1/2 top-full mt-0.5 max-w-[34vw] -translate-x-1/2 truncate whitespace-nowrap rounded-full bg-black/65 px-2 py-px text-[#ffe9ad]"
                style={{ fontSize: "clamp(9px, 1.5vmin, 14px)" }}
              >
                {houseLabelName(p.name, count)}
              </span>
            )}
          </div>
        );
      })}

      {seerTarget && <SeerCard game={viewGame} target={seerTarget} />}

      {/* La carte du Corbeau devant la maison du suspect, de son tour
          jusqu'après le vote. */}
      {!voteReveal &&
        game.crowTargetId &&
        (stepKey === "corbeau" || game.phase === "dawn" || game.phase === "day_debate" || game.phase === "day_vote") &&
        (() => {
          const crowTarget = game.players.find((p) => p.id === game.crowTargetId && p.alive);
          return crowTarget ? <CrowCard game={viewGame} target={crowTarget} /> : null;
        })()}

      {/* Au réveil du village, l'ours grogne si un loup est voisin du
          Montreur d'Ours — une seule plaque, au centre du village,
          même s'il y a deux Montreurs concernés (carte du Voleur,
          Comédien ayant emprunté le Montreur) : elle ne doit désigner
          ni leur maison, ni leurs voisins. */}
      {!voteReveal && game.phase === "dawn" && bearGrowlPlayers(game).length > 0 && <BearGrowl />}

      {/* annonce / verdict, en haut de la table */}
      {(announcement || winner) && (
        <div className="pointer-events-none absolute inset-x-0 top-[max(4%,calc(var(--twsa-safe-area-inset-top)+12px))] z-[45] flex justify-center px-safe-offset-4 tv:top-[7%]">
          {/* Plaque bornée à l'écran et défilante : beaucoup de morts
              et des prénoms longs ne doivent ni sortir du cadre
              (TV 960×540, mobile 390 px) ni recouvrir tout le village
              sans moyen de lire la fin de l'annonce. */}
          <div data-table-plaque="" className={`rise-in pointer-events-auto max-h-[82dvh] max-w-3xl overflow-y-auto overscroll-contain rounded-2xl bg-black/52 px-7 text-center shadow-[0_20px_60px_rgba(0,0,0,0.55)] backdrop-blur-[3px] tv:max-h-[78dvh] ${(announcement?.lines.length ?? 0) > 7 ? "py-3" : "py-5"}`}>
            <OrnamentRule className="mx-auto w-52 max-w-full" />
            <p className={`font-sc mt-3 leading-[1.08] text-[#f5edd6] drop-shadow-[0_2px_14px_rgba(0,0,0,0.9)] ${(announcement?.lines.length ?? 0) > 7 ? "text-[clamp(1.15rem,3vw,2rem)]" : (announcement?.lines.length ?? 0) > 4 ? "text-[clamp(1.3rem,3.6vw,2.5rem)]" : "text-[clamp(1.5rem,4.4vw,3.2rem)]"}`}>
              {announcement ? announcement.title : winnerLabel(winner as NonNullable<typeof winner>)}
            </p>
            {(announcement ? announcement.lines : [game.sceneText]).map((line, i) => (
              <p key={i} className={`font-display italic text-[#e9dfc6] [overflow-wrap:anywhere] ${(announcement?.lines.length ?? 0) > 7 ? "mt-1.5 text-[clamp(0.9rem,1.8vw,1.2rem)] leading-tight" : (announcement?.lines.length ?? 0) > 4 ? "mt-2 text-[clamp(0.98rem,2.2vw,1.45rem)] leading-snug" : "mt-2.5 text-[clamp(1.05rem,2.6vw,1.8rem)] leading-snug"}`}>
                {line}
              </p>
            ))}
            <OrnamentRule className="mx-auto mt-4 w-52 max-w-full" />
          </div>
        </div>
      )}

      {/* Le vote, juste les joueurs : on touche celui qui est éliminé.
          Pas de comptage des voix sur la table — le vote se fait en
          physique, seule la sélection du condamné s'y enregistre. Une
          seule question peut s'intercaler avant l'élimination, quand une
          Servante Dévouée éligible est en vie et que le condamné n'est
          pas l'Idiot gracié : prend-elle sa place ? Sinon, un seul
          toucher, comme toujours. */}
      {votePlayers && save && (
        <div className="pointer-events-none absolute inset-0 z-[45] flex items-center justify-center px-3 pb-16 pt-14 tv:px-[8%]">
          <div data-table-plaque="" className="rise-in pointer-events-auto max-h-full w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#c9a24b]/45 bg-black/62 px-5 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.65)] backdrop-blur-[3px] tv:max-w-3xl">
            <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
              Jour {game.round} · Vote
            </p>
            {servanteQuestionTarget ? (
              <>
                {roleArtThumb("servante") && (
                  <SafeImage
                    src={roleArtThumb("servante") ?? ""}
                    alt="Portrait de la Servante Dévouée"
                   
                    className="mx-auto mt-3 aspect-[3/4] w-16 rounded-[8px] border-2 border-[#e3c169] object-cover shadow-[0_12px_28px_rgba(0,0,0,0.7)] sm:w-20 tv:w-24"
                  />
                )}
                <p className="font-display mt-3 text-[clamp(1.6rem,4.6vw,2.9rem)] leading-tight text-[#f5edd6]">
                  {servanteQuestionTarget.name} est condamné.
                </p>
                <p className="font-display mt-1.5 text-[clamp(1.15rem,3.2vw,1.9rem)] italic leading-snug text-[#e9dfc6]">
                  La Servante Dévouée prend-elle sa place ?
                </p>
                <div className="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row tv:gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (!claimAdvance()) return;
                      const next = tableVoteElimination(game, servanteQuestionTarget.id, true);
                      setServanteQuestion(null);
                      if (next) save(next);
                    }}
                    className="btn-primary font-display flex min-h-11 w-full items-center justify-center rounded-full px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] font-semibold leading-tight transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] sm:w-auto"
                  >
                    Elle prend sa place
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!claimAdvance()) return;
                      const next = tableVoteElimination(game, servanteQuestionTarget.id, false);
                      setServanteQuestion(null);
                      if (next) save(next);
                    }}
                    className="font-display flex min-h-11 w-full items-center justify-center rounded-full border border-[#ece1c6]/35 bg-black/55 px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight text-[#f5edd6] transition hover:border-[#e88a80] hover:bg-[#3a1410]/85 active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] sm:w-auto"
                  >
                    Non, il est éliminé
                  </button>
                </div>
                <button
                  type="button"
                  autoFocus
                  data-advance-guard=""
                  aria-label="Annuler la sélection et revenir à la liste des joueurs"
                  onClick={() => {
                    // Entrée maintenue sur le nom du condamné : la
                    // répétition ne doit pas annuler la question
                    // aussitôt ouverte (Retour prend le focus).
                    if (!claimAdvance()) return;
                    closeServanteQuestion();
                  }}
                  className="mx-auto mt-4 flex items-center gap-0.5 rounded-full px-3 py-1.5 text-[13px] text-[#ece1c6]/65 transition hover:bg-black/50 hover:text-[#ece1c6] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:text-base"
                >
                  <ChevronLeft size={15} aria-hidden />
                  Retour
                </button>
              </>
            ) : game.boucDesignationPending ? (
              <>
                {roleArtThumb("bouc_emissaire") && (
                  <SafeImage
                    src={roleArtThumb("bouc_emissaire") ?? ""}
                    alt="Portrait du Bouc Émissaire"
                   
                    className="mx-auto mt-3 aspect-[3/4] w-16 rounded-[8px] border-2 border-[#e3c169] object-cover shadow-[0_12px_28px_rgba(0,0,0,0.7)] sm:w-20 tv:w-24"
                  />
                )}
                <p className="font-display mt-3 text-[clamp(1.6rem,4.6vw,2.9rem)] leading-tight text-[#f5edd6]">
                  Le Bouc Émissaire désigne un joueur
                </p>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 tv:gap-3">
                  {votePlayers
                    .filter((p) => !p.idiotRevealed)
                    .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-label={`Le Bouc Émissaire désigne ${p.name}`}
                      aria-pressed={boucPickId === p.id}
                      onClick={() => setBoucPickId(p.id)}
                      className={`font-display flex min-h-11 items-center justify-center gap-1.5 rounded-full border px-4 py-2.5 text-[clamp(1rem,2.5vw,1.4rem)] leading-tight transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${
                        boucPickId === p.id
                          ? "border-[#ffe9ad] bg-[#c9a24b] font-semibold text-[#221806]"
                          : "border-[#ece1c6]/35 bg-black/55 text-[#f5edd6] hover:border-[#e3c169] hover:bg-[#3a2c10]/85"
                      }`}
                    >
                      <span className="min-w-0 text-center [overflow-wrap:anywhere]">{p.name}</span>
                    </button>
                  ))}
                </div>
                {boucPickId && (
                  <div className="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row tv:gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        if (!claimAdvance()) return;
                        save({
                          ...game,
                          doubleVoteId: boucPickId,
                          noVoteIds: [],
                          boucDesignationPending: false,
                          journal: journal(
                            game,
                            `Le Bouc Émissaire désigne ${nameOfPlayer(boucPickId)} : il votera double à ce vote.`,
                          ),
                        });
                        setBoucPickId(null);
                      }}
                      className="btn-primary font-display flex min-h-11 w-full items-center justify-center rounded-full px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] font-semibold leading-tight transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] sm:w-auto"
                    >
                      {nameOfPlayer(boucPickId)} vote double
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!claimAdvance()) return;
                        save({
                          ...game,
                          doubleVoteId: null,
                          noVoteIds: [boucPickId],
                          boucDesignationPending: false,
                          journal: journal(
                            game,
                            `Le Bouc Émissaire désigne ${nameOfPlayer(boucPickId)} : il ne votera pas à ce vote.`,
                          ),
                        });
                        setBoucPickId(null);
                      }}
                      className="font-display flex min-h-11 w-full items-center justify-center rounded-full border border-[#ece1c6]/35 bg-black/55 px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight text-[#f5edd6] transition hover:border-[#e88a80] hover:bg-[#3a1410]/85 active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] sm:w-auto"
                    >
                      {nameOfPlayer(boucPickId)} ne vote pas
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="font-display mt-1.5 text-[clamp(1.6rem,4.6vw,2.9rem)] leading-tight text-[#f5edd6]">
                  Qui est éliminé ?
                </p>
                {/* Désignations du Corbeau et du Bouc Émissaire : dites
                    seulement si le joueur désigné est encore en vie —
                    abattu par le Chasseur ou mort de chagrin avant le
                    vote, il ne part plus avec +2 voix et ne vote ni
                    double ni pas du tout (comme sur le téléphone et la
                    projection classique). */}
                {game.crowTargetId && alivePlayers.some((p) => p.id === game.crowTargetId) && (
                  <p className="mt-2 text-[clamp(0.95rem,2.3vw,1.25rem)] leading-relaxed text-[#d9cdf5]">
                    +2 voix contre {nameOfPlayer(game.crowTargetId)} (Corbeau).
                  </p>
                )}
                {game.noVoteIds.some((id) => alivePlayers.some((p) => p.id === id)) && (
                  <p className="mt-2 text-[clamp(0.95rem,2.3vw,1.25rem)] leading-relaxed text-[#eec27a]">
                    {game.noVoteIds
                      .filter((id) => alivePlayers.some((p) => p.id === id))
                      .map((id) => nameOfPlayer(id))
                      .join(", ")}{" "}
                    ne vote pas.
                  </p>
                )}
                {game.doubleVoteId && alivePlayers.some((p) => p.id === game.doubleVoteId) && (
                  <p className="mt-2 text-[clamp(0.95rem,2.3vw,1.25rem)] leading-relaxed text-[#eec27a]">
                    {nameOfPlayer(game.doubleVoteId)} vote double.
                  </p>
                )}
                {alivePlayers.some((p) => playerHasRolePower(game, p, "juge_begue")) && canJudgeDemandSecondVote(game) && (
                  <div className="mt-4">
                    <button
                      type="button"
                      aria-label="Vote supplémentaire : le Juge Bègue exige un second vote"
                      onClick={() => save({ ...game, judgeUsed: true, secondVotePending: true })}
                      className="font-display inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#e3c169]/70 bg-[#3a2c10]/85 px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight text-[#ffe9ad] transition hover:bg-[#4a3a14]/90 active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                    >
                      <Plus aria-hidden className="h-5 w-5" />
                      Vote supplémentaire — le Juge Bègue fait son signe
                    </button>
                  </div>
                )}
                {game.secondVotePending && (
                  <div className="mt-3">
                    <p className="text-[clamp(0.95rem,2.3vw,1.25rem)] font-medium text-[#eec27a]">
                      Second vote après celui-ci (Juge Bègue).
                    </p>
                    <button
                      type="button"
                      aria-label="Annuler le second vote du Juge Bègue (erreur de touche)"
                      onClick={() => save({ ...game, judgeUsed: false, secondVotePending: false })}
                      className="font-display mt-2 inline-flex min-h-11 items-center justify-center rounded-full border border-[#ece1c6]/35 bg-black/55 px-5 py-2 text-[clamp(0.95rem,2.3vw,1.25rem)] leading-tight text-[#f5edd6] transition hover:border-[#e3c169] active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                    >
                      Annuler le second vote (erreur de touche)
                    </button>
                  </div>
                )}
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 tv:gap-3">
                  {votePlayers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      id={`table-vote-${p.id}`}
                      aria-label={`Éliminer ${p.name}`}
                      onClick={() => pickCondemned(p)}
                      className="font-display flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[#ece1c6]/35 bg-black/55 px-4 py-2.5 text-[clamp(1rem,2.5vw,1.4rem)] leading-tight text-[#f5edd6] transition hover:border-[#e3c169] hover:bg-[#3a2c10]/85 active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                    >
                      {p.isMayor && <Crown size={16} aria-label="Maire" className="shrink-0 text-[var(--accent-hi)]" />}
                      <span className="min-w-0 text-center [overflow-wrap:anywhere]">{p.name}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Le Chasseur mort désigne qui meurt avec lui : même plaque
          que le vote — titre, portrait, prénoms des joueurs en vie.
          Un toucher, le tir part aussitôt ; toucher la maison de la
          cible marche aussi. Le tir est facultatif : « Ne pas tirer »
          renonce explicitement. Pas de « Suivant » : la dernière
          volonté se joue ici, comme sur le téléphone et la
          projection. */}
      {hunterPlayer && hunterTargets && save && (
        <div className="pointer-events-none absolute inset-0 z-[45] flex items-center justify-center px-3 pb-16 pt-14 tv:px-[8%]">
          <div data-table-plaque="" className="rise-in pointer-events-auto max-h-full w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#c9a24b]/45 bg-black/62 px-5 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.65)] backdrop-blur-[3px] tv:max-w-3xl">
            <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
              Dernière volonté du Chasseur
            </p>
            {roleArtThumb("chasseur") && (
              <SafeImage
                src={roleArtThumb("chasseur") ?? ""}
                alt="Portrait du Chasseur"
                className="mx-auto mt-3 aspect-[3/4] w-16 rounded-[8px] border-2 border-[#e3c169] object-cover shadow-[0_12px_28px_rgba(0,0,0,0.7)] sm:w-20 tv:w-24"
              />
            )}
            <p className="font-display mt-3 text-[clamp(1.6rem,4.6vw,2.9rem)] leading-tight text-[#f5edd6]">
              {hunterPlayer.name} désigne qui meurt avec lui
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 tv:gap-3">
              {hunterTargets.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  autoFocus={spaceTarget === "tv" && i === 0}
                  aria-label={`Le Chasseur abat ${p.name}`}
                  onClick={() => {
                    if (claimAdvance()) save(hunterShotState(game, p.id));
                  }}
                  className="font-display flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-[#ece1c6]/35 bg-black/55 px-4 py-2.5 text-[clamp(1rem,2.5vw,1.4rem)] leading-tight text-[#f5edd6] transition hover:border-[#e88a80] hover:bg-[#3a1410]/85 active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                >
                  {p.isMayor && <Crown size={16} aria-label="Maire" className="shrink-0 text-[var(--accent-hi)]" />}
                  <span className="min-w-0 text-center [overflow-wrap:anywhere]">{p.name}</span>
                </button>
              ))}
            </div>
            {/* Le tir est facultatif : renoncement explicite, gardé
                contre le double-toucher comme le tir lui-même. */}
            <button
              type="button"
              data-advance-guard=""
              onClick={() => {
                if (claimAdvance()) save(hunterSkipState(game));
              }}
              className="font-display mx-auto mt-4 flex min-h-11 items-center justify-center rounded-full border border-[#ece1c6]/35 bg-black/55 px-6 py-2.5 text-[clamp(1rem,2.5vw,1.4rem)] leading-tight text-[#f5edd6] transition hover:border-[#e3c169] hover:bg-[#3a2c10]/85 active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
            >
              Ne pas tirer
            </button>
          </div>
        </div>
      )}

      {/* Succession sans successeur possible (ne reste que l'Idiot
          gracié) : continuer sans Maire au lieu de bloquer. */}
      {save && game.phase === "mayor_succession" && !placing && !game.players.some(isMayorSuccessorEligible) && (
        <div className="pointer-events-none absolute inset-0 z-[45] flex items-center justify-center px-3 pb-16 pt-14 tv:px-[8%]">
          <div data-table-plaque="" className="rise-in pointer-events-auto w-full max-w-2xl rounded-2xl border border-[#c9a24b]/45 bg-black/62 px-5 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.65)] backdrop-blur-[3px] tv:max-w-3xl">
            <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
              Succession du Maire
            </p>
            <button
              type="button"
              autoFocus
              data-advance-guard=""
              onClick={() => {
                if (!claimAdvance()) return;
                save(
                  continueFlow(
                    { ...game, pendingMayorDeath: false, mayorId: null },
                    game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate",
                  ),
                );
              }}
              className="btn-primary font-display mx-auto mt-4 flex min-h-11 items-center justify-center rounded-full px-6 py-2.5 text-[clamp(1rem,2.5vw,1.4rem)] transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
            >
              Continuer la partie
            </button>
          </div>
        </div>
      )}

      {/* Tir sans Chasseur ou sans cible (plus aucun vivant) :
          terminer proprement au lieu de bloquer sans « Suivant ». */}
      {save && game.phase === "hunter_shot" && !placing && (!hunterPlayer || (hunterTargets?.length ?? 0) === 0) && (
        <div className="pointer-events-none absolute inset-0 z-[45] flex items-center justify-center px-3 pb-16 pt-14 tv:px-[8%]">
          <div data-table-plaque="" className="rise-in pointer-events-auto w-full max-w-2xl rounded-2xl border border-[#c9a24b]/45 bg-black/62 px-5 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.65)] backdrop-blur-[3px] tv:max-w-3xl">
            <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
              Dernière volonté du Chasseur
            </p>
            <button
              type="button"
              autoFocus
              data-advance-guard=""
              onClick={() => {
                if (!claimAdvance()) return;
                save(
                  continueFlow(
                    { ...game, pendingHunterId: null, pendingHunterIds: [] },
                    game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate",
                  ),
                );
              }}
              className="btn-primary font-display mx-auto mt-4 flex min-h-11 items-center justify-center rounded-full px-6 py-2.5 text-[clamp(1rem,2.5vw,1.4rem)] transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
            >
              Continuer la partie
            </button>
          </div>
        </div>
      )}

      {/* Le rôle de l'éliminé, affiché en grand après la sélection au
          vote, jusqu'au « Suivant » qui le masque. Quand la Servante
          Dévouée a pris sa place, la plaque dit l'échange — portrait de
          la Servante, jamais la carte du mort ni son nouveau rôle. */}
      {voteReveal && !placing && (
        <div className="pointer-events-none absolute inset-0 z-[46] flex items-center justify-center px-3 pb-16 pt-14 tv:px-[8%]">
          <div
            role="status"
            aria-label={
              voteReveal.servanteSwap
                ? `${voteReveal.title} : ${voteReveal.name} est condamné. La Servante Dévouée prend sa place. ${voteReveal.lines.join(" ")}`
                : voteRevealRole
                  ? `${voteReveal.title} : ${voteReveal.name} était ${voteRevealRole.name}. ${voteReveal.lines.join(" ")}`
                  : `${voteReveal.title} : ${voteReveal.name} a été éliminé. ${voteReveal.lines.join(" ")}`
            }
            className="rise-in pointer-events-auto flex max-h-full w-full max-w-xl items-center gap-5 overflow-y-auto rounded-2xl border border-[#c9a24b]/55 bg-black/68 px-6 py-6 shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px] tv:max-w-2xl"
          >
            {voteRevealArt && (voteRevealRole || voteReveal.servanteSwap) && (
              <SafeImage
                src={voteRevealArt}
                srcSet={voteRevealArtSrcSet}
                sizes="(min-width: 640px) 128px, 96px"
                alt={voteReveal.servanteSwap ? "Portrait de la Servante Dévouée" : `Portrait de ${voteRevealRole?.name}`}
               
                className="aspect-[3/4] w-24 shrink-0 rounded-[10px] border-2 border-[#e3c169] object-cover shadow-[0_16px_36px_rgba(0,0,0,0.75)] sm:w-32 tv:w-36"
              />
            )}
            <div className="min-w-0 flex-1 text-center">
              <OrnamentRule className="mx-auto w-44 max-w-full" />
              <p className="font-sc mt-3 text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
                {voteReveal.title}
              </p>
              <p className="font-display mt-1.5 text-[clamp(1.9rem,5.4vw,3.4rem)] leading-[1.05] text-[#f5edd6]">
                {voteReveal.name}
              </p>
              <p className="font-sc mt-1 text-[clamp(1.05rem,2.8vw,1.7rem)] uppercase tracking-wide text-[#ffe9ad]">
                {voteReveal.servanteSwap
                  ? "la Servante Dévouée prend sa place"
                  : voteRevealRole
                    ? `était ${voteRevealRole.name}`
                    : "a été éliminé"}
              </p>
              {voteReveal.lines.map((line, i) => (
                <p key={i} className="font-display mt-2.5 text-[clamp(1rem,2.5vw,1.45rem)] italic leading-snug text-[#e9dfc6]">
                  {line}
                </p>
              ))}
              <OrnamentRule className="mx-auto mt-4 w-44 max-w-full" />
            </div>
          </div>
        </div>
      )}

      {/* Le verdict du Renard, en logo au milieu du village : validé si
          un loup est à droite ou à gauche du personnage flairé (il
          garde son pouvoir), non validé sinon (il le perd). */}
      {!placing && !voteReveal && game.phase === "night" && !emptyBeat && stepKey === "renard" && game.night.foxTargetId && (
        <div className="pointer-events-none absolute inset-0 z-[47] flex items-center justify-center px-4 pb-24">
          <div
            role="status"
            aria-label={
              game.night.foxLostPower
                ? `Aucun loup à côté de ${nameOfPlayer(game.night.foxTargetId)} : le Renard perd son pouvoir`
                : `Un loup rôde à côté de ${nameOfPlayer(game.night.foxTargetId)} : le Renard garde son pouvoir`
            }
            className="rise-in flex flex-col items-center text-center"
          >
            <span
              aria-hidden
              className={`flex h-[clamp(84px,16vmin,140px)] w-[clamp(84px,16vmin,140px)] items-center justify-center rounded-full border-4 shadow-[0_20px_50px_rgba(0,0,0,0.75)] backdrop-blur-[3px] ${
                game.night.foxLostPower
                  ? "border-[#e88a80] bg-[#4a140f]/85 text-[#f0b3aa]"
                  : "border-[#a8d68a] bg-[#1d3a16]/85 text-[#c4dd96]"
              }`}
            >
              {game.night.foxLostPower ? (
                <X className="h-[62%] w-[62%]" strokeWidth={2.6} />
              ) : (
                <Check className="h-[62%] w-[62%]" strokeWidth={2.6} />
              )}
            </span>
            <p className="font-display mt-3 max-w-md rounded-full bg-black/68 px-5 py-2 text-[clamp(1.05rem,2.8vmin,1.6rem)] leading-tight text-[#f5edd6] backdrop-blur-[3px]">
              {game.night.foxLostPower
                ? `Aucun loup à côté de ${nameOfPlayer(game.night.foxTargetId)} — le Renard perd son pouvoir.`
                : `Un loup rôde à côté de ${nameOfPlayer(game.night.foxTargetId)} — le Renard garde son pouvoir.`}
            </p>
          </div>
        </div>
      )}

      {/* Les cartes au milieu du village : Voleur, Comédien, Gitane,
          Chien-Loup. On touche la carte choisie. */}
      {save && !placing && !voteReveal && game.phase === "night" && !emptyBeat && !vanished && stepKey && (
        <>
          {(stepKey === "voleur" || stepKey === "voleur_emprunt") && (
            <div className="pointer-events-none absolute inset-0 z-[47] flex items-center justify-center px-3 pb-20 pt-12">
              <div data-table-plaque="" className="rise-in pointer-events-auto max-h-full overflow-y-auto rounded-2xl border border-[#c9a24b]/50 bg-black/66 px-6 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
                <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
                  {stepKey === "voleur_emprunt" ? "Le Comédien" : "Le Voleur"}
                </p>
                {game.voleurCards.length < 2 ? (
                  <p className="font-display mt-2 max-w-md text-[clamp(1.1rem,2.8vw,1.6rem)] leading-snug text-[#f5edd6]">
                    Cartes du centre inconnues : à saisir sur le téléphone du narrateur.
                  </p>
                ) : sealedNote || game.journal.some((e) => e.round === game.round && e.text.includes("(Voleur) garde sa carte")) ? (
                  <p className="font-display mt-2 text-[clamp(1.3rem,3.6vw,2.2rem)] leading-tight text-[#f5edd6]">
                    {sealedNote ?? "Le Voleur garde sa carte."}
                  </p>
                ) : (
                  <>
                    <p className="font-display mt-1.5 text-[clamp(1.3rem,3.6vw,2.2rem)] leading-tight text-[#f5edd6]">
                      Les deux cartes du centre
                    </p>
                    {game.voleurCards.every((c) => ROLE_MAP[c]?.camp === "loups") && (
                      <p className="mt-1 text-[clamp(0.95rem,2.3vw,1.25rem)] text-[#eec27a]">
                        Les deux cartes sont des Loups-Garous : l’échange est obligatoire.
                      </p>
                    )}
                    <div className="mt-4 flex items-start justify-center gap-4">
                      {game.voleurCards.map((cardId, i) => (
                        <CentreRoleCard
                          key={`${cardId}-${i}`}
                          roleId={cardId}
                          actionLabel={`Le Voleur prend la carte ${ROLE_MAP[cardId]?.name ?? cardId}`}
                          onPick={() => {
                            save(voleurExchangeState(game, cardId, stepKey === "voleur_emprunt" ? "comedien" : "voleur"));
                            setSealedNote("Son destin est scellé.");
                          }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={game.voleurCards.every((c) => ROLE_MAP[c]?.camp === "loups")}
                      onClick={() => {
                        save(voleurExchangeState(game, null, stepKey === "voleur_emprunt" ? "comedien" : "voleur"));
                        setSealedNote(
                          stepKey === "voleur_emprunt" ? "Le Comédien garde sa carte." : "Le Voleur garde sa carte.",
                        );
                      }}
                      className="font-display mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-[#ece1c6]/35 bg-black/55 px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight text-[#f5edd6] transition enabled:hover:border-[#e3c169] enabled:active:scale-[0.97] disabled:opacity-40 focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                    >
                      {stepKey === "voleur_emprunt" ? "Il garde sa carte de Comédien" : "Il garde sa carte de Voleur"}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {stepKey === "comedien" && (
            <div className="pointer-events-none absolute inset-0 z-[47] flex items-center justify-center px-3 pb-20 pt-12">
              <div data-table-plaque="" className="rise-in pointer-events-auto max-h-full overflow-y-auto rounded-2xl border border-[#c9a24b]/50 bg-black/66 px-6 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
                <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
                  Le Comédien
                </p>
                {game.comedienPlayedRound === game.round ? (
                  <p className="font-display mt-2 max-w-lg text-[clamp(1.2rem,3.2vw,1.9rem)] leading-snug text-[#f5edd6]">
                    {sealedNote ??
                      `Il a déjà joué une carte cette nuit${game.comedienBorrowedRoleId ? ` : ${ROLE_MAP[game.comedienBorrowedRoleId]?.name ?? ""}.` : "."}`}
                  </p>
                ) : (
                  <>
                    <p className="font-display mt-1.5 text-[clamp(1.3rem,3.6vw,2.2rem)] leading-tight text-[#f5edd6]">
                      Les cartes du centre
                    </p>
                    <div className="mt-4 flex flex-wrap items-start justify-center gap-4">
                      {game.comedienCards.map((cardId) => (
                        <CentreRoleCard
                          key={cardId}
                          roleId={cardId}
                          actionLabel={`Le Comédien emprunte le pouvoir de la carte ${ROLE_MAP[cardId]?.name ?? cardId}`}
                          onPick={() => {
                            save({
                              ...game,
                              comedienCards: game.comedienCards.filter((c) => c !== cardId),
                              comedienPlayedRound: game.round,
                              comedienBorrowedRoleId: cardId,
                              journal: journal(
                                game,
                                `Le Comédien joue la carte ${ROLE_MAP[cardId]?.name ?? cardId} cette nuit. ${comedienBorrowNote(game, cardId)}`,
                              ),
                            });
                            setSealedNote(
                              `Il emprunte : ${ROLE_MAP[cardId]?.name ?? cardId}.`,
                            );
                          }}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {stepKey === "gitane" &&
            (() => {
              const cardChosen =
                Boolean(sealedNote) ||
                game.gitanePlayedRound === game.round ||
                game.journal.some(
                  (e) => e.round === game.round && e.text.startsWith("La Gitane choisit sa carte"),
                );
              // Carte déjà choisie : le message scellé se réduit à une
              // pastille non bloquante en bas du village, pour que les
              // maisons restent touchables — la Gitane peut encore
              // désigner (ou changer, ou annuler) son Spirite.
              if (cardChosen) {
                return (
                  <div className="pointer-events-none absolute inset-x-0 bottom-safe-offset-16 z-[47] flex justify-center px-safe-offset-4 tv:bottom-24">
                    <p
                      role="status"
                      className="rise-in font-display max-w-xl rounded-full border border-[#c9a24b]/55 bg-black/72 px-6 py-3 text-center text-[clamp(1.05rem,2.8vw,1.55rem)] leading-tight text-[#f5edd6] shadow-[0_18px_44px_rgba(0,0,0,0.7)] backdrop-blur-[3px]"
                    >
                      {sealedNote ??
                        "La Gitane a choisi sa carte."}
                    </p>
                  </div>
                );
              }
              // Avant le choix, le panneau des cartes est au centre mais
              // ne bloque pas les maisons : seuls les boutons des cartes
              // reçoivent le toucher, le reste traverse jusqu'au village
              // (désignation du Spirite possible dès maintenant).
              return (
                <div className="pointer-events-none absolute inset-0 z-[47] flex items-center justify-center px-3 pb-20 pt-12">
                  <div className="rise-in pointer-events-none max-h-full overflow-y-auto rounded-2xl border border-[#c9a24b]/50 bg-black/66 px-6 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
                    <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
                      La Gitane
                    </p>
                    <p className="font-display mt-1.5 text-[clamp(1.3rem,3.6vw,2.2rem)] leading-tight text-[#f5edd6]">
                      Quelle carte choisit-elle ?
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-3.5">
                      {gitaneCardsOf(game).map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-label={`La Gitane choisit sa carte ${n}`}
                          onClick={() => {
                            const cards = gitaneCardsOf(game);
                            save({
                              ...game,
                              gitaneCards: cards.filter((c) => c !== n),
                              gitanePlayedRound: game.round,
                              journal: journal(game, `La Gitane choisit sa carte ${n}.`),
                            });
                            setSealedNote(
                              `Carte ${n} choisie.`,
                            );
                          }}
                          className="font-display pointer-events-auto flex h-[clamp(92px,16vmin,148px)] w-[clamp(68px,12vmin,110px)] items-center justify-center rounded-[12px] border-2 border-[#e3c169] bg-[#1d1836] text-[clamp(2.2rem,6vmin,3.8rem)] text-[#ffe9ad] shadow-[0_20px_44px_rgba(0,0,0,0.8)] transition hover:scale-[1.04] active:scale-[0.98] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

          {(stepKey === "chien_loup" || stepKey === "chien_loup_emprunt") && (
            <div className="pointer-events-none absolute inset-0 z-[47] flex items-center justify-center px-3 pb-20 pt-12">
              <div data-table-plaque="" className="rise-in pointer-events-auto max-h-full overflow-y-auto rounded-2xl border border-[#c9a24b]/50 bg-black/66 px-6 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
                <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
                  {stepKey === "chien_loup_emprunt" ? "Le Comédien" : "Le Chien-Loup"}
                </p>
                {sealedNote ||
                game.journal.some((e) => e.round === game.round && e.text.includes("(Chien-Loup) reste fidèle")) ? (
                  <p className="font-display mt-2 text-[clamp(1.3rem,3.6vw,2.2rem)] leading-tight text-[#f5edd6]">
                    {sealedNote ?? "Son destin est scellé."}
                  </p>
                ) : (
                  <>
                    <p className="font-display mt-1.5 text-[clamp(1.3rem,3.6vw,2.2rem)] leading-tight text-[#f5edd6]">
                      Loup ou villageois ?
                    </p>
                    <div className="mt-4 flex items-start justify-center gap-4">
                      <CentreRoleCard
                        roleId="loup_garou"
                        actionLabel="Le Chien-Loup choisit de devenir Loup-Garou"
                        onPick={() => {
                          const actorRoleId = stepKey === "chien_loup_emprunt" ? "comedien" : "chien_loup";
                          const p = game.players.find((x) => x.roleId === actorRoleId);
                          if (!p) return;
                          save({
                            ...game,
                            players: game.players.map((x) => (x.id === p.id ? { ...x, roleId: "loup_garou" } : x)),
                            comedienBorrowedRoleId:
                              actorRoleId === "comedien" ? null : game.comedienBorrowedRoleId,
                            journal: journal(
                              game,
                              actorRoleId === "comedien"
                                ? `${p.name} (Comédien, Chien-Loup emprunté) a choisi de devenir Loup-Garou.`
                                : `${p.name} (Chien-Loup) a choisi de devenir Loup-Garou.`,
                            ),
                          });
                          setSealedNote("Son destin est scellé.");
                        }}
                      />
                      <CentreRoleCard
                        roleId="villageois"
                        actionLabel="Le Chien-Loup choisit de rester villageois"
                        onPick={() => {
                          const actorRoleId = stepKey === "chien_loup_emprunt" ? "comedien" : "chien_loup";
                          const p = game.players.find((x) => x.roleId === actorRoleId);
                          if (!p) return;
                          save({
                            ...game,
                            comedienBorrowedRoleId:
                              actorRoleId === "comedien" ? null : game.comedienBorrowedRoleId,
                            journal: journal(
                              game,
                              actorRoleId === "comedien"
                                ? `${p.name} (Comédien, Chien-Loup emprunté) reste fidèle au village.`
                                : `${p.name} (Chien-Loup) reste fidèle au village.`,
                            ),
                          });
                          setSealedNote("Son destin est scellé.");
                        }}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Le rôle qui vient de jouer a disparu de la liste après son choix
          (échange du Voleur, Chien-Loup devenu loup, dernière carte du
          Comédien) : confirmation discrète, « Suivant » amène le temps
          « personne dehors ». */}
      {!placing && !voteReveal && vanished && (
        <div className="pointer-events-none absolute inset-x-0 bottom-safe-offset-20 z-[47] flex justify-center px-safe-offset-4 tv:bottom-28">
          <p
            role="status"
            className="rise-in font-display max-w-xl rounded-full border border-[#c9a24b]/55 bg-black/72 px-6 py-3 text-center text-[clamp(1.1rem,2.8vw,1.6rem)] leading-tight text-[#f5edd6] shadow-[0_18px_44px_rgba(0,0,0,0.7)] backdrop-blur-[3px]"
          >
            {sealedNote ?? "Choix enregistré."}
          </p>
        </div>
      )}

      {/* La Sorcière : elle sait qui est mort (son nom, pas son rôle),
          boutons Vie et Mort, une seule potion de chaque. */}
      {save && !placing && !voteReveal && game.phase === "night" && !emptyBeat && !vanished && stepKey === "sorciere" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-safe-offset-16 z-[47] flex justify-center px-safe-offset-3 tv:bottom-24">
          <div data-table-plaque="" className="rise-in pointer-events-auto w-full max-w-2xl rounded-2xl border border-[#c9a24b]/50 bg-black/70 px-6 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
            <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
              {witchPoisonMode ? "Potion de mort" : "La Sorcière"}
            </p>
            <p className="font-display mt-1.5 text-[clamp(1.25rem,3.4vw,2rem)] leading-tight text-[#f5edd6]">
              {game.night.wolfVictimId
                ? `${nameOfPlayer(game.night.wolfVictimId)} a été dévoré cette nuit.`
                : "Personne n’a été dévoré cette nuit."}
              {game.night.gmlVictimId &&
                game.night.gmlVictimId !== game.night.wolfVictimId &&
                ` Et ${nameOfPlayer(game.night.gmlVictimId)} aussi, par le Grand Méchant Loup.`}
            </p>
            {witchPoisonMode ? (
              <>
                <button
                  type="button"
                  onClick={() => setWitchPoisonMode(false)}
                  className="font-display mt-3 inline-flex min-h-11 items-center justify-center rounded-full border border-[#ece1c6]/35 bg-black/55 px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight text-[#f5edd6] transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                >
                  Annuler
                </button>
              </>
            ) : (
              <div className="mt-4 flex flex-col items-center justify-center gap-2.5 sm:flex-row sm:flex-wrap tv:gap-3">
                {/* Défense : un ancien état où la meute et le Grand
                    Méchant Loup auraient désigné la même victime ne
                    propose qu'un seul bouton potion de vie pour elle
                    (pas de doublon, pas de clé React dupliquée). */}
                {[...new Set([game.night.wolfVictimId, game.night.gmlVictimId])]
                  .filter((id): id is string => Boolean(id))
                  .map((victimId) => {
                    const savedId =
                      game.night.witchSavedVictimId ?? (game.night.witchSaved ? game.night.wolfVictimId : null);
                    const selected = savedId === victimId;
                    const wasted = witchSaveWastedReason(game, victimId);
                    const poisoned = game.night.witchPoisonId === victimId;
                    return (
                      <button
                        key={victimId}
                        type="button"
                        disabled={game.witchLifeUsed || Boolean(wasted) || poisoned}
                        aria-label={`Potion de vie : ressusciter ${nameOfPlayer(victimId)}`}
                        onClick={() =>
                          save({
                            ...game,
                            night: {
                              ...game.night,
                              witchSavedVictimId: selected ? null : victimId,
                              witchSaved: selected ? false : victimId === game.night.wolfVictimId,
                            },
                          })
                        }
                        className="font-display inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#a8d68a]/70 bg-[#1d3a16]/85 px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight text-[#dff0c8] transition enabled:hover:bg-[#2a4d1e]/90 enabled:active:scale-[0.97] disabled:opacity-40 focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                      >
                        <Sparkles aria-hidden className="h-5 w-5" />
                        {game.witchLifeUsed
                          ? "Vie — potion déjà utilisée"
                          : selected
                            ? `Vie : ${nameOfPlayer(victimId)} ressuscitera`
                            : `Vie — ressusciter ${nameOfPlayer(victimId)}`}
                      </button>
                    );
                  })}
                <button
                  type="button"
                  disabled={game.witchDeathUsed}
                  aria-label="Potion de mort : choisir un personnage à empoisonner"
                  onClick={() => setWitchPoisonMode(true)}
                  className="font-display inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[#e88a80]/70 bg-[#4a140f]/85 px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight text-[#f6d2cc] transition enabled:hover:bg-[#5d1a12]/90 enabled:active:scale-[0.97] disabled:opacity-40 focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
                >
                  <Skull aria-hidden className="h-5 w-5" />
                  {game.witchDeathUsed
                    ? "Mort — potion déjà utilisée"
                    : game.night.witchPoisonId
                      ? `Mort : ${nameOfPlayer(game.night.witchPoisonId)} mourra`
                      : "Mort — empoisonner un personnage"}
                </button>
              </div>
            )}
            {!witchPoisonMode &&
              [...new Set([game.night.wolfVictimId, game.night.gmlVictimId])]
                .filter((id): id is string => Boolean(id))
                .some((victimId) => witchSaveWastedReason(game, victimId) !== null) && (
                <p className="mt-3 text-[clamp(0.9rem,2.1vw,1.15rem)] leading-relaxed text-[#eec27a]">
                  {[...new Set([game.night.wolfVictimId, game.night.gmlVictimId])]
                    .filter((id): id is string => Boolean(id))
                    .map((victimId) => {
                      const wasted = witchSaveWastedReason(game, victimId);
                      return wasted ? `${nameOfPlayer(victimId)} survivrait sans la potion de vie : ${wasted}.` : "";
                    })
                    .filter(Boolean)
                    .join(" ")}
                </p>
              )}
          </div>
        </div>
      )}

      {/* L'Infect Père des Loups : infecter ou non, pas obligatoire. */}
      {save && !placing && !voteReveal && game.phase === "night" && !emptyBeat && !vanished && stepKey === "infect" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-safe-offset-16 z-[47] flex justify-center px-safe-offset-3 tv:bottom-24">
          <div data-table-plaque="" className="rise-in pointer-events-auto w-full max-w-2xl rounded-2xl border border-[#c9a24b]/50 bg-black/70 px-6 py-5 text-center shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
            <p className="font-sc text-[clamp(0.8rem,1.9vw,1.05rem)] uppercase tracking-[0.28em] text-[#e9d9a8]">
              L’Infect Père des Loups
            </p>
            <p className="font-display mt-1.5 text-[clamp(1.25rem,3.4vw,2rem)] leading-tight text-[#f5edd6]">
              {game.night.wolfVictimId
                ? `Infecter ${nameOfPlayer(game.night.wolfVictimId)} au lieu de le dévorer ?`
                : "Aucune victime désignée par les loups cette nuit."}
            </p>
            {game.night.wolfVictimId &&
              (() => {
                const victim = game.players.find((p) => p.id === game.night.wolfVictimId);
                return victim && playerHasRolePower(game, victim, "ancien") && !game.ancienSurvived ? (
                  <p className="mt-1.5 text-[clamp(0.95rem,2.3vw,1.25rem)] leading-relaxed text-[#eec27a]">
                    Infection impossible : la victime est l’Ancien, à sa première morsure.
                  </p>
                ) : null;
              })()}
            <div className="mt-4 flex flex-col items-center justify-center gap-2.5 sm:flex-row tv:gap-3">
              <button
                type="button"
                disabled={
                  !game.night.wolfVictimId ||
                  (() => {
                    const victim = game.players.find((p) => p.id === game.night.wolfVictimId);
                    return Boolean(
                      victim && playerHasRolePower(game, victim, "ancien") && !game.ancienSurvived,
                    );
                  })()
                }
                aria-pressed={game.night.infect}
                onClick={() => save({ ...game, night: { ...game.night, infect: !game.night.infect } })}
                className={`font-display inline-flex min-h-11 items-center justify-center rounded-full px-6 py-2.5 text-[clamp(1.05rem,2.6vw,1.45rem)] leading-tight transition enabled:active:scale-[0.97] disabled:opacity-40 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${
                  game.night.infect
                    ? "btn-primary font-semibold"
                    : "border border-[#e3c169]/70 bg-[#3a2c10]/85 text-[#ffe9ad] enabled:hover:bg-[#4a3a14]/90"
                }`}
              >
                {game.night.infect
                  ? `${nameOfPlayer(game.night.wolfVictimId)} sera infecté`
                  : "Infecter la victime"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bouton de placement : il ne change pas d'écran, il rend les
          maisons touchables sur ce même village. « Terminé » prend sa
          place, au même endroit, sans que rien d'autre ne bouge. */}
      {save && !placing && (
        <button
          type="button"
          onClick={() => {
            setSelectedHouseId(null);
            setPlacing(true);
          }}
          className="absolute left-safe-offset-3 top-safe-offset-3 z-50 flex items-center gap-1.5 rounded-full border border-[#ece1c6]/25 bg-black/60 px-3 py-1.5 text-[13px] text-[#ece1c6] backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:left-12 tv:top-8 tv:px-5 tv:py-2.5 tv:text-base"
        >
          <Move size={15} aria-hidden />
          Placer les joueurs
        </button>
      )}
      {save && placing && (
        <>
          <div className="absolute left-safe-offset-3 top-safe-offset-3 z-50 flex items-center gap-2 tv:left-12 tv:top-8">
            <button
              type="button"
              autoFocus
              onClick={finishPlacing}
              className="btn-primary flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-semibold focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
            >
              <Check size={16} aria-hidden />
              Terminé
            </button>
            {count > 0 && (
              <button
                type="button"
                onClick={autoCircle}
                aria-label="Disposer les maisons en cercle"
                title="Disposer les maisons en cercle"
                className="flex items-center gap-1.5 rounded-full border border-[#c9a24b]/40 bg-black/55 px-3 py-2 text-[13px] text-[#ece1c6]/90 backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
              >
                <RotateCcw size={15} aria-hidden />
                <span className="hidden sm:inline">En cercle</span>
              </button>
            )}
          </div>
          {count === 0 && (
            <p
              role="status"
              className="pointer-events-none absolute left-1/2 top-safe-offset-16 z-[55] w-max max-w-[92vw] -translate-x-1/2 rounded-full border border-[#c9a24b]/50 bg-black/70 px-4 py-2 text-center text-[13px] leading-snug text-[#f5edd6] shadow-[0_10px_30px_rgba(0,0,0,0.55)] backdrop-blur sm:text-sm tv:top-24"
            >
              Ajoute d’abord les joueurs depuis le téléphone du narrateur.
            </p>
          )}
        </>
      )}

      {/* Aucun écran de narrateur sur la table : la partie se mène en
          physique. En bas à droite, juste où on en est dans la partie,
          et à côté le seul bouton discret « Suivant », qui fait avancer
          le village d'un temps à l'autre — rôle, personne dehors, rôle
          suivant ; au vote, il masque le rôle affiché ou franchit le
          vote sans rien enregistrer. */}
      {!placing && (
        <div className="absolute bottom-safe-offset-3 right-safe-offset-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 tv:bottom-8 tv:right-12">
          <p
            role="status"
            aria-label={`Où on en est dans la partie : ${beatLabel}`}
            title={beatLabel}
            className="font-sc min-w-0 max-w-[68vw] truncate rounded-full border border-[#ece1c6]/25 bg-black/60 px-3 py-1.5 text-[13px] text-[#ece1c6] backdrop-blur tv:max-w-none tv:px-5 tv:py-2.5 tv:text-base"
          >
            {beatLabel}
          </p>
          {canAdvance && save && (
            <button
              type="button"
              data-table-next=""
              data-advance-guard=""
              data-no-click-sound=""
              autoFocus={spaceTarget === "tv"}
              onClick={() => {
                if (publicScreen) tableSfx.play("ui-next");
                // « Suivant » est fixe en bas à droite d'un temps à
                // l'autre : un double-toucher ne doit pas sauter le
                // temps « personne dehors » (le rôle suivant sortirait
                // avant que tout le monde ait fermé les yeux), ni
                // masquer la révélation du vote avant lecture.
                if (!claimAdvance()) return;
                const next = advanceTableBeat(game);
                if (next) save(next);
              }}
              className="flex shrink-0 items-center gap-1 rounded-full border border-[#ece1c6]/25 bg-black/60 px-3 py-1.5 text-[13px] text-[#ece1c6] backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:px-5 tv:py-2.5 tv:text-base"
            >
              Suivant
              <ChevronRight size={15} aria-hidden />
            </button>
          )}
          {/* Fin de partie (verdict affiché, révélation du dernier vote
              masquée) : recommencer avec les mêmes joueurs, mêmes
              maisons, même composition — retour à la distribution des
              cartes sur le téléphone du narrateur. */}
          {save && game.phase === "game_over" && !voteReveal && (
            <button
              type="button"
              autoFocus={spaceTarget === "tv"}
              data-advance-guard=""
              onClick={() => {
                if (!confirmRestart) {
                  armAdvanceGuard();
                  setConfirmRestart(true);
                  return;
                }
                if (!claimAdvance()) return;
                setConfirmRestart(false);
                save(restartGameState(game));
              }}
              className="btn-primary flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:px-6 tv:py-3 tv:text-base"
            >
              <RotateCcw size={15} aria-hidden />
              {confirmRestart ? "Confirmer : recommencer ?" : "Recommencer la partie"}
            </button>
          )}
        </div>
      )}

    </div>
  );
}
