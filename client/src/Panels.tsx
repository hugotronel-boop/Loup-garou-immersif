// Narrator side panels: player board (secret), projection control, sounds, journal.

import { useEffect, useRef, useState } from "react";
import {
BookOpen,
Check,
Crown,
Heart,
Images,
KeyRound,
Map as MapIcon,
MonitorSmartphone,
Projector,
Search,
Volume2,
VolumeX,
X,
type LucideIcon,
} from "lucide-react";
import type { GameState, Player, Scene } from "./game";
import {
ROLES,
ROLE_MAP,
aliveRolePowerHolders,
applyDeaths,
checkWinner,
deathSideEffectLines,
effectiveSectaireHatedIds,
elderKilledByVillage,
enfantBascule,
isNarratorNote,
isWolfRole,
journal,
narratorNoteJournal,
pendingHunterQueue,
pendingKnightQueue,
playerHasRolePower,
roleOf,
winnerLabel,
} from "./game";
import { getScreenPin, setScreenPin } from "./screenLock";
import { continueFlow, deathLines, gameOver } from "./Play";
import { tableSfx, type TableSoundEvent } from "./tableSfx";
import { matchesSearch } from "./search";
import { GhostButton, PlayerNamesEditor, PrimaryButton, SeatOrderButtons } from "./ui";
import { OrnamentRule, RolePortrait, SafeImage } from "./icons";
import { GALLERY_DECORS, GALLERY_ROLES, galleryImage } from "./gallery";
import { TablePlacementOverlay } from "./TableVillage";
import { truncateUtf16 } from "./text";

type Save = (next: GameState) => void;

/** Panel heading in the book's manner: small-caps kicker, Fell title, ornament. */
function PanelHead({ kicker, title, sub }: { kicker: string; title: string; sub?: string }) {
  return (
    <div>
      <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">{kicker}</p>
      <h2 className="font-display mt-0.5 text-[23px] leading-tight">{title}</h2>
      {sub && <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{sub}</p>}
      <OrnamentRule className="mt-3 opacity-60" />
    </div>
  );
}

/* ------------------------------------------------------------- joueurs */

/** Phases where a death belongs to the living game (not setup, not over). */
const PLAYING_PHASES: GameState["phase"][] = [
  "mayor_election",
  "night",
  "dawn",
  "day_debate",
  "day_vote",
  "hunter_shot",
  "mayor_succession",
];

/**
 * Resynchronise l'annonce publique (projection et table) après une
 * correction : réanimer un mort de l'aube, corriger son rôle ou
 * réanimer le condamné du vote ne doit pas laisser l'écran collectif
 * annoncer un mort qui revit, ou un rôle qui n'est plus le sien, alors
 * que le téléphone dit autre chose. L'annonce d'aube est recomposée
 * depuis les morts de la nuit encore morts (rouille comprise), en
 * gardant ses lignes déjà proclamées (Ancien, ours, Spirite) ; les
 * autres annonces perdent les lignes de mort des joueurs revenus à la
 * vie et voient le rôle des morts corrigé. Le journal, lui, garde
 * l'historique : la correction y est déjà journalisée.
 */
function resyncAnnouncement(state: GameState): GameState["announcement"] {
  const announcement = state.announcement;
  if (!announcement) return null;
  const deathLineFor = (p: Player): string => {
    const role = roleOf(p);
    if (p.deathCause?.includes("rouille")) {
      return state.options.revealRoleOnDeath && role
        ? `On a retrouvé ${p.name} sans vie — victime de la rouille du Chevalier. C’était : ${role.name}.`
        : `On a retrouvé ${p.name} sans vie — victime de la rouille du Chevalier.`;
    }
    return deathLines(state, [{ playerId: p.id }])[0] ?? `On a retrouvé ${p.name} sans vie.`;
  };
  if (announcement.title === "Le jour se lève sur Thiercelieux") {
    const deaths = state.lastNightDeaths
      .map((id) => state.players.find((p) => p.id === id && !p.alive))
      .filter((p): p is Player => Boolean(p));
    const extras = announcement.lines.filter(
      (line) =>
        line.startsWith("L’Ancien a survécu") ||
        line.startsWith("L’Ancien est tombé") ||
        line.startsWith("L’ours du Montreur") ||
        line.startsWith("Le Spirite ("),
    );
    const lines =
      deaths.length > 0
        ? [...deaths.map(deathLineFor), ...extras]
        : ["Miracle… personne n’a disparu cette nuit.", ...extras];
    let roleId: string | null = null;
    const only = deaths.length === 1 ? deaths[0] : undefined;
    if (only?.deathCause?.includes("rouille")) roleId = "chevalier";
    else if (only && state.options.revealRoleOnDeath) roleId = only.roleId;
    else if (extras.some((l) => l.startsWith("L’Ancien"))) roleId = "ancien";
    else if (deaths.length === 0 && extras.some((l) => l.startsWith("L’ours"))) roleId = "montreur_d_ours";
    return { ...announcement, lines, roleId };
  }
  // Vote, tir du Chasseur, Idiot, Servante : les lignes de mort suivent
  // l'état corrigé, le reste de l'annonce est historique.
  let removedDeath = false;
  const lines = announcement.lines.flatMap((line) => {
    const dead = state.players.find(
      (p) => line.startsWith(`On a retrouvé ${p.name} sans vie`),
    );
    if (!dead) return [line];
    if (dead.alive) {
      removedDeath = true;
      return [];
    }
    return [deathLineFor(dead)];
  });
  if (lines.length === 0) {
    return {
      ...announcement,
      lines: ["Le narrateur a corrigé l’annonce : personne n’est éliminé."],
      roleId: null,
    };
  }
  return {
    ...announcement,
    lines,
    roleId: removedDeath && !lines.some((l) => l.startsWith("On a retrouvé")) ? null : announcement.roleId,
  };
}

/**
 * Assainit l'état après une correction manuelle du narrateur, pour
 * qu'aucune référence périmée ne survive à la correction : Maire mort
 * ou doublé (mayorId et isMayor resynchronisés, un Maire réanimé
 * retrouve sa fonction si aucun successeur n'a été nommé), files
 * d'attente Chasseur / Chevalier pointant sur des joueurs qui n'ont
 * plus le rôle ou ne sont plus dans l'état requis, charmés morts ou
 * devenus Joueur de Flûte, cible du Corbeau / voix du Bouc Émissaire
 * mortes, Idiot révélé qui n'est plus Idiot, amoureux asymétriques ou
 * pointant dans le vide, modèle de l'Enfant Sauvage sans Enfant,
 * emprunt du Comédien sans Comédien, morts de la nuit réanimés encore
 * annoncés à l'aube, révélation de vote d'un joueur réanimé,
 * désignation du Bouc sans Bouc mort, second vote sans Juge, charmes
 * et division du Sectaire orphelins, cibles et décisions de la nuit
 * en cours dont l'acteur ou la cible a disparu, et annonce publique
 * resynchronisée avec l'état corrigé.
 * Ne devine rien d'ambigu : il ne ressuscite aucun pouvoir, ne délie
 * aucun amoureux valide et ne rebascule pas un Enfant Sauvage déjà
 * devenu loup.
 */
