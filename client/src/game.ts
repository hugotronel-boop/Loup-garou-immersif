// Game model and rules engine for Loup-Garou Immersif.
//
// Rules follow the official booklet « Le Pacte » (Asmodée / Zygomatic) of
// Les Loups-Garous de Thiercelieux: the 32 characters, the official call
// order of the booklet's page « LES TOURS DE JEU » (Le Pacte © 2024) and
// the official victory conditions. The narrator
// drives everything manually: these helpers only compute what the rules
// imply (night order, dawn resolution, win conditions) so the narrator can
// validate, adjust or override at every step.

import type { GameState } from "../../server/src/actions";
import { clampWithEllipsis, pluralFr } from "./text";

export type { GameState };
export type Player = GameState["players"][number];
export type Scene = GameState["scene"];
export type Camp = "loups" | "village" | "solo";

export interface RoleDef {
  id: string;
  name: string;
  camp: Camp;
  description: string;
  /** Position in the night call order (Le Pacte © 2024, page « LES TOURS DE JEU »); null = does not wake at night. */
  nightOrder: number | null;
  firstNightOnly?: boolean;
  max?: number;
  /** Retiré des choix pour les nouvelles parties (le Pyromane, en attendant les parties avec bâtiments) ; le moteur le garde pour les parties déjà commencées. */
  hidden?: boolean;
}

export const ROLES: RoleDef[] = [
  { id: "loup_garou", name: "Loup-Garou", camp: "loups", nightOrder: 50, description: "Chaque nuit, les Loups-Garous se réveillent ensemble et désignent une victime à dévorer." },
  { id: "grand_mechant_loup", name: "Grand Méchant Loup", camp: "loups", nightOrder: 55, max: 1, description: "Tant qu’aucun Loup-Garou, Enfant Sauvage ou Chien-Loup devenu loup n’est éliminé, il se réveille seul une seconde fois et peut dévorer une deuxième victime." },
  { id: "infect_pere_des_loups", name: "Infect Père des Loups", camp: "loups", nightOrder: 53, max: 1, description: "Chasse avec la meute. Une seule fois dans la partie, au lieu de dévorer, il peut infecter la victime : elle survit mais devient secrètement un Simple Loup-Garou. L’infection ne fonctionne pas sur l’Ancien lors de sa première morsure." },
  { id: "loup_blanc", name: "Loup-Garou Blanc", camp: "solo", nightOrder: 52, max: 1, description: "Chaque nuit, il dévore avec la meute. Une nuit sur deux, il se réveille seul et peut éliminer un Loup-Garou. Son but : rester le seul survivant du village." },
  { id: "villageois", name: "Simple Villageois", camp: "village", nightOrder: null, description: "Aucun pouvoir particulier : son arme est la discussion et le vote du jour." },
  { id: "villageois_villageois", name: "Villageois-Villageois", camp: "village", nightOrder: null, max: 1, description: "Aucun pouvoir. Particularité : le village a la certitude absolue que son propriétaire est bel et bien un Simple Villageois innocent." },
  { id: "voyante", name: "Voyante", camp: "village", nightOrder: 12, max: 1, description: "Chaque nuit, elle découvre secrètement le rôle d’un joueur de son choix." },
  { id: "sorciere", name: "Sorcière", camp: "village", nightOrder: 60, max: 1, description: "Elle possède une potion de vie et une potion de mort, chacune utilisable une seule fois dans la partie." },
  { id: "chasseur", name: "Chasseur", camp: "village", nightOrder: null, max: 1, description: "S’il meurt, il peut immédiatement éliminer un joueur de son choix en guise de dernière volonté." },
  { id: "cupidon", name: "Cupidon", camp: "village", nightOrder: 10, firstNightOnly: true, max: 1, description: "La première nuit, il désigne deux amoureux. Si l’un meurt, l’autre meurt de chagrin." },
  { id: "petite_fille", name: "Petite Fille", camp: "village", nightOrder: null, max: 1, description: "Elle peut entrouvrir les yeux pendant le tour des Loups-Garous pour tenter de les identifier." },
  { id: "voleur", name: "Voleur", camp: "village", nightOrder: 5, firstNightOnly: true, max: 1, description: "Quand il est en jeu, on ajoute deux cartes Simple Villageois au paquet : deux cartes restent donc non distribuées, posées au centre. La première nuit, il peut échanger sa carte contre l’une des deux. Si les deux cartes restantes sont des Loups-Garous, il est obligé d’échanger contre un des deux Loups-Garous." },
  { id: "salvateur", name: "Salvateur", camp: "village", nightOrder: 26, max: 1, description: "Chaque nuit, appelé avant les Loups-Garous, il désigne un joueur à protéger : ce joueur ne peut pas être dévoré cette nuit-là, même si les loups l’ont désigné. Il peut se protéger lui-même, mais jamais le même joueur deux nuits de suite." },
  { id: "ancien", name: "Ancien", camp: "village", nightOrder: null, max: 1, description: "Il survit à la première attaque des Loups-Garous. S’il est éliminé par le village, tous les villageois perdent leur pouvoir." },
  { id: "renard", name: "Renard", camp: "village", nightOrder: 14, max: 1, description: "Chaque nuit, il flaire un groupe de trois voisins : il sait s’il contient un loup. Sinon, il perd son pouvoir." },
  { id: "enfant_sauvage", name: "Enfant Sauvage", camp: "village", nightOrder: 19, firstNightOnly: true, max: 1, description: "La première nuit, il choisit un modèle. Si ce modèle meurt, il devient Loup-Garou." },
  { id: "chien_loup", name: "Chien-Loup", camp: "village", nightOrder: 28, firstNightOnly: true, max: 1, description: "La première nuit, juste avant l’appel de la meute, il choisit de rester villageois fidèle ou de devenir Loup-Garou." },
  { id: "ange", name: "Ange", camp: "solo", nightOrder: null, max: 1, description: "S’il est éliminé dès le premier tour — par le vote, la dévoration ou le poison — il remporte la partie seul. Ensuite, il joue comme un villageois." },
  { id: "joueur_de_flute", name: "Joueur de Flûte", camp: "solo", nightOrder: 70, max: 1, description: "Chaque nuit, il charme deux joueurs. Quand tous les joueurs en vie sont charmés, il gagne seul." },
  { id: "chevalier", name: "Chevalier à l’épée rouillée", camp: "village", nightOrder: null, max: 1, description: "S’il est dévoré, le premier Loup-Garou à sa gauche est contaminé par la rouille et sera éliminé au début de la nuit suivante (révélé le matin d’après)." },
  { id: "bouc_emissaire", name: "Bouc Émissaire", camp: "village", nightOrder: null, max: 1, description: "En cas d’égalité au vote du village, c’est lui qui est éliminé à la place des ex æquo. En mourant, il désigne un joueur : au prochain vote, ce joueur votera double, ou ne votera pas du tout, selon son choix." },
  { id: "comedien", name: "Comédien", camp: "village", nightOrder: 7, max: 1, description: "Avant la partie, le meneur choisit 3 cartes à pouvoirs spéciaux posées au centre. Chaque nuit, le Comédien peut en désigner une et emprunter son pouvoir jusqu’à la nuit suivante : la carte utilisée est retirée pour les nuits suivantes. Il est rappelé à l’appel du rôle emprunté même si le vrai rôle est absent ou mort — seul, il exerce alors le pouvoir. Si le vrai rôle est en vie, ils se réveillent ensemble et partagent un seul pouvoir : une seule carte sondée pour la Voyante et le Comédien-Voyante, des potions communes pour la Sorcière. Un rôle sans appel de nuit (Chasseur, Ancien, Idiot…) lui donne son pouvoir passif jusqu’à la nuit suivante." },
  { id: "corbeau", name: "Corbeau", camp: "village", nightOrder: 22, max: 1, description: "Chaque nuit, avant le réveil des Loups-Garous, il désigne un joueur suspect : ce joueur aura automatiquement deux voix de plus contre lui au prochain vote du village." },
  { id: "pyromane", name: "Pyromane", camp: "village", nightOrder: 24, max: 1, hidden: true, description: "Une seule fois dans la partie, il désigne un bâtiment à incendier : au matin, le bâtiment est retiré et son occupant devient Vagabond. Si le bâtiment abritait la victime des loups, le premier Loup-Garou à droite de la victime est carbonisé et il n’y a pas de victime." },
  { id: "idiot", name: "Idiot du Village", camp: "village", nightOrder: null, max: 1, description: "Si le village vote contre lui, il retourne sa carte et est gracié : il continue à jouer mais perd son droit de vote. Dévoré ou abattu par le Chasseur, il est éliminé normalement." },
  { id: "montreur_d_ours", name: "Montreur d’Ours", camp: "village", nightOrder: null, max: 1, description: "Il ne se réveille pas la nuit. Chaque matin, au réveil de tout le village, juste après la révélation des victimes, si un Loup-Garou vivant est l’un de ses deux voisins, son ours grogne : « grrrr », un loup est tout près." },
  { id: "juge_begue", name: "Juge Bègue", camp: "village", nightOrder: 16, firstNightOnly: true, max: 1, description: "La première nuit, il montre au meneur son signe secret. Une seule fois dans la partie, lors d’un vote du village, il peut exiger deux votes consécutifs et deux éliminations." },
  { id: "deux_soeurs", name: "Deux Sœurs", camp: "village", nightOrder: 17, max: 2, description: "Chaque nuit, elles se réveillent ensemble et se reconnaissent. À prendre par paire (0 ou 2 cartes)." },
  { id: "trois_freres", name: "Trois Frères", camp: "village", nightOrder: 18, max: 3, description: "Chaque nuit, ils se réveillent ensemble et se reconnaissent. À prendre par trio (0 ou 3 cartes)." },
  { id: "servante", name: "Servante Dévouée", camp: "village", nightOrder: null, max: 1, description: "Avant que la carte du joueur éliminé par le vote soit révélée, elle peut prendre sa place : elle perd sa carte, prend celle du mort sans la dévoiler et endosse son rôle jusqu’à la fin. Interdit si elle est amoureuse." },
  { id: "sectaire", name: "Abominable Sectaire", camp: "solo", nightOrder: null, max: 1, description: "Avant la partie, le meneur divise le village en deux groupes. Le Sectaire doit éliminer tous les joueurs du groupe qu’il déteste pour gagner seul. Il n’a pas de pouvoir particulier." },
  { id: "gitane", name: "Gitane", camp: "village", nightOrder: 65, max: 1, description: "Chaque nuit, elle choisit l’une de ses cartes numérotées encore disponibles (1, 2, 3, 4) : la carte choisie est retirée pour les nuits suivantes — si elle a pris la 2, il restera 1, 3 et 4 — et le reste se joue en vrai, autour de la table. Elle peut aussi désigner un habitant qui deviendra Spirite le matin suivant." },
];

export const ROLE_MAP: Record<string, RoleDef> = Object.fromEntries(ROLES.map((r) => [r.id, r]));
// Hidden alias: games saved before the official rename called the protector
// « Garde ». Those saved roles keep resolving to the Salvateur.
const salvateurDef = ROLE_MAP["salvateur"];
if (salvateurDef) ROLE_MAP["garde"] = salvateurDef;

export function roleOf(player: Player): RoleDef | null {
  return player.roleId ? (ROLE_MAP[player.roleId] ?? null) : null;
}

/** Every wolf-kind role: counts for the wolves' wake-up and the village's goal. */
export function isWolfRole(roleId: string | null): boolean {
  return (
    roleId === "loup_garou" ||
    roleId === "grand_mechant_loup" ||
    roleId === "infect_pere_des_loups" ||
    roleId === "loup_blanc"
  );
}

/**
 * Pack wolves only (the Loup-Garou Blanc plays for himself): used for the
 * wolves' parity victory and for the Grand Méchant Loup's condition.
 */
export function isPackWolf(roleId: string | null): boolean {
  return isWolfRole(roleId) && roleId !== "loup_blanc";
}

let uidCounter = 0;
export function uid(prefix: string): string {
  uidCounter += 1;
  // Suffixe aléatoire : deux écrans (téléphone + projection) peuvent
  // créer une entrée de journal dans la même milliseconde avec le même
  // compteur local — l'identifiant doit rester unique entre écrans.
  const random = Math.floor(Math.random() * 0xffffff).toString(36);
  return `${prefix}-${Date.now().toString(36)}-${uidCounter}-${random}`;
}

export function emptyNight(): GameState["night"] {
  return {
    wolfVictimId: null,
    gmlVictimId: null,
    seerTargetId: null,
    witchSaved: false,
    witchPoisonId: null,
    guardTargetId: null,
    foxLostPower: false,
    whiteWolfVictimId: null,
    infect: false,
    witchSavedVictimId: null,
    spiriteId: null,
    foxTargetId: null,
    charmedTonightIds: [],
  };
}

