// The living game: night steps, dawn resolution, hunter shot, mayor
// succession, day debate and vote, game over. The narrator validates every
// transition; the helpers only apply what the rules imply.

import { useEffect, useState } from "react";
import { Check, Crown, Eye, EyeOff, Minus, Pencil, Plus, RotateCcw, Shield, Sunrise } from "lucide-react";
import type { GameState } from "./game";
import {
aliveCounts,
aliveRolePowerHolders,
applyDeaths,
borrowedPassiveNote,
comedienBorrowNote,
comedienStepNote,
bearGrowlPlayers,
canJudgeDemandSecondVote,
checkWinner,
cupidonCanLink,
cupidonLinkState,
livingLovers,
deathSideEffectLines,
elderKilledByVillage,
enfantBascule,
emptyNight,
fluteCandidates,
fluteTurnDone,
foxTrioCentre,
gitaneCardsOf,
isMayorSuccessorEligible,
idiotGraceLabel,
isWolfRole,
journal,
neighbourTrioPartners,
nightSteps,
nightWithGmlVictim,
nightWithWolfVictim,
pendingHunterQueue,
pendingKnightQueue,
playerHasRolePower,
resolveNight,
restartGameState,
restoredComedienCards,
roleOf,
vanishedNightStep,
witchPoisonWastedReason,
witchSaveWastedReason,
ROLE_MAP,
winnerLabel,
type NightStep,
} from "./game";
import { GhostButton, PlayerChip, PlayerNamesEditor, PlayerPicker, PrimaryButton, StepCard, useRovingTabIndex } from "./ui";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";
import { useDisarmOnHide } from "./lifecycle";
import {
clearHunterDraft,
clearVoteDraft,
loadHunterDraft,
loadServanteDraft,
loadVoteDraft,
saveHunterDraft,
usePersistedServanteDraft,
useVoteDraftSync,
voteCountCheck,
} from "./voteDraft";
import { RoleMedallion, RolePortrait } from "./icons";
import { pluralFr, truncateUtf16 } from "./text";

type Save = (next: GameState) => void;

/* ------------------------------------------------------------------ flow */

/**
 * L'annonce de révélation qui doit survivre à l'enchaînement : celle du
 * vote (« Le village a tranché » — éliminé révélé, Idiot gracié,
 * Servante sans révélation de la carte du mort) et celle du tir du
 * Chasseur. Sans cela, l'enchaînement vers la nuit, les débats ou le
 * second vote l'effaçait dans la même transition qui la composait.
 * Pour le vote, voteReveal porte en plus la page de l'éliminé sur
 * l'écran public (table, projection classique, écran collectif),
 * tenue jusqu'au « Suivant » qui masque page et annonce ensemble ;
 * l'annonce reste derrière pour le téléphone du narrateur et une
 * bascule de mode en pleine révélation. Elle se masque aussi à l'avancement
 * de l'étape de nuit (goToStepState), à l'ouverture du vote, ou par
 * le bouton « Masquer » du téléphone du narrateur.
 */
export function isRevealAnnouncement(state: GameState): boolean {
  const title = state.announcement?.title;
  return (
    title === "Le village a tranché" ||
    title === "Le Chasseur a tiré !" ||
    title === "Le Chasseur renonce à tirer"
  );
}

function keepRevealAnnouncement(state: GameState): GameState["announcement"] {
  return isRevealAnnouncement(state) ? state.announcement : null;
}

export function startNight(state: GameState, round: number): GameState {
  // Les loups contaminés par la rouille du Chevalier meurent au début de
  // la nuit, avant les étapes : ils ne participent pas à cette nuit, et
  // leurs morts seront annoncées à l'aube. Deux Chevaliers dévorés la
  // même nuit (carte prise par le Voleur) peuvent avoir contaminé deux
  // loups différents : toute la file meurt, en une seule résolution
  // (morts en chaîne comprises, ex. amoureux). Un loup contaminé déjà
  // mort avant cette nuit (ex. éliminé au vote) ne produit aucune mort.
  // La journée est finie : les joueurs privés de vote par le Bouc
  // Émissaire retrouvent leur voix pour le lendemain, et celui qu'il
  // avait désigné pour voter double redevient un votant ordinaire.
  // Le pouvoir emprunté par le Comédien vaut jusqu'à la nuit suivante :
  // il s'éteint à la tombée de cette nuit, avant même les morts de
  // rouille — un Comédien-Chasseur de la veille ne tire plus.
  let base: GameState = { ...state, round, crowTargetId: null, rustDeathIds: [], noVoteIds: [], doubleVoteId: null, comedienBorrowedRoleId: null };
  // L'Ange qui a survécu au premier tour devient un Simple Villageois.
  if (round >= 2 && base.players.some((p) => p.alive && p.roleId === "ange")) {
    base = {
      ...base,
      players: base.players.map((p) => (p.alive && p.roleId === "ange" ? { ...p, roleId: "villageois" } : p)),
      journal: journal(base, "L’Ange a survécu au premier tour : il devient un Simple Villageois."),
    };
  }
  const knightQueue = pendingKnightQueue(base);
  if (knightQueue.length > 0) {
    const applied = applyDeaths(
      base,
      knightQueue.map((playerId) => ({ playerId, cause: "Emporté par la rouille du Chevalier" })),
    );
    base = {
      ...applied.state,
      pendingKnightWolfId: null,
      pendingKnightWolfIds: [],
      rustDeathIds: applied.deaths.map((d) => d.playerId),
    };
    // Le modèle de l'Enfant Sauvage peut être le loup emporté par la
    // rouille : la bascule a lieu dès cette tombée de nuit, pour que
    // l'Enfant se réveille avec la meute cette nuit même — pas à
    // l'aube suivante, une nuit trop tard. Journal du narrateur
    // seulement : rien n'est révélé au village.
    const basculeRouille = enfantBascule(base);
    if (basculeRouille.changed) {
      base = {
        ...basculeRouille.state,
        journal: journal(
          basculeRouille.state,
          "Le modèle de l’Enfant Sauvage est mort de la rouille du Chevalier : l’Enfant Sauvage devient secrètement un Loup-Garou dès cette nuit (secret du narrateur).",
        ),
      };
    }
  }
  const steps = nightSteps(base);
  const first = steps[0];
  return {
    ...base,
    phase: "night",
    night: emptyNight(),
    nightStepIndex: 0,
    nightStepKey: first?.key ?? null,
    comedienBorrowedRoleId: null,
    // La nuit vient de tomber : sur la table, tous les villageois sont
    // d'abord chez eux ; le premier rôle ne sort qu'au « Suivant » suivant.
    nightfallAllHomePending: true,
    // Plan figé de cette nuit, pour le compteur et le fil d'étapes du
    // narrateur (affichage seulement ; la navigation suit nightSteps).
    nightStepPlan: steps.map((s) => ({ key: s.key, title: s.title })),
    lastNightDeaths: [],
    // La révélation du vote qui vient d'avoir lieu reste affichée
    // jusqu'à l'avancement de la première étape ; voteReveal la montre
    // en page sur l'écran public, l'annonce reste derrière.
    announcement: keepRevealAnnouncement(base),
    // Une page de révélation encore affichée s'efface quand la nuit
    // commence depuis un autre écran ; quand c'est le vote qui
    // enchaîne ici, elle est reposée après coup, par-dessus.
    voteReveal: null,
    scene: first?.scene ?? "night",
    sceneText: first?.call ?? "Le village s’endort…",
  };
}

export function gameOver(state: GameState, winner: NonNullable<GameState["winner"]>): GameState {
  const flavors: Record<string, string> = {
    village: "Le soleil se lève sur un village enfin apaisé. Les loups ont été démasqués.",
    loups: "La lune règne désormais sans partage sur Thiercelieux…",
    amoureux: "Contre tout le village, leur amour a triomphé.",
    ange: "Éliminé dès le premier tour, l’Ange remporte la partie, comme il l’espérait.",
    joueur_de_flute: "Tous les villageois dansent désormais au son de la flûte…",
    loup_blanc: "Seul sous la lune, le Loup-Garou Blanc contemple un village vide.",
    sectaire: "Le groupe détesté a disparu : le Sectaire savoure sa victoire en silence.",
    aucun: "Plus une âme ne respire à Thiercelieux. La nuit a tout emporté.",
  };
  // Les victoires solitaires (et celle des Amoureux, enfants de Cupidon)
  // portent le portrait peint du rôle sur l'annonce projetée.
  const portraitByWinner: Record<string, string> = {
    ange: "ange",
    sectaire: "sectaire",
    loup_blanc: "loup_blanc",
    joueur_de_flute: "joueur_de_flute",
    amoureux: "cupidon",
  };
  // Quand c'est le vote (ou le tir du Chasseur) qui termine la partie,
  // sa révélation fait partie du verdict : sans cela, le dernier loup
  // condamné, l'Ange du premier vote ou la victime du tir n'étaient
  // révélés que sur la table (voteReveal), jamais sur la projection
  // classique ni l'écran collectif, où le verdict écrasait l'annonce
  // dans la même transition. L'annonce d'aube, elle, a déjà été
  // affichée pendant la phase d'aube : elle ne se répète pas ici.
  const revealLines = isRevealAnnouncement(state) ? (state.announcement?.lines ?? []) : [];
  return {
    ...state,
    phase: "game_over",
    // Le verdict prend la place d'une éventuelle révélation de vote
    // encore affichée sur la table (sauf quand c'est ce vote même qui
    // termine la partie : voteEliminationState la repose après coup,
    // par-dessus, et le « Suivant » suivant découvre ce verdict).
    voteReveal: null,
    winner,
    scene: winner === "loups" ? "victory_wolves" : "victory_village",
    sceneText: flavors[winner] ?? "",
    announcement: {
      title: winnerLabel(winner),
      lines: [...revealLines, flavors[winner] ?? ""],
      roleId: portraitByWinner[winner] ?? null,
    },
    journal: journal(state, `Fin de partie : ${winnerLabel(winner)}.`),
  };
}

/** L'Ange éliminé dès la première nuit (dévoration, poison, chagrin) :
 *  sa victoire passe avant le tir du Chasseur en attente et avant la
 *  succession du Maire, comme au vote et en correction manuelle — la
 *  partie est finie, ni tir ni successeur ne peuvent la changer. */
export function dawnAngeWins(state: GameState): boolean {
  return (
    state.round === 1 &&
    state.chainFrom === "dawn" &&
    state.lastNightDeaths.some((id) => {
      const p = state.players.find((x) => x.id === id);
      return p ? playerHasRolePower(state, p, "ange") : false;
    })
  );
}

/** La partie va se terminer au prochain enchaînement (Ange de la
 *  première nuit, ou vainqueur déjà déterminé) sans tir de Chasseur en
 *  attente pour la changer : les boutons d'aube disent alors
 *  « Continuer », pas « Succession du Maire » ni « Ouvrir les débats ». */
export function continueFlowEndsGame(state: GameState): boolean {
  if (pendingHunterQueue(state).length > 0 && state.players.some((p) => p.alive)) {
    return dawnAngeWins(state);
  }
  return dawnAngeWins(state) || checkWinner(state) !== null;
}

/** After deaths have been applied: Ange, hunter shot, victory, mayor succession, or the fallback phase. */
export function continueFlow(state: GameState, fallback: "debate" | "night"): GameState {
  // Enchaîner depuis un autre écran (tir du Chasseur, succession, aube…)
  // retire la révélation de vote encore affichée sur la table : le
  // village est passé à autre chose. Quand c'est le vote de la table qui
  // enchaîne ici, la révélation est reposée après coup, par-dessus.
  state = { ...state, voteReveal: null };
  // Plus aucun vivant : ni tir du Chasseur (aucune cible) ni succession
  // du Maire (aucun successeur) ne doivent bloquer la partie sur un
  // écran sans issue — elle se termine, sauf victoire de l'Ange éliminé
  // dès la première nuit, qui garde la priorité.
  if (!state.players.some((p) => p.alive)) {
    if (dawnAngeWins(state)) return gameOver(state, "ange");
    return gameOver(state, "aucun");
  }
  // L'Ange éliminé dès la première nuit gagne avant tout enchaînement,
  // tir du Chasseur compris : même précédence qu'au vote et en
  // correction manuelle, sinon le Chasseur mort la même nuit tirait
  // encore alors que la partie était déjà gagnée par l'Ange.
  if (dawnAngeWins(state)) return gameOver(state, "ange");
  // Les tirs de Chasseur ensuite, un par un dans l'ordre des morts :
  // tant que la file n'est pas vide, l'écran de tir se rouvre pour le
  // suivant (pendingHunterId est promu en tête de file). Le tir peut
  // encore changer le vainqueur, il passe donc avant le verdict.
  const hunterQueue = pendingHunterQueue(state);
  if (hunterQueue.length > 0) {
    return { ...state, pendingHunterIds: hunterQueue, pendingHunterId: hunterQueue[0] ?? null, phase: "hunter_shot" };
  }
  // Le verdict avant la succession : si la partie est terminée (dernier
  // loup tombé, parité, charme complet…), désigner un successeur au
  // Maire mort la même nuit ou au même vote ne sert à rien et retardait
  // l'annonce du vainqueur derrière un écran sans objet. La succession
  // ne s'ouvre que si la partie continue — y compris avant un second
  // vote du Juge Bègue, où le nouveau Maire doit pouvoir trancher.
  const winner = checkWinner(state);
  if (winner) return gameOver(state, winner);
  if (state.pendingMayorDeath) return { ...state, phase: "mayor_succession" };
  // Vote interrompu par une correction manuelle (Maire ou Chasseur
  // éliminé en plein comptage du second vote, condamné réanimé
  // pendant le tir ou la succession) : on revient au vote interrompu
  // au lieu d'enchaîner vers la nuit comme si le vote avait eu lieu.
  // Un second vote du Juge encore en attente est alors celui qu'on
  // ouvre — il se consomme ici, comme dans l'enchaînement ordinaire.
  if (state.chainFrom === "vote_resume") {
    return {
      ...state,
      chainFrom: "vote",
      secondVotePending: false,
      phase: "day_vote",
      scene: "vote",
      sceneText: state.secondVotePending
        ? "Le Juge Bègue exige un second vote. Le village revote, sans débattre."
        : "Le village reprend le vote interrompu. Qui sera condamné ?",
      announcement: keepRevealAnnouncement(state),
    };
  }
  // Le Juge Bègue a exigé un second vote : on revote sans repasser par les débats.
  if (fallback === "night" && state.secondVotePending) {
    return {
      ...state,
      secondVotePending: false,
      phase: "day_vote",
      scene: "vote",
      sceneText: "Le Juge Bègue exige un second vote. Le village revote, sans débattre.",
      // La page de la première élimination reste affichée devant le
      // second vote, jusqu'au « Suivant » de l'écran public.
      announcement: keepRevealAnnouncement(state),
    };
  }
  if (fallback === "debate") {
    return {
      ...state,
      phase: "day_debate",
      scene: "day",
      // Le tir du Chasseur de l'aube révèle sa victime pendant les
      // débats ; l'annonce de l'aube, elle, a fait son temps.
      announcement: keepRevealAnnouncement(state),
      sceneText: "Le village débat : qui sont les loups ?",
    };
  }
  return startNight(state, state.round + 1);
}

export function deathLines(state: GameState, deaths: { playerId: string }[]): string[] {
  return deaths.map((d) => {
    const p = state.players.find((x) => x.id === d.playerId);
    if (!p) return "";
    const role = roleOf(p);
    // Formulation sans accord de genre : le prénom ne dit pas si le
    // joueur est « retrouvé » ou « retrouvée ».
    return state.options.revealRoleOnDeath && role
      ? `On a retrouvé ${p.name} sans vie. C’était : ${role.name}.`
      : `On a retrouvé ${p.name} sans vie.`;
  });
}

/* ------------------------------------------------------------------ night */

/** Moves the night to step `index`, pointing the projected scene at it. */
export function goToStepState(state: GameState, index: number): GameState {
  const s = nightSteps(state)[index];
  if (!s) return state;
  return {
    ...state,
    nightStepIndex: index,
    nightStepKey: s.key,
    // Le temps vide de la table (« tous chez eux » à la première étape,
    // « personne dehors » entre deux rôles) ne survit qu'en restant sur
    // la première étape sans bouger : avancer — ou revenir — depuis le
    // téléphone ou la projection classique le lève, pour que la table
    // ne reste jamais bloquée dessus, et revenir à la première étape ne
    // le rouvre pas une fois levé. La table, elle, repose le drapeau
    // après coup quand son « Suivant » entre dans le temps vide, et le
    // retire quand elle en sort.
    nightfallAllHomePending:
      index === 0 && state.nightStepIndex === 0 ? state.nightfallAllHomePending : false,
    // Avancer la nuit depuis un autre écran retire aussi la révélation
    // de vote encore affichée sur la table, et l'annonce de révélation
    // du vote sur le téléphone et la projection classique.
    voteReveal: null,
    announcement: null,
    scene: s.scene,
    sceneText: s.call,
  };
}

/**
 * Le tour du Voleur (première nuit) : il garde sa carte (`newRoleId` null)
 * ou l'échange contre l'une des deux cartes non distribuées. Sa propre
 * carte rejoint alors le centre à la place de celle qu'il a prise. Si les
 * deux cartes du centre sont des Loups-Garous, l'échange est obligatoire
 * (le garde-fou vit dans les interfaces). Partagé entre l'écran du
 * narrateur et la projection, pour que les deux surfaces appliquent
 * exactement la même règle.
 */