export function sanitizeCorrectedState(state: GameState): GameState {
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const aliveIds = new Set(state.players.filter((p) => p.alive).map((p) => p.id));

  // Amoureux : paires symétriques uniquement, premier lien valide gagne.
  const loverOf = new Map<string, string>();
  for (const p of state.players) {
    if (!p.loverId || p.loverId === p.id || !byId.has(p.loverId)) continue;
    if (loverOf.has(p.id) || loverOf.has(p.loverId)) continue;
    loverOf.set(p.id, p.loverId);
    loverOf.set(p.loverId, p.id);
  }

  // Maire : un seul, en vie. Un Maire réanimé dont le successeur n'a pas
  // encore été nommé retrouve sa fonction (isMayor était resté sur lui).
  const mayorCandidate =
    state.players.find((p) => p.alive && p.id === state.mayorId) ??
    state.players.find((p) => p.alive && p.isMayor) ??
    null;
  const mayorId = mayorCandidate?.id ?? null;

  const players = state.players.map((p) => ({
    ...p,
    isMayor: p.id === mayorId,
    loverId: loverOf.get(p.id) ?? null,
    idiotRevealed: p.idiotRevealed && playerHasRolePower(state, p, "idiot"),
  }));
  const withPlayers: GameState = { ...state, players, mayorId };

  const hunterQueue = pendingHunterQueue(state).filter((id) => {
    const p = byId.get(id);
    return p !== undefined && !p.alive && playerHasRolePower(state, p, "chasseur");
  });
  const knightQueue = pendingKnightQueue(state).filter((id) => {
    const p = byId.get(id);
    return p !== undefined && p.alive && isWolfRole(p.roleId);
  });
  const hasEnfant = state.players.some((p) => playerHasRolePower(state, p, "enfant_sauvage"));
  const modele = state.enfantModeleId ? byId.get(state.enfantModeleId) : undefined;
  const hasComedien = state.players.some((p) => p.roleId === "comedien");
  const playing = PLAYING_PHASES.includes(state.phase);
  // Détenteurs d'un pouvoir, vivants ou morts : un Joueur de Flûte mort
  // garde ses charmés (le réanimer les retrouve), un Sectaire mort garde
  // sa division ; mais si le rôle a été retiré de la partie par la
  // correction, charmes et division deviennent orphelins et s'effacent
  // — un futur titulaire ne doit pas hériter en silence de l'état d'un
  // autre. Pendant la préparation, la division du Sectaire précède la
  // distribution : on n'y touche pas.
  const hasHolder = (roleId: string) =>
    state.players.some((p) => playerHasRolePower(state, p, roleId));
  const charmedIds = state.charmedIds.filter((id) => {
    const p = byId.get(id);
    return p !== undefined && p.alive && !playerHasRolePower(state, p, "joueur_de_flute");
  });
  const effectiveCharmedIds = playing && !hasHolder("joueur_de_flute") ? [] : charmedIds;
  const sectaireHated =
    playing && !hasHolder("sectaire")
      ? []
      : state.sectaireHated.filter((id) => byId.has(id));
  // Désignation du Bouc Émissaire : elle n'existe que si un Bouc mort
  // l'attend. Réanimer le Bouc ou lui retirer son rôle l'éteint, au
  // lieu de demander la désignation d'un joueur en vie au vote suivant.
  const boucDesignationPending =
    state.boucDesignationPending &&
    state.players.some((p) => !p.alive && playerHasRolePower(state, p, "bouc_emissaire"));
  // Second vote du Juge Bègue : le Juge mort après avoir fait son signe
  // garde son second vote (le signe a été fait) ; mais si le rôle de
  // Juge a été retiré, la demande était sans objet — elle s'efface et
  // le pouvoir redevient disponible pour un vrai Juge.
  const judgeGone = state.secondVotePending && !hasHolder("juge_begue");

  // Cibles et décisions de la nuit en cours : une correction en pleine
  // nuit (tuer/réanimer/changer le rôle d'un acteur ou d'une cible) ne
  // doit pas laisser l'aube appliquer une décision fantôme — victime
  // déjà morte, poison d'une Sorcière qui n'existe plus, infection
  // sans Infect, protection sans Salvateur, Spirite sans Gitane…
  // Chaque référence exige sa cible en vie et son acteur en vie
  // (Comédien emprunteur compris). Hors nuit, l'objet `night` est
  // historique et la nuit suivante le repart de zéro.
  const nightBase: GameState = {
    ...withPlayers,
    comedienBorrowedRoleId: hasComedien ? state.comedienBorrowedRoleId : null,
  };
  const actorAlive = (roleId: string) => aliveRolePowerHolders(nightBase, roleId).length > 0;
  const aliveTarget = (id: string | null) => (id && aliveIds.has(id) ? id : null);
  let night = state.night;
  if (state.phase === "night") {
    const hasWolfActor =
      state.players.some((p) => p.alive && isWolfRole(p.roleId)) ||
      (state.comedienBorrowedRoleId !== null &&
        isWolfRole(state.comedienBorrowedRoleId) &&
        actorAlive(state.comedienBorrowedRoleId));
    const wolfVictimId = hasWolfActor ? aliveTarget(night.wolfVictimId) : null;
    const gmlVictimId = actorAlive("grand_mechant_loup") ? aliveTarget(night.gmlVictimId) : null;
    const witchAlive = actorAlive("sorciere");
    const savedId = night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null);
    const saveStillValid =
      witchAlive && savedId !== null && (savedId === wolfVictimId || savedId === gmlVictimId);
    night = {
      ...night,
      wolfVictimId,
      gmlVictimId,
      whiteWolfVictimId: actorAlive("loup_blanc") ? aliveTarget(night.whiteWolfVictimId) : null,
      infect: Boolean(wolfVictimId) && actorAlive("infect_pere_des_loups") ? night.infect : false,
      witchSavedVictimId: saveStillValid ? savedId : null,
      witchSaved: saveStillValid && savedId === wolfVictimId,
      witchPoisonId: witchAlive ? aliveTarget(night.witchPoisonId) : null,
      guardTargetId: actorAlive("salvateur") ? aliveTarget(night.guardTargetId) : null,
      seerTargetId: actorAlive("voyante") ? aliveTarget(night.seerTargetId) : null,
      spiriteId: actorAlive("gitane") ? aliveTarget(night.spiriteId) : null,
      foxTargetId: actorAlive("renard") ? aliveTarget(night.foxTargetId) : null,
      foxLostPower: actorAlive("renard") ? night.foxLostPower : false,
      charmedTonightIds: night.charmedTonightIds.filter((id) => effectiveCharmedIds.includes(id)),
    };
  } else {
    night = {
      ...night,
      charmedTonightIds: night.charmedTonightIds.filter((id) => effectiveCharmedIds.includes(id)),
    };
  }

  const cleaned: GameState = {
    ...withPlayers,
    pendingHunterIds: hunterQueue,
    pendingHunterId: hunterQueue[0] ?? null,
    pendingKnightWolfIds: knightQueue,
    pendingKnightWolfId: knightQueue[0] ?? null,
    // Un Maire en vie en fonction éteint toute succession en attente.
    pendingMayorDeath: mayorId ? false : state.pendingMayorDeath,
    boucDesignationPending,
    secondVotePending: judgeGone ? false : state.secondVotePending,
    judgeUsed: judgeGone ? false : state.judgeUsed,
    charmedIds: effectiveCharmedIds,
    night,
    crowTargetId: state.crowTargetId && aliveIds.has(state.crowTargetId) ? state.crowTargetId : null,
    noVoteIds: state.noVoteIds.filter((id) => aliveIds.has(id) && id !== state.doubleVoteId),
    doubleVoteId: state.doubleVoteId && aliveIds.has(state.doubleVoteId) ? state.doubleVoteId : null,
    sectaireHated,
    enfantModeleId: hasEnfant && modele && !playerHasRolePower(state, modele, "enfant_sauvage")
      ? modele.id
      : null,
    comedienBorrowedRoleId: hasComedien ? state.comedienBorrowedRoleId : null,
    // Protection de la veille : sans Salvateur dans la partie, ou si le
    // protégé est mort, la restriction « pas deux nuits de suite » ne
    // doit pas suivre un futur Salvateur.
    prevGuardTargetId:
      state.prevGuardTargetId &&
      aliveIds.has(state.prevGuardTargetId) &&
      hasHolder("salvateur")
        ? state.prevGuardTargetId
        : null,
    lastNightDeaths: state.lastNightDeaths.filter((id) => byId.get(id)?.alive === false),
    rustDeathIds: state.rustDeathIds.filter((id) => byId.get(id)?.alive === false),
    voteReveal:
      state.voteReveal && byId.get(state.voteReveal.playerId)?.alive ? null : state.voteReveal,
  };
  return { ...cleaned, announcement: resyncAnnouncement(cleaned) };
}

/**
 * Termine une correction manuelle : assainissement, puis enchaînements
 * que la correction a pu ouvrir ou fermer — tir du Chasseur en attente
 * pendant la journée, succession devenue sans objet ou au contraire
 * ouverte, écran de tir/succession dont la file vient de se vider, et
 * victoire recalculée (jamais avant un tir de Chasseur en attente, qui
 * peut encore la changer ; la nuit, l'aube s'en chargera).
 */
export function finishCorrection(state: GameState): GameState {
  let s = sanitizeCorrectedState(state);
  if (!PLAYING_PHASES.includes(s.phase)) return s;
  // Bascule de l'Enfant Sauvage en attente : réanimer l'Enfant dont le
  // modèle est mort, ou corriger une carte en Enfant Sauvage alors que
  // le modèle est déjà mort, le fait basculer aussitôt — comme une
  // mort du modèle en pleine partie. Idempotent : une bascule déjà
  // faite (rôle déjà loup) ne se rejoue pas, et réanimer le modèle
  // après la bascule ne la défait pas.
  const bascule = enfantBascule(s);
  if (bascule.changed) {
    s = {
      ...bascule.state,
      journal: journal(
        bascule.state,
        "Le modèle de l’Enfant Sauvage est mort : l’Enfant Sauvage devient secrètement un Loup-Garou (secret du narrateur).",
      ),
    };
  }
  // L'Ange mort dès le premier tour remporte la partie, y compris
  // quand c'est une correction qui le révèle (carte d'un mort corrigée
  // en Ange) : même précédence qu'au vote, à l'aube et sous le tir —
  // avant le tir du Chasseur en attente et la succession. Réanimer
  // l'Ange, en revanche, annule tout : il est en vie, rien ne se joue.
  if (
    s.round === 1 &&
    s.players.some((p) => !p.alive && playerHasRolePower(s, p, "ange"))
  ) {
    return gameOver(s, "ange");
  }
  const fallback = s.chainFrom === "vote" ? "night" : "debate";
  if (s.phase === "hunter_shot" && !s.pendingHunterId) return continueFlow(s, fallback);
  if (s.phase === "mayor_succession" && s.mayorId) return continueFlow(s, fallback);
  if (
    (s.phase === "dawn" || s.phase === "day_debate" || s.phase === "day_vote") &&
    s.pendingHunterId
  ) {
    return { ...s, phase: "hunter_shot", chainFrom: s.chainFrom ?? "dawn", announcement: null };
  }
  // Le verdict avant la succession, comme dans continueFlow : une
  // correction qui termine la partie (dernier loup éliminé, parité…)
  // ne doit pas ouvrir une succession sans objet avant l'annonce du
  // vainqueur. Le tir du Chasseur, lui, reste avant le verdict.
  if (s.phase !== "night" && !s.pendingHunterId) {
    const winner = checkWinner(s);
    if (winner) return gameOver(s, winner);
  }
  if (
    (s.phase === "dawn" || s.phase === "day_debate" || s.phase === "day_vote") &&
    s.pendingMayorDeath &&
    !s.pendingHunterId
  ) {
    return { ...s, phase: "mayor_succession", chainFrom: s.chainFrom ?? "dawn" };
  }
  return s;
}