/**
 * Changer la victime de la meute en revenant en arrière dans la nuit
 * invalide les décisions déjà prises pour l'ancienne victime, sur
 * toutes les surfaces (téléphone, projection, table) : l'infection
 * notée pour elle ne doit pas se reporter en silence sur la nouvelle
 * victime, le sauvetage de la Sorcière ne doit pas rester accroché à
 * un joueur qui n'est plus en danger (il bloquerait même son
 * empoisonnement), et un poison déjà visé sur la nouvelle victime
 * mourrait avec elle sans effet. Le narrateur re-décide aux étapes
 * de l'Infect et de la Sorcière, sans effet fantôme ni double
 * consommation — les potions et l'infection ne sont consommées qu'à
 * l'aube.
 */
export function nightWithWolfVictim(night: GameState["night"], id: string | null): GameState["night"] {
  const changed = id !== night.wolfVictimId;
  const gmlVictimId = id !== null && id === night.gmlVictimId ? null : night.gmlVictimId;
  const savedId = night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null);
  const saveStillValid = savedId !== null && (savedId === id || savedId === gmlVictimId);
  return {
    ...night,
    wolfVictimId: id,
    gmlVictimId,
    infect: changed ? false : night.infect,
    witchSavedVictimId: saveStillValid ? savedId : null,
    witchSaved: saveStillValid && savedId === id,
    witchPoisonId: id !== null && night.witchPoisonId === id ? null : night.witchPoisonId,
  };
}

/** Même nettoyage quand le Grand Méchant Loup change de seconde victime. */
export function nightWithGmlVictim(night: GameState["night"], id: string | null): GameState["night"] {
  const savedId = night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null);
  const saveStillValid = savedId !== null && (savedId === night.wolfVictimId || savedId === id);
  return {
    ...night,
    gmlVictimId: id,
    witchSavedVictimId: saveStillValid ? savedId : null,
    witchSaved: saveStillValid && savedId === night.wolfVictimId,
    witchPoisonId: id !== null && night.witchPoisonId === id ? null : night.witchPoisonId,
  };
}

export function newGameState(title: string): GameState {
  return {
    version: 1,
    revision: 0,
    title,
    phase: "setup_players",
    round: 1,
    players: [],
    composition: {},
    options: { revealRoleOnDeath: true, mayorEnabled: true, displayMode: "projection" },
    tableLayout: [],
    mayorId: null,
    nightStepIndex: 0,
    nightfallAllHomePending: false,
    night: emptyNight(),
    witchLifeUsed: false,
    witchDeathUsed: false,
    ancienSurvived: false,
    renardPowerLost: false,
    charmedIds: [],
    infectUsed: false,
    pyromaneUsed: false,
    crowTargetId: null,
    judgeUsed: false,
    secondVotePending: false,
    sectaireHated: [],
    comedienCards: [],
    comedienCentreCards: [],
    comedienPlayedRound: null,
    noVoteIds: [],
    boucDesignationPending: false,
    voleurCards: [],
    enfantModeleId: null,
    pendingKnightWolfId: null,
    pendingKnightWolfIds: [],
    rustDeathIds: [],
    villagePowersLost: false,
    prevGuardTargetId: null,
    lastNightDeaths: [],
    pendingHunterId: null,
    pendingHunterIds: [],
    pendingMayorDeath: false,
    chainFrom: null,
    winner: null,
    journal: [],
    scene: "title",
    sceneText: "Le village de Thiercelieux s’apprête à s’endormir…",
    announcement: null,
    manualImage: null,
    voteReveal: null,
    nightStepPlan: [],
    nightStepKey: null,
    comedienBorrowedRoleId: null,
    gitaneCards: [1, 2, 3, 4],
    gitanePlayedRound: null,
    doubleVoteId: null,
  };
}

/**
 * « Recommencer la partie » (bouton de fin de partie, sur le téléphone
 * du narrateur comme sur les projections) : mêmes joueurs — prénoms,
 * ordre d'assise et places autour de la table conservés —, même
 * composition, mêmes options, et retour direct à la distribution des
 * cartes. Tout le reste repart à zéro : rôles retirés, morts et
 * amoureux effacés, Maire déchu, potions pleines, pouvoirs restaurés,
 * cartes du Comédien reposées au centre (les trois choisies à la
 * préparation, même celles déjà jouées), cartes de la Gitane
 * reconstituées, journal neuf. Le groupe détesté du Sectaire, lui,
 * n'est PAS conservé : la carte va changer de main à la nouvelle
 * distribution, l'ancienne division ne doit ni s'appliquer en
 * silence au nouveau Sectaire, ni sauter l'étape de division. Quand
 * le Sectaire est en jeu (dans la composition ou parmi les cartes du
 * Comédien), on repasse donc par l'écran de composition, où le
 * narrateur redésigne la division en privé sur son téléphone —
 * jamais sur la projection ni sur la table — avant de distribuer.
 * Deux autres cas repassent aussi par la composition, seule façon
 * honnête de réparer : une partie ancienne dont les cartes du
 * Comédien déjà jouées ne sont plus connues (préparée avant
 * `comedienCentreCards`), ou une composition qui ne correspond plus
 * au nombre de joueurs.
 */
export function restartGameState(state: GameState): GameState {
  const centreCards =
    state.comedienCentreCards.length === 3 ? [...state.comedienCentreCards] : [...state.comedienCards];
  const hasComedien = (state.composition["comedien"] ?? 0) > 0;
  const hasVoleur = (state.composition["voleur"] ?? 0) > 0;
  const totalCards = Object.values(state.composition).reduce((a, b) => a + b, 0);
  // Avec le Voleur, le paquet compte deux cartes de plus que de
  // joueurs (les deux cartes du centre) ; les parties préparées avant
  // cette règle comptaient autant de cartes que de joueurs et saisissaient
  // les cartes du centre au tour du Voleur — elles restent valables.
  const compositionFits =
    totalCards === state.players.length + (hasVoleur ? 2 : 0) ||
    (hasVoleur && totalCards === state.players.length);
  // Le Sectaire change de joueur à la nouvelle distribution : sa
  // division doit être redésignée en privé, à l'écran de composition,
  // avant la distribution — y compris quand c'est le Comédien qui
  // peut emprunter la carte Sectaire posée au centre.
  const hasSectaire = (state.composition["sectaire"] ?? 0) > 0 || centreCards.includes("sectaire");
  const needsComposition =
    !compositionFits || (hasComedien && centreCards.length !== 3) || hasSectaire;
  const playerIds = new Set(state.players.map((p) => p.id));
  return {
    ...newGameState(state.title),
    // Recommencer est une sauvegarde comme une autre, partie de l'état
    // actuel : elle garde sa révision, sinon le garde-fou multi-écrans
    // la prendrait pour un écran périmé et la refuserait.
    revision: state.revision ?? 0,
    phase: needsComposition ? "setup_roles" : "assign",
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      roleId: null,
      alive: true,
      isMayor: false,
      loverId: null,
      deathCause: null,
      idiotRevealed: false,
    })),
    composition: { ...state.composition },
    // Recommencer conserve le mode d'affichage, mais révélation des
    // éliminés et élection du Maire repartent toujours actives, même
    // si la partie recommencée les avait décochées avant qu'elles ne
    // deviennent obligatoires.
    options: { ...state.options, revealRoleOnDeath: true, mayorEnabled: true },
    tableLayout: state.tableLayout
      .filter((l) => playerIds.has(l.playerId))
      .map((l) => ({ ...l })),
    // Division du Sectaire effacée : elle sera redésignée en privé à
    // l'écran de composition (voir plus haut), jamais héritée.
    sectaireHated: [],
    comedienCards: centreCards,
    comedienCentreCards: centreCards,
    scene: needsComposition ? "day" : "night",
    sceneText: needsComposition
      ? "Le village se rassemble sur la place…"
      : "Chacun découvre secrètement son destin…",
    journal: [
      {
        id: uid("j"),
        round: 1,
        text: needsComposition
          ? hasSectaire
            ? "Partie recommencée avec les mêmes joueurs : redésigne en privé le groupe que le Sectaire déteste (l’ancienne division est effacée), vérifie la composition, puis distribue les cartes."
            : "Partie recommencée avec les mêmes joueurs : vérifie la composition (et les 3 cartes du Comédien, si besoin), puis distribue les cartes."
          : "Partie recommencée avec les mêmes joueurs et la même composition : redistribution des cartes.",
      },
    ],
  };
}

export function journal(state: GameState, text: string): GameState["journal"] {
  return boundJournal([...state.journal, { id: uid("j"), round: state.round, text }]);
}

/**
 * Note libre du narrateur, distinguée des entrées que le jeu écrit
 * lui-même par le préfixe de son identifiant (`note-…`) : elle seule
 * peut être corrigée ou supprimée depuis le journal, l'historique de
 * la partie (morts, potions, votes) reste intouchable. Aucun champ
 * nouveau dans l'état enregistré — les anciennes notes, écrites avant
 * cette distinction, restent simplement non modifiables.
 */
export function narratorNoteJournal(state: GameState, text: string): GameState["journal"] {
  return boundJournal([...state.journal, { id: uid("note"), round: state.round, text }]);
}

export function isNarratorNote(entry: GameState["journal"][number]): boolean {
  return entry.id.startsWith("note-");
}

/* ------------------------------------------- places assises et prénoms
 * L'ordre du tableau `players` EST l'ordre assis : voisins vivants du
 * Montreur d'Ours (`aliveNeighbours`), trio du Renard, premier loup à
 * gauche du Chevalier (`firstWolfToTheLeft`), groupes du Sectaire
 * (par identifiant) et ellipse automatique de la table en dérivent
 * tous. Tout le reste (rôles, amoureux, Maire, charmes, files
 * d'attente, brouillon de vote) référence les joueurs par
 * identifiant : corriger l'ordre ou un prénom ne casse donc rien,
 * à condition de le faire par ces deux helpers plutôt qu'à la main. */

/**
 * Échange un joueur avec son voisin dans l'ordre assis (direction -1 :
 * vers le début de la liste, +1 : vers la fin ; pas de bouclage aux
 * extrémités — la liste est la représentation linéaire du cercle,
 * chaque rotation du cercle s'y obtient par échanges voisins).
 * Les maisons déjà placées à la main sur la table restent attachées à
 * leur joueur (`tableLayout` par identifiant) : si les joueurs ont
 * physiquement changé de place, le narrateur déplace aussi les
 * maisons (« Placer les joueurs »). Sans placement manuel, l'ellipse
 * automatique suit le nouvel ordre toute seule.
 * Journalisé dès que les cartes sont distribuées (phase `assign` et
 * au-delà) : en pleine partie, un changement de voisins change ce que
 * l'ours et le Renard diront — la chronique doit le dire.
 */
export function movePlayerSeat(state: GameState, playerId: string, direction: -1 | 1): GameState {
  const index = state.players.findIndex((p) => p.id === playerId);
  const otherIndex = index + direction;
  const player = state.players[index];
  const other = state.players[otherIndex];
  if (!player || !other) return state;
  const players = [...state.players];
  players[index] = other;
  players[otherIndex] = player;
  const next: GameState = { ...state, players };
  if (state.phase === "setup_players" || state.phase === "setup_roles") return next;
  return {
    ...next,
    journal: journal(
      next,
      `Ordre des places corrigé par le narrateur : ${player.name} et ${other.name} échangent leurs places autour de la table (voisins de l’ours, trio du Renard et premier loup à gauche du Chevalier suivent le nouvel ordre).`,
    ),
  };
}

/**
 * Renomme des joueurs (prénoms déjà validés par l'écran : non vides,
 * sans doublon). L'historique du journal garde l'ancien prénom — la
 * correction y est ajoutée comme une entrée neuve dès que les cartes
 * sont distribuées — mais ce qui est EN COURS d'affichage suit le
 * nouveau prénom : annonce publique projetée, texte de scène, carte
 * de révélation du vote et cause de mort (« Abattu par le Chasseur
 * (prénom) »). Sans cela, la projection continuerait d'annoncer un
 * prénom que plus personne ne porte. Le remplacement ne touche que
 * les occurrences bornées par un caractère non alphabétique (un
 * prénom court ne doit pas mordre dans un mot plus long), et passe
 * par des marqueurs temporaires pour qu'un échange de prénoms entre
 * deux joueurs ne s'écrase pas lui-même.
 */