export function voleurExchangeState(
  game: GameState,
  newRoleId: string | null,
  actorRoleId: "voleur" | "comedien" = "voleur",
): GameState {
  // Le vrai Voleur, ou le Comédien qui a emprunté le Voleur cette nuit :
  // l'échange est personnel, chacun échange sa propre carte.
  const thief = game.players.find((p) => p.roleId === actorRoleId);
  if (!thief) return game;
  const borrowed = actorRoleId === "comedien";
  // Garde-fous du moteur, pas seulement des boutons : deux Loups au
  // centre rendent l'échange obligatoire (refus impossible, même
  // depuis un écran resté sur un ancien état), et on ne prend qu'une
  // carte réellement posée au centre.
  const bothWolves =
    game.voleurCards.length === 2 && game.voleurCards.every((c) => ROLE_MAP[c]?.camp === "loups");
  if (!newRoleId && bothWolves) return game;
  if (newRoleId && !game.voleurCards.includes(newRoleId)) return game;
  if (!newRoleId) {
    return {
      ...game,
      // L'emprunt du Voleur est consommé par ce choix, échange ou non.
      comedienBorrowedRoleId: borrowed ? null : game.comedienBorrowedRoleId,
      journal: journal(
        game,
        borrowed
          ? `${thief.name} (Comédien, Voleur emprunté) garde sa carte de Comédien.`
          : `${thief.name} (Voleur) garde sa carte.`,
      ),
    };
  }
  const takenName = ROLE_MAP[newRoleId]?.name ?? newRoleId;
  // Une seule carte change de main : si les deux cartes du centre sont
  // identiques (deux Loups-Garous, deux Simple Villageois), l'autre
  // reste au centre — elle ne devient pas, elle aussi, la carte du
  // Voleur.
  let swapped = false;
  const voleurCards = game.voleurCards.map((c) => {
    if (!swapped && c === newRoleId) {
      swapped = true;
      return actorRoleId;
    }
    return c;
  });
  return {
    ...game,
    players: game.players.map((p) => (p.id === thief.id ? { ...p, roleId: newRoleId } : p)),
    voleurCards,
    comedienBorrowedRoleId: borrowed ? null : game.comedienBorrowedRoleId,
    journal: journal(
      game,
      borrowed
        ? `${thief.name} (Comédien, Voleur emprunté) échange sa carte de Comédien contre ${takenName} (secret du narrateur).`
        : `${thief.name} (Voleur) échange sa carte contre ${takenName} (secret du narrateur).`,
    ),
  };
}