export function PlayersPanel({ game, save, active = true }: { game: GameState; save: Save; active?: boolean }) {
  const [winnerPick, setWinnerPick] = useState<NonNullable<GameState["winner"]>>("village");
  const [renaming, setRenaming] = useState(false);
  if (!active) return null;
  const finished = game.phase === "game_over";
  const setupPhase =
    game.phase === "setup_players" || game.phase === "setup_roles" || game.phase === "assign";
  const hasRole = (roleId: string) => game.players.some((p) => p.roleId === roleId);

  // Manual elimination goes through the rules engine, exactly like a
  // death dealt by the game itself: the lover dies of grief, the Hunter
  // earns his last shot, the Mayor's death opens his succession, the
  // Bouc Émissaire arms his designation, the Enfant Sauvage can turn,
  // and the victory is checked. During the day the follow-up screens
  // open at once; at night the pending flags are picked up at dawn by
  // the usual flow. Reviving is a correction too: it goes through the
  // same sanitising (queues, Mayor, charmed, dawn announcement…) and
  // the victory is rechecked, instead of leaving stale references.
  const toggleAlive = (p: Player) => {
    if (finished) return;
    if (!p.alive) {
      save(
        finishCorrection({
          ...game,
          players: game.players.map((x) => (x.id === p.id ? { ...x, alive: true, deathCause: null } : x)),
          journal: journal(game, `${p.name} est ramené à la vie par le narrateur.`),
        }),
      );
      return;
    }
    if (setupPhase) return;
    const applied = applyDeaths(game, [{ playerId: p.id, cause: "Éliminé par le narrateur" }]);
    let s: GameState = {
      ...applied.state,
      journal: journal(applied.state, `${p.name} est éliminé par le narrateur.`),
    };
    deathSideEffectLines(s, applied.deaths).forEach((t) => {
      s = { ...s, journal: journal(s, t) };
    });
    if (elderKilledByVillage(s, applied.deaths)) s = { ...s, villagePowersLost: true };
    const bascule = enfantBascule(s);
    if (bascule.changed) {
      s = {
        ...bascule.state,
        journal: journal(
          bascule.state,
          "Le modèle de l’Enfant Sauvage vient de mourir : l’Enfant Sauvage devient secrètement un Loup-Garou (secret du narrateur).",
        ),
      };
    }
    if (PLAYING_PHASES.includes(game.phase)) {
      // L'Ange éliminé au premier tour remporte la partie, quelle que
      // soit la main qui l'élimine — comme au vote (même précédence :
      // sa victoire passe avant le tir du Chasseur en attente).
      if (
        game.round === 1 &&
        applied.deaths.some((d) => {
          const dead = s.players.find((x) => x.id === d.playerId);
          return dead ? playerHasRolePower(game, dead, "ange") : false;
        })
      ) {
        save(gameOver(sanitizeCorrectedState(s), "ange"));
        return;
      }
    }
    save(finishCorrection(s));
  };

  const changeRole = (p: Player, roleId: string | null) => {
    if (finished) return;
    let s: GameState = {
      ...game,
      players: game.players.map((x) => (x.id === p.id ? { ...x, roleId } : x)),
      journal: journal(
        game,
        `Le rôle de ${p.name} devient ${roleId ? (ROLE_MAP[roleId]?.name ?? roleId) : "aucun"} (correction du narrateur).`,
      ),
    };
    // Corriger la carte d'un mort peut lui rendre l'effet de sa mort :
    // un Chasseur mort ainsi corrigé a droit à son tir, un Bouc
    // Émissaire mort à sa désignation. L'inverse (retirer le rôle)
    // vide la file via l'assainissement de finishCorrection.
    if (!p.alive && roleId === "chasseur" && PLAYING_PHASES.includes(game.phase)) {
      const queue = pendingHunterQueue(s);
      if (!queue.includes(p.id)) {
        s = { ...s, pendingHunterIds: [...queue, p.id], pendingHunterId: queue[0] ?? p.id };
      }
    }
    if (!p.alive && roleId === "bouc_emissaire" && PLAYING_PHASES.includes(game.phase)) {
      s = { ...s, boucDesignationPending: true };
    }
    save(finishCorrection(s));
  };

  const toggleMayor = (p: Player) => {
    if (finished || (!p.isMayor && !p.alive)) return;
    save(
      finishCorrection({
        ...game,
        mayorId: p.isMayor ? null : p.id,
        players: game.players.map((x) => ({ ...x, isMayor: !p.isMayor && x.id === p.id })),
        journal: journal(game, p.isMayor ? `${p.name} n’est plus Maire.` : `${p.name} devient Maire (correction du narrateur).`),
      }),
    );
  };

  // Petites corrections de pouvoirs consommés par erreur (potion versée
  // sur la mauvaise victime à l'aube, signe du Juge touché par mégarde…) :
  // chaque bascule est journalisée, rien n'est deviné.
  const powerToggles: { label: string; value: boolean; flip: (g: GameState) => GameState; journalText: string }[] = [];
  if (hasRole("sorciere")) {
    powerToggles.push(
      {
        label: `Potion de vie : ${game.witchLifeUsed ? "utilisée" : "prête"}`,
        value: game.witchLifeUsed,
        flip: (g) => ({ ...g, witchLifeUsed: !g.witchLifeUsed }),
        journalText: `Potion de vie de la Sorcière ${game.witchLifeUsed ? "rendue" : "marquée utilisée"} (correction du narrateur).`,
      },
      {
        label: `Potion de mort : ${game.witchDeathUsed ? "utilisée" : "prête"}`,
        value: game.witchDeathUsed,
        flip: (g) => ({ ...g, witchDeathUsed: !g.witchDeathUsed }),
        journalText: `Potion de mort de la Sorcière ${game.witchDeathUsed ? "rendue" : "marquée utilisée"} (correction du narrateur).`,
      },
    );
  }
  if (hasRole("infect_pere_des_loups")) {
    powerToggles.push({
      label: `Infection : ${game.infectUsed ? "utilisée" : "prête"}`,
      value: game.infectUsed,
      flip: (g) => ({ ...g, infectUsed: !g.infectUsed }),
      journalText: `Infection de l’Infect Père des Loups ${game.infectUsed ? "rendue" : "marquée utilisée"} (correction du narrateur).`,
    });
  }
  if (hasRole("juge_begue")) {
    powerToggles.push({
      label: `Second vote du Juge : ${game.judgeUsed ? "utilisé" : "prêt"}`,
      value: game.judgeUsed,
      flip: (g) => ({ ...g, judgeUsed: !g.judgeUsed, secondVotePending: g.judgeUsed ? g.secondVotePending : false }),
      journalText: `Second vote du Juge Bègue ${game.judgeUsed ? "rendu" : "marqué utilisé"} (correction du narrateur).`,
    });
  }
  if (hasRole("renard")) {
    powerToggles.push({
      label: `Flair du Renard : ${game.renardPowerLost ? "perdu" : "intact"}`,
      value: game.renardPowerLost,
      flip: (g) => ({ ...g, renardPowerLost: !g.renardPowerLost }),
      journalText: `Flair du Renard ${game.renardPowerLost ? "restauré" : "marqué perdu"} (correction du narrateur).`,
    });
  }
  if (hasRole("ancien")) {
    powerToggles.push(
      {
        label: `Survie de l’Ancien : ${game.ancienSurvived ? "consommée" : "intacte"}`,
        value: game.ancienSurvived,
        flip: (g) => ({ ...g, ancienSurvived: !g.ancienSurvived }),
        journalText: `Première survie de l’Ancien ${game.ancienSurvived ? "restaurée" : "marquée consommée"} (correction du narrateur).`,
      },
      {
        label: `Pouvoirs du village : ${game.villagePowersLost ? "perdus" : "intacts"}`,
        value: game.villagePowersLost,
        flip: (g) => ({ ...g, villagePowersLost: !g.villagePowersLost }),
        journalText: `Pouvoirs des villageois ${game.villagePowersLost ? "restaurés" : "marqués perdus"} (correction du narrateur).`,
      },
    );
  }

  return (
    <div className="space-y-4">
      <section className="panel texture-grain p-5">
        <PanelHead
          kicker="Registre secret"
          title="Le village, vu du narrateur"
          sub="Ces informations sont secrètes : elles n’apparaissent jamais sur la projection."
        />
        {finished ? (
          <p className="mt-3 rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
            La partie est terminée : les corrections sont fermées, pour ne pas laisser un vainqueur proclamé
            contredire le registre. Recommence la partie depuis l’écran de fin si une erreur doit être reprise.
          </p>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
            Corrections du narrateur : chaque élimination, réanimation, changement de rôle ou de Maire est
            journalisé, les files d’attente (tir du Chasseur, succession, rouille) et la victoire sont
            recalculées. Une élimination manuelle ne dit pas qui a tué : si c’est le village qui a éliminé
            l’Ancien, bascule aussi « Pouvoirs du village » ci-dessous. La liste ci-dessous est dans
            l’ordre assis : les flèches de chaque joueur corrigent une place inversée ou un changement de
            place (voisins de l’ours, trio du Renard, premier loup à gauche du Chevalier suivent le nouvel
            ordre ; les maisons déjà placées sur la table restent attachées à leur joueur — déplace-les
            aussi si les joueurs ont physiquement changé de place). Les prénoms se corrigent sans rien
            casser : rôle, amoureux, Maire, vote en cours et annonce projetée suivent.
          </p>
        )}
        {!finished &&
          (renaming ? (
            <div className="mt-4">
              <PlayerNamesEditor game={game} save={save} onDone={() => setRenaming(false)} />
            </div>
          ) : (
            <div className="mt-4">
              <GhostButton className="w-full" onClick={() => setRenaming(true)}>
                Modifier les prénoms des joueurs
              </GhostButton>
            </div>
          ))}
        <ul className="mt-4 space-y-2.5">
          {game.players.map((p, seatIndex) => {
            const role = roleOf(p);
            const charmed = game.charmedIds.includes(p.id);
            return (
              <li key={p.id} className={`rounded-2xl border px-3.5 py-3 ${p.alive ? "border-[var(--border)] bg-[var(--surface-2)]" : "border-transparent bg-black/30"}`}>
                <div className="flex items-center gap-3">
                  <span className="w-5 shrink-0 text-center text-sm text-[var(--dim)]" aria-hidden>{seatIndex + 1}</span>
                  <RolePortrait roleId={p.roleId} camp={role?.camp ?? "village"} dimmed={!p.alive} />
                  <div className="min-w-0 flex-1">
                    <p className={`font-display text-[17px] leading-tight [overflow-wrap:anywhere] ${p.alive ? "" : "text-[var(--dim)] line-through"}`}>
                      {p.name}
                      {role && <span className="ml-2 text-[14px] not-italic text-[var(--dim)] no-underline">{role.name}</span>}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--dim)]">
                      <span>{p.alive ? "En vie" : `Éliminé · ${p.deathCause ?? ""}`}</span>
                      {p.isMayor && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-hi)]">
                          <Crown size={12} aria-hidden /> MAIRE
                        </span>
                      )}
                      {p.loverId && (
                        <span className="inline-flex items-center gap-1 text-[#d98aa5]">
                          <Heart size={11} className="fill-[#c05a7a] text-[#c05a7a]" aria-hidden />
                          {game.players.find((x) => x.id === p.loverId)?.name}
                        </span>
                      )}
                      {p.roleId === "comedien" && game.comedienBorrowedRoleId && (
                        <span>
                          · Pouvoir emprunté jusqu’à la nuit suivante :{" "}
                          {ROLE_MAP[game.comedienBorrowedRoleId]?.name ?? game.comedienBorrowedRoleId}
                        </span>
                      )}
                      {p.roleId === "sorciere" && game.phase !== "setup_players" && (
                        <span>· Potions : vie {game.witchLifeUsed ? "utilisée" : "prête"}, mort {game.witchDeathUsed ? "utilisée" : "prête"}</span>
                      )}
                      {p.roleId === "ancien" && game.phase !== "setup_players" && (
                        <span>· Ancien : {game.ancienSurvived ? "a déjà survécu à une attaque des loups" : "survivra à la première attaque des loups"}</span>
                      )}
                      {charmed && p.alive && (
                        <span className="text-[#cdbcf2]">· Charmé par le Joueur de Flûte</span>
                      )}
                      {p.roleId === "idiot" && p.idiotRevealed && (
                        <span className="text-[#cdbcf2]">· Idiot révélé : gracié, ne vote plus</span>
                      )}
                      {effectiveSectaireHatedIds(game).includes(p.id) && (
                        <span className="text-[#cdbcf2]">· Dans le groupe détesté du Sectaire</span>
                      )}
                      {p.id === game.crowTargetId && p.alive && (
                        <span className="text-[#cdbcf2]">· Désigné par le Corbeau (+2 voix au prochain vote)</span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={finished || (setupPhase && p.alive)}
                    title={setupPhase && p.alive ? "La partie n’a pas commencé : personne à éliminer pour l’instant." : undefined}
                    onClick={() => toggleAlive(p)}
                    className={`shrink-0 rounded-lg border px-2.5 py-2 text-[13px] disabled:opacity-35 ${p.alive ? "border-[var(--blood)] text-[#e88a80]" : "border-emerald-700 text-emerald-300"}`}
                  >
                    {p.alive ? "Éliminer" : "Réanimer"}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {!finished && (
                    <span className="flex items-center gap-1 text-[13px] text-[var(--dim)]">
                      Place
                      <SeatOrderButtons game={game} player={p} index={seatIndex} save={save} />
                    </span>
                  )}
                  <label className="flex items-center gap-1.5 text-[13px] text-[var(--dim)]">
                    Rôle
                    <select
                      aria-label={`Rôle de ${p.name}`}
                      value={p.roleId ?? ""}
                      disabled={finished}
                      onChange={(e) => changeRole(p, e.target.value || null)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-base text-[var(--text)] disabled:opacity-35"
                    >
                      <option value="">— aucun —</option>
                      {/* Rôles retirés des nouvelles parties (Pyromane) :
                          plus proposés en correction, sauf s'il est déjà
                          le rôle du joueur (vieille partie). */}
                      {ROLES.filter((r) => !r.hidden || r.id === p.roleId).map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={finished || (!p.isMayor && !p.alive)}
                    title={!p.isMayor && !p.alive ? "Un joueur éliminé ne peut pas devenir Maire." : undefined}
                    onClick={() => toggleMayor(p)}
                    className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[13px] disabled:opacity-35"
                  >
                    {p.isMayor ? "Retirer le mayorat" : "Nommer Maire"}
                  </button>
                  {p.loverId && !finished && (
                    <button
                      type="button"
                      onClick={() =>
                        save(
                          finishCorrection({
                            ...game,
                            players: game.players.map((x) =>
                              x.id === p.id || x.id === p.loverId ? { ...x, loverId: null } : x,
                            ),
                            journal: journal(
                              game,
                              `${p.name} et ${game.players.find((x) => x.id === p.loverId)?.name ?? "?"} ne sont plus amoureux (correction du narrateur).`,
                            ),
                          }),
                        )
                      }
                      className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[13px]"
                    >
                      Délier les amoureux
                    </button>
                  )}
                  {hasRole("joueur_de_flute") && p.alive && p.roleId !== "joueur_de_flute" && !finished && (
                    <button
                      type="button"
                      aria-pressed={charmed}
                      onClick={() =>
                        save(
                          finishCorrection({
                            ...game,
                            charmedIds: charmed
                              ? game.charmedIds.filter((id) => id !== p.id)
                              : [...game.charmedIds, p.id],
                            journal: journal(
                              game,
                              charmed
                                ? `${p.name} n’est plus charmé (correction du narrateur).`
                                : `${p.name} est charmé par le Joueur de Flûte (correction du narrateur).`,
                            ),
                          }),
                        )
                      }
                      className="rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[13px]"
                    >
                      {charmed ? "Retirer le charme" : "Marquer charmé"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {!finished && powerToggles.length > 0 && (
          <div className="mt-5">
            <p className="font-sc mb-2 text-[13px] uppercase text-[var(--dim)]">Pouvoirs &amp; potions — corrections</p>
            <div className="flex flex-wrap gap-2">
              {powerToggles.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  aria-pressed={t.value}
                  onClick={() =>
                    save(finishCorrection({ ...t.flip(game), journal: journal(game, t.journalText) }))
                  }
                  className="rounded-lg border border-[var(--border)] px-3 py-2 text-[13px] transition active:scale-[0.97]"
                >
                  {t.label} — basculer
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {!finished && game.phase !== "setup_players" && game.phase !== "setup_roles" && game.phase !== "assign" && (
        <section className="panel texture-grain p-5">
          <PanelHead
            kicker="Dernier mot"
            title="Terminer la partie manuellement"
            sub="Pour les fins que l’application ne détecte pas seule (accord entre joueurs, cas limites des Amoureux ou du Sectaire…), déclare le vainqueur :"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              aria-label="Vainqueur déclaré"
              value={winnerPick}
              onChange={(e) => setWinnerPick(e.target.value as NonNullable<GameState["winner"]>)}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-[var(--text)]"
            >
              {(["village", "loups", "amoureux", "ange", "joueur_de_flute", "loup_blanc", "sectaire", "aucun"] as const).map((w) => (
                <option key={w} value={w}>{winnerLabel(w)}</option>
              ))}
            </select>
            <GhostButton guarded danger onClick={() => save(gameOver(game, winnerPick))}>Déclarer la fin</GhostButton>
          </div>
        </section>
      )}
    </div>
  );
}

/* ----------------------------------------------------------- projection */

/** La scène du village qui correspond à chaque décor de la galerie : la
    grille fusionnée des décors (dans la galerie, plus bas) règle la scène
    ET épingle l'image, pour qu'elle reste affichée jusqu'au retrait. Le
    vote n'a pas de peinture propre : il se joue sur la place du village,
    le jour — son décor est donc celui du jour, avec la scène « vote ». */
const DECOR_SCENES: Record<string, Scene> = {
  "decor:day": "day",
  "decor:night": "night",
  "decor:wolves": "wolves",
  "decor:seer": "seer",
  "decor:witch": "witch",
  "decor:dawn": "dawn",
};

/** Change (or set) the narrator's collective-screen code, kept on this device only. */
function PinSettings() {
  const [hasPin, setHasPin] = useState(() => getScreenPin() !== null);
  const [current, setCurrent] = useState("");
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <div className="mt-4 rounded-2xl border border-[var(--border)] bg-black/25 p-4">
      <p className="flex items-center gap-2 text-[15px] font-medium">
        <KeyRound size={16} aria-hidden className="text-[var(--accent-hi)]" />
        Ton code de narrateur {hasPin ? "est défini sur cet appareil" : "n’est pas encore défini"}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        Il sert uniquement à rouvrir tes écrans secrets depuis l’écran collectif. Il reste sur ce téléphone et
        n’apparaît jamais dans la partie enregistrée.
      </p>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (hasPin && current !== getScreenPin()) {
            setMsg("Entre d’abord ton code actuel pour le changer.");
            return;
          }
          if (!/^\d{4}$/.test(value)) {
            setMsg("Le code doit comporter exactement 4 chiffres.");
            return;
          }
          setScreenPin(value);
          setCurrent("");
          setHasPin(true);
          setValue("");
          setMsg("Code enregistré sur cet appareil.");
        }}
      >
        {hasPin && (
          <input
            aria-label="Code actuel à 4 chiffres"
            value={current}
            onChange={(e) => setCurrent(e.target.value.replace(/\D/g, "").slice(0, 4))}
            inputMode="numeric"
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            placeholder="Actuel"
            className="min-w-[7rem] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-center tracking-[0.3em] text-[var(--text)] placeholder:tracking-normal placeholder:text-[var(--dim)]"
          />
        )}
        <input
          aria-label="Nouveau code à 4 chiffres"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          type="password"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder="4 chiffres"
          className="min-w-[7rem] flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-center tracking-[0.3em] text-[var(--text)] placeholder:tracking-normal placeholder:text-[var(--dim)]"
        />
        <button type="submit" className="min-w-[10rem] flex-1 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-[var(--on-accent)]">
          {hasPin ? "Changer le code" : "Définir le code"}
        </button>
      </form>
      {msg && <p role="status" className="mt-2 text-sm text-[var(--dim)]">{msg}</p>}
    </div>
  );
}

/** A gallery pin / décor / caption change: applied by App onto the
    freshest saved state, so pinning never rolls back a turn the
    projection screen just played (and is never rolled back by one). */
export type PinPatch = {
  manualImage: string | null;
  scene?: Scene;
  sceneText?: string;
  announcement?: GameState["announcement"];
  voteReveal?: GameState["voteReveal"];
};

export function ProjectionPanel({
  game,
  save,
  pinSave,
  active = true,
  onOpenProjection,
  onOpenCollective,
}: {
  game: GameState;
  save: Save;
  pinSave: (patch: PinPatch) => void;
  active?: boolean;
  onOpenProjection: () => void;
  onOpenCollective: () => void;
}) {
  const [text, setText] = useState(game.sceneText);
  // L'onglet reste monté derrière les autres : si la phrase affichée
  // change depuis un autre écran (avancement de la partie), le champ
  // suit — sauf si le narrateur est en train d'écrire la sienne, qu'on
  // ne lui écrase jamais sous les doigts.
  const shownSceneTextRef = useRef(game.sceneText);
  useEffect(() => {
    if (game.sceneText !== shownSceneTextRef.current) {
      setText((current) => (current === shownSceneTextRef.current ? game.sceneText : current));
      shownSceneTextRef.current = game.sceneText;
    }
  }, [game.sceneText]);
  const phraseInputRef = useRef<HTMLInputElement | null>(null);
  const [annTitle, setAnnTitle] = useState("");
  const [annLines, setAnnLines] = useState("");
  const [placing, setPlacing] = useState(false);
  // Caché derrière un autre onglet : ne rien rendre (la galerie et ses
  // 38 images attendront d'être regardées), l'état ci-dessus survit.
  if (!active) return null;
  const singleDevice = game.options.displayMode === "appareil_unique";
  const tableMode = game.options.displayMode === "table";
  // Sans écran, il n'y a aucune projection à piloter : la phrase
  // d'ambiance à publier, la galerie et la proclamation plein écran
  // disparaissent de cet onglet — il ne reste que le choix du mode,
  // pour rebasculer vers un écran quand il y en aura un.
  const noScreen = game.options.displayMode === "sans_ecran";
  const modeOptions: { id: GameState["options"]["displayMode"]; label: string; Icon: LucideIcon }[] = [
    { id: "projection", label: "Avec projection", Icon: Projector },
    { id: "table", label: "Projecteur sur la table", Icon: MapIcon },
    { id: "appareil_unique", label: "Un seul appareil", Icon: MonitorSmartphone },
    { id: "sans_ecran", label: "Sans écran", Icon: BookOpen },
  ];

  return (
    <div className="space-y-4">
      <section className="panel texture-grain p-5">
        <PanelHead
          kicker="Mode d’affichage"
          title="Comment le village est montré"
          sub="Tu peux changer de mode en cours de partie : l’écran collectif basculera aussitôt, sans rien perdre de l’histoire. En « sans écran » ou « un seul appareil », un écran de projection resté ouvert se met en pause nette — plus aucun prénom, annonce ni révélation au tableau — et reprendra de lui-même si tu rebascule vers un mode projeté."
        />
        <div role="radiogroup" aria-label="Mode d’affichage de la partie" className="mt-4 grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
          {modeOptions.map((m) => {
            const selected = game.options.displayMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => save({ ...game, options: { ...game.options, displayMode: m.id } })}
                className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.99] ${
                  selected
                    ? "border-[var(--accent)] bg-[#2b2110] shadow-[0_0_0_1px_var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface-2)]"
                }`}
              >
                <m.Icon size={19} strokeWidth={1.7} aria-hidden className={`shrink-0 ${selected ? "text-[var(--accent-hi)]" : "text-[var(--dim)]"}`} />
                <span className={`font-display min-w-0 flex-1 text-[15.5px] leading-tight ${selected ? "text-[#ffe9ad]" : ""}`}>{m.label}</span>
                {/* Même losange de sélection qu'à la préparation : le mode
                    choisi se lit sans la couleur. */}
                <span
                  aria-hidden
                  className={`block h-[9px] w-[9px] shrink-0 rotate-45 border ${
                    selected ? "border-[var(--accent)] bg-[var(--accent)]" : "border-[var(--border)] bg-transparent"
                  }`}
                />
              </button>
            );
          })}
        </div>
        {game.options.displayMode === "sans_ecran" && (
          <p className="mt-3 text-sm leading-relaxed text-[var(--dim)]">
            Sans écran, tu annonces tout à voix haute et l’application reste ton carnet secret. Cet onglet reste
            accessible pour rebasculer vers un mode projeté quand tu veux.
          </p>
        )}
      </section>

      <section className="panel texture-grain p-5">
        {tableMode ? (
          <>
            <PanelHead
              kicker="Projecteur sur la table"
              title="Le village vivant, vu du dessus"
              sub="Le vidéoprojecteur au-dessus de la table projette Thiercelieux comme une carte de jeu de rôle vivante : la maison de chaque joueur se dresse juste devant lui, vers la place du village. Le jour, les villageois se baladent sur la place ; à la tombée de la nuit ils rentrent chez eux, fenêtres allumées — un temps entier les montre tous à leur maison, avant que le premier rôle ne sorte — puis, quand vient le tour d’un personnage, son villageois sort de sa maison avec sa lanterne. Les loups sortent sous forme de loups-garous, chacun au pelage de son rôle : Loup Blanc en blanc, Infect Père des Loups gris et plus grand, Grand Méchant Loup noir. Entre chaque rôle, un temps vide s’intercale : Voyante, « Suivant », personne dehors, « Suivant », les Loups. Sur la table, aucun écran de narrateur : la partie se mène en physique, autour de la table, et un seul bouton discret « Suivant », en bas à droite de la projection, fait avancer le village ; juste à côté du bouton, une petite étiquette dit où on en est dans la partie. Au vote, les joueurs en vie s’affichent simplement : touche celui qui est éliminé, et son rôle s’affiche en grand jusqu’au « Suivant » suivant. Si tu notes les désignations sur ton téléphone, le village les montre aussi : les loups se rassemblent devant la maison de leur victime, et la carte sondée par la Voyante se retourne devant le joueur visé. Place d’abord chaque joueur là où il est assis : touche « Placer les joueurs », ici ou directement sur l’écran projeté — le village reste affiché, tu touches une maison pour la sélectionner, puis tu la glisses à sa place."
            />
            <div className="mt-4">
              <PrimaryButton onClick={onOpenProjection}>Ouvrir le village sur cet écran</PrimaryButton>
            </div>
            <p className="font-sc mb-2 mt-6 text-[13px] uppercase text-[var(--dim)]">Placement autour de la table</p>
            <GhostButton onClick={() => setPlacing(true)}>Placer les joueurs</GhostButton>
            {placing && <TablePlacementOverlay game={game} save={save} onClose={() => setPlacing(false)} />}
          </>
        ) : singleDevice ? (
          <>
            <PanelHead
              kicker="Un seul appareil"
              title="L’écran collectif, sur ce téléphone"
              sub="Pose le téléphone face aux joueurs et passe en écran collectif : le village et les annonces s’affichent en plein écran. La partie s’y pilote entièrement, tour par tour : à chaque personnage éveillé, les boutons des noms restent en bas de l’écran pour laisser le décor en plein écran — tu touches le choix du personnage, il s’affiche en grand, puis un second toucher le masque et passe au tour suivant. Tout y est : l’échange de carte du Voleur contre les deux cartes du centre, les trois voisins du Renard, le modèle de l’Enfant Sauvage, les potions de la Sorcière, et le vote complet du jour (comptage des voix, couronne du Maire, +2 du Corbeau, second vote du Juge Bègue, échange de la Servante). Seule exception aux rôles cachés : au tour de la Voyante, le rôle du joueur sondé s’affiche en grand sur l’écran collectif (médaillon + « nom est rôle ») pour qu’elle puisse le lire, puis il disparaît au toucher suivant. Pour revenir ici, il faudra ton code — les joueurs ne peuvent pas fouiller tes écrans."
            />
            <div className="mt-4">
              <PrimaryButton onClick={onOpenCollective}>Passer en écran collectif</PrimaryButton>
            </div>
            <PinSettings />
          </>
        ) : game.options.displayMode === "sans_ecran" ? (
          <PanelHead
            kicker="Sans écran"
            title="Le carnet secret du narrateur"
            sub="Aucune projection : tu annonces tout au village à voix haute, et l’application reste ton carnet secret. Si un écran devient disponible, bascule ci-dessus vers « Avec projection », « Projecteur sur la table » ou « Un seul appareil » — la partie suivra aussitôt."
          />
        ) : (
          <>
            <PanelHead
              kicker="Le vidéoprojecteur"
              title="Piloter la projection"
              sub="Ouvre cette même application sur l’appareil relié au vidéoprojecteur et choisis « Projection » : l’écran se raccroche tout seul à cette partie et la suit en temps quasi réel. Il se pilote aussi directement et entièrement, tour par tour : à chaque personnage éveillé, les boutons des noms restent en bas de la projection pour laisser le décor en plein écran — un clic ou un toucher enregistre le choix du personnage, l’affiche en grand, et le toucher suivant le masque et passe au tour suivant. Tout y est : l’échange de carte du Voleur contre les deux cartes du centre, les trois voisins du Renard, le modèle de l’Enfant Sauvage, les potions de la Sorcière, et le vote complet du jour (comptage des voix, couronne du Maire, +2 du Corbeau, second vote du Juge Bègue, échange de la Servante). Seule exception aux rôles cachés : au tour de la Voyante, le rôle du joueur sondé s’affiche en grand sur la projection (médaillon + « nom est rôle ») pour qu’elle puisse le lire, avant d’être masqué au toucher suivant. Ici, tu peux en plus forcer un décor ou un texte à tout moment, et afficher n’importe quelle image du jeu depuis la galerie ci-dessous."
            />
            <div className="mt-4">
              <PrimaryButton onClick={onOpenProjection}>Ouvrir la projection sur cet écran</PrimaryButton>
            </div>
          </>
        )}
        {!noScreen && (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            // Le focus reste au champ : publier puis ajuster la phrase
            // ne referme pas le clavier entre les deux.
            phraseInputRef.current?.focus();
            pinSave({ sceneText: text, announcement: null, voteReveal: null, manualImage: null });
          }}
        >
          <input
            ref={phraseInputRef}
            aria-label="Texte affiché sur la projection"
            value={text}
            onChange={(e) => setText(truncateUtf16(e.target.value, 300))}
            maxLength={300}
            autoCapitalize="sentences"
            enterKeyHint="send"
            placeholder="Phrase d’ambiance affichée en bas de l’écran…"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          <button type="submit" className="shrink-0 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-[var(--on-accent)]">
            Publier
          </button>
        </form>
        )}
      </section>

      {!noScreen && (
      <section className="panel texture-grain p-5">
        <PanelHead
          kicker="La galerie"
          title="Toutes les images, à afficher quand tu veux"
          sub="Les images projetables sont là, en un seul endroit : les décors du village — jour, nuit, loups, Voyante, Sorcière, aube et vote — et les portraits des 31 personnages. Touche un décor pour régler la scène du village et l’épingler aussitôt en plein écran sur la projection ; touche un portrait pour l’afficher en grande planche gravée. L’image reste jusqu’à ce que tu la retires ; les annonces et les tours de jeu continuent de s’afficher par-dessus. Attention : un portrait projeté se voit de tous — ne l’affiche que lorsque le village peut le regarder. En mode « Projecteur sur la table », la galerie ne s’applique pas : c’est le village vivant qui occupe la table (les annonces, elles, s’y affichent toujours)."
        />
        {(() => {
          const current = galleryImage(game.manualImage);
          return current ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[var(--accent)] bg-[#2b2110] px-3.5 py-3">
              <SafeImage src={current.src} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg bg-[#1d1836] object-cover" />
              <p className="min-w-0 flex-1 text-sm leading-snug text-[#ffe9ad]">
                Sur la projection en ce moment : <strong className="font-display text-[15px]">{current.label}</strong>
              </p>
              <button
                type="button"
                onClick={() => pinSave({ manualImage: null })}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#c9a24b]/60 px-3 py-2 text-sm font-medium text-[#ffe9ad] transition active:scale-[0.97]"
              >
                <X size={15} aria-hidden />
                Retirer
              </button>
            </div>
          ) : (
            <p className="mt-3 flex items-center gap-2 text-sm text-[var(--dim)]">
              <Images size={15} aria-hidden className="shrink-0 text-[var(--accent-hi)]" />
              Aucune image imposée : la projection suit le décor de la partie.
            </p>
          );
        })()}
        <p className="font-sc mb-2 mt-5 text-[13px] uppercase text-[var(--dim)]">Les décors</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {GALLERY_DECORS.map((g) => {
            const scene = DECOR_SCENES[g.id] ?? "day";
            const active = game.manualImage === g.id && game.scene === scene;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={active}
                aria-label={`Afficher sur la projection : ${g.label}`}
                onClick={() =>
                  active
                    ? pinSave({ manualImage: null })
                    : pinSave({ scene, manualImage: g.id })
                }
                className={`group overflow-hidden rounded-xl border text-left transition active:scale-[0.97] ${
                  active
                    ? "border-[var(--accent)] shadow-[0_0_0_1px_var(--accent),0_10px_22px_-10px_rgba(201,162,75,0.7)]"
                    : "border-[var(--border)]"
                }`}
              >
                <span className="relative block aspect-[16/9] overflow-hidden bg-[#1d1836]">
                  <SafeImage src={g.src} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  {active && <span aria-hidden className="absolute inset-0 ring-2 ring-inset ring-[#e3c169]/70" />}
                </span>
                <span className={`font-sc flex items-center gap-1 px-2.5 py-1.5 text-[13px] leading-tight ${active ? "bg-[#2b2110] font-semibold text-[#ffe9ad]" : "bg-[var(--surface-2)] text-[var(--text)]"}`}>
                  {active && <Check size={13} aria-hidden className="shrink-0" />}
                  <span className="min-w-0">{g.label}</span>
                </span>
              </button>
            );
          })}
          {(() => {
            // Le vote, septième décor de l'ancienne grille des scènes : il
            // se joue sur la place du village, le jour — même peinture que
            // le jour, mais la scène « vote ».
            const day = GALLERY_DECORS.find((g) => g.id === "decor:day");
            if (!day) return null;
            const active = game.scene === "vote" && game.manualImage === "decor:day";
            return (
              <button
                key="decor:vote"
                type="button"
                aria-pressed={active}
                aria-label="Afficher sur la projection : le village, le jour du vote"
                onClick={() =>
                  active
                    ? pinSave({ manualImage: null })
                    : pinSave({ scene: "vote", manualImage: "decor:day" })
                }
                className={`group overflow-hidden rounded-xl border text-left transition active:scale-[0.97] ${
                  active
                    ? "border-[var(--accent)] shadow-[0_0_0_1px_var(--accent),0_10px_22px_-10px_rgba(201,162,75,0.7)]"
                    : "border-[var(--border)]"
                }`}
              >
                <span className="relative block aspect-[16/9] overflow-hidden bg-[#1d1836]">
                  <SafeImage src={day.src} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  {active && <span aria-hidden className="absolute inset-0 ring-2 ring-inset ring-[#e3c169]/70" />}
                </span>
                <span className={`font-sc flex items-center gap-1 px-2.5 py-1.5 text-[13px] leading-tight ${active ? "bg-[#2b2110] font-semibold text-[#ffe9ad]" : "bg-[var(--surface-2)] text-[var(--text)]"}`}>
                  {active && <Check size={13} aria-hidden className="shrink-0" />}
                  <span className="min-w-0">Le vote</span>
                </span>
              </button>
            );
          })()}
        </div>
        <p className="font-sc mb-2 mt-5 text-[13px] uppercase text-[var(--dim)]">Les portraits des personnages</p>
        <div className="grid grid-cols-4 gap-2 min-[480px]:grid-cols-6">
          {GALLERY_ROLES.map((g) => {
            const active = game.manualImage === g.id;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={active}
                aria-label={`Afficher sur la projection : portrait de ${g.label}`}
                onClick={() => pinSave({ manualImage: active ? null : g.id })}
                className={`group overflow-hidden rounded-xl border text-left transition active:scale-[0.97] ${
                  active
                    ? "border-[var(--accent)] shadow-[0_0_0_1px_var(--accent),0_10px_22px_-10px_rgba(201,162,75,0.7)]"
                    : "border-[var(--border)]"
                }`}
              >
                <span className="relative block aspect-square overflow-hidden bg-[#1d1836]">
                  <SafeImage src={g.src} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  {active && <span aria-hidden className="absolute inset-0 ring-2 ring-inset ring-[#e3c169]/70" />}
                </span>
                <span className={`flex items-center justify-center gap-0.5 px-1.5 py-1.5 text-center text-[11px] leading-tight ${active ? "bg-[#2b2110] font-semibold text-[#ffe9ad]" : "bg-[var(--surface-2)] text-[var(--text)]"}`}>
                  {active && <Check size={11} aria-hidden className="shrink-0" />}
                  <span className="min-w-0">{g.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
      )}

      {!noScreen && (
      <section className="panel texture-grain p-5">
        <PanelHead
          kicker="Proclamation"
          title="Annonce plein écran"
          sub="Affiche un titre immense sur la projection (révélation, événement spécial…)."
        />
        <div className="mt-3 space-y-2.5">
          <input
            aria-label="Titre de l’annonce"
            value={annTitle}
            onChange={(e) => setAnnTitle(truncateUtf16(e.target.value, 120))}
            maxLength={120}
            autoCapitalize="sentences"
            enterKeyHint="next"
            placeholder="Titre de l’annonce…"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          <textarea
            aria-label="Lignes de l’annonce, une par ligne"
            value={annLines}
            onChange={(e) => setAnnLines(truncateUtf16(e.target.value, 600))}
            rows={3}
            maxLength={600}
            autoCapitalize="sentences"
            placeholder={"Une ligne par phrase…\nPar exemple : Léa a été retrouvée sans vie."}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          <div className="flex flex-wrap gap-2">
            <GhostButton
              disabled={!annTitle.trim()}
              onClick={() =>
                save({
                  ...game,
                  // La proclamation remplace aussi la révélation de
                  // vote encore affichée sur la table, qui la
                  // recouvrirait sinon.
                  voteReveal: null,
                  announcement: {
                    title: annTitle.trim(),
                    // Chaque ligne est limitée à 200 caractères par le
                    // schéma enregistré : sans cette coupe, une ligne
                    // plus longue faisait échouer l'enregistrement en
                    // silence (le champ accepte 600 caractères au total).
                    lines: annLines
                      .split("\n")
                      .map((l) => truncateUtf16(l.trim(), 200))
                      .filter(Boolean)
                      .slice(0, 6),
                    roleId: null,
                  },
                })
              }
            >
              Publier l’annonce
            </GhostButton>
            {game.announcement && (
              <GhostButton onClick={() => save({ ...game, announcement: null, voteReveal: null })}>Retirer l’annonce actuelle</GhostButton>
            )}
          </div>
          {game.announcement && (
            <p className="text-sm text-[var(--dim)]">
              Annonce actuelle : « {game.announcement.title} »
            </p>
          )}
        </div>
      </section>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- sons */

export function SoundsPanel({ active = true }: { active?: boolean }) {
  // Les seuls sons du jeu sont ceux de la projection sur table (les
  // anciennes ambiances synthétisées ont été retirées) : volume,
  // interrupteur partagé avec le bouton haut-parleur de la table et
  // quelques écoutes — choix mémorisés sur l'appareil qui projette.
  const [volume, setVolume] = useState(() => tableSfx.getVolume());
  const changeVolume = (percent: number) => setVolume(tableSfx.setVolume(percent));
  const [tableSounds, setTableSounds] = useState(() => tableSfx.isEnabled());
  const toggleTableSounds = () => setTableSounds(tableSfx.setEnabled(!tableSounds));
  const previewTableSound = (event: TableSoundEvent, wolves?: number) => {
    if (!tableSfx.isEnabled()) setTableSounds(tableSfx.setEnabled(true));
    tableSfx.unlock();
    tableSfx.play(event, { wolves });
  };
  const previewFootsteps = () => {
    if (!tableSfx.isEnabled()) setTableSounds(tableSfx.setEnabled(true));
    tableSfx.unlock();
    tableSfx.previewFootsteps();
  };
  if (!active) return null;
  return (
    <div className="space-y-4">
      <section className="panel texture-grain p-5">
        <PanelHead
          kicker="La boîte à musique"
          title="Sons de la table"
          sub="Sur la projection sur table, chaque événement de la partie a son son — branche le son sur l’enceinte de la pièce."
        />
        <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="table-volume" className="font-sc text-[13px] uppercase text-[var(--dim)]">
              Volume
            </label>
            <span className="font-display text-[16px] text-[var(--accent-hi)]" aria-hidden>
              {volume} %
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {volume === 0 ? (
              <VolumeX size={18} aria-hidden className="shrink-0 text-[var(--dim)]" />
            ) : (
              <Volume2 size={18} aria-hidden className="shrink-0 text-[var(--accent-hi)]" />
            )}
            <input
              id="table-volume"
              aria-label="Volume des sons de la table"
              type="range"
              min={0}
              max={100}
              step={1}
              value={volume}
              aria-valuetext={`${volume} pour cent`}
              onChange={(e) => changeVolume(Number(e.target.value))}
              className="volume-slider min-w-0 flex-1"
            />
          </div>
          <p className="text-[13px] leading-snug text-[var(--dim)]">
            {volume === 0
              ? "Silence : la table ne fait plus aucun son — remonte le volume pour les réentendre."
              : "Baisse-le pour garder les sons de la table en fond, sous ta voix de narrateur. Le réglage reste sur cet appareil."}
          </p>
        </div>
        <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[14px] leading-snug">
              {tableSounds ? "Activés — chaque événement sonne sur la table." : "Coupés — la table reste muette."}
            </p>
            <button
              type="button"
              aria-pressed={tableSounds}
              aria-label={tableSounds ? "Couper les sons de la table" : "Activer les sons de la table"}
              onClick={toggleTableSounds}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition active:scale-[0.97] ${
                tableSounds
                  ? "border-[var(--accent)] bg-[#2b2110] text-[#ffe9ad]"
                  : "border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              {tableSounds ? <Volume2 size={19} aria-hidden /> : <VolumeX size={19} aria-hidden />}
            </button>
          </div>
          <p className="mt-1.5 text-[13px] leading-snug text-[var(--dim)]">
            Oiseaux le jour, grillons la nuit, pas sur le gravier dès qu’un personnage marche —
            villageois en balade, rôle qui sort ou rentre, loups plus lourds — signature de chaque
            rôle, aube, vote, victoires. Les choix secrets ne font aucun son distinct : potion de vie
            ou de mort, verdict du Renard, camp du Chien-Loup… En revanche, un loup seul a le bruit
            d’un seul loup et plusieurs loups sortis celui de la meute : le village les yeux fermés
            peut donc entendre s’il n’en reste qu’un. Le premier toucher sur la table démarre le son.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <GhostButton onClick={() => previewTableSound("loups-designate", 2)}>Écouter les loups</GhostButton>
            <GhostButton onClick={() => previewTableSound("loups-designate", 1)}>Un loup seul</GhostButton>
            <GhostButton onClick={previewFootsteps}>Pas dans le village</GhostButton>
            <GhostButton onClick={() => previewTableSound("voyante-reveal")}>La Voyante</GhostButton>
            <GhostButton onClick={() => previewTableSound("sorciere-wake")}>La Sorcière</GhostButton>
            <GhostButton onClick={() => previewTableSound("dawn-peaceful")}>L’aube</GhostButton>
            <GhostButton onClick={() => previewTableSound("vote-start")}>Le vote</GhostButton>
            <GhostButton onClick={() => previewTableSound("victory-village")}>Victoire du village</GhostButton>
            <GhostButton danger onClick={() => tableSfx.hush()}>
              Tout arrêter
            </GhostButton>
          </div>
          <p className="mt-3 text-[12px] leading-snug text-[var(--dim)]">
            Enregistrements libres de droits : banque BigSoundBank / LaSonotheque (CC0), hurlements
            de meute du domaine public (U.S. Fish and Wildlife Service, via Wikimedia Commons) et
            loup solitaire CC0 (betchkal, via Freesound), complétés par des sons synthétisés par
            l’appareil.
          </p>
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------------- journal */

export function JournalPanel({ game, save, active = true }: { game: GameState; save: Save; active?: boolean }) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  // Recherche locale à l'écran (rien n'est enregistré dans la partie) :
  // en longue partie, retrouver « potion », un prénom ou « infecté » sans
  // relire des centaines d'entrées — accents facultatifs, comme partout.
  const [query, setQuery] = useState("");
  // Partie très longue : le journal peut compter jusqu'à 1200 entrées,
  // toutes les rendre d'un coup rendait le défilement pâteux sur le
  // téléphone. On affiche les plus récentes par tranches de 100 ; la
  // recherche, elle, porte toujours sur tout le journal.
  const [visibleCount, setVisibleCount] = useState(100);
  // Correction d'une note du narrateur (les siennes seulement, voir
  // isNarratorNote) : brouillon local, rien n'est enregistré avant
  // validation, Échap ou Annuler abandonnent sans toucher l'original.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const entries = [...game.journal].reverse();
  const filtering = query.trim().length > 0;
  const shown = filtering ? entries.filter((entry) => matchesSearch(query, entry.text)) : entries;
  const visible = shown.slice(0, visibleCount);
  if (!active) return null;

  const NOTE_MAX = 2000;
  const submitNote = () => {
    // Notes en série : le focus revient au champ dans le même geste,
    // le clavier reste ouvert d'une note à l'autre.
    noteInputRef.current?.focus();
    if (!note.trim()) {
      setNoteError("Écris d’abord ta note, puis touche « Noter ».");
      return;
    }
    setNoteError("");
    save({ ...game, journal: narratorNoteJournal(game, note.trim()) });
    setNote("");
    setVisibleCount((count) => Math.max(count, 100));
  };

  return (
    <section className="panel texture-grain p-5">
      <PanelHead
        kicker="Chronique"
        title="Journal du narrateur"
        sub="Tout ce que la partie doit retenir : morts, potions, secrets notés à la main. Tes notes se corrigent et se suppriment ; les entrées du jeu, elles, restent."
      />
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submitNote();
        }}
      >
        <input
          ref={noteInputRef}
          aria-label="Nouvelle note au journal"
          value={note}
          onChange={(e) => {
            // Plafond d'enregistrement d'une entrée : 2000 caractères.
            // Au-delà, la coupe est dite, jamais silencieuse.
            if (e.target.value.length > NOTE_MAX) {
              setNoteError(`Note coupée à ${NOTE_MAX} caractères : c’est le plafond d’une entrée du journal.`);
            } else if (noteError) {
              setNoteError("");
            }
            setNote(truncateUtf16(e.target.value, NOTE_MAX));
          }}
          autoCapitalize="sentences"
          enterKeyHint="send"
          placeholder="Ajouter une note…"
          className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-[var(--text)] placeholder:text-[var(--dim)]"
        />
        <button type="submit" className="shrink-0 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-[var(--on-accent)]">
          Noter
        </button>
      </form>
      {noteError && (
        <p role="alert" className="mt-2 text-sm text-[#eec27a]">
          {noteError}
        </p>
      )}
      {note.length >= NOTE_MAX - 200 && (
        <p className="mt-1.5 text-right text-[12.5px] text-[var(--dim)]" role="status">
          {note.length} / {NOTE_MAX} caractères
        </p>
      )}
      {entries.length > 0 && (
        <div className="mt-3">
          <label className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-1">
            <Search size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="sr-only">Rechercher dans le journal</span>
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleCount(100);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                  setVisibleCount(100);
                }
              }}
              placeholder="Rechercher : potion, un prénom, infecté…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none"
            />
            {filtering && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setVisibleCount(100);
                  // Le bouton disparaît avec la recherche effacée :
                  // rendre le focus au champ plutôt qu'au corps de la
                  // page, clavier refermé.
                  searchInputRef.current?.focus();
                }}
                aria-label="Effacer la recherche du journal"
                className="flex min-w-11 shrink-0 items-center justify-center rounded-lg p-1.5 text-[var(--dim)] transition active:scale-95"
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </label>
          {filtering && (
            <p className="font-sc mt-2 px-1 text-[12px] uppercase text-[var(--dim)]" role="status">
              {shown.length} entrée{shown.length > 1 ? "s" : ""} sur {entries.length}
            </p>
          )}
        </div>
      )}
      {entries.length === 0 ? (
        <p className="font-display mt-5 text-[16px] italic text-[var(--dim)]">Le journal est encore vierge — la première page attend son encre.</p>
      ) : shown.length === 0 ? (
        <p className="font-display mt-5 text-[16px] italic text-[var(--dim)]">
          Aucune entrée ne correspond à « {query.trim()} ».{" "}
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setVisibleCount(100);
            }}
            className="text-[var(--accent-hi)] underline underline-offset-4"
          >
            Effacer la recherche
          </button>
        </p>
      ) : (
        <>
          <ul className="selectable-text mt-4">
            {visible.map((entry, i) => {
              const ownNote = isNarratorNote(entry);
              const editing = editingId === entry.id;
              const confirmingDelete = confirmDeleteId === entry.id;
              return (
                <li key={entry.id} className={`flex gap-3 py-2.5 text-[15px] ${i > 0 ? "border-t border-dashed border-[var(--border)]" : ""}`}>
                  <span className="font-sc shrink-0 pt-0.5 text-[11.5px] uppercase text-[var(--accent-hi)]">
                    {entry.round > 0 ? `Tour ${entry.round}` : "Début"}
                  </span>
                  <span className="min-w-0 flex-1">
                    {editing ? (
                      <span className="block">
                        <textarea
                          aria-label="Corriger cette note"
                          value={editDraft}
                          autoFocus
                          rows={3}
                          onChange={(e) => setEditDraft(truncateUtf16(e.target.value, NOTE_MAX))}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              e.preventDefault();
                              setEditingId(null);
                            }
                          }}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-[15px] leading-relaxed text-[var(--text)]"
                        />
                        <span className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={!editDraft.trim()}
                            onClick={() => {
                              save({
                                ...game,
                                journal: game.journal.map((x) =>
                                  x.id === entry.id ? { ...x, text: editDraft.trim() } : x,
                                ),
                              });
                              setEditingId(null);
                            }}
                            className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-35"
                          >
                            Valider la correction
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-sm"
                          >
                            Annuler
                          </button>
                        </span>
                      </span>
                    ) : (
                      <>
                        <span className="block leading-relaxed text-[#ddd3b8] [overflow-wrap:anywhere]">{entry.text}</span>
                        {ownNote &&
                          (confirmingDelete ? (
                            <span className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                              <span className="text-[#e8a49b]">Supprimer cette note ?</span>
                              <button
                                type="button"
                                onClick={() => {
                                  save({ ...game, journal: game.journal.filter((x) => x.id !== entry.id) });
                                  setConfirmDeleteId(null);
                                }}
                                className="rounded-lg border border-[var(--blood)] px-3 py-1.5 text-sm text-[#e88a80]"
                              >
                                Oui, supprimer
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                              >
                                Garder
                              </button>
                            </span>
                          ) : (
                            <span className="mt-1 flex flex-wrap gap-1">
                              <button
                                type="button"
                                aria-label={`Corriger cette note : ${entry.text}`}
                                onClick={() => {
                                  setEditingId(entry.id);
                                  setEditDraft(entry.text);
                                  setConfirmDeleteId(null);
                                }}
                                className="rounded-lg px-2.5 py-1.5 text-[13px] text-[var(--dim)] transition hover:text-[var(--accent-hi)]"
                              >
                                Corriger
                              </button>
                              <button
                                type="button"
                                aria-label={`Supprimer cette note : ${entry.text}`}
                                onClick={() => {
                                  setConfirmDeleteId(entry.id);
                                  setEditingId(null);
                                }}
                                className="rounded-lg px-2.5 py-1.5 text-[13px] text-[var(--dim)] transition hover:text-[#e88a80]"
                              >
                                Supprimer
                              </button>
                            </span>
                          ))}
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {shown.length > visible.length && (
            <div className="mt-4 text-center">
              <GhostButton onClick={() => setVisibleCount((count) => count + 100)}>
                Afficher les entrées plus anciennes ({visible.length} sur {shown.length})
              </GhostButton>
            </div>
          )}
        </>
      )}
    </section>
  );
}