export function applyPlayerRenames(
  state: GameState,
  renames: { id: string; name: string }[],
): GameState {
  const changes = renames
    .map((rename) => {
      const player = state.players.find((p) => p.id === rename.id);
      return player && player.name !== rename.name
        ? { id: rename.id, from: player.name, to: rename.name }
        : null;
    })
    .filter((change): change is { id: string; from: string; to: string } => change !== null);
  if (changes.length === 0) return state;

  const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bounded = (name: string) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, "gu");
  const markers = changes.map((_, i) => `\u0001${i}\u0002`);
  const syncText = (text: string): string => {
    let synced = text;
    changes.forEach((change, i) => {
      synced = synced.replace(bounded(change.from), markers[i] ?? "");
    });
    changes.forEach((change, i) => {
      synced = synced.split(markers[i] ?? "\u0000").join(change.to);
    });
    return synced;
  };

  const nameById = new Map(changes.map((change) => [change.id, change.to]));
  let next: GameState = {
    ...state,
    players: state.players.map((p) => {
      const renamed = nameById.get(p.id);
      return {
        ...p,
        name: renamed ?? p.name,
        deathCause: p.deathCause === null ? null : syncText(p.deathCause),
      };
    }),
    sceneText: syncText(state.sceneText),
    announcement: state.announcement
      ? {
          ...state.announcement,
          title: syncText(state.announcement.title),
          lines: state.announcement.lines.map(syncText),
        }
      : null,
    voteReveal: state.voteReveal
      ? {
          ...state.voteReveal,
          name: syncText(state.voteReveal.name),
          title: syncText(state.voteReveal.title),
          lines: state.voteReveal.lines.map(syncText),
        }
      : null,
  };
  if (state.phase !== "setup_players" && state.phase !== "setup_roles") {
    for (const change of changes) {
      next = {
        ...next,
        journal: journal(
          next,
          `« ${change.from} » s’appelle désormais « ${change.to} » (correction du narrateur ; les anciennes entrées du journal gardent l’ancien prénom).`,
        ),
      };
    }
  }
  return next;
}

/* ------------------------------------------------- bornes d'enregistrement
 * Le schéma serveur borne chaque champ (longueurs, tailles de listes).
 * Une très grande partie peut produire des valeurs au-delà : entrée de
 * journal listant les 47 joueurs ou les 31 rôles de la composition,
 * aube à plus de 6 lignes, appel du Comédien passif de plus de 300
 * caractères, cause de mort du Chasseur avec un prénom de 40
 * caractères, journal de plus de 500 entrées en partie très longue…
 * Sans bornage, l'enregistrement échouait alors en pleine partie, et
 * chaque sauvegarde suivante aussi (l'état restait hors bornes).
 * `boundGameState` ramène donc tout état dans les bornes du schéma
 * avant envoi — appliqué à chaque sauvegarde (voir App.tsx) — sans
 * jamais toucher à l'état de jeu lui-même : seuls les textes trop
 * longs sont coupés avec une ellipse visible, les lignes d'annonce en
 * trop sont fusionnées dans la dernière, et le journal, quand il
 * dépasse le plafond, retire ses plus anciennes entrées en le disant
 * dans une entrée de tête qui compte les entrées retirées. */

export const JOURNAL_MAX_ENTRIES = 1200;
const JOURNAL_TEXT_MAX = 2000;
const ANNOUNCEMENT_MAX_LINES = 12;
const JOURNAL_TRUNCATED_PREFIX = "Journal borné pour l’enregistrement : ";

// Coupe sur frontière de graphème (text.ts) : un emoji ou un accent
// combinant à la frontière ne devient jamais « � » ni lettre orpheline,
// et la borne UTF-16 du schéma serveur reste respectée, ellipse comprise.
function clampText(text: string, max: number): string {
  return clampWithEllipsis(text, max);
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value) || min));
}

/** Le journal ramené dans ses bornes : textes coupés à 2000 caractères
 *  (ellipse visible), et au-delà de 1200 entrées, les plus anciennes
 *  retirées derrière une entrée de tête qui le dit et les compte —
 *  jamais de perte silencieuse. */