/** Resolves the recorded night into the dawn state (deaths, journal, announcement). */
export function dawnFromNight(game: GameState): GameState {
  const resolved = resolveNight(game);
  let s = resolved.state;
  const bascule = enfantBascule(s);
  s = bascule.state;
  const lines: string[] = [];
  if (bascule.changed) {
    lines.push("Le modèle de l’Enfant Sauvage est mort cette nuit : l’Enfant Sauvage devient secrètement un Loup-Garou (secret du narrateur).");
  }
  // Le loup emporté par la rouille au début de la nuit est révélé ce matin.
  // rustDeathIds porte toute la chaîne de la résolution : le loup
  // contaminé, mais aussi son amoureux mort de chagrin — chacun est
  // nommé selon sa vraie cause (deathCause dans l'état résolu), pas
  // tous « victimes de la rouille ».
  const rustDeaths = game.rustDeathIds
    .map((id) => s.players.find((x) => x.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  rustDeaths.forEach((p) => {
    lines.push(
      p.deathCause?.includes("rouille")
        ? `On a retrouvé ${p.name} sans vie au petit matin — victime de la rouille du Chevalier.`
        : `${p.name} meurt de chagrin.`,
    );
  });
  resolved.deaths.forEach((d) => {
    const p = s.players.find((x) => x.id === d.playerId);
    if (p) lines.push(`Mort de ${p.name} cette nuit — ${d.cause}.`);
  });
  const savedId = game.night.witchSavedVictimId ?? (game.night.witchSaved ? game.night.wolfVictimId : null);
  // La ligne n'apparaît que si la potion a réellement été consommée cette
  // nuit (le sauvetage a empêché une mort) — pas pour un sauvetage inutile.
  if (savedId && resolved.state.witchLifeUsed && !game.witchLifeUsed) {
    // La survie se vérifie dans l'état résolu : si la victime est morte
    // malgré tout cette nuit, la ligne de sauvetage ne doit pas apparaître.
    const v = resolved.state.players.find((p) => p.id === savedId);
    if (v && v.alive) lines.push(`La Sorcière a utilisé sa potion de vie pour sauver ${v.name}.`);
  }
  if (game.night.guardTargetId && game.night.guardTargetId === game.night.wolfVictimId) {
    const v = game.players.find((p) => p.id === game.night.wolfVictimId);
    if (v && resolved.state.infectUsed && !game.infectUsed) {
      lines.push(`Le Salvateur protégeait ${v.name}, mais sa protection ne protège pas de l’infection : l’Infect Père des Loups l’a infecté malgré tout.`);
    } else if (v) {
      lines.push(`Le Salvateur protégeait ${v.name}, la victime des loups.`);
    }
  }
  if (
    savedId &&
    resolved.state.witchLifeUsed &&
    !game.witchLifeUsed &&
    game.players.some((p) => p.id === savedId && playerHasRolePower(game, p, "ancien"))
  ) {
    lines.push("Soigné par la potion de vie, l’Ancien récupère une vie : il survivra de nouveau à une première attaque des loups.");
  }
  if (game.night.infect && game.night.wolfVictimId) {
    const v = s.players.find((p) => p.id === game.night.wolfVictimId);
    if (v && resolved.state.infectUsed && !game.infectUsed) {
      lines.push(`L’Infect Père des Loups a infecté ${v.name} : il devient secrètement un Simple Loup-Garou (secret du narrateur — rien n’est révélé au village). Si ${v.name} avait un pouvoir nocturne, le meneur le réveille aussi pour l’utiliser : l’application ne modélise pas un joueur à double rôle, le narrateur le gère ici, au journal.`);
    }
  }
  if (game.night.foxLostPower) lines.push("Le Renard n’a flairé aucun loup : il perd son pouvoir.");
  // Survie proclamée seulement si le détenteur du pouvoir Ancien est
  // vivant dans l'état résolu : empoisonné la même nuit ou mort de
  // chagrin, la ligne contredirait l'annonce de sa mort. La survie
  // interne (ancienSurvived consommé) reste inchangée.
  const ancienHolderAlive = s.players.some(
    (p) => p.alive && playerHasRolePower(s, p, "ancien"),
  );
  if (resolved.state.ancienSurvived && !game.ancienSurvived && ancienHolderAlive) {
    lines.push("L’Ancien a survécu à la première attaque des loups.");
  }
  deathSideEffectLines(s, resolved.deaths).forEach((t) => lines.push(t));
  if (elderKilledByVillage(s, resolved.deaths)) {
    s = { ...s, villagePowersLost: true };
  }
  // Ordre de la journée (page « LES TOURS DE JEU ») : révélation des
  // victimes, puis grognement de l'Ours, puis le Spirite désigné par la
  // Gitane — le journal suit le même enchaînement.
  // Montreur d'Ours : il ne s'est pas réveillé la nuit ; au réveil du
  // village, si un loup vivant voisine avec lui, son ours grogne.
  // Une seule ligne de grognement, même si deux Montreurs (vrai +
  // Comédien emprunté, carte du Voleur) ont un loup voisin : le
  // journal et l'annonce ne doivent pas répéter la même phrase.
  const bearLines: string[] =
    bearGrowlPlayers(s).length > 0
      ? ["L’ours du Montreur d’Ours grogne — grrrr : un Loup-Garou est parmi ses voisins."]
      : [];
  bearLines.forEach((t) => lines.push(t));
  // Le Spirite désigné par la Gitane pose sa question au premier éliminé.
  const spirite = game.night.spiriteId ? s.players.find((p) => p.id === game.night.spiriteId) : null;
  if (spirite && spirite.alive) {
    lines.push(`Le Spirite (${spirite.name}) pose sa question au premier éliminé, qui répond par oui ou par non.`);
  }
  lines.forEach((t) => {
    s = { ...s, journal: journal(s, t) };
  });
  const allDeathIds = [...game.rustDeathIds, ...resolved.deaths.map((d) => d.playerId)];
  // L'annonce publique de l'aube : la victime de la rouille est nommée
  // comme telle (c'est le moment projeté du Chevalier), la survie de
  // l'Ancien est proclamée sans le nommer, et sa chute par le poison
  // emporte publiquement les pouvoirs du village quand les rôles sont
  // révélés à la mort.
  const rustLines = rustDeaths.map((p) => {
    const role = roleOf(p);
    if (!p.deathCause?.includes("rouille")) {
      // L'amoureux du loup contaminé, mort de chagrin en chaîne : même
      // formulation que les morts en chaîne du vote, rôle révélé
      // selon l'option comme avant.
      return s.options.revealRoleOnDeath && role
        ? `${p.name} meurt de chagrin. C’était : ${role.name}.`
        : `${p.name} meurt de chagrin.`;
    }
    return s.options.revealRoleOnDeath && role
      ? `On a retrouvé ${p.name} sans vie — victime de la rouille du Chevalier. C’était : ${role.name}.`
      : `On a retrouvé ${p.name} sans vie — victime de la rouille du Chevalier.`;
  });
  const ancienLines: string[] = [];
  if (resolved.state.ancienSurvived && !game.ancienSurvived && ancienHolderAlive) {
    ancienLines.push("L’Ancien a survécu à la première attaque des loups.");
  }
  if (elderKilledByVillage(s, resolved.deaths) && s.options.revealRoleOnDeath) {
    ancienLines.push("L’Ancien est tombé : tous les villageois perdent leurs pouvoirs.");
  }
  const announcementLines = [
    ...rustLines,
    ...deathLines(s, resolved.deaths.map((d) => ({ playerId: d.playerId }))),
    ...ancienLines,
    ...bearLines,
    ...(spirite && spirite.alive ? [`Le Spirite (${spirite.name}) pose sa question au premier éliminé.`] : []),
  ];
  // Le portrait peint qui accompagne l'annonce : la rouille seule → le
  // Chevalier ; un mort unique révélé → son rôle ; sinon la survie de
  // l'Ancien, puis le grognement de l'Ours quand la nuit n'a tué personne.
  let announcementRoleId: string | null = null;
  if (rustDeaths.length > 0 && allDeathIds.length === 1 && rustDeaths[0]?.deathCause?.includes("rouille")) {
    announcementRoleId = "chevalier";
  } else if (allDeathIds.length === 1 && s.options.revealRoleOnDeath) {
    const only = s.players.find((p) => p.id === allDeathIds[0]);
    announcementRoleId = only?.roleId ?? null;
  } else if (ancienLines.length > 0) {
    announcementRoleId = "ancien";
  } else if (allDeathIds.length === 0 && bearLines.length > 0) {
    announcementRoleId = "montreur_d_ours";
  }
  // Nuit sans mort : le miracle est dit même quand l'Ancien a survécu,
  // que l'ours grogne ou que le Spirite parle — le téléphone annonce
  // « Nuit miraculeuse », la projection et la table racontent la même
  // chose, dans le même ordre (miracle, puis Ancien, ours, Spirite).
  const announcement =
    allDeathIds.length > 0
      ? { title: "Le jour se lève sur Thiercelieux", lines: announcementLines, roleId: announcementRoleId }
      : {
          title: "Le jour se lève sur Thiercelieux",
          lines: ["Miracle… personne n’a disparu cette nuit.", ...announcementLines],
          roleId: announcementRoleId,
        };
  return {
    ...s,
    // La perte du pouvoir du Renard devient définitive à l'aube : pendant
    // la nuit, seul night.foxLostPower la note, pour que le narrateur
    // puisse encore corriger le trio flairé sans que l'étape disparaisse.
    renardPowerLost: s.renardPowerLost || game.night.foxLostPower,
    // Le rôle renouvelé de la Servante a eu son tour cette nuit (ou
    // son titulaire est mort avant) : le renouvellement s'éteint.
    renewedFirstNightRoleId: null,
    nightfallAllHomePending: false,
    nightStepKey: null,
    voteReveal: null,
    phase: "dawn",
    chainFrom: "dawn",
    scene: "dawn",
    sceneText: "Le village découvre ce que la nuit a fait…",
    announcement,
    lastNightDeaths: allDeathIds,
    prevGuardTargetId: game.night.guardTargetId,
    crowTargetId:
      game.crowTargetId && allDeathIds.includes(game.crowTargetId) ? null : game.crowTargetId,
    rustDeathIds: [],
  };
}

/** Applies the dead Hunter's last shot and resumes the flow. */
export function hunterShotState(game: GameState, targetId: string): GameState {
  const hunter = game.players.find((p) => p.id === game.pendingHunterId);
  const target = game.players.find((p) => p.id === targetId);
  // Garde-fou du moteur, pas seulement des boutons : le Chasseur mort
  // désigne un joueur en vie, autre que lui-même. Une cible invalide
  // (déjà morte, lui-même, écran resté sur un ancien état) ne tire
  // pas et ne consomme pas le tir — l'écran de désignation reste
  // ouvert jusqu'à un choix valable.
  if (!hunter || hunter.alive || !target || !target.alive || target.id === hunter.id) return game;
  const fallback = game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate";
  // Le Chasseur qui vient de tirer quitte la file ; le suivant (second
  // Chasseur mort dans la même résolution) devient la tête et tirera à
  // son tour via continueFlow. Un Chasseur abattu par ce tir s'ajoute en
  // fin de file dans applyDeaths, comme avant.
  const remainingHunters = pendingHunterQueue(game).filter((id) => id !== game.pendingHunterId);
  const base: GameState = {
    ...game,
    pendingHunterIds: remainingHunters,
    pendingHunterId: remainingHunters[0] ?? null,
  };
  const applied = applyDeaths(base, [{ playerId: targetId, cause: `Abattu par le Chasseur (${hunter?.name ?? ""})` }]);
  let s: GameState = {
    ...applied.state,
    // La cible du Corbeau abattue par ce tir (ou morte de chagrin en
    // chaîne) ne part plus avec +2 voix au vote : la désignation
    // s'efface, comme à l'aube et au vote.
    crowTargetId:
      game.crowTargetId && applied.deaths.some((d) => d.playerId === game.crowTargetId)
        ? null
        : game.crowTargetId,
    journal: journal(applied.state, `Le Chasseur ${hunter?.name} abat ${target?.name} en mourant.`),
  };
  const basculeTir = enfantBascule(s);
  if (basculeTir.changed) {
    s = { ...basculeTir.state, journal: journal(basculeTir.state, "Le modèle de l’Enfant Sauvage vient de mourir : l’Enfant Sauvage devient secrètement un Loup-Garou (secret du narrateur).") };
  }
  deathSideEffectLines(s, applied.deaths).forEach((t) => {
    s = { ...s, journal: journal(s, t) };
  });
  if (elderKilledByVillage(s, applied.deaths)) s = { ...s, villagePowersLost: true };
  const newDeaths = applied.deaths.filter((d) => d.playerId !== hunter?.id);
  const hunterLines = newDeaths.length ? deathLines(s, newDeaths) : [`On a retrouvé ${target?.name} sans vie.`];
  // Si le tir du Chasseur a abattu l'Ancien, la perte des pouvoirs du
  // village est proclamée avec l'annonce, quand les rôles sont révélés.
  if (elderKilledByVillage(s, applied.deaths) && s.options.revealRoleOnDeath) {
    hunterLines.push("L’Ancien est tombé sous le tir du Chasseur : tous les villageois perdent leurs pouvoirs.");
  }
  s = {
    ...s,
    announcement: {
      title: "Le Chasseur a tiré !",
      lines: hunterLines,
      roleId: "chasseur",
    },
    scene: "dawn",
  };
  // L'Ange abattu par le Chasseur au premier tour remporte la partie,
  // comme s'il avait été éliminé par le vote ou par la nuit : le tir a
  // lieu au premier tour, que le Chasseur soit mort à l'aube ou au vote.
  if (
    game.round === 1 &&
    applied.deaths.some((d) => {
      const p = s.players.find((x) => x.id === d.playerId);
      return p ? playerHasRolePower(game, p, "ange") : false;
    })
  ) {
    return gameOver(s, "ange");
  }
  return continueFlow(s, fallback);
}

/**
 * Le Chasseur renonce à tirer. Sa description dit « il PEUT
 * immédiatement éliminer un joueur » : le tir est facultatif, jamais
 * forcé — sans ce renoncement, un Chasseur mort la nuit où le dernier
 * loup tombe, avec un seul villageois encore en vie, devait l'abattre
 * et la partie finissait sans vainqueur au lieu de la victoire du
 * village. Le renoncement est explicite (bouton « Ne pas tirer » sur
 * les trois surfaces), jamais automatique : si le seul survivant est
 * un loup, le Chasseur doit pouvoir tirer. Ce Chasseur quitte la
 * file, le renoncement est journalisé sans nommer de cible, puis
 * l'enchaînement ordinaire reprend — verdict, succession du Maire,
 * second Chasseur en file, retour aux débats ou à la nuit selon
 * chainFrom.
 */
export function hunterSkipState(game: GameState): GameState {
  const hunter = game.players.find((p) => p.id === game.pendingHunterId);
  // Garde-fou du moteur, comme pour le tir : seul le Chasseur mort en
  // tête de file peut renoncer — un écran resté sur un ancien état ne
  // consomme le tir de personne d'autre.
  if (!hunter || hunter.alive) return game;
  const fallback = game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate";
  const remainingHunters = pendingHunterQueue(game).filter((id) => id !== game.pendingHunterId);
  const s: GameState = {
    ...game,
    pendingHunterIds: remainingHunters,
    pendingHunterId: remainingHunters[0] ?? null,
    journal: journal(game, `Le Chasseur ${hunter.name} renonce à tirer en mourant.`),
    // Annonce publique comme celle du tir : sans elle, renoncer depuis
    // le téléphone pendant que la révélation du vote est affichée
    // réaffichait la page « Le village a tranché » sur la projection
    // (keepRevealAnnouncement) et cachait la suite — second Chasseur
    // en file compris. Elle remplace la révélation et survit à
    // l'enchaînement comme l'annonce du tir (isRevealAnnouncement),
    // mais ne sonne pas comme un coup de feu sur la table : le son
    // hunter-shot ne part que sur le titre exact du tir.
    announcement: {
      title: "Le Chasseur renonce à tirer",
      lines: [`${hunter.name} renonce à tirer.`],
      roleId: "chasseur",
    },
    scene: "dawn",
  };
  return continueFlow(s, fallback);
}

/** The dead Mayor's chosen successor takes office; the flow resumes. */
export function mayorSuccessionState(game: GameState, id: string): GameState {
  const fallback = game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate";
  const p = game.players.find((x) => x.id === id);
  // Garde-fous du moteur, pas seulement des boutons : pas de
  // succession tant qu'un Maire vivant est en fonction, et le
  // successeur doit exister, être en vie et ne pas être l'Idiot
  // gracié (carte retournée, il ne vote plus). Un choix invalide —
  // écran resté sur un ancien état — ne change rien.
  const mayorInOffice = game.players.some((x) => x.alive && x.id === game.mayorId);
  if (!p || mayorInOffice || !isMayorSuccessorEligible(p)) return game;
  const s: GameState = {
    ...game,
    mayorId: id,
    pendingMayorDeath: false,
    players: game.players.map((x) => ({ ...x, isMayor: x.id === id })),
    journal: journal(game, `${p?.name} devient le nouveau Maire.`),
  };
  return continueFlow(s, fallback);
}

/** Applies a village-vote elimination (announcement, Ange check, flow).
 *  `servanteSwap`: the Servante Dévouée takes the condemned player's place. */
export function voteEliminationState(
  game: GameState,
  targetId: string,
  journalText: string,
  servanteSwap = false,
): GameState {
  const target = game.players.find((p) => p.id === targetId);
  // Garde-fou du moteur : un condamné déjà mort (ou absent) ne peut
  // pas être éliminé une seconde fois — écran resté sur un ancien
  // état, double envoi, correction concurrente.
  if (!target || !target.alive) return game;

  // La révélation du vote est une page à part entière (voteReveal),
  // quelle que soit la surface qui a prononcé l'élimination — table,
  // projection classique, téléphone du narrateur ou écran collectif :
  // l'éliminé est annoncé en grand, et l'écran public ne passe à la
  // suite qu'au « Suivant » qui masque la page. L'annonce reste
  // derrière, pour le téléphone du narrateur et une bascule de mode
  // en pleine révélation ; le « Suivant » masque les deux ensemble.
  const withVoteReveal =
    (reveal: GameState["voteReveal"]) =>
    (result: GameState): GameState => ({ ...result, voteReveal: reveal });

  // L'Idiot du Village, condamné pour la première fois, retourne sa carte
  // et est gracié : pas d'élimination, pas de nouveau vote, la nuit tombe.
  // Grâce via le pouvoir emprunté du Comédien : la carte empruntée ne
  // se nomme jamais en public (secret du Comédien) — l'annonce et la
  // page de révélation disent la grâce sans nommer l'Idiot, avec le
  // portrait du rôle réel (Comédien) ; le journal privé garde le détail.
  if (playerHasRolePower(game, target, "idiot") && !target.idiotRevealed) {
    const borrowedIdiot = target.roleId === "comedien";
    let s: GameState = {
      ...game,
      chainFrom: "vote",
      crowTargetId: null,
      // Une désignation du Bouc Émissaire en attente avant ce vote valait
      // pour ce vote-ci (faite en physique ou validée au panneau) : ce
      // vote la consomme, grâce de l'Idiot comprise, pour que le panneau
      // ne réapparaisse pas au vote du lendemain.
      boucDesignationPending: false,
      players: game.players.map((p) =>
        p.id === target.id ? { ...p, idiotRevealed: true, isMayor: false } : p,
      ),
      mayorId: game.mayorId === target.id ? null : game.mayorId,
      // Gracié mais déchu de sa fonction s'il était Maire : le livret
      // dit qu'il « ne transmet pas sa fonction, ce rôle est
      // définitivement perdu » — aucune succession ne s'ouvre, le
      // village reste sans Maire (voix double et égalités comprises).
      pendingMayorDeath: game.pendingMayorDeath,
      journal: journal(
        game,
        borrowedIdiot
          ? `${target.name} (Comédien, Idiot du Village emprunté) retourne sa carte : il est gracié, mais il perd son droit de vote${game.mayorId === target.id ? " et sa fonction de Maire, définitivement perdue sans succession" : ""} (secret du narrateur : la carte empruntée n’est pas nommée en public).`
          : `${target.name}, l’Idiot du Village, retourne sa carte : il est gracié, mais il perd son droit de vote${game.mayorId === target.id ? " et sa fonction de Maire, définitivement perdue sans succession" : ""}.`,
      ),
      announcement: {
        title: "Le village a tranché",
        lines: [
          borrowedIdiot
            ? `${target.name} retourne sa carte : il est gracié, mais ne votera plus.`
            : `${target.name} retourne sa carte : c’était l’Idiot du Village ! Il est gracié, mais ne votera plus.`,
          ...(game.mayorId === target.id
            ? ["Il était Maire : sa fonction est définitivement perdue, sans succession."]
            : []),
        ],
        roleId: borrowedIdiot ? "comedien" : "idiot",
      },
      scene: "dawn",
      sceneText: borrowedIdiot ? "Le condamné est gracié…" : "L’Idiot du Village est gracié…",
    };
    const attach = withVoteReveal({
      playerId: target.id,
      name: target.name,
      roleId: borrowedIdiot ? "comedien" : "idiot",
      servanteSwap: false,
      title: "Le village a tranché",
      lines: [
        "Il retourne sa carte : il est gracié, mais il ne votera plus.",
        ...(game.mayorId === target.id
          ? ["Il était Maire : sa fonction est définitivement perdue, sans succession."]
          : []),
      ],
      round: game.round,
    });
    const winner = checkWinner(s);
    if (winner) return attach(gameOver(s, winner));
    if (s.secondVotePending) {
      return attach({
        ...s,
        secondVotePending: false,
        phase: "day_vote",
        scene: "vote",
        sceneText: "Le Juge Bègue exige un second vote. Le village revote, sans débattre.",
        // Sa carte retournée reste affichée en page devant le second
        // vote, l'annonce derrière pour le téléphone du narrateur.
        announcement: keepRevealAnnouncement(s),
      });
    }
    // Une succession déjà en attente avant ce vote (Maire mort plus tôt
    // dans la journée) a lieu avant la nuit ; celle de l'Idiot gracié,
    // elle, n'existe pas : sa fonction est définitivement perdue.
    if (s.pendingMayorDeath) return attach(continueFlow(s, "night"));
    return attach(startNight(s, s.round + 1));
  }

  const applied = applyDeaths(game, [{ playerId: targetId, cause: "Condamné par le vote du village" }]);
  // Désignation du Bouc Émissaire : celle qui était déjà en attente avant
  // ce vote valait pour ce vote-ci (faite en physique autour de la table,
  // ou validée au panneau du téléphone / de la projection) — ce vote la
  // consomme, même si le panneau a été ignoré, pour qu'elle ne réapparaisse
  // pas au vote du lendemain. En revanche, si le Bouc meurt dans cette
  // élimination (condamné, ou mort de chagrin en chaîne), sa désignation
  // pour le prochain vote reste armée : applyDeaths l'a posée, on la garde.
  const boucDiedNow = applied.deaths.some((d) => {
    const p = game.players.find((x) => x.id === d.playerId);
    return p ? playerHasRolePower(game, p, "bouc_emissaire") : false;
  });
  const voteLines = deathLines(applied.state, applied.deaths);
  // L'Ancien condamné par le village emporte les pouvoirs de tous les
  // villageois : c'est proclamé avec l'annonce quand les rôles sont
  // révélés à la mort.
  if (elderKilledByVillage(applied.state, applied.deaths) && applied.state.options.revealRoleOnDeath) {
    voteLines.push("L’Ancien est tombé sous le vote du village : tous les villageois perdent leurs pouvoirs.");
  }
  let s: GameState = {
    ...applied.state,
    chainFrom: "vote",
    crowTargetId: null,
    boucDesignationPending: boucDiedNow,
    journal: journal(applied.state, journalText),
    announcement: {
      title: "Le village a tranché",
      lines: voteLines,
      // Un mort unique dont le rôle est révélé porte son portrait sur
      // l'annonce projetée.
      roleId:
        applied.deaths.length === 1 && applied.state.options.revealRoleOnDeath ? (target.roleId ?? null) : null,
    },
    scene: "dawn",
    sceneText: "Le village a rendu son verdict…",
  };
  deathSideEffectLines(s, applied.deaths).forEach((t) => {
    s = { ...s, journal: journal(s, t) };
  });
  if (elderKilledByVillage(s, applied.deaths)) s = { ...s, villagePowersLost: true };
  const basculeVote = enfantBascule(s);
  if (basculeVote.changed) {
    s = { ...basculeVote.state, journal: journal(basculeVote.state, "Le modèle de l’Enfant Sauvage vient de mourir : l’Enfant Sauvage devient secrètement un Loup-Garou (secret du narrateur).") };
  }

  // Les morts en chaîne (l'amoureux mort de chagrin) sont annoncées
  // comme les autres, carte révélée — y compris quand la Servante
  // prend la place du condamné : seule la carte du condamné reste
  // secrète, pas celle de son amoureux. Même formulation que la
  // plaque de la table, pour que toutes les surfaces disent la même
  // chose.
  const chainDeathLines = applied.deaths
    .filter((d) => d.playerId !== target.id)
    .map((d) => {
      const p = s.players.find((x) => x.id === d.playerId);
      if (!p) return "";
      const role = roleOf(p);
      return s.options.revealRoleOnDeath && role
        ? `${p.name} meurt de chagrin. C’était : ${role.name}.`
        : `${p.name} meurt de chagrin.`;
    })
    .filter(Boolean);

  // La Servante Dévouée prend la place du mort avant la révélation de sa
  // carte : elle endosse son rôle, avec des capacités renouvelées.
  let swapApplied = false;
  if (servanteSwap) {
    const servante = s.players.find(
      (p) => p.alive && playerHasRolePower(s, p, "servante") && !p.loverId,
    );
    if (servante && target.roleId) {
      swapApplied = true;
      // Capacité « totalement renouvelée et jouée comme s'il s'agissait
      // de la première nuit » (livret) : un rôle de première nuit
      // (Cupidon, Juge Bègue, Enfant Sauvage, Chien-Loup, Voleur) la
      // rappellera à son tour la nuit suivante. Si elle était charmée
      // ou Maire, elle ne l'est plus (livret) : le charme s'efface et
      // la succession s'ouvrira pour désigner un nouveau Maire.
      const renewedRoleId = ["cupidon", "juge_begue", "enfant_sauvage", "chien_loup", "voleur"].includes(
        target.roleId,
      )
        ? target.roleId
        : null;
      const servanteWasMayor = s.mayorId === servante.id;
      s = {
        ...s,
        players: s.players.map((p) =>
          p.id === servante.id ? { ...p, roleId: target.roleId, isMayor: false } : p,
        ),
        mayorId: servanteWasMayor ? null : s.mayorId,
        pendingMayorDeath: s.pendingMayorDeath || servanteWasMayor,
        charmedIds: s.charmedIds.filter((id) => id !== servante.id),
        renewedFirstNightRoleId: renewedRoleId,
        // La nouvelle Enfant Sauvage choisira son propre modèle la
        // nuit suivante : l'ancien modèle ne la fera pas basculer.
        enfantModeleId: target.roleId === "enfant_sauvage" ? null : s.enfantModeleId,
        // Le Comédien-Servante qui prend la place du mort endosse son
        // rôle pour de bon : il n'emprunte plus rien. Et la nouvelle
        // Comédienne (cible Comédien) n'hérite pas de l'emprunt du
        // mort — sinon un emprunt Chasseur du défunt lui donnerait un
        // tir en plus du sien. Ses cartes du centre sont restaurées
        // entières, comme à la première nuit.
        comedienBorrowedRoleId:
          servante.roleId === "comedien" || target.roleId === "comedien"
            ? null
            : s.comedienBorrowedRoleId,
        comedienCards:
          target.roleId === "comedien"
            ? restoredComedienCards(s.comedienCentreCards, s.comedienCards)
            : s.comedienCards,
        comedienPlayedRound: target.roleId === "comedien" ? null : s.comedienPlayedRound,
        // La nouvelle Gitane repart avec ses quatre cartes numérotées,
        // capacité totalement renouvelée comme les autres rôles.
        gitaneCards: target.roleId === "gitane" ? [1, 2, 3, 4] : s.gitaneCards,
        gitanePlayedRound: target.roleId === "gitane" ? null : s.gitanePlayedRound,
        witchLifeUsed: target.roleId === "sorciere" ? false : s.witchLifeUsed,
        witchDeathUsed: target.roleId === "sorciere" ? false : s.witchDeathUsed,
        infectUsed: target.roleId === "infect_pere_des_loups" ? false : s.infectUsed,
        judgeUsed: target.roleId === "juge_begue" ? false : s.judgeUsed,
        pyromaneUsed: target.roleId === "pyromane" ? false : s.pyromaneUsed,
        // Le nouvel Ancien repart avec sa première survie intacte, et le
        // nouveau Salvateur n'hérite pas de la protection de la veille.
        ancienSurvived: target.roleId === "ancien" ? false : s.ancienSurvived,
        // La nouvelle Renard repart avec son flair intact, même si le
        // Renard voté avait déjà perdu son pouvoir.
        renardPowerLost: target.roleId === "renard" ? false : s.renardPowerLost,
        prevGuardTargetId: roleOf(target)?.id === "salvateur" ? null : s.prevGuardTargetId,
        journal: journal(
          s,
          `La Servante Dévouée prend la place de ${target.name} : elle devient ${ROLE_MAP[target.roleId]?.name ?? target.roleId}, capacité totalement renouvelée comme s’il s’agissait de la première nuit${renewedRoleId ? " — elle sera appelée à ce tour la nuit suivante" : ""}${servanteWasMayor ? " ; elle perd sa fonction de Maire, la succession s’ouvrira" : ""} (secret du narrateur, la carte du mort n’est pas révélée).`,
        ),
      };
      // Son moment projeté : l'annonce publique dit l'échange, mais ne
      // révèle NI la carte du mort NI son nouveau rôle — elle remplace
      // l'annonce de mort composée plus haut, qui l'aurait dévoilée.
      // La mort en chaîne de l'amoureux, elle, reste annoncée (la
      // table le faisait déjà ; le téléphone et la projection la
      // taisaient). La chute de l'Ancien reste tue : elle dévoilerait
      // la carte secrète, même si les pouvoirs sont bien perdus.
      s = {
        ...s,
        announcement: {
          title: "Le village a tranché",
          lines: [
            `${target.name} a été condamné par le village.`,
            "Mais la Servante Dévouée prend sa place : la carte du mort n’est pas révélée — elle endosse son rôle en secret.",
            ...chainDeathLines,
          ],
          roleId: "servante",
        },
        sceneText: "La Servante Dévouée a pris la place du mort…",
      };
    }
  }
  // La plaque de révélation de la table, composée ici pour toutes les
  // surfaces : ni la carte du mort ni le nouveau rôle quand la
  // Servante a pris sa place, la chute de l'Ancien tue dans ce cas,
  // les morts en chaîne annoncées dans tous les cas.
  const attach = withVoteReveal({
    playerId: target.id,
    name: target.name,
    roleId: swapApplied ? null : s.options.revealRoleOnDeath ? target.roleId : null,
    servanteSwap: swapApplied,
    title: "Le village a tranché",
    lines: [
      ...(swapApplied
        ? ["La carte du mort n’est pas révélée — elle endosse son rôle en secret."]
        : []),
      ...chainDeathLines,
      ...(!swapApplied &&
      playerHasRolePower(game, target, "ancien") &&
      s.options.revealRoleOnDeath
        ? ["L’Ancien est tombé : tous les villageois perdent leurs pouvoirs."]
        : []),
    ].slice(0, 6),
    round: game.round,
  });
  // L'Ange éliminé dès le premier vote gagne — y compris mort de chagrin
  // en chaîne, quand c'est son amoureux que le village a condamné, comme
  // à l'aube et sous le tir du Chasseur où toute la chaîne est examinée.
  if (
    game.round === 1 &&
    applied.deaths.some((d) => {
      const p = game.players.find((x) => x.id === d.playerId);
      return p ? playerHasRolePower(game, p, "ange") : false;
    })
  ) {
    return attach(gameOver(s, "ange"));
  }
  return attach(continueFlow(s, "night"));
}


/**
 * L'annonce de révélation en cours (vote, Idiot gracié, Servante, tir
 * du Chasseur), sur le téléphone du narrateur : c'est le texte à
 * annoncer au village, le même que la plaque de la projection
 * classique. « Masquer » la retire des deux écrans quand le village
 * l'a vue ; sinon elle part à l'avancement de l'étape de nuit ou à
 * l'ouverture du vote. Masquer ici retire aussi la page de
 * l'éliminé (voteReveal) de l'écran public.
 */
function RevealAnnouncementBanner({ game, save }: { game: GameState; save: Save }) {
  const announcement = game.announcement;
  if (!announcement) return null;
  if (!isRevealAnnouncement(game)) return null;
  return (
    <section aria-label={announcement.title} className="panel texture-grain px-5 py-4">
      <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">{announcement.title}</p>
      {announcement.lines.map((line, i) => (
        <p key={i} className="font-display mt-1.5 text-[18px] leading-snug [overflow-wrap:anywhere]">
          {line}
        </p>
      ))}
      <GhostButton
        className="mt-3 w-full"
        onClick={() => save({ ...game, announcement: null, voteReveal: null })}
      >
        Masquer la révélation
      </GhostButton>
    </section>
  );
}

export function NightScreen({ game, save }: { game: GameState; save: Save }) {
  const steps = nightSteps(game);
  const idx = Math.min(game.nightStepIndex, Math.max(0, steps.length - 1));
  const step = steps[idx];
  // Le tour qui vient de jouer a disparu de la liste (Voleur après
  // l'échange, Comédien sans carte, Chien-Loup devenu loup) : l'index
  // pointe déjà le rôle suivant, mais on montre le tour terminé —
  // comme la projection et la table — jusqu'à l'avancement explicite,
  // qui amène ce rôle suivant sans le sauter.
  const vanished = vanishedNightStep(game);
  const counts = aliveCounts(game);

  const goToStep = (i: number) => {
    if (!steps[i]) return;
    save(goToStepState(game, i));
  };

  const dawn = () => save(dawnFromNight(game));

  if (!step) {
    return (
      <div className="space-y-4">
        <RevealAnnouncementBanner game={game} save={save} />
        <StepCard kicker={`Nuit ${game.round}`} title="Tout le monde dort" call="Aucun personnage ne se réveille cette nuit.">
          <p className="text-[var(--dim)]">{counts.alive} {pluralFr(counts.alive, "joueur", "joueurs")} en vie · {counts.wolves} {pluralFr(counts.wolves, "loup", "loups")} en chasse</p>
        </StepCard>
        <PrimaryButton guarded onClick={dawn}>
          <span className="inline-flex items-center justify-center gap-2">Lever du jour <Sunrise size={18} aria-hidden /></span>
        </PrimaryButton>
      </div>
    );
  }

  // Fil d'étapes affiché : le plan figé au début de la nuit quand il est
  // présent, pour qu'une étape déjà faite dont le rôle a disparu de la
  // liste vivante (Voleur après l'échange, Comédien sans carte) reste
  // visible avec sa coche et que le total du compteur ne baisse pas en
  // cours de nuit. Une étape vivante absente du plan — apparue en cours
  // de nuit, comme les joueurs charmés après le premier charme — s'y
  // insère à sa place dans l'ordre vivant. Sans plan (parties commencées
  // avant ce champ), le fil suit la liste vivante, comme avant. Dans tous
  // les cas, la navigation (Précédent / Étape suivante / toucher un sceau)
  // s'appuie sur la liste vivante : un sceau disparu n'est plus cliquable.
  const plan = game.nightStepPlan ?? [];
  const seals: { key: string; title: string; liveIdx: number | null }[] =
    plan.length > 0
      ? plan.map((e) => {
          const liveIdx = steps.findIndex((s) => s.key === e.key);
          return { key: e.key, title: e.title, liveIdx: liveIdx >= 0 ? liveIdx : null };
        })
      : steps.map((s, i) => ({ key: s.key, title: s.title, liveIdx: i }));
  if (plan.length > 0) {
    steps.forEach((s, i) => {
      if (seals.some((e) => e.key === s.key)) return;
      let insertAt = seals.length;
      for (let j = i - 1; j >= 0; j--) {
        const at = seals.findIndex((e) => e.key === steps[j]?.key);
        if (at >= 0) {
          insertAt = at + 1;
          break;
        }
        if (j === 0) insertAt = 0;
      }
      seals.splice(insertAt, 0, { key: s.key, title: s.title, liveIdx: i });
    });
  }
  const sealPos = seals.findIndex((e) => e.key === (vanished?.key ?? step.key));
  const displayPos = sealPos >= 0 ? sealPos : idx;
  const displayTotal = sealPos >= 0 ? seals.length : steps.length;

  return (
    <div className="space-y-4">
      <RevealAnnouncementBanner game={game} save={save} />
      <div className="flex items-baseline justify-between gap-2 px-1">
        <p className="font-sc text-[13px] uppercase text-[var(--dim)]">
          Nuit {game.round} · {counts.alive} en vie · {counts.wolves} {pluralFr(counts.wolves, "loup", "loups")}
        </p>
        <p className="font-sc text-[13px] uppercase text-[var(--dim)]">Étape {displayPos + 1} sur {displayTotal}</p>
      </div>

      {/* The night thread: numbered seals on a hairline, like chapter marks. */}
      <div className="relative px-1" aria-label="Étapes de la nuit">
        <span aria-hidden className="absolute left-3 right-3 top-[15px] h-px bg-[var(--border)]" />
        <div className="relative flex flex-wrap gap-x-1 gap-y-2">
          {seals.map((s, i) => {
            const done = i < displayPos;
            const current = i === displayPos;
            const gone = s.liveIdx === null;
            return (
              <button
                key={s.key}
                type="button"
                aria-current={current ? "step" : undefined}
                aria-label={`Étape ${i + 1} : ${s.title}${done ? " (fait)" : ""}`}
                disabled={gone}
                onClick={() => {
                  if (s.liveIdx !== null) goToStep(s.liveIdx);
                }}
                className="group flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-1 disabled:cursor-default"
              >
                <span
                  aria-hidden
                  className={`font-sc flex h-[30px] w-[30px] items-center justify-center rounded-full border text-[13px] transition ${
                    current
                      ? "border-[var(--accent)] bg-[#2b2110] text-[#ffe9ad] shadow-[0_0_0_1px_var(--accent),0_0_14px_rgba(201,162,75,0.35)]"
                      : done
                        ? "border-[#4d6425] bg-[#1d2b16] text-[#c4dd96]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                  }`}
                >
                  {done ? <Check size={14} aria-hidden /> : i + 1}
                </span>
                <span className={`pr-1.5 text-[13px] ${current ? "font-semibold text-[var(--parchment)]" : "text-[var(--dim)]"}`}>
                  {s.title.replace(/^Les |^Le |^La |^L'/, "")}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {game.villagePowersLost && (
        <p role="alert" className="rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-2.5 text-sm leading-relaxed text-[#e8a49b]">
          L’Ancien a été éliminé par le village : tous les villageois ont perdu leurs pouvoirs. Les étapes de nuit
          ci-dessous restent affichées pour mémoire — ne réveille que ceux dont le pouvoir subsiste selon ta
          lecture de la règle, et passe les autres manuellement.
        </p>
      )}

      {vanished ? (
        <StepCard
          kicker={`Nuit ${game.round} · ${vanished.title}`}
          title={vanished.title}
          call="Ce tour est terminé : le personnage se rendort. Passe à l’étape suivante quand tout le monde a refermé les yeux."
        >
          <p className="text-sm text-[var(--dim)]">
            Son choix est enregistré. L’écran de projection et la table montrent le même temps, en attendant
            l’avancement.
          </p>
        </StepCard>
      ) : (
        <StepCard kicker={`Nuit ${game.round} · ${step.title}`} title={step.title} call={step.call}>
          {step.roleId && game.comedienBorrowedRoleId === step.roleId && step.key !== "comedien" && (
            <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
              {comedienStepNote(game, step.roleId)}
            </p>
          )}
          {/* Keyed by step: partial local picks (first lover, first
              charmed, Renard trio, secret note, masked vision) must not
              leak into another step when navigating Précédent / Suivant —
              a note typed for one role could otherwise be journaled under
              the next role's name. */}
          <StepControls key={`${game.round}:${step.key}`} game={game} save={save} step={step} />
        </StepCard>
      )}

      <div className="flex gap-2">
        {idx > 0 && <GhostButton onClick={() => goToStep(idx - 1)}>← Précédent</GhostButton>}
        <div className="flex-1">
          {/* Guarded : « Étape suivante » et « Lever du jour » occupent le
              même emplacement — un double-toucher ne doit ni sauter un
              rôle, ni lever le jour avant le dernier tour. Tour disparu :
              l'étape suivante est à l'index même (le rôle suivant y a
              glissé), pas à l'index + 1. */}
          {vanished ? (
            vanished.successorIndex < steps.length ? (
              <PrimaryButton guarded onClick={() => goToStep(vanished.successorIndex)}>Étape suivante →</PrimaryButton>
            ) : (
              <PrimaryButton guarded onClick={dawn}>
                <span className="inline-flex items-center justify-center gap-2">Lever du jour <Sunrise size={18} aria-hidden /></span>
              </PrimaryButton>
            )
          ) : idx < steps.length - 1 ? (
            <PrimaryButton guarded onClick={() => goToStep(idx + 1)}>Étape suivante →</PrimaryButton>
          ) : (
            <PrimaryButton guarded onClick={dawn}>
              <span className="inline-flex items-center justify-center gap-2">Lever du jour <Sunrise size={18} aria-hidden /></span>
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  );
}

function StepControls({ game, save, step }: { game: GameState; save: Save; step: NightStep }) {
  const night = game.night;
  const setNight = (patch: Partial<GameState["night"]>) => save({ ...game, night: { ...night, ...patch } });
  const [loverA, setLoverA] = useState<string | null>(null);
  const [charmedA, setCharmedA] = useState<string | null>(null);
  const [renardA, setRenardA] = useState<string | null>(null);
  const [renardB, setRenardB] = useState<string | null>(null);
  const [note, setNote] = useState("");
  // The Seer's vision is revealed here, in the narrator's private view,
  // as soon as a target is picked — and also large on the projection /
  // collective screen so the Seer can read it. The narrator can mask it
  // again here with one touch (the id of the player whose role is masked).
  const [seerMaskedFor, setSeerMaskedFor] = useState<string | null>(null);

  switch (step.key) {
    case "voleur":
    case "voleur_emprunt": {
      // Le vrai Voleur, ou le Comédien qui l'a emprunté cette nuit :
      // l'échange est personnel, chacun échange sa propre carte.
      const actorRoleId = step.key === "voleur_emprunt" ? "comedien" : "voleur";
      const cards = game.voleurCards;
      const bothWolves = cards.length === 2 && cards.every((c) => ROLE_MAP[c]?.camp === "loups");
      const canAdd = (roleId: string) => {
        if (cards.length >= 2) return false;
        const def = ROLE_MAP[roleId];
        if (def?.max === 1 && cards.includes(roleId)) return false;
        return true;
      };
      return (
        <div className="space-y-3">
          {cards.length < 2 ? (
            <>
              <p className="text-[var(--dim)]">
                Quelles sont les deux cartes non distribuées, posées au centre ? Touche-les dans l’ordre où il les
                regarde — {cards.length} / 2 saisies. (Elles ont pu être choisies dès la préparation.)
              </p>
              <div className="flex flex-wrap gap-2">
                {Object.values(ROLE_MAP)
                  .filter((r) => r.id !== "garde" && !r.hidden)
                  .map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={!canAdd(r.id)}
                      onClick={() => save({ ...game, voleurCards: [...cards, r.id] })}
                      className="flex min-h-[3rem] items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-2)] py-1 pl-1 pr-3.5 text-sm transition active:scale-[0.97] disabled:opacity-35"
                    >
                      <RolePortrait roleId={r.id} camp={r.camp} size="thumb" />
                      {r.name}
                    </button>
                  ))}
              </div>
              {cards.length > 0 && (
                <button
                  type="button"
                  onClick={() => save({ ...game, voleurCards: [] })}
                  className="text-sm text-[var(--dim)] underline underline-offset-4"
                >
                  Recommencer la saisie des cartes du centre
                </button>
              )}
            </>
          ) : (
            <>
              <p className="text-[var(--dim)]">
                {actorRoleId === "comedien"
                  ? "Le Comédien a emprunté le Voleur : il regarde les deux cartes du centre. S’il en prend une, il endosse ce rôle pour de bon (secret du narrateur) et sa carte de Comédien rejoint le centre."
                  : "Le Voleur regarde les deux cartes du centre. S’il en prend une, son rôle change ici même (secret du narrateur) et sa carte de Voleur rejoint le centre."}
              </p>
              <div className="flex flex-wrap gap-2">
                {cards.map((cardId, i) => (
                  <span key={`${cardId}-${i}`} className="flex min-h-[3rem] items-center gap-2 rounded-full border border-[#6d5c2e] bg-black/25 py-1 pl-1 pr-3.5 text-sm">
                    <RolePortrait roleId={cardId} camp={ROLE_MAP[cardId]?.camp ?? "village"} size="thumb" />
                    Carte {i + 1} : {ROLE_MAP[cardId]?.name ?? cardId}
                  </span>
                ))}
              </div>
              {bothWolves && (
                <p role="alert" className="text-sm text-[#eec27a]">
                  Les deux cartes sont des Loups-Garous : l’échange est obligatoire.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <GhostButton disabled={bothWolves} onClick={() => save(voleurExchangeState(game, null, actorRoleId))}>
                  {actorRoleId === "comedien" ? "Il garde sa carte de Comédien" : "Il garde sa carte de Voleur"}
                </GhostButton>
                {cards.map((cardId, i) => (
                  <GhostButton key={`${cardId}-take-${i}`} onClick={() => save(voleurExchangeState(game, cardId, actorRoleId))}>
                    <span className="inline-flex items-center gap-2">
                      <RoleMedallion roleId={cardId} camp={ROLE_MAP[cardId]?.camp ?? "village"} size="sm" />
                      Il prend : {ROLE_MAP[cardId]?.name ?? cardId}
                    </span>
                  </GhostButton>
                ))}
              </div>
              <p className="text-sm text-[var(--dim)]">Une fois son choix fait, passe à l’étape suivante.</p>
            </>
          )}
        </div>
      );
    }
    case "enfant_sauvage": {
      // Un seul modèle, commun au vrai Enfant Sauvage et au Comédien
      // qui l'a emprunté : ni l'un ni l'autre ne peut être le modèle.
      const enfantHolders = aliveRolePowerHolders(game, "enfant_sauvage");
      const modele = game.enfantModeleId ? game.players.find((p) => p.id === game.enfantModeleId) : null;
      return (
        <div className="space-y-3">
          <PlayerPicker
            game={game}
            label="Qui l’Enfant Sauvage choisit-il comme modèle ? (secret du narrateur)"
            selectedId={game.enfantModeleId}
            excludeIds={enfantHolders.map((p) => p.id)}
            onPick={(id) =>
              save({
                ...game,
                enfantModeleId: id,
                journal: id
                  ? journal(game, `L’Enfant Sauvage a choisi son modèle : ${game.players.find((p) => p.id === id)?.name ?? "?"}.`)
                  : game.journal,
              })
            }
          />
          <p className="text-sm text-[var(--dim)]">
            {modele
              ? `Modèle enregistré : ${modele.name}. S’il meurt, l’Enfant Sauvage deviendra automatiquement un Loup-Garou — l’application le basculera et le notera au journal, en secret.`
              : "Dès que le modèle mourra, l’Enfant Sauvage deviendra automatiquement un Loup-Garou — l’application le basculera et le notera au journal, en secret."}
          </p>
        </div>
      );
    }
    case "cupidon": {
      const lovers = livingLovers(game) ?? [];
      // Relier dès qu'aucun couple de deux vivants n'existe (Cupidon
      // emprunté ou renouvelé, ancien couple mort) et pour la
      // Servante devenue Cupidon, qui rejoue la première nuit ; un
      // couple vivant déjà lié verrouille le tour (voir game.ts).
      const canLink = cupidonCanLink(game);
      return (
        <div className="space-y-3">
          {!canLink ? (
            <p>
              Les amoureux sont{" "}
              <strong>{lovers.map((p) => p.name).join(" et ")}</strong> — touche-les pendant l’étape suivante pour
              qu’ils se reconnaissent.
            </p>
          ) : (
            <>
              <PlayerPicker game={game} label="Premier amoureux" selectedId={loverA} onPick={setLoverA} />
              <PlayerPicker game={game} label="Second amoureux" selectedId={null} excludeId={loverA ?? undefined}
                onPick={(id) => {
                  if (!loverA || !id) return;
                  save(cupidonLinkState(game, loverA, id));
                  setLoverA(null);
                }}
              />
            </>
          )}
        </div>
      );
    }
    case "chien_loup":
    case "chien_loup_emprunt": {
      // Le vrai Chien-Loup, ou le Comédien qui l'a emprunté : le choix
      // de camp est personnel, chacun choisit pour lui-même.
      const actorRoleId = step.key === "chien_loup_emprunt" ? "comedien" : "chien_loup";
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            {actorRoleId === "comedien"
              ? "Note le choix du Comédien : loup, il devient Loup-Garou pour de bon et rejoint la meute dès cette nuit ; villageois, il reste Comédien (secret du narrateur)."
              : "Note le choix du joueur : s’il devient Loup-Garou, change son rôle ici (secret du narrateur)."}
          </p>
          <div className="flex flex-wrap gap-2">
            <GhostButton
              onClick={() => {
                const p = game.players.find((x) => x.roleId === actorRoleId);
                if (!p) return;
                save({
                  ...game,
                  players: game.players.map((x) => (x.id === p.id ? { ...x, roleId: "loup_garou" } : x)),
                  comedienBorrowedRoleId: actorRoleId === "comedien" ? null : game.comedienBorrowedRoleId,
                  journal: journal(
                    game,
                    actorRoleId === "comedien"
                      ? `${p.name} (Comédien, Chien-Loup emprunté) a choisi de devenir Loup-Garou.`
                      : `${p.name} (Chien-Loup) a choisi de devenir Loup-Garou.`,
                  ),
                });
              }}
            >
              <span className="inline-flex items-center gap-2"><RoleMedallion roleId="loup_garou" camp="loups" size="sm" /> Il devient Loup-Garou</span>
            </GhostButton>
            <GhostButton
              onClick={() => {
                const p = game.players.find((x) => x.roleId === actorRoleId);
                if (!p) return;
                save({
                  ...game,
                  // L'emprunt du Chien-Loup est consommé par ce choix.
                  comedienBorrowedRoleId: actorRoleId === "comedien" ? null : game.comedienBorrowedRoleId,
                  journal: journal(
                    game,
                    actorRoleId === "comedien"
                      ? `${p.name} (Comédien, Chien-Loup emprunté) reste fidèle au village.`
                      : `${p.name} (Chien-Loup) reste fidèle au village.`,
                  ),
                });
              }}
            >
              <span className="inline-flex items-center gap-2"><RoleMedallion roleId="chien_loup" camp="village" size="sm" /> {actorRoleId === "comedien" ? "Il reste Comédien, fidèle au village" : "Il reste villageois"}</span>
            </GhostButton>
          </div>
        </div>
      );
    }
    case "comedien": {
      // Une seule carte par nuit (règle officielle) : dès qu'une carte est
      // jouée, les autres se verrouillent jusqu'à la nuit suivante, même
      // si le narrateur revient en arrière sur cette étape.
      const comedienAlreadyPlayed = game.comedienPlayedRound === game.round;
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            Cartes restantes au centre. Le Comédien en désigne une : elle est retirée pour les nuits suivantes, et
            il emprunte son pouvoir jusqu’à la nuit suivante. Il sera rappelé à l’appel du rôle emprunté même si le
            vrai rôle est absent ou mort — seul, il exercera le pouvoir, la carte n’est pas perdue. Si le vrai rôle
            est en vie, ils se réveilleront ensemble et partageront un seul pouvoir : une seule carte sondée pour la
            Voyante, des potions communes pour la Sorcière. Un rôle sans appel de nuit (Chasseur, Ancien, Idiot…)
            lui donne son pouvoir passif jusqu’à la nuit suivante.
          </p>
          <div className="flex flex-wrap gap-2">
            {game.comedienCards.map((cardId) => (
              <GhostButton
                key={cardId}
                disabled={comedienAlreadyPlayed}
                onClick={() =>
                  save({
                    ...game,
                    comedienCards: game.comedienCards.filter((c) => c !== cardId),
                    comedienPlayedRound: game.round,
                    comedienBorrowedRoleId: cardId,
                    journal: journal(
                      game,
                      `Le Comédien joue la carte ${ROLE_MAP[cardId]?.name ?? cardId} cette nuit. ${comedienBorrowNote(game, cardId)}`,
                    ),
                  })
                }
              >
                <span className="inline-flex items-center gap-2">
                  <RoleMedallion roleId={cardId} camp={ROLE_MAP[cardId]?.camp ?? "village"} size="sm" />
                  Jouer : {ROLE_MAP[cardId]?.name ?? cardId}
                </span>
              </GhostButton>
            ))}
          </div>
          {comedienAlreadyPlayed ? (
            <p className="text-sm leading-relaxed text-[var(--accent-hi)]">
              Le Comédien a déjà joué une carte cette nuit
              {game.comedienBorrowedRoleId
                ? ` : ${ROLE_MAP[game.comedienBorrowedRoleId]?.name ?? game.comedienBorrowedRoleId}. ${comedienBorrowNote(game, game.comedienBorrowedRoleId)}`
                : ""}{" "}
              Les autres cartes du centre seront de nouveau jouables la nuit suivante.
            </p>
          ) : (
            <p className="text-sm text-[var(--dim)]">S’il ne joue aucune carte ce soir, passe simplement à l’étape suivante.</p>
          )}
        </div>
      );
    }
    case "emprunt_passif": {
      const roleId = step.roleId ?? "";
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            Pas d’appel de nuit pour ce rôle : le Comédien est rappelé maintenant pour qu’on le lui dise, puis il se
            rendort. Son pouvoir emprunté vaut jusqu’à la nuit suivante — l’application l’appliquera au moment venu
            (mort, vote, aube…), comme pour le vrai rôle.
          </p>
          <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
            {borrowedPassiveNote(roleId, game.round)}
          </p>
          <p className="text-sm text-[var(--dim)]">Rien à enregistrer ici : passe à l’étape suivante.</p>
        </div>
      );
    }
    case "juge_begue":
      return (
        <p className="text-[var(--dim)]">
          Le Juge Bègue montre son signe secret au meneur — mémorise-le : le jour où il le refera pendant un vote,
          il pourra exiger deux votes consécutifs (bouton prévu à l’écran de vote). Rien à enregistrer ici.
          {game.judgeUsed
            ? " Le second vote a déjà été exigé dans cette partie : le signe ne servira plus, pouvoir commun au vrai Juge et au Comédien-Juge."
            : ""}
        </p>
      );
    case "deux_soeurs":
    case "trois_freres": {
      const holders = step.roleId ? aliveRolePowerHolders(game, step.roleId) : [];
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">{step.key === "deux_soeurs"
              ? "Réveillez-les ensemble : elles se reconnaissent. Voici qui elles sont (secret du narrateur) :"
              : "Réveillez-les ensemble : ils se reconnaissent. Voici qui ils sont (secret du narrateur) :"}</p>
          <div className="flex flex-wrap gap-2">
            {holders.map((p) => (
              <span key={p.id} className="font-display rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-[16px]">{p.name}</span>
            ))}
          </div>
        </div>
      );
    }
    case "corbeau":
      return (
        <PlayerPicker
          game={game}
          label="Qui le Corbeau désigne-t-il ? (il partira avec +2 voix contre lui au prochain vote)"
          selectedId={game.crowTargetId}
          onPick={(id) => save({ ...game, crowTargetId: id })}
        />
      );
    case "pyromane":
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            Une seule fois dans la partie. L’application n’a pas de bâtiments : note ci-dessous le bâtiment incendié
            (et son occupant, qui devient Vagabond) — le narrateur gère la suite. Si le bâtiment abritait la victime
            des loups, le premier Loup-Garou à droite de la victime est carbonisé et il n’y a pas de victime.
          </p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              save({
                ...game,
                pyromaneUsed: true,
                journal: journal(game, `Le Pyromane incendie : ${note.trim()}`),
              });
              setNote("");
            }}
          >
            <input
              aria-label="Bâtiment incendié par le Pyromane"
              value={note}
              onChange={(e) => setNote(truncateUtf16(e.target.value, 200))}
              placeholder="Bâtiment incendié et son occupant…"
              maxLength={200}
              autoCapitalize="sentences"
              enterKeyHint="send"
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-[var(--text)] placeholder:text-[var(--dim)]"
            />
            <button type="submit" className="shrink-0 rounded-xl border border-[var(--border)] px-3.5 py-2 text-sm">
              Incendier
            </button>
          </form>
          <p className="text-sm text-[var(--dim)]">S’il ne brûle rien ce soir, passe simplement à l’étape suivante : son pouvoir reste disponible.</p>
        </div>
      );
    case "salvateur": {
      const prev = game.prevGuardTargetId ? game.players.find((p) => p.id === game.prevGuardTargetId) : null;
      return (
        <div className="space-y-3">
          <PlayerPicker
            game={game}
            label="Qui le Salvateur protège-t-il ? (cette personne ne pourra pas être dévorée cette nuit)"
            selectedId={night.guardTargetId}
            excludeId={prev && prev.alive ? prev.id : undefined}
            onPick={(id) => setNight({ guardTargetId: id })}
          />
          {prev && (
            <p className="text-sm text-[var(--dim)]">
              Jamais le même joueur deux nuits de suite : {prev.name} était protégé la nuit dernière, il est donc
              absent de la liste.
            </p>
          )}
        </div>
      );
    }
    case "voyante": {
      const target = night.seerTargetId ? game.players.find((p) => p.id === night.seerTargetId) : null;
      const targetRole = target ? roleOf(target) : null;
      const masked = target != null && seerMaskedFor === target.id;
      return (
        <div className="space-y-3">
          {/* Une seule carte par nuit : dès qu'un joueur est sondé, sa
              carte est retournée et le choix se verrouille — impossible
              de sonder un autre joueur cette nuit, ici comme sur la
              table. */}
          {!target ? (
            <>
              <PlayerPicker
                game={game}
                label="De qui la Voyante sonde-t-elle l’âme ?"
                selectedId={night.seerTargetId}
                onPick={(id) => {
                  // Picking a player reveals his role at once — here in the
                  // narrator's private view, and large on the projection /
                  // collective screen so the Seer can read it there too.
                  setSeerMaskedFor(null);
                  setNight({ seerTargetId: id });
                }}
              />
              <p className="text-sm leading-relaxed text-[var(--dim)]">
                {game.options.displayMode === "sans_ecran" ? (
                  <>
                    Dès qu’un joueur est choisi, son rôle se révèle ici, dans ta vue privée : montre-le à la
                    Voyante, ou dis-le-lui à voix basse, puis masque-le d’un toucher. Une seule carte par nuit :
                    une fois retournée, on ne peut plus sonder un autre joueur.
                  </>
                ) : (
                  <>
                    Dès qu’un joueur est choisi, son rôle se révèle ici, dans ta vue privée — et en grand sur
                    l’écran projeté (ou l’écran collectif), pour que la Voyante puisse le lire. Une seule carte
                    par nuit : une fois retournée, on ne peut plus sonder un autre joueur. Sur la projection, un
                    toucher suffit ensuite pour le masquer et passer au tour suivant. Ici, tu pourras aussi le
                    masquer d’un toucher.
                  </>
                )}
              </p>
            </>
          ) : (
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              La carte de {target.name} est retournée : une seule carte par nuit, la Voyante ne peut plus sonder
              un autre joueur cette nuit.
            </p>
          )}
          {target && targetRole && !masked && (
            <div className="rounded-2xl border border-[#584a7d] bg-[#1d1440] px-4 py-5 text-center shadow-[inset_0_0_40px_rgba(88,74,125,0.35)]">
              <p className="font-sc text-[12px] uppercase text-[#b7a8dd]">
                {game.options.displayMode === "sans_ecran"
                  ? "Vision de la Voyante — à lui montrer ou lui dire à voix basse"
                  : "Vision de la Voyante — aussi affichée en grand sur la projection"}
              </p>
              <div className="mt-3 flex justify-center">
                <span className="flicker inline-flex">
                  <RolePortrait roleId={targetRole.id} camp={targetRole.camp} size="lg" />
                </span>
              </div>
              <p className="font-display mt-3 text-[24px] leading-tight">{target.name} est {targetRole.name}</p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
                <button
                  type="button"
                  onClick={() => setSeerMaskedFor(target.id)}
                  className="inline-flex items-center gap-1.5 text-sm text-[var(--accent-hi)] underline underline-offset-4"
                >
                  <EyeOff size={14} aria-hidden /> Masquer le rôle
                </button>
              </div>
            </div>
          )}
          {target && targetRole && masked && (
            <div className="rounded-2xl border border-[var(--border)] bg-black/25 px-4 py-4 text-center">
              <p className="font-sc text-[12px] uppercase text-[var(--dim)]">Vision masquée</p>
              <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--dim)]">
                Le rôle de {target.name} est caché — tu peux montrer cet écran sans risque.
              </p>
              <button
                type="button"
                onClick={() => setSeerMaskedFor(null)}
                className="mt-2.5 inline-flex items-center gap-1.5 text-sm text-[var(--accent-hi)] underline underline-offset-4"
              >
                <Eye size={14} aria-hidden /> Révéler le rôle de {target.name}
              </button>
            </div>
          )}
        </div>
      );
    }
    case "loups": {
      const petiteFille = aliveRolePowerHolders(game, "petite_fille").length > 0;
      // Les loups ne dévorent jamais un des leurs : les joueurs de rôle
      // loup (meute, Grand Méchant Loup, Infect, Loup Blanc) ne figurent
      // pas parmi les cibles. Et si, en revenant en arrière, la meute
      // change sa victime pour celle déjà choisie par le Grand Méchant
      // Loup, sa seconde victime est effacée — pas de doublon silencieux.
      const wolfIds = game.players.filter((p) => isWolfRole(p.roleId)).map((p) => p.id);
      return (
        <div className="space-y-3">
          <PlayerPicker
            game={game}
            label="La victime désignée par les loups"
            selectedId={night.wolfVictimId}
            excludeIds={wolfIds}
            onPick={(id) => save({ ...game, night: nightWithWolfVictim(night, id) })}
          />
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            Les loups ne peuvent pas désigner un loup : seuls les villageois apparaissent dans la liste.
          </p>
          {petiteFille && (
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              Rappel : la Petite Fille{game.comedienBorrowedRoleId === "petite_fille" ? " — et le Comédien qui l’a empruntée —" : ""} peut
              entrouvrir les yeux pendant ce tour pour espionner les loups — si elle est surprise, elle est dévorée
              à la place de la victime désignée.
            </p>
          )}
        </div>
      );
    }
    case "loup_blanc": {
      const wolves = game.players.filter((p) => p.alive && isWolfRole(p.roleId) && p.roleId !== "loup_blanc");
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">Une nuit sur deux, le Loup-Garou Blanc se réveille seul et peut éliminer un Loup-Garou (optionnel).</p>
          <div className="flex flex-wrap gap-2">
            {wolves.map((p) => {
              const selected = night.whiteWolfVictimId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setNight({ whiteWolfVictimId: selected ? null : p.id })}
                  className={`flex min-h-[3.25rem] items-center gap-2.5 rounded-full border py-1.5 pl-1.5 pr-4 text-left transition active:scale-[0.97] ${
                    selected
                      ? "border-[var(--accent)] bg-[#2b2110] font-semibold text-[#ffe9ad] shadow-[0_0_0_1px_var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface-2)]"
                  }`}
                >
                  <RoleMedallion roleId={p.roleId} camp={roleOf(p)?.camp ?? "loups"} size="sm" selected={selected} />
                  {p.name}
                  <span className="text-xs text-[var(--dim)]">{roleOf(p)?.name}</span>
                </button>
              );
            })}
            {wolves.length === 0 && <p className="text-sm text-[var(--dim)]">Aucun autre loup en vie à éliminer.</p>}
          </div>
        </div>
      );
    }
    case "infect": {
      const victim = night.wolfVictimId ? game.players.find((p) => p.id === night.wolfVictimId) : null;
      const blocked =
        victim !== null && victim !== undefined && playerHasRolePower(game, victim, "ancien") && !game.ancienSurvived;
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            Une seule fois dans la partie : au lieu d’être dévorée, la victime des loups peut être infectée — elle
            survit et devient secrètement un Simple Loup-Garou.
          </p>
          <p className="font-medium">
            Victime des loups ce soir : {victim ? victim.name : "— aucune désignée —"}
          </p>
          {blocked && (
            <p role="alert" className="text-sm text-[#eec27a]">
              Infection impossible : la victime est l’Ancien, et l’infection ne fonctionne pas sur lui lors de sa
              première morsure.
            </p>
          )}
          <GhostButton
            disabled={!victim || blocked}
            onClick={() => setNight({ infect: !night.infect })}
          >
            {night.infect ? (
              <span className="inline-flex items-center gap-1.5"><Check size={15} aria-hidden /> Noté : la victime sera infectée</span>
            ) : (
              "Infecter la victime des loups au lieu de la dévorer"
            )}
          </GhostButton>
        </div>
      );
    }
    case "gml": {
      // Seconde victime, jamais un loup, jamais la victime déjà choisie
      // par la meute : ni les uns ni l'autre n'apparaissent dans la liste.
      const gmlExcluded = game.players
        .filter((p) => isWolfRole(p.roleId) || p.id === night.wolfVictimId)
        .map((p) => p.id);
      const packVictim = night.wolfVictimId
        ? game.players.find((p) => p.id === night.wolfVictimId)
        : null;
      return (
        <div className="space-y-3">
          <PlayerPicker
            game={game}
            label="La seconde victime du Grand Méchant Loup"
            selectedId={night.gmlVictimId}
            excludeIds={gmlExcluded}
            onPick={(id) => save({ ...game, night: nightWithGmlVictim(night, id) })}
          />
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            Ni un loup, ni la victime de la meute{packVictim ? ` (${packVictim.name})` : ""} : seuls les
            autres villageois apparaissent dans la liste.
          </p>
        </div>
      );
    }
    case "sorciere": {
      const victim = night.wolfVictimId ? game.players.find((p) => p.id === night.wolfVictimId) : null;
      const gmlVictim = night.gmlVictimId ? game.players.find((p) => p.id === night.gmlVictimId) : null;
      const guarded = victim && night.guardTargetId === victim.id;
      const savedId = night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null);
      // Défense : un ancien état où la meute et le Grand Méchant Loup
      // auraient désigné la même victime ne doit proposer qu'un seul
      // bouton potion de vie pour elle (pas de doublon, pas de clé
      // React dupliquée).
      const saveOptions = [victim, gmlVictim]
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i);
      // Une victime qui survivrait déjà sans la potion (Salvateur, infection,
      // première morsure de l'Ancien) ne doit pas la gaspiller.
      const wastedReasons = new Map(saveOptions.map((p) => [p.id, witchSaveWastedReason(game, p.id)]));
      const anySaveUseful = saveOptions.some((p) => wastedReasons.get(p.id) === null);
      return (
        <div className="space-y-4">
          <div className="rounded-xl bg-black/25 p-3.5">
            <p className="text-sm text-[var(--dim)]">{pluralFr(saveOptions.length, "Victime", "Victimes")} des loups cette nuit :</p>
            <p className="mt-1 font-medium">
              {victim ? victim.name : "— aucune —"}
              {gmlVictim && gmlVictim.id !== victim?.id ? ` et ${gmlVictim.name} (Grand Méchant Loup)` : ""}
              {guarded && (
                <span className="ml-1 inline-flex items-center gap-1 text-[#c4dd96]">
                  · <Shield size={13} aria-hidden /> protégée par le Salvateur
                </span>
              )}
            </p>
          </div>
          <div>
            <p className="font-sc mb-2 text-[13px] uppercase text-[var(--dim)]">Potion de vie {game.witchLifeUsed ? "(déjà utilisée)" : ""}</p>
            {game.witchLifeUsed ? (
              <p className="text-sm text-[var(--dim)]">La fiole verte est vide.</p>
            ) : saveOptions.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">Aucune victime à sauver cette nuit.</p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  {saveOptions.map((p) => {
                    const selected = savedId === p.id;
                    const wasted = wastedReasons.get(p.id) !== null;
                    // Sauver une victime déjà visée par la potion de mort
                    // gaspillerait les deux potions : bouton désactivé tant
                    // que le poison n'est pas retiré.
                    const poisoned = night.witchPoisonId === p.id;
                    return (
                      <GhostButton
                        key={p.id}
                        disabled={wasted || poisoned}
                        onClick={() =>
                          setNight(
                            selected
                              ? { witchSavedVictimId: null, witchSaved: false }
                              : { witchSavedVictimId: p.id, witchSaved: p.id === night.wolfVictimId },
                          )
                        }
                      >
                        {selected ? (
                          <span className="inline-flex items-center gap-1.5"><Check size={15} aria-hidden /> Elle sauve {p.name}</span>
                        ) : (
                          `Sauver ${p.name}`
                        )}
                      </GhostButton>
                    );
                  })}
                </div>
                {saveOptions.map((p) => {
                  const reason = wastedReasons.get(p.id);
                  if (reason) {
                    return (
                      <p key={p.id} className="text-sm leading-relaxed text-[var(--dim)]">
                        {p.name} survivrait sans la potion : {reason}. Le bouton « Sauver {p.name} » est désactivé pour
                        ne pas la gaspiller.
                      </p>
                    );
                  }
                  if (night.witchPoisonId === p.id) {
                    return (
                      <p key={p.id} className="text-sm leading-relaxed text-[var(--dim)]">
                        {p.name} est déjà visée par la potion de mort : retire le poison pour pouvoir la sauver.
                      </p>
                    );
                  }
                  return null;
                })}
                {!anySaveUseful && (
                  <p className="text-sm font-medium leading-relaxed text-[#c4dd96]">
                    Aucune potion de vie nécessaire : les victimes survivent déjà cette nuit.
                  </p>
                )}
              </div>
            )}
            {saveOptions.length > 1 && anySaveUseful && (
              <p className="mt-2 text-sm text-[var(--dim)]">Deux victimes cette nuit : la potion de vie n’en sauve qu’une — choisis laquelle.</p>
            )}
          </div>
          <div>
            <p className="font-sc mb-2 text-[13px] uppercase text-[var(--dim)]">Potion de mort {game.witchDeathUsed ? "(déjà utilisée)" : ""}</p>
            {game.witchDeathUsed ? (
              <p className="text-sm text-[var(--dim)]">La fiole rouge est vide.</p>
            ) : (
              (() => {
                // Empoisonner un joueur qui mourra déjà cette nuit — ou que
                // la Sorcière vient de sauver — gaspillerait la potion : ces
                // joueurs sont retirés du sélecteur, avec la raison affichée.
                const poisonWasted = new Map(
                  game.players.filter((p) => p.alive).map((p) => [p.id, witchPoisonWastedReason(game, p.id)] as const),
                );
                const poisonExcluded = [...poisonWasted.entries()].filter(([, r]) => r !== null).map(([id]) => id);
                return (
                  <div className="space-y-2.5">
                    <PlayerPicker
                      game={game}
                      label="Qui la Sorcière empoisonne-t-elle ? (optionnel)"
                      selectedId={night.witchPoisonId}
                      excludeIds={poisonExcluded}
                      onPick={(id) => setNight({ witchPoisonId: id })}
                    />
                    {poisonExcluded.map((id) => {
                      const p = game.players.find((x) => x.id === id);
                      const reason = poisonWasted.get(id);
                      if (!p || !reason) return null;
                      return (
                        <p key={id} className="text-sm leading-relaxed text-[var(--dim)]">
                          {reason === "sauvée par la potion de vie"
                            ? `${p.name} vient d’être sauvée par la potion de vie : l’empoisonner annulerait le sauvetage et gaspillerait les deux potions.`
                            : `${p.name} mourra déjà cette nuit sans le poison : ${reason}. Inutile de l’empoisonner — la potion de mort est retirée de ses cibles possibles pour ne pas la gaspiller.`}
                        </p>
                      );
                    })}
                  </div>
                );
              })()
            )}
          </div>
        </div>
      );
    }
    case "gitane": {
      const cards = gitaneCardsOf(game);
      // Une seule carte numérotée par nuit, commune à la vraie Gitane et
      // au Comédien qui l'a empruntée : dès qu'elle est choisie, les
      // autres se verrouillent jusqu'à la nuit suivante.
      const gitaneAlreadyPlayed =
        game.gitanePlayedRound === game.round ||
        game.journal.some((e) => e.round === game.round && e.text.startsWith("La Gitane choisit sa carte"));
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            La Gitane choisit l’une de ses cartes numérotées encore disponibles, puis elle se rendort — le reste
            se passe en vrai, autour de la table. La carte choisie est retirée : la nuit suivante, il ne restera
            que les autres. Une seule carte par nuit, même si le Comédien a emprunté la Gitane et se réveille avec
            elle.
          </p>
          <div className="flex flex-wrap gap-2">
            {cards.map((n) => (
              <GhostButton
                key={n}
                disabled={gitaneAlreadyPlayed}
                onClick={() =>
                  save({
                    ...game,
                    gitaneCards: cards.filter((c) => c !== n),
                    gitanePlayedRound: game.round,
                    journal: journal(game, `La Gitane choisit sa carte ${n}.`),
                  })
                }
              >
                Carte {n}
              </GhostButton>
            ))}
          </div>
          <p className="text-sm text-[var(--dim)]">
            {gitaneAlreadyPlayed
              ? "La carte de cette nuit est déjà choisie : les autres seront de nouveau jouables la nuit suivante."
              : `Cartes encore disponibles : ${cards.join(", ")}. Quand les quatre auront été choisies, le jeu de cartes se reconstituera.`}
          </p>
          <PlayerPicker
            game={game}
            label="Qui la Gitane désigne-t-elle comme Spirite ? (optionnel)"
            selectedId={night.spiriteId}
            onPick={(id) => setNight({ spiriteId: id })}
          />
          <p className="text-sm text-[var(--dim)]">
            Au matin, le Spirite posera une question à voix haute, et le premier joueur éliminé y répondra par oui ou
            par non — un rappel s’affichera à l’aube.
          </p>
        </div>
      );
    }
    case "flute": {
      const flutistHolders = aliveRolePowerHolders(game, "joueur_de_flute");
      const already = game.charmedIds
        .map((id) => game.players.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p && p.alive));
      // Deux charmes par nuit, pas un de plus : dès que les deux sont
      // posés — ou qu'il ne reste aucun candidat non charmé — le tour
      // est terminé et les sélecteurs disparaissent. S'il ne reste
      // qu'un charme à poser cette nuit (un déjà posé depuis un autre
      // écran, ou un seul candidat encore non charmé), un seul
      // sélecteur suffit et valide aussitôt. Les joueurs déjà charmés
      // ne sont plus proposés, comme sur la table.
      const charmedTonight = night.charmedTonightIds
        .map((id) => game.players.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p));
      const candidates = fluteCandidates(game);
      const done = fluteTurnDone(game);
      const single = night.charmedTonightIds.length === 1 || candidates.length === 1;
      const notCandidateIds = game.players
        .filter((p) => flutistHolders.some((f) => f.id === p.id) || game.charmedIds.includes(p.id))
        .map((p) => p.id);
      const charm = (ids: string[]) => {
        const fresh = ids.filter((id) => !game.charmedIds.includes(id));
        if (fresh.length === 0) return;
        save({
          ...game,
          charmedIds: [...new Set([...game.charmedIds, ...fresh])],
          night: { ...night, charmedTonightIds: [...night.charmedTonightIds, ...fresh] },
          journal: journal(
            game,
            `Le Joueur de Flûte charme ${fresh.map((id) => game.players.find((p) => p.id === id)?.name).join(" et ")}.`,
          ),
        });
        setCharmedA(null);
      };
      return (
        <div className="space-y-3">
          {already.length > 0 && (
            <p className="text-sm text-[var(--dim)]">
              Déjà charmés : {already.map((p) => p.name).join(", ")}.
            </p>
          )}
          {done ? (
            <p>
              {charmedTonight.length > 0 ? (
                <>
                  Le Joueur de Flûte a charmé <strong>{charmedTonight.map((p) => p.name).join(" et ")}</strong>{" "}
                  cette nuit — son tour est terminé, deux charmes par nuit au maximum.
                </>
              ) : (
                "Tous les joueurs en vie sont déjà charmés : le Joueur de Flûte n’a plus personne à charmer."
              )}
            </p>
          ) : single ? (
            <PlayerPicker
              game={game}
              label={night.charmedTonightIds.length === 1 ? "Second joueur charmé cette nuit" : "Dernier joueur à charmer"}
              selectedId={null}
              excludeIds={notCandidateIds}
              onPick={(id) => {
                if (id) charm([id]);
              }}
            />
          ) : (
            <>
              <PlayerPicker
                game={game}
                label="Premier joueur charmé cette nuit"
                selectedId={charmedA}
                excludeIds={notCandidateIds}
                onPick={setCharmedA}
              />
              <PlayerPicker
                game={game}
                label="Second joueur charmé cette nuit"
                selectedId={null}
                excludeIds={charmedA ? [...notCandidateIds, charmedA] : notCandidateIds}
                onPick={(id) => {
                  if (!charmedA || !id || id === charmedA) return;
                  charm([charmedA, id]);
                }}
              />
            </>
          )}
          <p className="text-sm text-[var(--dim)]">
            Le charme est cumulatif : quand tous les joueurs en vie seront charmés, le Joueur de Flûte gagnera seul —
            l’application le détecte automatiquement.
          </p>
        </div>
      );
    }
    case "charmes": {
      const charmed = game.players.filter((p) => p.alive && game.charmedIds.includes(p.id));
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">Les joueurs charmés se réveillent et se reconnaissent (secret du narrateur) :</p>
          <div className="flex flex-wrap gap-2">
            {charmed.map((p) => (
              <span key={p.id} className="font-display rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-[16px]">{p.name}</span>
            ))}
          </div>
        </div>
      );
    }
    case "renard": {
      // Le Renard ne peut flairer que trois joueurs voisins les uns des
      // autres autour de la table : chaque sélecteur ne propose que les
      // joueurs qui peuvent encore compléter un trio de places
      // consécutives (le Renard lui-même peut faire partie du trio).
      // Un seul flair par nuit : dès le premier verdict, les sélecteurs
      // sont remplacés par le verdict — on ne re-flaire pas jusqu'à
      // trouver un trio avec loup. Le centre du trio est conservé dans
      // foxTargetId, comme le personnage cliqué sur la table, pour que
      // le verrou vaille sur toutes les surfaces.
      const sniffed = Boolean(night.foxTargetId) || night.foxLostPower;
      if (sniffed) {
        const centre = night.foxTargetId ? game.players.find((p) => p.id === night.foxTargetId) : undefined;
        return (
          <div className="space-y-3">
            <p>
              {centre ? (
                <>
                  Le Renard a flairé <strong>{centre.name}</strong> et ses voisins :{" "}
                </>
              ) : (
                "Le Renard a flairé son trio : "
              )}
              {night.foxLostPower
                ? "aucun loup parmi les trois — il perd son pouvoir."
                : "un loup rôde parmi eux — il garde son pouvoir."}
            </p>
            <p className="text-sm text-[var(--dim)]">
              Un seul flair par nuit : son tour est terminé. Fais-lui ton signe (pouce levé si un loup rôde, pouce
              baissé sinon), puis passe au tour suivant.
            </p>
          </div>
        );
      }
      const aliveIds = game.players.filter((p) => p.alive).map((p) => p.id);
      const partnersAfterA = renardA ? neighbourTrioPartners(game, [renardA]) : [];
      const partnersAfterAB = renardA && renardB ? neighbourTrioPartners(game, [renardA, renardB]) : [];
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            Le Renard désigne trois joueurs voisins les uns des autres autour de la table, l’un après l’autre —
            les sélecteurs ne proposent que les joueurs qui peuvent compléter le trio. L’application te dit en
            secret s’il y a un loup parmi eux : fais-lui signe (pouce levé si oui, pouce baissé sinon) — et dans
            ce cas, il perd son pouvoir.
          </p>
          <PlayerPicker
            game={game}
            label="Premier voisin flairé"
            selectedId={renardA}
            onPick={(id) => {
              setRenardA(id);
              setRenardB(null);
            }}
          />
          <PlayerPicker
            game={game}
            label="Deuxième voisin flairé"
            selectedId={renardB}
            excludeIds={aliveIds.filter((id) => !partnersAfterA.includes(id))}
            onPick={setRenardB}
          />
          <PlayerPicker
            game={game}
            label="Troisième voisin flairé"
            selectedId={null}
            excludeIds={aliveIds.filter((id) => !partnersAfterAB.includes(id))}
            onPick={(id) => {
              if (!renardA || !renardB || !id) return;
              const trio = [renardA, renardB, id]
                .map((x) => game.players.find((p) => p.id === x))
                .filter((p): p is NonNullable<typeof p> => Boolean(p));
              const hasWolf = trio.some((p) => isWolfRole(p.roleId));
              save({
                ...game,
                night: {
                  ...game.night,
                  foxTargetId: foxTrioCentre(game, [renardA, renardB, id]),
                  foxLostPower: !hasWolf,
                },
                journal: journal(
                  game,
                  `Le Renard flaire ${trio.map((p) => p.name).join(", ")} : ${hasWolf ? "un loup rôde parmi eux, il garde son pouvoir." : "aucun loup — il perd son pouvoir."}`,
                ),
              });
              setRenardA(null);
              setRenardB(null);
            }}
          />
        </div>
      );
    }
    default:
      return (
        <div className="space-y-3">
          <p className="text-[var(--dim)]">
            {step.key === "amoureux" &&
              (livingLovers(game)
                ? "Les amoureux se découvrent du regard. S’ils ne sont pas du même camp, ils ne gagnent qu’à deux, contre tous."
                : "Aucun couple d’amoureux en vie : n’appelle personne, passe à l’étape suivante.")}
          </p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              save({ ...game, journal: journal(game, `${step.title} : ${note.trim()}`) });
              setNote("");
            }}
          >
            <input
              aria-label={`Note secrète pour ${step.title}`}
              value={note}
              onChange={(e) => setNote(truncateUtf16(e.target.value, 200))}
              placeholder="Note secrète du narrateur…"
              maxLength={200}
              autoCapitalize="sentences"
              enterKeyHint="send"
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-[var(--text)] placeholder:text-[var(--dim)]"
            />
            <button type="submit" className="shrink-0 rounded-xl border border-[var(--border)] px-3.5 py-2 text-sm">
              Noter
            </button>
          </form>
        </div>
      );
  }
}