export function boundJournal(entries: GameState["journal"]): GameState["journal"] {
  const bounded = entries.map((entry) => ({
    ...entry,
    round: clampInt(entry.round, 0, 999),
    text: clampText(entry.text || "—", JOURNAL_TEXT_MAX),
  }));
  if (bounded.length <= JOURNAL_MAX_ENTRIES) return bounded;
  // Une entrée de tête d'un bornage précédent porte déjà un compte :
  // on l'additionne au lieu de le remettre à un.
  let alreadyDropped = 0;
  let rest = bounded;
  const head = bounded[0];
  // Reconnaissance tolérante : les anciennes entrées portent
  // l'apostrophe droite et l'espace ordinaire, les nouvelles
  // l'apostrophe typographique et l'espace insécable.
  const headMatch = head ? /^Journal borné pour l['’]enregistrement\s*:\s*(\d+) ancienne/.exec(head.text) : null;
  if (head && headMatch) {
    const match = headMatch;
    alreadyDropped = match ? Number(match[1]) : 0;
    rest = bounded.slice(1);
  }
  const dropped = rest.length - (JOURNAL_MAX_ENTRIES - 1);
  const kept = rest.slice(dropped);
  const total = alreadyDropped + dropped;
  return [
    {
      id: uid("j"),
      round: kept[0]?.round ?? 0,
      text: `${JOURNAL_TRUNCATED_PREFIX}${total} ${pluralFr(total, "ancienne entrée retirée", "anciennes entrées retirées")} pour que la partie continue de s’enregistrer — l’état du jeu, lui, est intact.`,
    },
    ...kept,
  ];
}

function boundAnnouncementLines(lines: string[]): string[] {
  const clamped = lines.map((line) => clampText(line, 200));
  if (clamped.length <= ANNOUNCEMENT_MAX_LINES) return clamped;
  // Au-delà du plafond, les lignes en trop fusionnent dans la dernière
  // (coupée avec ellipse si besoin) : le journal garde le détail.
  const head = clamped.slice(0, ANNOUNCEMENT_MAX_LINES - 1);
  const tail = clamped.slice(ANNOUNCEMENT_MAX_LINES - 1).join(" ");
  return [...head, clampText(tail, 200)];
}

const boundIds = (ids: string[]): string[] => ids.slice(0, 47).map((id) => clampText(id, 64));

/** Tout l'état ramené dans les bornes du schéma serveur, pour qu'aucune
 *  sauvegarde ne puisse échouer sur une limite de taille ou de longueur,
 *  même en très longue partie à 47 joueurs. Idempotent. */
export function boundGameState(state: GameState): GameState {
  return {
    ...state,
    // Révélation des rôles éliminés et élection du Maire sont
    // obligatoires : tout état qui part vers l'écran ou le serveur les
    // porte actives, même parti d'un onglet resté sur un ancien état
    // qui les avait décochées (le serveur force aussi à la lecture et
    // à l'écriture — ici, l'état local optimiste ne peut plus les
    // contredire entre deux sondages).
    options: { ...state.options, revealRoleOnDeath: true, mayorEnabled: true },
    title: clampText(state.title.trim() || "Partie", 80),
    round: clampInt(state.round, 1, 999),
    players: state.players.slice(0, 47).map((p) => ({
      ...p,
      name: clampText(p.name.trim() || "Joueur", 40),
      deathCause: p.deathCause === null ? null : clampText(p.deathCause, 120),
    })),
    composition: Object.fromEntries(
      Object.entries(state.composition).map(([roleId, n]) => [
        clampText(roleId, 40),
        clampInt(n, 0, 47),
      ]),
    ),
    tableLayout: state.tableLayout.slice(0, 47).map((place) => ({
      ...place,
      x: Math.min(1, Math.max(0, place.x)),
      y: Math.min(1, Math.max(0, place.y)),
    })),
    nightStepIndex: clampInt(state.nightStepIndex, 0, 50),
    night: { ...state.night, charmedTonightIds: boundIds(state.night.charmedTonightIds) },
    charmedIds: boundIds(state.charmedIds),
    sectaireHated: boundIds(state.sectaireHated),
    comedienCards: state.comedienCards.slice(0, 3),
    comedienCentreCards: state.comedienCentreCards.slice(0, 3),
    noVoteIds: boundIds(state.noVoteIds),
    voleurCards: state.voleurCards.slice(0, 2),
    pendingKnightWolfIds: boundIds(state.pendingKnightWolfIds),
    rustDeathIds: boundIds(state.rustDeathIds),
    lastNightDeaths: boundIds(state.lastNightDeaths),
    pendingHunterIds: boundIds(state.pendingHunterIds),
    journal: boundJournal(state.journal),
    sceneText: clampText(state.sceneText, 600),
    announcement: state.announcement
      ? {
          ...state.announcement,
          title: clampText(state.announcement.title, 120),
          lines: boundAnnouncementLines(state.announcement.lines),
        }
      : null,
    manualImage: state.manualImage === null ? null : clampText(state.manualImage, 80),
    voteReveal: state.voteReveal
      ? {
          ...state.voteReveal,
          name: clampText(state.voteReveal.name, 40),
          title: clampText(state.voteReveal.title, 120),
          lines: boundAnnouncementLines(state.voteReveal.lines),
          round: clampInt(state.voteReveal.round, 1, 999),
        }
      : null,
    nightStepPlan: state.nightStepPlan.slice(0, 40).map((step) => ({
      key: clampText(step.key, 40),
      title: clampText(step.title, 80),
    })),
    gitaneCards: state.gitaneCards.slice(0, 4),
  };
}

export interface NightStep {
  key: string;
  roleId: string | null;
  title: string;
  call: string;
  scene: Scene;
}

function hasAliveRole(state: GameState, roleId: string): boolean {
  // Resolved through roleOf so the hidden « garde » alias counts as Salvateur.
  return state.players.some((p) => p.alive && roleOf(p)?.id === roleId);
}

function anyPackWolfDead(state: GameState): boolean {
  return state.players.some((p) => !p.alive && isPackWolf(p.roleId));
}

/* ------------------------------------------------------- le Comédien */

/**
 * Le pouvoir emprunté par le Comédien vaut jusqu'à la nuit suivante
 * (livret « Le Pacte » : « utiliser le pouvoir correspondant jusqu'à la
 * nuit suivante »). `comedienBorrowedRoleId` le porte ; il est effacé à
 * la tombée de la nuit suivante, avant toute résolution de cette nuit.
 *
 * Deux cas, un seul pouvoir :
 * - le vrai rôle est absent, mort, ou n'a pas d'appel cette nuit
 *   (première nuit seulement, pouvoir passif…) : le Comédien est quand
 *   même rappelé à l'appel du rôle emprunté et exerce le pouvoir seul —
 *   la carte n'est jamais perdue ;
 * - le vrai rôle est en vie : ils se réveillent ensemble au même tour
 *   et partagent un seul pouvoir, porté par l'état unique de la nuit
 *   (une seule carte sondée, des potions communes, un seul flair…).
 */

/** Le joueur Comédien, vivant ou mort (son pouvoir passif emprunté peut
 *  se déclencher à sa mort : Chasseur, Bouc Émissaire, Ange…). */
export function comedienPlayer(state: GameState): Player | null {
  return state.players.find((p) => p.roleId === "comedien") ?? null;
}

/** Ce joueur est-il le Comédien ayant emprunté ce rôle pour cette nuit
 *  et le jour qui suit ? Vrai même mort, pour les pouvoirs qui se
 *  déclenchent à la mort. */
export function isBorrowedRole(state: GameState, player: Player, roleId: string): boolean {
  return player.roleId === "comedien" && state.comedienBorrowedRoleId === roleId;
}

/** Le Comédien en vie a-t-il emprunté ce rôle cette nuit ? */
export function hasBorrowedRole(state: GameState, roleId: string): boolean {
  const comedien = comedienPlayer(state);
  return Boolean(comedien?.alive && state.comedienBorrowedRoleId === roleId);
}

/** Ce joueur détient-il le pouvoir de ce rôle — vrai titulaire, ou
 *  Comédien qui l'a emprunté ? */
export function playerHasRolePower(state: GameState, player: Player, roleId: string): boolean {
  return roleOf(player)?.id === roleId || isBorrowedRole(state, player, roleId);
}

/**
 * Le groupe que le Sectaire déteste réellement. La division est
 * désignée avant la distribution, sans savoir qui recevra la carte :
 * si le Sectaire se retrouve lui-même dans le groupe désigné, c'est
 * l'AUTRE groupe (le complémentaire) qu'il déteste — pas son propre
 * groupe moins lui-même. Sans titulaire connu (division désignée,
 * carte pas encore attribuée), le groupe désigné est renvoyé tel
 * quel. `holderId` précise le titulaire quand il y en a plusieurs
 * (vrai Sectaire + Comédien qui l'a emprunté : chacun déteste selon
 * sa propre place dans la division).
 */
export function effectiveSectaireHatedIds(state: GameState, holderId?: string): string[] {
  const designated = state.sectaireHated.filter((id) =>
    state.players.some((p) => p.id === id),
  );
  const holder =
    (holderId ? state.players.find((p) => p.id === holderId) : undefined) ??
    state.players.find((p) => p.roleId === "sectaire") ??
    state.players.find((p) => playerHasRolePower(state, p, "sectaire"));
  if (!holder) return designated;
  if (!designated.includes(holder.id)) return designated;
  return state.players.map((p) => p.id).filter((id) => !designated.includes(id));
}

/** Les joueurs en vie qui détiennent ce pouvoir cette nuit : le vrai
 *  titulaire et/ou le Comédien qui l'a emprunté. */
export function aliveRolePowerHolders(state: GameState, roleId: string): Player[] {
  return state.players.filter((p) => p.alive && playerHasRolePower(state, p, roleId));
}

/** Un vrai titulaire de ce rôle est-il en vie (hors Comédien) ? */
export function hasAliveTrueRole(state: GameState, roleId: string): boolean {
  return hasAliveRole(state, roleId);
}

/**
 * Les rôles sans appel de nuit dont le pouvoir est passif : empruntés
 * par le Comédien, ils ne le rappellent pas à un tour de nuit ordinaire,
 * mais le pouvoir vaut jusqu'à la nuit suivante (tir du Chasseur à sa
 * mort, survie de l'Ancien, grâce de l'Idiot au vote, grognement de
 * l'Ours à l'aube, espionnage de la Petite Fille pendant le tour des
 * loups…). Le Comédien est rappelé juste après son choix pour qu'on le
 * lui dise, puis le moteur applique l'effet au moment venu.
 */
export const BORROWED_PASSIVE_ROLE_IDS = [
  "chasseur",
  "petite_fille",
  "ancien",
  "ange",
  "chevalier",
  "bouc_emissaire",
  "idiot",
  "montreur_d_ours",
  "servante",
  "sectaire",
] as const;

export function isBorrowedPassiveRole(roleId: string | null): boolean {
  return roleId !== null && (BORROWED_PASSIVE_ROLE_IDS as readonly string[]).includes(roleId);
}

/** Ce que le pouvoir passif emprunté fera, en une phrase, jusqu'à la
 *  nuit suivante. */
export function borrowedPassiveNote(roleId: string): string {
  switch (roleId) {
    case "chasseur":
      return "S’il meurt avant la nuit suivante, il abattra un joueur de son choix, comme le Chasseur.";
    case "petite_fille":
      return "Pendant le tour des Loups-Garous, il pourra entrouvrir les yeux pour les espionner — si les loups le surprennent, il est dévoré à la place de la victime.";
    case "ancien":
      return "Il survit à la première attaque des loups cette nuit (survie commune avec le vrai Ancien, si les deux sont visés). Éliminé par le village avant la nuit suivante, il emporte les pouvoirs de tous les villageois.";
    case "ange":
      return "Éliminé dès ce premier tour, il remporte la partie seul, comme l’Ange. Ensuite, le pouvoir emprunté s’éteint à la nuit suivante.";
    case "chevalier":
      return "S’il est dévoré cette nuit, le premier Loup-Garou à sa gauche sera contaminé par la rouille et mourra au début de la nuit suivante.";
    case "bouc_emissaire":
      return "En cas d’égalité au vote, il sera éliminé à la place des ex æquo ; en mourant avant la nuit suivante, il désignera qui votera double — ou ne votera pas — au prochain vote.";
    case "idiot":
      return "Condamné par le vote avant la nuit suivante, il retournera sa carte et sera gracié, mais il ne votera plus.";
    case "montreur_d_ours":
      return "À l’aube, si un Loup-Garou vivant est l’un de ses voisins, son ours grognera : « grrrr ».";
    case "servante":
      return "Au vote, avant la révélation de la carte du condamné, il pourra prendre sa place et endosser son rôle, comme la Servante Dévouée.";
    case "sectaire":
      return "Si tout le groupe détesté du Sectaire est éliminé avant la nuit suivante, il remporte la partie seul.";
    default:
      return "Son pouvoir vaut jusqu’à la nuit suivante.";
  }
}

/**
 * Ce qui va se passer pour la carte que le Comédien s'apprête à jouer
 * (ou vient de jouer), en une phrase pour le narrateur : rappelé seul
 * si le vrai rôle est absent ou mort, pouvoir partagé s'il est en vie,
 * pouvoir passif jusqu'à la nuit suivante pour les rôles sans appel.
 */
export function comedienBorrowNote(state: GameState, cardId: string): string {
  const name = ROLE_MAP[cardId]?.name ?? cardId;
  if (isBorrowedPassiveRole(cardId)) {
    return `Le Comédien emprunte ${name} : pas d’appel de nuit pour ce rôle, mais son pouvoir vaut jusqu’à la nuit suivante. ${borrowedPassiveNote(cardId)}`;
  }
  if (cardId === "voleur") {
    return "Le Comédien emprunte le Voleur : il est rappelé juste après son choix pour regarder les deux cartes du centre et échanger — ou non — sa carte de Comédien contre l’une d’elles.";
  }
  if (cardId === "chien_loup") {
    return "Le Comédien emprunte le Chien-Loup : il est rappelé juste avant l’appel de la meute pour choisir son camp — loup, il rejoint la meute pour de bon ; villageois, il reste Comédien.";
  }
  if (hasAliveTrueRole(state, cardId)) {
    const shared =
      cardId === "voyante"
        ? "une seule carte sondée pour les deux"
        : cardId === "sorciere"
          ? "des potions communes — une seule potion de vie et une seule potion de mort pour les deux"
          : cardId === "renard"
            ? "un seul flair pour les deux, et le verdict vaut pour les deux"
            : cardId === "joueur_de_flute"
              ? "deux charmes pour les deux cette nuit, pas quatre"
              : cardId === "gitane"
                ? "une seule carte numérotée pour les deux"
                : cardId === "cupidon"
                  ? "un seul couple d’amoureux pour les deux"
                  : "un seul usage du pouvoir pour les deux";
    return `Le vrai rôle ${name} est en vie : le Comédien sera rappelé avec lui, et ils partageront le même pouvoir — ${shared}.`;
  }
  const dead = state.players.some((p) => !p.alive && roleOf(p)?.id === cardId);
  return dead
    ? `Le vrai rôle ${name} est mort : le Comédien sera quand même rappelé à son appel et exercera le pouvoir seul — la carte n’est pas perdue.`
    : `Le rôle ${name} n’est pas en jeu : le Comédien sera quand même rappelé à son appel et exercera le pouvoir seul — la carte n’est pas perdue.`;
}

/**
 * La note affichée au tour du rôle emprunté, sur le téléphone, la
 * projection et la table : le Comédien est là, seul si le vrai rôle est
 * absent ou mort, avec le vrai titulaire — et un seul pouvoir — s'il
 * est en vie.
 */
export function comedienStepNote(state: GameState, roleId: string): string {
  const name = ROLE_MAP[roleId]?.name ?? roleId;
  if (isBorrowedPassiveRole(roleId)) {
    return `Le Comédien a emprunté ${name} : ${borrowedPassiveNote(roleId)}`;
  }
  if (roleId === "voleur") {
    return "Le Comédien a emprunté le Voleur : c’est lui qui regarde les deux cartes du centre et décide de l’échange.";
  }
  if (roleId === "chien_loup") {
    return "Le Comédien a emprunté le Chien-Loup : c’est lui qui choisit son camp, pour lui-même.";
  }
  if (hasAliveTrueRole(state, roleId)) {
    const shared =
      roleId === "voyante"
        ? "une seule carte sondée pour les deux"
        : roleId === "sorciere"
          ? "des potions communes — une seule potion de vie et une seule potion de mort pour les deux"
          : roleId === "renard"
            ? "un seul flair pour les deux, et le verdict vaut pour les deux"
            : roleId === "joueur_de_flute"
              ? "deux charmes pour les deux cette nuit, pas quatre"
              : roleId === "gitane"
                ? "une seule carte numérotée pour les deux"
                : roleId === "cupidon"
                  ? "un seul couple d’amoureux pour les deux"
                  : "un seul usage du pouvoir pour les deux";
    return `Le Comédien a emprunté ${name} et le vrai rôle est en vie : réveille-les ensemble, ils partagent le même pouvoir — ${shared}.`;
  }
  const dead = state.players.some((p) => !p.alive && roleOf(p)?.id === roleId);
  return dead
    ? `Le vrai rôle ${name} est mort : le Comédien est rappelé seul à cet appel et exerce le pouvoir — la carte empruntée n’est pas perdue.`
    : `Le rôle ${name} n’est pas en jeu : le Comédien est rappelé seul à cet appel et exerce le pouvoir — la carte empruntée n’est pas perdue.`;
}

/**
 * Ordered list of night interventions for the current round and roster —
 * the official call order of the booklet page « LES TOURS DE JEU »
 * (Le Pacte © 2024), with the table rules Hugo asked for: the Deux Sœurs
 * and Trois Frères wake EVERY night (not only the first), and the
 * Montreur d'Ours never wakes at night (his bear growls at dawn).
 * First night: Voleur, Comédien, Cupidon, Voyante, Renard, Amoureux,
 * Juge Bègue, Deux Sœurs, Trois Frères, Enfant Sauvage, Corbeau,
 * Pyromane (parties déjà commencées seulement), Salvateur, Chien-Loup
 * (il choisit son camp juste avant l'appel de la meute), tous les
 * Loups-Garous, Infect Père des Loups, Grand Méchant Loup, Sorcière,
 * Gitane, Joueur de Flûte, joueurs charmés. Every later night drops the
 * first-night-only calls and keeps: Comédien, Voyante, Renard, Deux
 * Sœurs, Trois Frères, Corbeau, Pyromane, Salvateur, Loups-Garous,
 * Loup-Garou Blanc (une nuit sur deux), Infect, Grand Méchant Loup,
 * Sorcière, Gitane, Joueur de Flûte, joueurs charmés.
 * Le Comédien qui a emprunté un rôle est rappelé à l'appel de ce rôle
 * même si le vrai titulaire est absent ou mort (il exerce alors le
 * pouvoir seul), y compris pour un rôle de première nuit emprunté plus
 * tard ; si le vrai titulaire est en vie, ils partagent ce même tour et
 * un seul usage du pouvoir. Un rôle sans appel de nuit lui donne un
 * tour passif juste après son choix, et son effet vaut jusqu'à la nuit
 * suivante. Le Voleur et le Chien-Loup empruntés ont leur propre tour :
 * l'échange et le choix de camp sont personnels.
 */
export function nightSteps(state: GameState): NightStep[] {
  const steps: NightStep[] = [];
  const first = state.round === 1;
  const add = (step: NightStep) => steps.push(step);
  // Le Comédien emprunte un pouvoir : l'appel du rôle emprunté a lieu
  // même si le vrai rôle est absent ou mort (le Comédien s'y réveille
  // seul), et si le vrai rôle est en vie, ils partagent ce même tour —
  // donc un seul usage du pouvoir, porté par l'état unique de la nuit.
  const borrowed = state.comedienBorrowedRoleId;
  const wakes = (roleId: string) => hasAliveRole(state, roleId) || hasBorrowedRole(state, roleId);

  if (first && hasAliveRole(state, "voleur")) {
    add({ key: "voleur", roleId: "voleur", title: "Le Voleur", call: "Voleur, réveillez-vous. Voulez-vous échanger votre carte contre l’une des deux cartes restantes ?", scene: "night" });
  }
  if (hasAliveRole(state, "comedien") && state.comedienCards.length > 0) {
    add({ key: "comedien", roleId: "comedien", title: "Le Comédien", call: "Comédien, réveillez-vous. Quelle carte du centre jouez-vous cette nuit ?", scene: "night" });
  }
  // Deux emprunts ne peuvent pas attendre l'appel ordinaire du rôle :
  // le Voleur est appelé avant le Comédien (son échange a donc lieu
  // juste après le choix de la carte), et un rôle sans appel de nuit
  // donne un pouvoir passif jusqu'à la nuit suivante — le Comédien est
  // rappelé tout de suite pour qu'on le lui dise, puis le moteur
  // applique l'effet au moment venu (mort, vote, aube…).
  if (borrowed === "voleur" && hasBorrowedRole(state, "voleur")) {
    add({ key: "voleur_emprunt", roleId: "voleur", title: "Le Voleur", call: "Comédien, vous avez emprunté le Voleur : regardez les deux cartes du centre. Échangez-vous votre carte de Comédien contre l’une des deux ?", scene: "night" });
  }
  if (borrowed && isBorrowedPassiveRole(borrowed) && hasBorrowedRole(state, borrowed)) {
    const roleName = ROLE_MAP[borrowed]?.name ?? borrowed;
    add({
      key: "emprunt_passif",
      roleId: borrowed,
      title: roleName,
      call: `Comédien, vous avez emprunté ${roleName} : pas d’appel de nuit pour ce rôle, mais son pouvoir vaut jusqu’à la nuit suivante. ${borrowedPassiveNote(borrowed)}`,
      scene: "night",
    });
  }
  if ((first && hasAliveRole(state, "cupidon")) || hasBorrowedRole(state, "cupidon")) {
    add({ key: "cupidon", roleId: "cupidon", title: "Cupidon", call: "Cupidon, réveillez-vous, et désignez les deux amoureux.", scene: "night" });
  }
  if (wakes("voyante")) {
    add({ key: "voyante", roleId: "voyante", title: "La Voyante", call: "Voyante, réveillez-vous. De qui voulez-vous sonder l’âme ?", scene: "seer" });
  }
  // Le flair perdu du Renard est un pouvoir épuisé, commun aux deux :
  // si le vrai Renard a déjà flairé sans loup, le Comédien-Renard ne
  // re-flaire pas — comme les potions vides de la Sorcière.
  if (wakes("renard") && !state.renardPowerLost) {
    add({ key: "renard", roleId: "renard", title: "Le Renard", call: "Renard, réveillez-vous. Désignez trois voisins à flairer.", scene: "seer" });
  }
  if ((first && hasAliveRole(state, "cupidon")) || hasBorrowedRole(state, "cupidon")) {
    add({ key: "amoureux", roleId: null, title: "Les Amoureux", call: "Amoureux, réveillez-vous, découvrez qui vous aime, puis rendormez-vous.", scene: "night" });
  }
  if ((first && hasAliveRole(state, "juge_begue")) || hasBorrowedRole(state, "juge_begue")) {
    add({ key: "juge_begue", roleId: "juge_begue", title: "Le Juge Bègue", call: "Juge Bègue, réveillez-vous, et montrez-moi votre signe secret.", scene: "night" });
  }
  // Les Deux Sœurs et les Trois Frères se réveillent chaque nuit
  // (règle de la table demandée par Hugo) : deux maisons, trois maisons.
  if (wakes("deux_soeurs")) {
    add({ key: "deux_soeurs", roleId: "deux_soeurs", title: "Les Deux Sœurs", call: "Deux Sœurs, réveillez-vous : reconnaissez-vous l’une l’autre.", scene: "night" });
  }
  if (wakes("trois_freres")) {
    add({ key: "trois_freres", roleId: "trois_freres", title: "Les Trois Frères", call: "Trois Frères, réveillez-vous : reconnaissez-vous les uns les autres.", scene: "night" });
  }
  if ((first && hasAliveRole(state, "enfant_sauvage")) || hasBorrowedRole(state, "enfant_sauvage")) {
    add({ key: "enfant_sauvage", roleId: "enfant_sauvage", title: "L’Enfant Sauvage", call: "Enfant Sauvage, réveillez-vous, et désignez votre modèle.", scene: "night" });
  }
  // Le Montreur d'Ours ne se réveille pas la nuit : son ours grogne au
  // réveil du village, à l'aube (voir dawnFromNight et la table). Le
  // Comédien qui l'emprunte est rappelé juste après son choix (tour
  // passif ci-dessus), et l'ours grogne aussi pour lui à l'aube.
  if (wakes("corbeau")) {
    add({ key: "corbeau", roleId: "corbeau", title: "Le Corbeau", call: "Corbeau, réveillez-vous. Quel joueur suspect désignez-vous ? Il aura deux voix de plus contre lui au prochain vote.", scene: "night" });
  }
  if (wakes("pyromane") && !state.pyromaneUsed) {
    add({ key: "pyromane", roleId: "pyromane", title: "Le Pyromane", call: "Pyromane, réveillez-vous. Brûlez-vous un bâtiment cette nuit ? Une seule fois dans la partie…", scene: "night" });
  }
  if (wakes("salvateur")) {
    add({ key: "salvateur", roleId: "salvateur", title: "Le Salvateur", call: "Salvateur, réveillez-vous. Qui protégez-vous cette nuit ?", scene: "night" });
  }
  if (first && hasAliveRole(state, "chien_loup")) {
    // La page « LES TOURS DE JEU » ne donne pas d'appel séparé au
    // Chien-Loup : elle précise seulement qu'il rejoint la meute « s'il a
    // choisi d'être un Loup-Garou ». Son choix a donc lieu juste avant
    // l'appel de la meute, comme dans les anciennes éditions du livret.
    add({ key: "chien_loup", roleId: "chien_loup", title: "Le Chien-Loup", call: "Chien-Loup, réveillez-vous. Pouce levé : vous devenez Loup-Garou. Pouce baissé : vous restez villageois.", scene: "night" });
  }
  // Le Comédien-Chien-Loup choisit son camp à son propre tour, juste
  // avant la meute : le choix est personnel, il ne se partage pas avec
  // le vrai Chien-Loup (chacun choisit pour lui-même).
  if (hasBorrowedRole(state, "chien_loup")) {
    add({ key: "chien_loup_emprunt", roleId: "chien_loup", title: "Le Chien-Loup", call: "Comédien, vous avez emprunté le Chien-Loup : pouce levé, vous devenez Loup-Garou pour de bon ; pouce baissé, vous restez Comédien, fidèle au village.", scene: "night" });
  }
  if (
    state.players.some((p) => p.alive && isWolfRole(p.roleId)) ||
    (borrowed !== null && isWolfRole(borrowed) && hasBorrowedRole(state, borrowed))
  ) {
    add({ key: "loups", roleId: "loup_garou", title: "Les Loups-Garous", call: "Loups-Garous, réveillez-vous… et choisissez votre victime.", scene: "wolves" });
  }
  if (wakes("loup_blanc") && state.round % 2 === 0) {
    add({ key: "loup_blanc", roleId: "loup_blanc", title: "Le Loup-Garou Blanc", call: "Loup-Garou Blanc, réveillez-vous seul. Voulez-vous éliminer un Loup-Garou ?", scene: "wolves" });
  }
  if (wakes("infect_pere_des_loups") && !state.infectUsed) {
    add({ key: "infect", roleId: "infect_pere_des_loups", title: "L’Infect Père des Loups", call: "Infect Père des Loups, cette nuit, infectez-vous la victime au lieu de la dévorer ? Une seule fois dans la partie…", scene: "wolves" });
  }
  if (wakes("grand_mechant_loup") && !anyPackWolfDead(state)) {
    add({ key: "gml", roleId: "grand_mechant_loup", title: "Le Grand Méchant Loup", call: "Grand Méchant Loup, réveillez-vous une seconde fois. Une autre victime ?", scene: "wolves" });
  }
  if (wakes("sorciere")) {
    add({ key: "sorciere", roleId: "sorciere", title: "La Sorcière", call: "Sorcière, réveillez-vous. Voici la victime des loups… Que font vos potions ?", scene: "witch" });
  }
  if (wakes("gitane")) {
    add({ key: "gitane", roleId: "gitane", title: "La Gitane", call: "Gitane, réveillez-vous. Qui deviendra Spirite au matin ?", scene: "night" });
  }
  if (wakes("joueur_de_flute")) {
    add({ key: "flute", roleId: "joueur_de_flute", title: "Le Joueur de Flûte", call: "Joueur de Flûte, réveillez-vous. Qui charme votre mélodie, cette nuit ?", scene: "night" });
    if (state.charmedIds.some((id) => state.players.some((p) => p.alive && p.id === id))) {
      add({ key: "charmes", roleId: null, title: "Les joueurs charmés", call: "Joueurs charmés, réveillez-vous, reconnaissez-vous, puis rendormez-vous.", scene: "night" });
    }
  }
  return steps;
}

/**
 * Le plan figé d'une nuit qui commence : clé + titre de chaque étape, dans
 * l'ordre d'appel. Enregistré dans l'état au début de chaque nuit (y
 * compris la première, qui ne passe pas par `startNight`), il sert
 * uniquement à l'affichage du compteur et du fil d'étapes du narrateur :
 * une étape déjà faite dont le rôle disparaît ensuite de `nightSteps`
 * (le Voleur après son échange, le Comédien quand ses cartes sont
 * épuisées) y reste visible, marquée « fait », et le total annoncé ne
 * baisse plus en cours de nuit. La navigation, elle, continue de suivre
 * la liste vivante `nightSteps`.
 */
export function nightStepPlanOf(state: GameState): GameState["nightStepPlan"] {
  return nightSteps(state).map((s) => ({ key: s.key, title: s.title }));
}

/**
 * L'étape de nuit qui vient de jouer a disparu de la liste vivante :
 * le Voleur a échangé sa carte, le Comédien a joué sa dernière carte,
 * le Chien-Loup est devenu loup (ou le Comédien-Chien-Loup a consommé
 * son emprunt)… `nightStepKey` garde la clé de l'étape jouée et
 * `nightStepIndex` pointe déjà le rôle suivant, mais aucun écran ne
 * doit montrer ce rôle suivant avant l'avancement explicite — sinon
 * le téléphone affiche les contrôles du prochain rôle pendant que la
 * projection dit encore l'ancien appel, et « Étape suivante » saute
 * le rôle suivant. Renvoie la clé et le titre de l'étape jouée quand
 * on est dans ce temps-là, sinon null.
 */
export function vanishedNightStep(
  state: GameState,
): { key: string; title: string; successorIndex: number } | null {
  if (state.phase !== "night" || !state.nightStepKey) return null;
  // Même pendant le temps vide de la table (« personne dehors »,
  // nightfallAllHomePending) : l'écran du narrateur et la projection
  // classique montrent le tour terminé, et leur avancement amène le
  // rôle suivant (goToStepState lève le temps vide) au lieu de le
  // sauter. La tombée de nuit « tous chez eux », elle, a sa clé égale
  // à la première étape vivante : rien n'a disparu.
  const steps = nightSteps(state);
  if (steps[state.nightStepIndex]?.key === state.nightStepKey) return null;
  // La clé jouée est encore dans la liste, ailleurs : ce n'est pas une
  // disparition (correction manuelle qui a inséré une étape avant).
  if (steps.some((s) => s.key === state.nightStepKey)) return null;
  const title =
    state.nightStepPlan.find((e) => e.key === state.nightStepKey)?.title ?? "Tour terminé";
  return { key: state.nightStepKey, title, successorIndex: state.nightStepIndex };
}

/** Identité d'une instance précise du vote du jour, pour lier l'état
 *  local des écrans de comptage (téléphone, projection) à ce vote-ci :
 *  une élimination faite depuis un autre écran change les joueurs en
 *  vie (élimination normale, échange de la Servante) ou l'Idiot révélé
 *  (grâce de l'Idiot), donc la signature — l'écran resté monté remonte
 *  vierge pour le second vote du Juge Bègue. En revanche, activer le
 *  second vote ou résoudre la désignation du Bouc Émissaire pendant le
 *  même vote ne change ni les vivants ni l'Idiot révélé : ces champs
 *  sont volontairement absents, le comptage en cours est préservé. */
export function voteInstanceKey(state: GameState): string {
  // Identifiants triés : l'ordre assis n'est pas l'identité du vote —
  // corriger une place inversée (ou renommer) pendant le comptage,
  // depuis l'onglet Joueurs, ne doit ni remonter les écrans de vote à
  // zéro ni jeter le brouillon de comptage enregistré sur l'appareil.
  const alive = state.players.filter((p) => p.alive).map((p) => p.id).sort().join(",");
  const idiot = state.players.filter((p) => p.idiotRevealed).map((p) => p.id).sort().join(",");
  return `${state.round}|${alive}|${idiot}`;
}

export interface DeathEvent {
  playerId: string;
  cause: string;
}

/**
 * La file des tirs de Chasseur en attente, normalisée : les parties
 * enregistrées avant `pendingHunterIds` n'ont que `pendingHunterId`, qui
 * vaut alors file à un élément. `pendingHunterId` reste toujours la tête
 * de file (premier tir à jouer), pour les écrans qui ne lisent que lui.
 */
export function pendingHunterQueue(state: GameState): string[] {
  const queue: string[] = [];
  for (const id of state.pendingHunterIds) {
    if (!queue.includes(id)) queue.push(id);
  }
  if (state.pendingHunterId && !queue.includes(state.pendingHunterId)) {
    queue.unshift(state.pendingHunterId);
  }
  return queue;
}

/**
 * La file des loups contaminés par la rouille du Chevalier, normalisée :
 * les parties enregistrées avant `pendingKnightWolfIds` n'ont que
 * `pendingKnightWolfId`, qui vaut alors file à un élément.
 * `pendingKnightWolfId` reste toujours la tête de file (premier loup
 * contaminé), pour les écrans qui ne lisent que lui. Sans doublon : si
 * deux Chevaliers contaminent le même loup, il ne meurt qu'une fois.
 */
export function pendingKnightQueue(state: GameState): string[] {
  const queue: string[] = [];
  // `?? []` : une partie ancienne relue sans passer par le schéma (champ
  // absent) se normalise quand même à partir de `pendingKnightWolfId`.
  for (const id of state.pendingKnightWolfIds ?? []) {
    if (!queue.includes(id)) queue.push(id);
  }
  if (state.pendingKnightWolfId && !queue.includes(state.pendingKnightWolfId)) {
    queue.unshift(state.pendingKnightWolfId);
  }
  return queue;
}

/**
 * Applies a set of deaths with chain reactions (amoureux, succession du
 * maire, tir du chasseur en attente). Returns the updated state plus the
 * ordered list of deaths actually applied.
 */
export function applyDeaths(
  state: GameState,
  initial: DeathEvent[],
): { state: GameState; deaths: DeathEvent[] } {
  const players = state.players.map((p) => ({ ...p }));
  const byId = new Map(players.map((p) => [p.id, p]));
  const deaths: DeathEvent[] = [];
  const queue: DeathEvent[] = [...initial];
  // Chaque Chasseur qui meurt entre dans la file, dans l'ordre des morts
  // — même si un tir est déjà en attente (deux Chasseurs morts dans la
  // même résolution, le second venu de la carte prise par le Voleur).
  const pendingHunterIds = pendingHunterQueue(state);
  let pendingMayorDeath = false;
  let boucDied = false;

  const kill = (ev: DeathEvent) => {
    const p = byId.get(ev.playerId);
    if (!p || !p.alive) return;
    p.alive = false;
    p.deathCause = ev.cause;
    deaths.push(ev);
    // En mourant, le Bouc Émissaire désigne qui ne votera pas au prochain
    // vote : l'écran de vote suivant le demandera au narrateur. Le
    // Comédien qui a emprunté le Bouc Émissaire ou le Chasseur pour
    // cette nuit et le jour qui suit déclenche le même effet en mourant.
    if (playerHasRolePower(state, p, "bouc_emissaire")) boucDied = true;
    if (playerHasRolePower(state, p, "chasseur") && !pendingHunterIds.includes(p.id)) pendingHunterIds.push(p.id);
    if (p.loverId) {
      const lover = byId.get(p.loverId);
      if (lover && lover.alive) queue.push({ playerId: lover.id, cause: "Mort de chagrin, son amoureux a disparu" });
    }
    if (state.mayorId === p.id) pendingMayorDeath = true;
  };

  while (queue.length > 0) {
    const ev = queue.shift();
    if (ev) kill(ev);
  }

  const next: GameState = {
    ...state,
    players,
    pendingHunterId: pendingHunterIds[0] ?? null,
    pendingHunterIds,
    pendingMayorDeath: state.pendingMayorDeath || pendingMayorDeath,
    boucDesignationPending: state.boucDesignationPending || boucDied,
    mayorId: pendingMayorDeath ? null : state.mayorId,
  };
  return { state: next, deaths };
}

/**
 * The only groups the Renard may sniff: three living players who are
 * neighbours of one another around the table — three consecutive seats
 * in the living seat order (circular). Given the players already picked,
 * returns the ids that can still complete such a trio: a partial pick is
 * only extendable while it fits inside one window of three consecutive
 * living players. With three or fewer players alive, the trio is simply
 * everyone alive.
 */
export function neighbourTrioPartners(state: GameState, pickedIds: string[]): string[] {
  const alive = state.players.filter((p) => p.alive);
  const n = alive.length;
  if (n === 0) return [];
  if (pickedIds.length === 0) return alive.map((p) => p.id);
  if (n <= 3) return alive.map((p) => p.id).filter((id) => !pickedIds.includes(id));
  const partners = new Set<string>();
  for (let start = 0; start < n; start++) {
    const windowIds = [alive[start], alive[(start + 1) % n], alive[(start + 2) % n]]
      .map((p) => p?.id)
      .filter((id): id is string => Boolean(id));
    if (pickedIds.every((id) => windowIds.includes(id))) {
      windowIds.forEach((id) => {
        if (!pickedIds.includes(id)) partners.add(id);
      });
    }
  }
  return [...partners];
}

/** The living neighbours of a player: previous and next alive players in seat order (circular). */
export function aliveNeighbours(state: GameState, playerId: string): Player[] {
  const alive = state.players.filter((p) => p.alive);
  const i = alive.findIndex((p) => p.id === playerId);
  if (i < 0 || alive.length < 2) return [];
  const prev = alive[(i - 1 + alive.length) % alive.length];
  const next = alive[(i + 1) % alive.length];
  if (!prev || !next) return [];
  return prev.id === next.id ? [prev] : [prev, next];
}

/**
 * The first living wolf « à gauche » of a player: by the app's convention,
 * scanning backwards through the seat order (circular).
 */
export function firstWolfToTheLeft(state: GameState, fromPlayerId: string, excludeIds: string[]): string | null {
  const n = state.players.length;
  const idx = state.players.findIndex((p) => p.id === fromPlayerId);
  if (idx < 0) return null;
  for (let k = 1; k < n; k++) {
    const cand = state.players[(idx - k + n * k) % n];
    if (cand && cand.alive && !excludeIds.includes(cand.id) && isWolfRole(cand.roleId)) return cand.id;
  }
  return null;
}

/**
 * L'Enfant Sauvage devient Loup-Garou dès que son modèle est mort. À
 * appeler après chaque série de morts (aube, vote, tir du Chasseur) :
 * idempotent — si le modèle est mort et que l'Enfant, encore en vie, est
 * toujours « enfant_sauvage », il bascule secrètement dans la meute.
 */
export function enfantBascule(state: GameState): { state: GameState; changed: boolean } {
  if (!state.enfantModeleId) return { state, changed: false };
  const modele = state.players.find((p) => p.id === state.enfantModeleId);
  if (!modele || modele.alive) return { state, changed: false };
  // Le vrai Enfant Sauvage, et le Comédien qui a emprunté l'Enfant
  // Sauvage pour cette nuit et le jour qui suit : le modèle est commun
  // (un seul modèle pour les deux), la bascule aussi.
  const enfants = state.players.filter((p) => p.alive && playerHasRolePower(state, p, "enfant_sauvage"));
  if (enfants.length === 0) return { state, changed: false };
  const ids = new Set(enfants.map((p) => p.id));
  return {
    state: {
      ...state,
      players: state.players.map((p) => (ids.has(p.id) ? { ...p, roleId: "loup_garou" } : p)),
      // Le Comédien devenu loup n'emprunte plus rien.
      comedienBorrowedRoleId: enfants.some((p) => p.roleId === "comedien") ? null : state.comedienBorrowedRoleId,
    },
    changed: true,
  };
}

/** True when one of these deaths is the Ancien, killed by the village (vote, poison, Hunter's shot). */
export function elderKilledByVillage(state: GameState, deaths: DeathEvent[]): boolean {
  return deaths.some((d) => {
    const p = state.players.find((x) => x.id === d.playerId);
    // Le vrai Ancien, ou le Comédien qui a emprunté l'Ancien pour cette
    // nuit et le jour qui suit : éliminé par le village, il emporte
    // aussi les pouvoirs de tous les villageois.
    if (!p || !playerHasRolePower(state, p, "ancien")) return false;
    return (
      d.cause.includes("vote du village") ||
      d.cause.includes("Empoisonné") ||
      d.cause.includes("Abattu par le Chasseur")
    );
  });
}

/** Journal lines the rules attach to a set of deaths (Ancien, Bouc Émissaire). */
export function deathSideEffectLines(state: GameState, deaths: DeathEvent[]): string[] {
  const lines: string[] = [];
  if (elderKilledByVillage(state, deaths)) {
    lines.push("L’Ancien a été éliminé par le village : tous les villageois perdent leurs pouvoirs — le narrateur passe les étapes de nuit manuellement.");
  }
  if (
    deaths.some((d) => {
      const p = state.players.find((x) => x.id === d.playerId);
      return p ? playerHasRolePower(state, p, "bouc_emissaire") : false;
    })
  ) {
    lines.push("Le Bouc Émissaire est mort : il désigne qui ne votera pas au prochain vote — l’écran de vote le demandera au narrateur.");
  }
  return lines;
}

/**
 * Would the Witch's life potion actually save this player tonight? A save
 * is pointless — and must not consume the potion — when the player would
 * survive anyway: protected by the Salvateur, infected by the Infect Père
 * des Loups (the wolves' victim only), or the Ancien facing his first bite.
 * Returns the reason when the potion is unnecessary, null when it is needed.
 */
export function witchSaveWastedReason(state: GameState, playerId: string): string | null {
  const night = state.night;
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return null;
  if (night.guardTargetId === p.id) return "protégée par le Salvateur";
  if (p.id === night.wolfVictimId && night.infect && !state.infectUsed) {
    return "infectée par l’Infect Père des Loups — elle survit et devient Loup-Garou";
  }
  if (playerHasRolePower(state, p, "ancien") && !state.ancienSurvived) {
    return "l’Ancien survit à sa première morsure";
  }
  return null;
}

/**
 * Would the Witch's death potion be wasted on this player tonight? It is
 * wasted when the player will die anyway without it — the White Werewolf's
 * victim, or the wolves' or the
 * Grand Méchant Loup's victim who is neither protected by the Salvateur,
 * nor saved by the life potion, nor infected, nor the Ancien facing his
 * first bite — or when the player is the very victim the Witch just saved
 * with her life potion. The Ancien at his first bite, a Salvateur-protected
 * victim and an infected victim all survive the wolves, so poisoning them
 * stays allowed (the poison kills them normally). Returns the reason when
 * the potion would be wasted, null when the poison would truly kill.
 */
export function witchPoisonWastedReason(state: GameState, playerId: string): string | null {
  const night = state.night;
  const p = state.players.find((x) => x.id === playerId);
  if (!p) return null;
  const savedId = night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null);
  // Un sauvetage accroché à un joueur qui n'est plus une victime de la
  // nuit (victime changée en revenant en arrière, état ancien) ne
  // protège plus personne : il ne doit pas retirer ce joueur des
  // cibles du poison.
  if (savedId === p.id && (p.id === night.wolfVictimId || p.id === night.gmlVictimId)) {
    return "sauvée par la potion de vie";
  }
  // La victime du Loup-Garou Blanc meurt de toute façon cette nuit
  // (ni le Salvateur ni la première morsure de l'Ancien ne la
  // retiennent dans resolveNight) : le poison y serait gaspillé,
  // silencieusement ignoré à l'aube sans cette exclusion.
  if (p.id === night.whiteWolfVictimId && isPackWolf(p.roleId)) {
    return "éliminée par le Loup-Garou Blanc";
  }
  const guarded = night.guardTargetId === p.id;
  const elderSurvives = playerHasRolePower(state, p, "ancien") && !state.ancienSurvived;
  if (guarded || elderSurvives) return null;
  if (p.id === night.wolfVictimId) {
    if (night.infect && !state.infectUsed) return null;
    return "dévorée par les Loups-Garous";
  }
  if (p.id === night.gmlVictimId) {
    return "dévorée par le Grand Méchant Loup";
  }
  return null;
}

/** Resolves the recorded night actions into dawn deaths. Pure narrator aids stay manual. */
export function resolveNight(state: GameState): { state: GameState; deaths: DeathEvent[] } {
  const events: DeathEvent[] = [];
  const night = state.night;
  const guardedId = night.guardTargetId;
  // L'Ancien survit à la première attaque des loups (loups ou Grand Méchant
  // Loup) : l'attaque ne produit aucune mort et le drapeau bascule dès
  // qu'elle le vise — même si la Sorcière le sauve aussi. Protégé par le
  // Salvateur, l'attaque ne l'atteint pas et sa survie n'est pas consommée.
  // La potion de mort de la Sorcière, elle, le tue normalement.
  let ancienSurvived = state.ancienSurvived;
  // La potion de vie peut sauver la victime des loups OU celle du Grand
  // Méchant Loup : witchSavedVictimId désigne laquelle (repli : witchSaved
  // historique = la victime des loups). Elle n'est consommée que si le
  // sauvetage empêche réellement une mort.
  const savedId = night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null);
  let lifePotionUsed = false;
  let infectedId: string | null = null;
  let infectUsed = state.infectUsed;

  const victim = night.wolfVictimId ? state.players.find((p) => p.id === night.wolfVictimId) : undefined;
  if (victim && victim.alive) {
    const guarded = guardedId === victim.id;
    if (!guarded) {
      const elderSurvives = playerHasRolePower(state, victim, "ancien") && !ancienSurvived;
      if (elderSurvives) ancienSurvived = true;
      if (night.infect && !state.infectUsed) {
        // L'infection ne fonctionne pas sur l'Ancien lors de sa première
        // morsure : il survit grâce à son propre pouvoir, sans être infecté.
        if (!elderSurvives) {
          infectedId = victim.id;
          infectUsed = true;
        }
      } else if (savedId === victim.id) {
        if (!elderSurvives) lifePotionUsed = true;
      } else if (!elderSurvives) {
        events.push({ playerId: victim.id, cause: "Dévoré par les Loups-Garous" });
      }
    }
  }
  if (night.gmlVictimId) {
    const second = state.players.find((p) => p.id === night.gmlVictimId);
    if (second && second.alive && guardedId !== second.id && !events.some((e) => e.playerId === second.id)) {
      const elderSurvives = playerHasRolePower(state, second, "ancien") && !ancienSurvived;
      if (elderSurvives) ancienSurvived = true;
      if (savedId === second.id) {
        if (!elderSurvives) lifePotionUsed = true;
      } else if (!elderSurvives) {
        events.push({ playerId: second.id, cause: "Dévoré par le Grand Méchant Loup" });
      }
    }
  }
  if (night.whiteWolfVictimId) {
    const target = state.players.find((p) => p.id === night.whiteWolfVictimId);
    // Garde-fou : le Loup-Garou Blanc ne peut éliminer qu'un loup de la
    // meute — jamais un villageois, jamais lui-même.
    if (target && target.alive && isPackWolf(target.roleId) && !events.some((e) => e.playerId === target.id)) {
      events.push({ playerId: target.id, cause: "Éliminé par le Loup-Garou Blanc" });
    }
  }
  let poisonKills = false;
  if (night.witchPoisonId) {
    const target = state.players.find((p) => p.id === night.witchPoisonId);
    const alreadyDying = target ? events.some((e) => e.playerId === target.id) : true;
    // Garde-fou : la victime que la potion de vie a réellement sauvée cette
    // nuit ne peut pas mourir empoisonnée la même nuit (ordre poison puis
    // vie, ou téléphone et projection modifiant la même nuit en parallèle).
    // Le poison est ignoré et la potion de mort n'est pas consommée. Une
    // victime dont le sauvetage était inutile (Ancien à sa première morsure,
    // protégée, infectée) reste empoisonnable : le poison la tue normalement.
    const savedByPotion = lifePotionUsed && target !== undefined && target.id === savedId;
    if (target && target.alive && !alreadyDying && !savedByPotion) {
      events.push({ playerId: target.id, cause: "Empoisonné par la Sorcière" });
      poisonKills = true;
    }
  }

  // Chevalier à l'épée rouillée : dévoré, il contamine le premier loup à sa
  // gauche — qui mourra au début de la nuit suivante. Deux Chevaliers
  // peuvent exister (carte prise par le Voleur au centre) et être dévorés
  // la même nuit (loups + Grand Méchant Loup) : chacun contamine son loup,
  // ajoutés à la file sans doublon. Mort autrement que dévoré (poison,
  // chagrin, vote, tir), un Chevalier ne contamine personne.
  const pendingKnightWolfIds = pendingKnightQueue(state);
  const dyingIds = events.map((e) => e.playerId);
  events.forEach((e) => {
    if (!e.cause.startsWith("Dévoré")) return;
    const p = state.players.find((x) => x.id === e.playerId);
    if (!p || !playerHasRolePower(state, p, "chevalier")) return;
    const wolfId = firstWolfToTheLeft(state, p.id, dyingIds);
    if (wolfId && !pendingKnightWolfIds.includes(wolfId)) pendingKnightWolfIds.push(wolfId);
  });

  const applied = applyDeaths(state, events);
  let players = applied.state.players;
  if (infectedId) {
    // L'infecté survit et devient secrètement un Simple Loup-Garou.
    players = players.map((p) => (p.id === infectedId ? { ...p, roleId: "loup_garou" } : p));
  }
  // Un Enfant Sauvage infecté n'attend plus la mort de son modèle :
  // s'il ne reste aucun détenteur du pouvoir, le modèle désigné
  // s'efface au lieu de rester orphelin (un futur Enfant corrigé à la
  // main ne doit pas hériter en silence de l'ancien modèle). Un
  // Enfant simplement mort, lui, garde son modèle : le réanimer à la
  // main doit retrouver la bascule en attente.
  const infectedWasEnfant =
    infectedId !== null &&
    state.players.some((p) => p.id === infectedId && playerHasRolePower(state, p, "enfant_sauvage"));
  const enfantModeleId =
    infectedWasEnfant &&
    !players.some((p) => playerHasRolePower({ ...state, players }, p, "enfant_sauvage"))
      ? null
      : state.enfantModeleId;
  return {
    state: {
      ...applied.state,
      players,
      enfantModeleId,
      ancienSurvived,
      infectUsed,
      pendingKnightWolfId: pendingKnightWolfIds[0] ?? null,
      pendingKnightWolfIds,
      witchLifeUsed: state.witchLifeUsed || lifePotionUsed,
      witchDeathUsed: state.witchDeathUsed || poisonKills,
      lastNightDeaths: applied.deaths.map((d) => d.playerId),
    },
    deaths: applied.deaths,
  };
}