/* ------------------------------------------------------------------ dawn */

export function DawnScreen({ game, save }: { game: GameState; save: Save }) {
  const deaths = game.lastNightDeaths
    .map((id) => game.players.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  return (
    <div className="space-y-4">
      <StepCard
        kicker={`Jour ${game.round} · L’aube`}
        title={deaths.length ? "La nuit a fait des victimes" : "Nuit miraculeuse"}
        call={deaths.length ? (game.options.displayMode === "sans_ecran" ? "Annonce au village, à voix haute, les victimes de la nuit." : "Annonce au village les victimes de la nuit — l’écran affiche déjà l’annonce.") : "Personne n’a disparu : annonce la bonne nouvelle au village."}
      >
        {deaths.length > 0 ? (
          <ul className="space-y-2">
            {deaths.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-black/25 px-3.5 py-2.5">
                <RoleMedallion roleId={p.roleId} camp={roleOf(p)?.camp ?? "village"} size="sm" dimmed />
                <span className="font-display text-[17px]">{p.name}</span>
                <span className="text-sm text-[var(--dim)]">{roleOf(p)?.name} · {p.deathCause}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[var(--dim)]">La potion de la Sorcière ou la vigilance du Salvateur a peut-être sauvé la victime…</p>
        )}
        {/* rustDeathIds est vidé à l'aube : la victime de la rouille se
            reconnaît à sa cause de mort parmi les morts de la nuit. */}
        {deaths.some((p) => p.deathCause?.includes("rouille")) && (
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            {deaths.filter((p) => p.deathCause?.includes("rouille")).length > 1
              ? "La rouille du Chevalier a fait des victimes cette nuit : elles sont comptées parmi les morts ci-dessus et annoncées au village avec eux."
              : "La rouille du Chevalier a fait une victime cette nuit : elle est comptée parmi les morts ci-dessus et annoncée au village avec eux."}
          </p>
        )}
      </StepCard>
      <PrimaryButton guarded onClick={() => save(continueFlow(game, "debate"))}>
        {continueFlowEndsGame(game)
          ? "Continuer →"
          : game.pendingHunterId
            ? "Le Chasseur va tirer →"
            : game.pendingMayorDeath
              ? "Succession du Maire →"
              : "Ouvrir les débats →"}
      </PrimaryButton>
    </div>
  );
}

/* ------------------------------------------------------- hunter & mayor */

export function HunterShotScreen({ game, save, gameId }: { game: GameState; save: Save; gameId?: number | null }) {
  const hunter = game.players.find((p) => p.id === game.pendingHunterId);
  // Cible restaurée après rechargement / aller-retour d'écran, liée à ce
  // Chasseur-ci (voir voteDraft.ts) ; effacée dès le tir.
  const [targetId, setTargetId] = useState<string | null>(() => loadHunterDraft(gameId, game));
  useEffect(() => {
    saveHunterDraft(gameId, game, targetId);
    // game ne sert qu'à lier le brouillon au Chasseur et au tour courants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, targetId, game.pendingHunterId, game.round]);
  const hunterTargets = game.players.filter((p) => p.alive && p.id !== hunter?.id);
  if (!hunter || hunterTargets.length === 0) {
    // État incohérent (Chasseur en attente absent du registre) ou tir
    // sans cible (plus aucun vivant) :
    // l'assainissement à l'ouverture l'évite normalement, mais cet
    // écran ne doit jamais rester sans issue ni faire tirer un absent.
    return (
      <div className="space-y-4">
        <StepCard
          kicker="Dernière volonté"
          title={hunter ? "Le Chasseur n’a plus de cible" : "Le Chasseur en attente est introuvable"}
          call={hunter ? "Il ne reste aucun joueur en vie à abattre. Aucun tir n’est enregistré : la partie se termine." : "La partie attendait un tir de Chasseur, mais ce joueur n’est plus dans le registre. Aucun tir n’est enregistré : la partie continue là où elle en était."}
        />
        <PrimaryButton
          guarded
          onClick={() =>
            save(
              continueFlow(
                { ...game, pendingHunterId: null, pendingHunterIds: [] },
                game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate",
              ),
            )
          }
        >
          Continuer la partie
        </PrimaryButton>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <RevealAnnouncementBanner game={game} save={save} />
      <StepCard
        kicker="Dernière volonté"
        title={`${hunter?.name ?? "Le Chasseur"} abat sa dernière carte`}
        call="Le Chasseur, en mourant, peut désigner un joueur et l’éliminer sur-le-champ — ou renoncer à tirer."
      >
        <PlayerPicker game={game} label="Qui le Chasseur emporte-t-il ?" selectedId={targetId} onPick={setTargetId} excludeId={hunter?.id} />
      </StepCard>
      <PrimaryButton
        guarded
        disabled={!targetId}
        onClick={() => {
          if (!targetId) return;
          const next = hunterShotState(game, targetId);
          // Chasseur abattant un Chasseur : la phase reste « hunter_shot »
          // et cet écran reste monté — sans ce reset, la cible (déjà
          // morte) resterait sélectionnée et le second tir partirait
          // sans nouveau choix.
          setTargetId(null);
          clearHunterDraft(gameId);
          save(next);
        }}
      >
        Le Chasseur tire
      </PrimaryButton>
      {/* Le tir est facultatif (« il peut éliminer ») : renoncement
          explicite, gardé comme le tir, brouillon de cible effacé
          comme après un tir — un second Chasseur en file repart sans
          cible héritée. */}
      <GhostButton
        guarded
        className="w-full"
        onClick={() => {
          const next = hunterSkipState(game);
          setTargetId(null);
          clearHunterDraft(gameId);
          save(next);
        }}
      >
        Ne pas tirer
      </GhostButton>
    </div>
  );
}

export function MayorSuccessionScreen({ game, save }: { game: GameState; save: Save }) {
  // L'Idiot gracié ne peut pas succéder (il ne vote plus) : exclu de
  // la liste, comme sur la projection et la table.
  const successors = game.players.filter(isMayorSuccessorEligible);
  if (successors.length === 0) {
    return (
      <div className="space-y-4">
        <RevealAnnouncementBanner game={game} save={save} />
        <StepCard
          kicker="Succession"
          title="Aucun successeur possible"
          call="Il ne reste aucun joueur pouvant devenir Maire. La partie continue sans Maire."
        />
        <PrimaryButton
          guarded
          onClick={() =>
            save(
              continueFlow(
                { ...game, pendingMayorDeath: false, mayorId: null },
                game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate",
              ),
            )
          }
        >
          Continuer la partie
        </PrimaryButton>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <RevealAnnouncementBanner game={game} save={save} />
      {/* Titre neutre : la succession s'ouvre aussi quand la
          Servante-Maire, vivante, perd sa fonction en prenant la
          place du condamné — le Maire n'est pas toujours mort. */}
      <StepCard
        kicker="Succession"
        title="Succession du Maire"
        call="Le village a besoin d’un nouveau Maire. Touche le joueur désigné pour lui succéder."
      >
        <PlayerPicker
          game={game}
          label="Le nouveau Maire"
          excludeIds={game.players.filter((p) => p.alive && !isMayorSuccessorEligible(p)).map((p) => p.id)}
          selectedId={null}
          onPick={(id) => {
            if (!id) return;
            // Désignation immédiate, sans confirmation : le second
            // toucher d'un double-toucher ne doit pas retomber sur
            // l'écran suivant (débats, nuit…) et le faire avancer.
            if (!claimAdvance()) return;
            save(mayorSuccessionState(game, id));
          }}
        />
      </StepCard>
    </div>
  );
}

/* ------------------------------------------------------------------ day */

export function DayDebateScreen({ game, save }: { game: GameState; save: Save }) {
  const counts = aliveCounts(game);
  return (
    <div className="space-y-4">
      <RevealAnnouncementBanner game={game} save={save} />
      <StepCard
        kicker={`Jour ${game.round} · Débats`}
        title="Le village débat"
        call={game.options.displayMode === "sans_ecran" ? "Laisse les villageois discuter, accuser et se défendre." : "Laisse les villageois discuter, accuser et se défendre. L’écran montre la place du village au grand jour."}
      >
        <div className="flex flex-wrap gap-2">
          {game.players.filter((p) => p.alive).map((p) => (
            <PlayerChip key={p.id} player={p} />
          ))}
        </div>
        <p className="text-sm text-[var(--dim)]">
          {counts.alive} {pluralFr(counts.alive, "joueur", "joueurs")} en vie, dont {counts.wolves} {pluralFr(counts.wolves, "loup caché", "loups cachés")}.{" "}
          {game.mayorId && <>Le Maire ({game.players.find((p) => p.id === game.mayorId)?.name}) : sa voix compte double au vote.</>}
        </p>
      </StepCard>
      <PrimaryButton guarded onClick={() => save({ ...game, phase: "day_vote", scene: "vote", announcement: null, sceneText: "Le village passe au vote. Qui sera condamné ?" })}>
        Passer au vote
      </PrimaryButton>
    </div>
  );
}

export function DayVoteScreen({ game, save, gameId }: { game: GameState; save: Save; gameId?: number | null }) {
  // Lignes du vote au clavier : un seul arrêt Tab pour tous les
  // contrôles (+ / − / couronne / ×2 / Éliminer de chaque joueur),
  // flèches / PageUp / PageDown ensuite — jusqu'à 5 arrêts par
  // joueur avant, soit plus de 200 Tab à 47 joueurs.
  const voteRovingRef = useRovingTabIndex<HTMLUListElement>("button");
  // Comptage restauré après rechargement, fermeture accidentelle ou
  // aller-retour vers la projection / le texte du narrateur, lié à
  // l'instance exacte de ce vote (voir voteDraft.ts) : une élimination
  // ou un second vote change l'instance et l'ancien comptage est jeté.
  // La confirmation d'élimination, elle, repart toujours désarmée.
  const [initialDraft] = useState(() => loadVoteDraft(gameId, game));
  const [votes, setVotes] = useState<Record<string, number>>(initialDraft.votes);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  // Armée depuis la ligne du joueur, la confirmation prend le focus
  // (clavier, télécommande) ; armée depuis le gros bouton du bas ou
  // celui du Bouc, elle ne le prend pas — la page ne doit pas sauter
  // jusqu'à la ligne du condamné sous le doigt qui va confirmer.
  const [confirmFocusId, setConfirmFocusId] = useState<string | null>(null);
  const armConfirm = (id: string, focusRow: boolean) => {
    setConfirmId(id);
    setConfirmFocusId(focusRow ? id : null);
  };
  // Désarmement (délai, Échap, Annuler) : si le focus vivait sur
  // « Confirmer » / « Annuler », il revient au bouton « Éliminer » de
  // la même ligne au lieu de tomber sur le corps de la page. Armée
  // depuis le gros bouton du bas, la confirmation ne vole pas le
  // focus de ce bouton en se désarmant.
  const [restoreFocusId, setRestoreFocusId] = useState<string | null>(null);
  const disarmConfirm = () => {
    if (confirmId) {
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.id === `confirm-eliminate-${confirmId}` || active.id === `cancel-eliminate-${confirmId}`)
      ) {
        setRestoreFocusId(`eliminate-${confirmId}`);
      }
    }
    setConfirmId(null);
    setConfirmFocusId(null);
  };
  useEffect(() => {
    if (!restoreFocusId || confirmId) return;
    document.getElementById(restoreFocusId)?.focus({ preventScroll: true });
    setRestoreFocusId(null);
  }, [restoreFocusId, confirmId]);
  const [servanteSwap, setServanteSwap] = useState(() => loadServanteDraft(gameId, game, "narrator"));
  // Le joueur pour lequel le Maire a voté : sa propre voix compte double,
  // donc ce joueur reçoit une voix de plus (la main du Maire est déjà
  // comptée dans les + / −). Exclusif : une seule cible à la fois.
  const [mayorTargetId, setMayorTargetId] = useState<string | null>(initialDraft.mayorTargetId);
  // La désignation du Bouc Émissaire : le joueur qu'il désigne en
  // mourant, en train d'être touché par le narrateur — puis le choix :
  // ce joueur votera double, ou ne votera pas du tout à ce vote.
  const [boucSel, setBoucSel] = useState<string | null>(initialDraft.boucSel);
  // Le joueur pour lequel vote le désigné du Bouc Émissaire quand il
  // vote double : sa main est déjà comptée dans les + / −, on ajoute
  // sa seconde voix, comme pour le Maire.
  const [doubleTargetId, setDoubleTargetId] = useState<string | null>(initialDraft.doubleTargetId);
  // Remises à zéro « Second tour » (voir voteDraft.ts) : le compteur
  // voyage dans le brouillon pour désarmer la confirmation de
  // l'autre écran sans désarmer sa Servante.
  const [voteResetNonce, setVoteResetNonce] = useState(initialDraft.resetNonce);
  // Brouillon public synchronisé entre onglets du même appareil :
  // comptage commencé ici retrouvé sur la projection, et inversement,
  // effacé partout après confirmation/annulation (voir voteDraft.ts).
  useVoteDraftSync({
    gameId,
    game,
    draft: { votes, mayorTargetId, doubleTargetId, boucSel, mayorId: game.mayorId, doubleVoterId: game.doubleVoteId, resetNonce: voteResetNonce },
    apply: (draft) => {
      setVotes(draft.votes);
      // Couronne / ×2 seulement si le votant est toujours le même.
      setMayorTargetId(draft.mayorId === game.mayorId ? draft.mayorTargetId : null);
      setDoubleTargetId(draft.doubleVoterId === game.doubleVoteId ? draft.doubleTargetId : null);
      setBoucSel(draft.boucSel);
      setVoteResetNonce(draft.resetNonce);
    },
    onCleared: () => {
      disarmConfirm();
      setServanteSwap(false);
    },
    // « Second tour » touché sur l'autre écran : confirmation
    // désarmée ici aussi, Servante armée gardée, comme là-bas.
    onSecondTourReset: () => {
      disarmConfirm();
    },
  });
  // Confirmation d'élimination armée : Échap ou le bouton « Annuler »
  // la désarment sans toucher au comptage des voix, et elle se désarme
  // seule après quelques secondes — une confirmation oubliée ne doit
  // pas rester en embuscade sous le doigt pendant les débats.
  useEffect(() => {
    if (!confirmId) return;
    const t = window.setTimeout(disarmConfirm, 8000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") disarmConfirm();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
    // disarmConfirm ne lit que des setters stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmId]);
  // Arrière-plan : désarmement immédiat, minuteur gelé ou non.
  useDisarmOnHide(Boolean(confirmId), disarmConfirm);
  useEffect(() => {
    if (!confirmFocusId) return;
    document
      .getElementById(`confirm-eliminate-${confirmFocusId}`)
      ?.focus({ preventScroll: true });
  }, [confirmFocusId]);
  usePersistedServanteDraft(gameId, game, "narrator", servanteSwap);
  // Le Maire ou le désigné du Bouc change pendant le comptage
  // (correction, succession) : la couronne / le ×2 posés pour
  // l'ancien votant s'effacent, ils ne deviennent pas ceux du nouveau.
  const [boundMayorId, setBoundMayorId] = useState(game.mayorId);
  if (boundMayorId !== game.mayorId) {
    setBoundMayorId(game.mayorId);
    if (mayorTargetId !== null) setMayorTargetId(null);
  }
  const [boundDoubleVoterId, setBoundDoubleVoterId] = useState(game.doubleVoteId);
  if (boundDoubleVoterId !== game.doubleVoteId) {
    setBoundDoubleVoterId(game.doubleVoteId);
    if (doubleTargetId !== null) setDoubleTargetId(null);
  }
  const alive = game.players.filter((p) => p.alive);
  const mayor = alive.find((p) => p.isMayor) ?? null;
  const bouc = alive.find((p) => playerHasRolePower(game, p, "bouc_emissaire")) ?? null;
  const crowTarget = game.crowTargetId ? alive.find((p) => p.id === game.crowTargetId) : null;
  const doubleVoter = game.doubleVoteId ? alive.find((p) => p.id === game.doubleVoteId) : null;
  // Cohérence du compte : mains levées comparées aux votants possibles
  // (vivants moins « ne vote pas » du Bouc et Idiot gracié). La seconde
  // voix du Maire / du désigné du Bouc ne s'ajoute que s'il peut voter.
  const check = voteCountCheck(game, votes, mayorTargetId, doubleTargetId);
  const totalFor = (p: (typeof alive)[number]) => {
    const v = votes[p.id] ?? 0;
    let total = v;
    if (check.mayorCounts && mayorTargetId === p.id) total += 1;
    if (check.doubleCounts && doubleTargetId === p.id) total += 1;
    if (p.id === game.crowTargetId) total += 2;
    return total;
  };
  const maxTotal = Math.max(0, ...alive.map(totalFor));
  const leaders = alive.filter((p) => totalFor(p) === maxTotal && maxTotal > 0);
  const tied = leaders.length > 1;
  const judge = alive.find((p) => playerHasRolePower(game, p, "juge_begue"));
  const servante = alive.find((p) => playerHasRolePower(game, p, "servante") && !p.loverId);

  const eliminate = (targetId: string) => {
    const target = game.players.find((p) => p.id === targetId);
    if (!target) return;
    const next = voteEliminationState(
      game,
      targetId,
      `Le village condamne ${target.name} (${roleOf(target)?.name ?? "?"}) par ${totalFor(target)} voix.`,
      servanteSwap && servante?.id !== targetId,
    );
    // Second vote du Juge Bègue : la phase reste « day_vote » (élimination
    // normale ou Idiot gracié, sans phase intermédiaire) et cet écran
    // reste monté — sans ce reset, voix comptées, couronne du Maire,
    // Servante armée et confirmation en cours fuiraient dans le second
    // vote. Le reset vaut pour toutes les issues (nuit, tir du
    // Chasseur, succession…) : le prochain vote démarre toujours à zéro.
    setVotes({});
    disarmConfirm();
    setServanteSwap(false);
    setMayorTargetId(null);
    setDoubleTargetId(null);
    setBoucSel(null);
    setVoteResetNonce(0);
    clearVoteDraft(gameId);
    save(next);
  };

  return (
    <div className="space-y-4">
      <RevealAnnouncementBanner game={game} save={save} />
      <StepCard
        kicker={`Jour ${game.round} · Vote`}
        title="Qui le village condamne-t-il ?"
        call="Compte les voix à main levée avec les + / −, main du Maire comprise, puis touche la couronne sur le joueur pour lequel le Maire a voté : sa voix compte double. En cas d’égalité, le Maire tranche entre les ex æquo — sauf si le Bouc Émissaire est en vie : c’est lui qui tombe à leur place."
      >
        {game.boucDesignationPending && (
          <div className="space-y-2.5 rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-3">
            <p className="text-sm leading-relaxed">
              Le Bouc Émissaire, en mourant, désigne <strong>un joueur</strong> : à ce vote, ce joueur{" "}
              <strong>votera double</strong>, ou <strong>ne votera pas du tout</strong>, selon son choix. Touche
              son nom, puis le choix du Bouc Émissaire.
            </p>
            <div className="flex flex-wrap gap-2">
              {alive
                .filter((p) => !p.idiotRevealed)
                .map((p) => {
                const selected = boucSel === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setBoucSel(selected ? null : p.id)}
                    className={`rounded-full border px-3.5 py-2 text-sm transition active:scale-[0.97] ${
                      selected
                        ? "border-[var(--accent)] bg-[#2b2110] font-semibold text-[#ffe9ad] shadow-[0_0_0_1px_var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface-2)]"
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
            {boucSel && (
              <div className="flex flex-wrap gap-2">
                <GhostButton
                  onClick={() => {
                    const name = game.players.find((p) => p.id === boucSel)?.name ?? "?";
                    save({
                      ...game,
                      doubleVoteId: boucSel,
                      noVoteIds: [],
                      boucDesignationPending: false,
                      journal: journal(game, `Le Bouc Émissaire désigne ${name} : il votera double à ce vote.`),
                    });
                    setBoucSel(null);
                  }}
                >
                  Il vote double
                </GhostButton>
                <GhostButton
                  onClick={() => {
                    const name = game.players.find((p) => p.id === boucSel)?.name ?? "?";
                    save({
                      ...game,
                      doubleVoteId: null,
                      noVoteIds: [boucSel],
                      boucDesignationPending: false,
                      journal: journal(game, `Le Bouc Émissaire désigne ${name} : il ne votera pas à ce vote.`),
                    });
                    setBoucSel(null);
                  }}
                >
                  Il ne vote pas
                </GhostButton>
              </div>
            )}
          </div>
        )}
        {!game.boucDesignationPending && game.noVoteIds.length > 0 && (
          <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
            Ne vote pas à ce vote (désigné par le Bouc Émissaire en mourant) :{" "}
            {game.noVoteIds.map((id) => game.players.find((p) => p.id === id)?.name ?? "?").join(", ")}.
          </p>
        )}
        {!game.boucDesignationPending && doubleVoter && (
          <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
            {doubleVoter.name} vote double à ce vote (désigné par le Bouc Émissaire en mourant) : touche le
            bouton « ×2 » sur le joueur pour lequel il a voté, sa seconde voix s’ajoutera au total.
          </p>
        )}
        {crowTarget && (
          <p className="rounded-xl border border-[#584a7d] bg-[#1d1440] px-3.5 py-2.5 text-sm leading-relaxed text-[#d9cdf5]">
            Le Corbeau a désigné {crowTarget.name} cette nuit : il part avec <strong>2 voix de plus contre lui</strong>,
            déjà ajoutées à son total ci-dessous.
          </p>
        )}
        {judge && canJudgeDemandSecondVote(game) && (
          <div className="flex flex-wrap items-center gap-2.5">
            <GhostButton
              onClick={() => save({ ...game, judgeUsed: true, secondVotePending: true })}
            >
              Le Juge Bègue exige un second vote
            </GhostButton>
            <span className="text-sm text-[var(--dim)]">
              S’il fait son signe secret pendant ce vote : après cette élimination, un second vote suivra
              immédiatement, sans débats.
            </span>
          </div>
        )}
        {game.secondVotePending && (
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-sm text-[#eec27a]">Le Juge Bègue a fait son signe : un second vote suivra celui-ci.</p>
            {/* Erreur de touche avant l'élimination : le signe n'a pas
                encore produit d'effet, on peut l'annuler et rendre son
                pouvoir au Juge — après l'élimination, c'est trop tard. */}
            <GhostButton onClick={() => save({ ...game, judgeUsed: false, secondVotePending: false })}>
              Annuler le second vote (erreur de touche)
            </GhostButton>
          </div>
        )}
        {servante && (
          <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-snug">
            <input
              type="checkbox"
              aria-label="La Servante Dévouée prend la place du mort"
              checked={servanteSwap}
              onChange={(e) => setServanteSwap(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#c9a24b]"
            />
            <span>
              La Servante Dévouée ({servante.name}) prend la place du mort : avant la révélation de la carte du
              condamné, elle endossera secrètement son rôle.
            </span>
          </label>
        )}
        {!game.boucDesignationPending && (
          <div role="status" className="space-y-1.5">
            <p className="font-sc text-[13px] uppercase text-[var(--dim)]">
              Mains comptées : {check.hands} sur {check.eligible} {pluralFr(check.eligible, "votant possible", "votants possibles")}
            </p>
            {check.overBy > 0 && (
              <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
                Compte incohérent : {check.hands} {pluralFr(check.hands, "main comptée", "mains comptées")} alors que{" "}
                {check.eligible} {pluralFr(check.eligible, "joueur peut", "joueurs peuvent")} voter
                {check.eligible < alive.length ? " (les autres ne votent pas à ce vote)" : ""}. Recompte les mains
                levées avant d’éliminer — rien ne t’empêche de continuer si le compte est juste.
              </p>
            )}
            {check.mayorWithoutHand && (
              <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
                Couronne posée sur {check.mayorWithoutHand}, mais aucune main comptée pour lui : la main du Maire
                doit aussi figurer dans les + / −, la couronne n’ajoute que sa seconde voix.
              </p>
            )}
            {check.doubleWithoutHand && doubleVoter && (
              <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
                ×2 posé sur {check.doubleWithoutHand}, mais aucune main comptée pour lui : la main de{" "}
                {doubleVoter.name} doit aussi figurer dans les + / −, le ×2 n’ajoute que sa seconde voix.
              </p>
            )}
            {check.mayorCannotVote && (
              <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
                Couronne posée, mais elle ne compte pas : le Maire ne vote pas à ce vote, sa seconde voix n’est
                pas ajoutée au total.
              </p>
            )}
            {check.doubleCannotVote && (
              <p className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
                ×2 posé, mais il ne compte pas : le désigné du Bouc Émissaire ne vote pas à ce vote, sa seconde
                voix n’est pas ajoutée au total.
              </p>
            )}
          </div>
        )}
        <ul ref={voteRovingRef} className="space-y-2">
          {alive.map((p) => (
            <li key={p.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                <RoleMedallion roleId={p.roleId} camp={roleOf(p)?.camp ?? "village"} size="sm" />
                <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
                  {p.name}
                  {p.isMayor && (
                    <span className="ml-1.5 inline-flex items-center gap-1 text-xs text-[var(--accent-hi)]">
                      <Crown size={12} aria-hidden /> Maire
                    </span>
                  )}
                  {idiotGraceLabel(p) && (
                    <span className="ml-1.5 text-xs text-[#cdbcf2]">{idiotGraceLabel(p)}</span>
                  )}
                  {p.id === game.crowTargetId && (
                    <span className="ml-1.5 text-xs text-[#cdbcf2]">dont 2 voix du Corbeau</span>
                  )}
                </span>
                {confirmId === p.id ? (
                  <>
                    <button
                      type="button"
                      id={`confirm-eliminate-${p.id}`}
                      aria-label={`Confirmer l’élimination de ${p.name}`}
                      data-advance-guard=""
                      onClick={() => {
                        // « Confirmer » apparaît à la place d'« Éliminer » :
                        // un double-toucher ne doit pas confirmer tout seul.
                        if (!claimAdvance()) return;
                        eliminate(p.id);
                      }}
                      className="shrink-0 rounded-lg bg-[var(--blood)] px-3 py-2 text-sm font-semibold text-white"
                    >
                      Confirmer
                    </button>
                    <button
                      type="button"
                      id={`cancel-eliminate-${p.id}`}
                      aria-label={`Annuler l’élimination de ${p.name}`}
                      onClick={disarmConfirm}
                      className="btn-ghost shrink-0 rounded-lg px-2.5 py-2 text-sm text-[var(--dim)]"
                    >
                      Annuler
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    id={`eliminate-${p.id}`}
                    aria-label={`Éliminer ${p.name}`}
                    onClick={() => {
                      armAdvanceGuard();
                      armConfirm(p.id, true);
                    }}
                    className="shrink-0 rounded-lg border border-[var(--blood)] px-2.5 py-2 text-sm text-[#e88a80]"
                  >
                    Éliminer
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                {mayor && (
                  <>
                    <button
                      type="button"
                      aria-label={`Voix du Maire pour ${p.name}`}
                      aria-pressed={mayorTargetId === p.id}
                      title="Le Maire a voté pour ce joueur : sa voix compte double (+1)"
                      onClick={() => setMayorTargetId(mayorTargetId === p.id ? null : p.id)}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition active:scale-[0.95] ${
                        mayorTargetId === p.id
                          ? "border-[var(--accent)] bg-[#2b2110] text-[#ffe9ad] shadow-[0_0_0_1px_var(--accent)]"
                          : "btn-ghost text-[var(--dim)]"
                      }`}
                    >
                      <Crown size={16} aria-hidden />
                    </button>
                    <span className={`text-xs ${mayorTargetId === p.id ? "font-medium text-[var(--accent-hi)]" : "text-[var(--dim)]"}`}>
                      Voix du Maire
                    </span>
                  </>
                )}
                {doubleVoter && (
                  <>
                    <button
                      type="button"
                      aria-label={`Vote double de ${doubleVoter.name} pour ${p.name}`}
                      aria-pressed={doubleTargetId === p.id}
                      title={`${doubleVoter.name} a voté pour ce joueur : son vote compte double (+1)`}
                      onClick={() => setDoubleTargetId(doubleTargetId === p.id ? null : p.id)}
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border text-[13px] font-semibold transition active:scale-[0.95] ${
                        doubleTargetId === p.id
                          ? "border-[var(--accent)] bg-[#2b2110] text-[#ffe9ad] shadow-[0_0_0_1px_var(--accent)]"
                          : "btn-ghost text-[var(--dim)]"
                      }`}
                    >
                      ×2
                    </button>
                    <span className={`text-xs ${doubleTargetId === p.id ? "font-medium text-[var(--accent-hi)]" : "text-[var(--dim)]"}`}>
                      Vote double
                    </span>
                  </>
                )}
                {/* − / compteur / + restent groupés : si la ligne se
                    replie sur petit écran, c'est le groupe entier qui
                    passe dessous, jamais le + tout seul. */}
                <span className="ml-auto flex shrink-0 items-center gap-2.5 max-[360px]:gap-1.5">
                <button type="button" aria-label={`Retirer une voix à ${p.name}`} disabled={(votes[p.id] ?? 0) <= 0} onClick={() => setVotes({ ...votes, [p.id]: (votes[p.id] ?? 0) - 1 })} className="btn-ghost flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"><Minus size={16} aria-hidden /></button>
                <span className="w-10 text-center max-[360px]:w-8">
                  <span className="font-display text-[19px]">{votes[p.id] ?? 0}</span>
                  {totalFor(p) !== (votes[p.id] ?? 0) && (
                    <span className="block text-[11px] text-[var(--accent-hi)]">= {totalFor(p)} voix</span>
                  )}
                </span>
                <button type="button" aria-label={`Ajouter une voix à ${p.name}`} onClick={() => setVotes({ ...votes, [p.id]: (votes[p.id] ?? 0) + 1 })} className="btn-ghost flex h-11 w-11 items-center justify-center rounded-lg"><Plus size={16} aria-hidden /></button>
                </span>
              </div>
            </li>
          ))}
        </ul>
        {confirmId && check.missing > 0 && (
          <p role="alert" className="rounded-xl border border-[#6d5c2e] bg-black/25 px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
            Avant de confirmer : il reste {check.missing} {pluralFr(check.missing, "voix non comptée", "voix non comptées")}{" "}
            ({check.hands} {pluralFr(check.hands, "main", "mains")} sur {check.eligible}{" "}
            {pluralFr(check.eligible, "votant", "votants")}). Abstentions, ou compte incomplet ? Tu peux
            confirmer quand même.
          </p>
        )}
        {tied && maxTotal > 0 && (
          <p role="alert" className="text-sm leading-relaxed text-[#eec27a]">
            Égalité entre {leaders.map((p) => p.name).join(", ")} ({maxTotal} voix).{" "}
            {bouc
              ? `C’est le Bouc Émissaire (${bouc.name}) qui tombe à leur place : touche le bouton ci-dessous.`
              : mayor
                ? `C’est au Maire (${mayor.name}) de trancher entre les ex æquo : touche « Éliminer » sur le joueur qu’il désigne.`
                : "Sans Maire pour trancher, organise un second tour entre les ex æquo, puis recompte les voix."}
          </p>
        )}
        {tied && maxTotal > 0 && bouc && (
          // Même confirmation en deux touchers que les lignes du vote :
          // le premier arme (la ligne du Bouc montre aussi
          // « Confirmer »), le second élimine. Un toucher distrait ne
          // fait plus tomber le Bouc Émissaire d'un coup.
          <GhostButton
            guarded
            onClick={() => {
              if (confirmId !== bouc.id) {
                armConfirm(bouc.id, false);
                return;
              }
              eliminate(bouc.id);
            }}
          >
            <span className="inline-flex items-center gap-2">
              <RoleMedallion roleId="bouc_emissaire" camp="village" size="sm" />
              {confirmId === bouc.id
                ? `Confirmer : éliminer le Bouc Émissaire (${bouc.name}) ?`
                : `Éliminer le Bouc Émissaire (${bouc.name}) — c’est lui qui tombe en cas d’égalité`}
            </span>
          </GhostButton>
        )}
      </StepCard>
      {/* Le gros bouton du bas suit la même confirmation en deux
          touchers que les lignes : premier toucher, il arme (et la
          ligne du condamné montre « Confirmer / Annuler ») ; second
          toucher, il élimine. Avant, il éliminait en un seul toucher,
          contournant la confirmation des lignes. Le garde
          anti-double-toucher (guarded) empêche le second toucher
          d'un double-toucher de confirmer à l'insu du narrateur. */}
      <PrimaryButton
        guarded
        disabled={maxTotal === 0 || tied}
        onClick={() => {
          const leader = leaders[0];
          if (!leader) return;
          if (confirmId !== leader.id) {
            armConfirm(leader.id, false);
            return;
          }
          eliminate(leader.id);
        }}
      >
        {maxTotal === 0
          ? "Compte d’abord les voix"
          : tied
            ? "Égalité : départage les candidats"
            : confirmId === leaders[0]?.id
              ? `Confirmer : éliminer ${leaders[0]?.name} (${maxTotal} voix) ?`
              : `Éliminer ${leaders[0]?.name} (${maxTotal} voix)`}
      </PrimaryButton>
      {tied && maxTotal > 0 && !bouc && !mayor && (
        // Second tour sans Maire ni Bouc pour trancher : remettre les
        // mains à zéro d'un toucher, sans recompter par-dessus le
        // premier compte (double comptage).
        <GhostButton
          onClick={() => {
            setVotes({});
            setMayorTargetId(null);
            setDoubleTargetId(null);
            setVoteResetNonce((n) => n + 1);
            disarmConfirm();
          }}
        >
          Second tour : remettre les mains à zéro
        </GhostButton>
      )}
      <GhostButton
        onClick={() =>
          save({
            ...game,
            phase: "day_debate",
            scene: "day",
            sceneText: "Le village débat : qui sont les loups ?",
            announcement: null,
          })
        }
      >
        ← Revenir aux débats
      </GhostButton>
    </div>
  );
}

/* ------------------------------------------------------------- game over */

export function GameOverScreen({
  game,
  save,
  onHome,
}: {
  game: GameState;
  save: Save;
  onHome: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  // Recommencer efface l'écran de fin : confirmation en deux touchers,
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
  return (
    <div className="space-y-4">
      <StepCard
        kicker="Fin de partie"
        title={game.winner ? winnerLabel(game.winner) : "Partie terminée"}
        call="Merci à tous les joueurs ! Voici les rôles de chacun, enfin révélés."
      >
        <ul className="space-y-2">
          {game.players.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-black/25 px-3.5 py-2.5">
              <RoleMedallion roleId={p.roleId} camp={roleOf(p)?.camp ?? "village"} size="sm" dimmed={!p.alive} />
              <span className={`font-display min-w-0 text-[17px] [overflow-wrap:anywhere] ${p.alive ? "" : "text-[var(--dim)] line-through"}`}>{p.name}</span>
              <span className="min-w-0 text-sm text-[var(--dim)]">
                {roleOf(p)?.name}
                {p.isMayor ? " · Maire" : ""}
                {p.alive ? " · a survécu" : ` · ${p.deathCause ?? "éliminé"}`}
                {p.loverId ? " · amoureux" : ""}
              </span>
            </li>
          ))}
        </ul>
      </StepCard>
      <div>
        <PrimaryButton
          guarded
          onClick={() => {
            if (!confirmRestart) {
              setConfirmRestart(true);
              return;
            }
            setConfirmRestart(false);
            save(restartGameState(game));
          }}
        >
          <span className="inline-flex items-center justify-center gap-2">
            <RotateCcw size={18} aria-hidden />
            {confirmRestart ? "Confirmer : recommencer la partie ?" : "Recommencer la partie"}
          </span>
        </PrimaryButton>
        <p className="mt-2 text-center text-sm leading-relaxed text-[var(--dim)]">
          Mêmes joueurs, même composition : on repart à la distribution des cartes.
          Les prénoms et les places autour de la table sont conservés.
          {((game.composition["sectaire"] ?? 0) > 0 || game.comedienCentreCards.includes("sectaire")) &&
            " Le Sectaire changeant de main, tu redésigneras d’abord en privé le groupe qu’il déteste : l’ancienne division est effacée."}
        </p>
      </div>
      {renaming ? (
        <PlayerNamesEditor game={game} save={save} onDone={() => setRenaming(false)} />
      ) : (
        <GhostButton className="w-full" onClick={() => setRenaming(true)}>
          <span className="inline-flex items-center justify-center gap-2">
            <Pencil size={15} aria-hidden />
            Modifier les prénoms des joueurs
          </span>
        </GhostButton>
      )}
      <GhostButton className="w-full" onClick={onHome}>
        Retour à l’accueil
      </GhostButton>
    </div>
  );
}