export type Winner = GameState["winner"];

export function checkWinner(state: GameState): Winner {
  const alive = state.players.filter((p) => p.alive);
  if (alive.length === 0) return "aucun";

  // Le Loup-Garou Blanc gagne s'il reste le seul survivant du village.
  if (alive.length === 1 && alive[0] && playerHasRolePower(state, alive[0], "loup_blanc")) return "loup_blanc";

  // Amoureux : les deux derniers survivants, liés, gagnent contre tous si
  // l'un est un loup et l'autre non, ou si l'un est le Joueur de Flûte et
  // l'autre un villageois.
  if (alive.length === 2) {
    const [a, b] = alive;
    if (a && b && a.loverId === b.id && b.loverId === a.id) {
      const mixedWolves = isWolfRole(a.roleId) !== isWolfRole(b.roleId);
      const flutePair =
        (playerHasRolePower(state, a, "joueur_de_flute") && !isWolfRole(b.roleId) && !playerHasRolePower(state, b, "joueur_de_flute")) ||
        (playerHasRolePower(state, b, "joueur_de_flute") && !isWolfRole(a.roleId) && !playerHasRolePower(state, a, "joueur_de_flute"));
      if (mixedWolves || flutePair) return "amoureux";
    }
  }

  // Joueur de Flûte : tous les autres joueurs en vie sont charmés. Le
  // Comédien qui a emprunté la flûte pour cette nuit et le jour qui
  // suit gagne de la même façon si le charme se complète pendant son
  // emprunt — le pouvoir, et la victoire, sont partagés.
  const flutists = alive.filter((p) => playerHasRolePower(state, p, "joueur_de_flute"));
  if (
    flutists.length > 0 &&
    alive.every((p) => flutists.some((f) => f.id === p.id) || state.charmedIds.includes(p.id))
  ) {
    return "joueur_de_flute";
  }

  // Abominable Sectaire : en vie, et tout le groupe qu'il déteste est
  // éliminé — y compris le Comédien qui a emprunté le Sectaire pour
  // cette nuit et le jour qui suit.
  const sectaire = alive.find((p) => playerHasRolePower(state, p, "sectaire"));
  // La division est désignée avant la distribution, sans savoir qui
  // recevra la carte Sectaire : si le Sectaire se retrouve lui-même
  // dans le groupe désigné, c'est l'autre groupe entier qu'il déteste
  // (voir effectiveSectaireHatedIds) — ni victoire volée quand ses
  // compagnons de groupe meurent, ni victoire impossible quand le
  // groupe désigné ne contient que lui.
  const hatedOthers = sectaire ? effectiveSectaireHatedIds(state, sectaire.id) : [];
  if (
    sectaire &&
    hatedOthers.length > 0 &&
    hatedOthers.every((id) => !alive.some((p) => p.id === id))
  ) {
    return "sectaire";
  }

  const wolves = alive.filter((p) => isWolfRole(p.roleId));
  if (wolves.length === 0) return "village";
  // Parité de la meute : le Loup-Garou Blanc ne compte pas dans la meute.
  const pack = alive.filter((p) => isPackWolf(p.roleId));
  const others = alive.length - pack.length;
  if (pack.length > 0 && pack.length >= others) return "loups";
  return null;
}

export function winnerLabel(winner: NonNullable<Winner>): string {
  switch (winner) {
    case "village": return "Le Village triomphe";
    case "loups": return "Les Loups-Garous dévorent le village";
    case "amoureux": return "Les Amoureux triomphent";
    case "ange": return "L’Ange remporte la partie";
    case "joueur_de_flute": return "Le Joueur de Flûte a charmé tout le village";
    case "loup_blanc": return "Le Loup-Garou Blanc reste seul maître du village";
    case "sectaire": return "L’Abominable Sectaire a éliminé tout le groupe qu’il détestait";
    case "aucun": return "Aucun vainqueur — le village s’est éteint";
  }
}

export function aliveCounts(state: GameState): { alive: number; wolves: number; villagers: number } {
  const alivePlayers = state.players.filter((p) => p.alive);
  const wolves = alivePlayers.filter((p) => isWolfRole(p.roleId)).length;
  return { alive: alivePlayers.length, wolves, villagers: alivePlayers.length - wolves };
}

/**
 * Les Montreurs d'Ours en vie dont l'ours grogne au réveil du village :
 * un Loup-Garou vivant est l'un de leurs deux voisins. Le Montreur ne se
 * réveille pas la nuit ; à l'aube, « grrrr » signale le danger.
 */
export function bearGrowlPlayers(state: GameState): Player[] {
  return state.players.filter(
    (p) =>
      p.alive &&
      playerHasRolePower(state, p, "montreur_d_ours") &&
      aliveNeighbours(state, p.id).some((n) => isWolfRole(n.roleId)),
  );
}

/**
 * Les cartes numérotées de la Gitane encore disponibles. Quand les
 * quatre ont été choisies, le jeu de cartes se reconstitue pour la nuit
 * suivante. Une partie ancienne sans le champ repart avec les quatre.
 */
export function gitaneCardsOf(state: GameState): number[] {
  const cards = (state.gitaneCards ?? []).filter((n) => n >= 1 && n <= 4);
  return cards.length > 0 ? [...new Set(cards)].sort((a, b) => a - b) : [1, 2, 3, 4];
}

/**
 * Le trio flairé par le Renard quand on clique un personnage sur la
 * table : le personnage désigné et ses deux voisins vivants, à droite
 * et à gauche. Le verdict : un loup parmi eux, le Renard garde son
 * pouvoir ; aucun, il le perd.
 */
export function foxTrio(state: GameState, centreId: string): Player[] {
  const centre = state.players.find((p) => p.id === centreId && p.alive);
  if (!centre) return [];
  const neighbours = aliveNeighbours(state, centreId).filter((p) => p.id !== centreId);
  return [centre, ...neighbours];
}

export function foxVerdict(state: GameState, centreId: string): boolean {
  return foxTrio(state, centreId).some((p) => isWolfRole(p.roleId));
}

/**
 * Le joueur central d'un trio flairé désigné joueur par joueur (téléphone,
 * projection) : celui dont les deux voisins vivants sont les deux autres
 * membres du trio. C'est lui qu'on conserve dans `night.foxTargetId`,
 * comme le personnage cliqué sur la table, pour que le verdict et le
 * verrou « un seul flair par nuit » soient les mêmes sur toutes les
 * surfaces. À trois joueurs en vie, le trio est tout le village et
 * n'importe quel membre fait office de centre.
 */
export function foxTrioCentre(state: GameState, trioIds: string[]): string | null {
  const trio = trioIds.filter((id) => state.players.some((p) => p.id === id && p.alive));
  if (trio.length === 0) return null;
  const centre = trio.find((id) => {
    const neighbours = aliveNeighbours(state, id).map((p) => p.id);
    return trio.every((other) => other === id || neighbours.includes(other));
  });
  return centre ?? trio[Math.floor(trio.length / 2)] ?? trio[0] ?? null;
}

/**
 * Les joueurs que le Joueur de Flûte peut encore charmer : en vie, pas
 * lui-même, pas déjà charmés (le charme est cumulatif d'une nuit à
 * l'autre).
 */
export function fluteCandidates(state: GameState): Player[] {
  // Ni le vrai Joueur de Flûte, ni le Comédien qui a emprunté la flûte
  // cette nuit : le pouvoir est partagé, ils ne se charment pas eux-mêmes.
  const holders = new Set(aliveRolePowerHolders(state, "joueur_de_flute").map((p) => p.id));
  return state.players.filter(
    (p) => p.alive && !holders.has(p.id) && !state.charmedIds.includes(p.id),
  );
}

/**
 * Le tour du Joueur de Flûte est terminé pour cette nuit : deux joueurs
 * charmés cette nuit (`night.charmedTonightIds`), ou plus aucun candidat
 * non charmé en vie hors le Flûtiste — y compris quand un seul a pu être
 * charmé parce que c'était le dernier. Le même verrou vaut sur la table,
 * le téléphone et la projection classique.
 */
export function fluteTurnDone(state: GameState): boolean {
  return state.night.charmedTonightIds.length >= 2 || fluteCandidates(state).length === 0;
}

/* ------------------------------------- assainissement des états relus
 * Une partie enregistrée par une version ancienne, ou partiellement
 * incohérente (référence à un joueur absent dans une file, un charme,
 * les amoureux, le Maire…), doit s'ouvrir et se jouer sur toutes les
 * surfaces sans plantage, sans blocage et sans perte silencieuse.
 * `sanitizeGameState` retire uniquement ce qui pointe dans le vide ou
 * ne peut plus rien signifier, normalise l'ancien alias « garde » en
 * Salvateur, et décrit chaque réparation en une phrase pour le
 * narrateur (bandeau à l'ouverture + entrée de journal). Elle ne
 * touche jamais à un état cohérent : sans réparation, elle renvoie
 * l'état tel quel, à l'identique. Idempotente : un état assaini puis
 * enregistré se rouvre sans réparation. L'ouverture seule n'écrit
 * rien : la partie d'origine reste intacte tant que le narrateur n'a
 * pas fait une action qui enregistre l'état assaini. */

const KNOWN_DECOR_IDS = new Set(["day", "night", "wolves", "seer", "witch", "dawn"]);

export function sanitizeGameState(state: GameState): { state: GameState; repairs: string[] } {
  const repairs: string[] = [];
  const note = (text: string) => {
    if (!repairs.includes(text)) repairs.push(text);
  };

  // Joueurs en double (même identifiant) : les références pointent sur
  // le premier, les suivants sont illisibles — on garde le premier.
  const seenIds = new Set<string>();
  let players = state.players.filter((p) => {
    if (seenIds.has(p.id)) {
      note(`un joueur en double (${p.name}) a été retiré du registre`);
      return false;
    }
    seenIds.add(p.id);
    return true;
  });
  const playerIds = new Set(players.map((p) => p.id));
  const byId = new Map(players.map((p) => [p.id, p]));

  // Rôles : l'ancien alias « garde » devient le Salvateur officiel ; un
  // rôle inconnu du catalogue ne peut ni se réveiller ni compter dans
  // un camp — il est relu comme Simple Villageois (le camp où les
  // compteurs le rangeaient déjà), et le narrateur est prévenu pour
  // corriger le registre si besoin.
  players = players.map((p) => {
    if (p.roleId === "garde") {
      note("l’ancien rôle « Garde » est relu comme Salvateur");
      return { ...p, roleId: "salvateur" };
    }
    if (p.roleId !== null && !ROLE_MAP[p.roleId]) {
      note(`le rôle inconnu « ${p.roleId} » de ${p.name} est relu comme Simple Villageois — corrige-le dans le registre si besoin`);
      return { ...p, roleId: "villageois" };
    }
    return p;
  });
  players.forEach((p) => byId.set(p.id, p));

  // Composition et cartes du centre : même normalisation de l'alias.
  // Une carte inconnue dans la composition reste signalée par l'écran
  // de préparation (il sait l'afficher) ; dans les cartes du Voleur ou
  // du Comédien, elle ne pourrait jamais être jouée — on la retire.
  let composition = state.composition;
  if ((composition["garde"] ?? 0) > 0) {
    composition = { ...composition };
    composition["salvateur"] = (composition["salvateur"] ?? 0) + (composition["garde"] ?? 0);
    delete composition["garde"];
    note("l’ancien rôle « Garde » de la composition est relu comme Salvateur");
  }
  const cleanCards = (cards: string[], label: string): string[] => {
    const cleaned = cards
      .map((c) => (c === "garde" ? "salvateur" : c))
      .filter((c) => {
        if (ROLE_MAP[c]) return true;
        note(`une carte inconnue (« ${c} ») a été retirée ${label}`);
        return false;
      });
    return cleaned.length === cards.length && cleaned.every((c, i) => c === cards[i]) ? cards : cleaned;
  };
  const voleurCards = cleanCards(state.voleurCards, "des cartes du centre du Voleur");
  const comedienCards = cleanCards(state.comedienCards, "des cartes du centre du Comédien");
  const comedienCentreCards = cleanCards(state.comedienCentreCards, "des cartes du centre du Comédien");
  let comedienBorrowedRoleId = state.comedienBorrowedRoleId;
  if (comedienBorrowedRoleId === "garde") comedienBorrowedRoleId = "salvateur";
  if (comedienBorrowedRoleId !== null && !ROLE_MAP[comedienBorrowedRoleId]) {
    note("le rôle emprunté par le Comédien était inconnu : l’emprunt est effacé");
    comedienBorrowedRoleId = null;
  }

  // Amoureux : une référence pendante, un auto-lien ou un lien
  // contradictoire est effacé ; un lien à sens unique est complété
  // (Cupidon lie toujours les deux, c'est l'intention la plus sûre).
  // D'abord les liens qui pointent dans le vide (absent ou soi-même),
  // ensuite seulement les contradictions entre liens restants : un lien
  // valide vers un joueur dont le propre lien pendait dans le vide
  // survit et se complète, au lieu d'être effacé par ricochet.
  const rawLover = new Map<string, string>();
  for (const p of players) {
    if (!p.loverId) continue;
    if (p.loverId === p.id || !playerIds.has(p.loverId)) {
      note(`le lien d’amoureux de ${p.name} pointait dans le vide : il est effacé`);
      continue;
    }
    rawLover.set(p.id, p.loverId);
  }
  const loverOf = new Map<string, string>();
  for (const p of players) {
    const targetId = rawLover.get(p.id);
    if (!targetId) continue;
    const otherLover = rawLover.get(targetId);
    if (otherLover && otherLover !== p.id) {
      const other = byId.get(targetId);
      note(`le lien d’amoureux de ${p.name} contredisait celui de ${other?.name ?? targetId} : il est effacé`);
      continue;
    }
    loverOf.set(p.id, targetId);
    if (!loverOf.has(targetId)) loverOf.set(targetId, p.id);
  }
  players = players.map((p) => {
    const loverId = loverOf.get(p.id) ?? null;
    if (loverId === p.loverId) return p;
    if (loverId !== null && p.loverId === null) {
      note(`le lien d’amoureux de ${p.name} a été complété dans les deux sens`);
    }
    return { ...p, loverId };
  });
  players.forEach((p) => byId.set(p.id, p));

  // Maire : mayorId et les couronnes isMayor doivent raconter la même
  // histoire, et un Maire mort ne porte plus la couronne (la succession
  // a déjà eu lieu ou se fera à la main).
  let mayorId = state.mayorId;
  if (mayorId !== null && !playerIds.has(mayorId)) {
    note("le Maire enregistré n’existe plus dans le registre : la couronne est retirée");
    mayorId = null;
  } else if (mayorId !== null && byId.get(mayorId)?.alive === false) {
    note("le Maire enregistré était déjà éliminé : la couronne est retirée");
    mayorId = null;
  }
  if (mayorId === null) {
    const crowned = players.filter((p) => p.isMayor && p.alive);
    if (crowned.length === 1 && crowned[0]) {
      mayorId = crowned[0].id;
      note(`la couronne de ${crowned[0].name} a été réinscrite comme Maire`);
    }
  }
  players = players.map((p) => {
    const isMayor = mayorId !== null && p.id === mayorId;
    if (p.isMayor === isMayor) return p;
    if (p.isMayor && !isMayor && mayorId !== null) {
      note(`une couronne en trop a été retirée à ${p.name}`);
    }
    return { ...p, isMayor };
  });
  players.forEach((p) => byId.set(p.id, p));

  // Listes de références : tout identifiant absent du registre sort.
  // C'est vital pour le groupe détesté du Sectaire (un absent comptait
  // comme « déjà éliminé » et pouvait lui donner la victoire) et pour
  // les charmés du Joueur de Flûte.
  const cleanIds = (ids: string[], label: string): string[] => {
    const cleaned = [...new Set(ids.filter((id) => playerIds.has(id)))];
    if (cleaned.length !== ids.length) {
      note(`des références à des joueurs absents ont été retirées ${label}`);
    }
    return cleaned.length === ids.length && cleaned.every((id, i) => id === ids[i]) ? ids : cleaned;
  };
  const charmedIds = cleanIds(state.charmedIds, "des joueurs charmés");
  const sectaireHated = cleanIds(state.sectaireHated, "du groupe détesté du Sectaire");
  const noVoteIds = cleanIds(state.noVoteIds, "des joueurs privés de vote");
  const lastNightDeaths = cleanIds(state.lastNightDeaths, "des morts de la dernière nuit");
  const rustDeathIds = cleanIds(state.rustDeathIds, "des morts par la rouille");
  const charmedTonightIds = cleanIds(state.night.charmedTonightIds, "des charmés de cette nuit");

  // Files d'attente : Chasseurs (morts, c'est normal — seul l'absent
  // sort) et loups contaminés par la rouille (un loup déjà mort a déjà
  // payé : il sort aussi, sinon il « mourrait » une seconde fois).
  const hunterQueue = pendingHunterQueue(state).filter((id) => {
    if (playerIds.has(id)) return true;
    note("un tir de Chasseur en attente pointait sur un joueur absent : il est retiré");
    return false;
  });
  const knightQueue = pendingKnightQueue(state).filter((id) => {
    const wolf = byId.get(id);
    if (wolf && wolf.alive) return true;
    note(
      wolf
        ? `le loup contaminé par la rouille (${wolf.name}) était déjà éliminé : la contamination est retirée`
        : "un loup contaminé par la rouille pointait sur un joueur absent : la contamination est retirée",
    );
    return false;
  });

  // Références uniques : absentes du registre, elles retombent à null.
  const cleanRef = (id: string | null, label: string): string | null => {
    if (id === null || playerIds.has(id)) return id;
    note(`${label} pointait sur un joueur absent : la désignation est effacée`);
    return null;
  };
  const crowTargetId = cleanRef(state.crowTargetId, "le suspect du Corbeau");
  const doubleVoteId = cleanRef(state.doubleVoteId, "le joueur au vote double désigné par le Bouc Émissaire");
  const enfantModeleId = cleanRef(state.enfantModeleId, "le modèle de l’Enfant Sauvage");
  const prevGuardTargetId = cleanRef(state.prevGuardTargetId, "le joueur protégé la nuit dernière");
  const night: GameState["night"] = {
    ...state.night,
    wolfVictimId: cleanRef(state.night.wolfVictimId, "la victime des loups"),
    gmlVictimId: cleanRef(state.night.gmlVictimId, "la seconde victime du Grand Méchant Loup"),
    seerTargetId: cleanRef(state.night.seerTargetId, "le joueur sondé par la Voyante"),
    witchPoisonId: cleanRef(state.night.witchPoisonId, "la cible du poison de la Sorcière"),
    guardTargetId: cleanRef(state.night.guardTargetId, "le joueur protégé par le Salvateur"),
    whiteWolfVictimId: cleanRef(state.night.whiteWolfVictimId, "la victime du Loup-Garou Blanc"),
    witchSavedVictimId: cleanRef(state.night.witchSavedVictimId, "le joueur sauvé par la potion de vie"),
    spiriteId: cleanRef(state.night.spiriteId, "le Spirite désigné par la Gitane"),
    foxTargetId: cleanRef(state.night.foxTargetId, "le centre du trio flairé par le Renard"),
    charmedTonightIds,
  };

  // Places autour de la table : un joueur absent ou en double sort, les
  // autres gardent exactement leur place.
  const placedIds = new Set<string>();
  const tableLayout = state.tableLayout.filter((place) => {
    if (!playerIds.has(place.playerId) || placedIds.has(place.playerId)) {
      note("une place autour de la table pointait sur un joueur absent ou en double : elle est retirée");
      return false;
    }
    placedIds.add(place.playerId);
    return true;
  });

  // Révélation de vote et image épinglée illisibles.
  let voteReveal = state.voteReveal;
  if (voteReveal && !playerIds.has(voteReveal.playerId)) {
    note("la révélation de vote affichée pointait sur un joueur absent : elle est retirée");
    voteReveal = null;
  }
  let manualImage = state.manualImage;
  if (manualImage !== null) {
    const [kind, key] = manualImage.split(":");
    const known =
      (kind === "decor" && key !== undefined && KNOWN_DECOR_IDS.has(key)) ||
      (kind === "role" && key !== undefined && Boolean(ROLE_MAP[key]));
    if (!known) {
      note("l’image épinglée sur la projection était inconnue : elle est retirée");
      manualImage = null;
    }
  }

  // Phase bloquée : un tir de Chasseur sans Chasseur en file ne peut
  // pas se jouer — on retombe sur les débats, d'où le narrateur peut
  // toujours continuer (vote, puis nuit).
  let phase = state.phase;
  if (phase === "hunter_shot" && hunterQueue.length === 0) {
    note("la partie attendait un tir de Chasseur sans Chasseur en attente : retour aux débats");
    phase = "day_debate";
  }

  if (repairs.length === 0) return { state, repairs };
  return {
    state: {
      ...state,
      phase,
      players,
      composition,
      voleurCards,
      comedienCards,
      comedienCentreCards,
      comedienBorrowedRoleId,
      mayorId,
      night,
      charmedIds,
      sectaireHated,
      noVoteIds,
      lastNightDeaths,
      rustDeathIds,
      crowTargetId,
      doubleVoteId,
      enfantModeleId,
      prevGuardTargetId,
      pendingHunterId: hunterQueue[0] ?? null,
      pendingHunterIds: hunterQueue,
      pendingKnightWolfId: knightQueue[0] ?? null,
      pendingKnightWolfIds: knightQueue,
      tableLayout,
      voteReveal,
      manualImage,
    },
    repairs,
  };
}
