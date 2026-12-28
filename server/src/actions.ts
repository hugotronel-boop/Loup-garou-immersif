// Actions for Loup-Garou Immersif.
//
// The game is a single-narrator state machine: the client computes each new
// state (setup, night steps, dawn resolution, votes) and persists it whole
// through `saveGame`, so every write is atomic. Reads return the stored JSON
// parsed back into the shared GameState shape.

import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { and, count, desc, eq, like, lt, or, sql } from "drizzle-orm";
import * as schema from "./schema";

const playerSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(40),
  roleId: z.string().max(40).nullable(),
  alive: z.boolean(),
  isMayor: z.boolean(),
  loverId: z.string().max(64).nullable(),
  // « Abattu par le Chasseur (<prénom>) » avec un prénom de 40
  // caractères dépasse 60 : la borne est à 120 pour qu'un long prénom
  // ne fasse jamais échouer l'enregistrement au tir du Chasseur.
  deathCause: z.string().max(120).nullable(),
  // L'Idiot du Village a retourné sa carte après un vote : gracié, mais il
  // ne vote plus. Défaut pour les parties enregistrées avant ce champ.
  idiotRevealed: z.boolean().default(false),
});

const journalEntrySchema = z.object({
  id: z.string().min(1).max(64),
  round: z.number().int().min(0).max(999),
  // Une entrée peut lister les 47 joueurs ou toute la composition
  // (31 rôles) : 500 caractères ne suffisaient pas et faisaient
  // échouer l'enregistrement dès la préparation d'une grande partie.
  text: z.string().min(1).max(2000),
});

const nightSchema = z.object({
  wolfVictimId: z.string().max(64).nullable(),
  gmlVictimId: z.string().max(64).nullable(),
  seerTargetId: z.string().max(64).nullable(),
  witchSaved: z.boolean(),
  witchPoisonId: z.string().max(64).nullable(),
  guardTargetId: z.string().max(64).nullable(),
  foxLostPower: z.boolean(),
  // Champs ajoutés avec les personnages du Pacte — tous avec défaut pour
  // que les nuits enregistrées avant eux restent lisibles.
  whiteWolfVictimId: z.string().max(64).nullable().default(null),
  infect: z.boolean().default(false),
  witchSavedVictimId: z.string().max(64).nullable().default(null),
  spiriteId: z.string().max(64).nullable().default(null),
  // Sur la table, le Renard clique un personnage : c'est le centre du trio
  // flairé (lui et ses deux voisins vivants). Le logo validé / non validé
  // affiché sur la table se déduit de ce centre et de foxLostPower.
  // Défaut pour les nuits enregistrées avant ce champ.
  foxTargetId: z.string().max(64).nullable().default(null),
  // Les joueurs charmés par le Joueur de Flûte cette nuit-ci : le charme
  // cumulatif vit dans charmedIds, mais le tour se verrouille dès que
  // les deux charmes de la nuit sont posés (ou qu'il ne reste aucun
  // candidat non charmé), pour ne pas charmer 2 + 2 + 2 la même nuit.
  // Défaut pour les nuits enregistrées avant ce champ.
  charmedTonightIds: z.array(z.string().max(64)).max(47).default([]),
});

const gameStateSchema = z.object({
  version: z.literal(1),
  // Numéro de révision de l'état enregistré, incrémenté par le serveur à
  // chaque sauvegarde acceptée : c'est le garde-fou multi-écrans. Un écran
  // resté sur un état ancien annonce la révision dont il est parti
  // (`baseRevision` de saveGame) ; si la partie a avancé entre-temps
  // depuis un autre écran, la sauvegarde périmée est refusée et l'état le
  // plus récent est renvoyé, au lieu d'écraser silencieusement la partie
  // (morts ressuscités, pouvoirs à usage unique réutilisables, journal
  // écrasé). Défaut 0 pour les parties enregistrées avant ce champ.
  revision: z.number().int().min(0).default(0),
  title: z.string().min(1).max(80),
  phase: z.enum([
    "setup_players",
    "setup_roles",
    "assign",
    "mayor_election",
    "night",
    "dawn",
    "day_debate",
    "day_vote",
    "hunter_shot",
    "mayor_succession",
    "game_over",
  ]),
  round: z.number().int().min(1).max(999),
  // Le jeu officiel « Le Pacte » va jusqu'à 47 joueurs : les plafonds de
  // joueurs (et des listes qui les référencent) sont à 47, pas à 40.
  // Identifiants joueurs uniques à l'écriture : un doublon rendrait
  // toutes les références ambiguës. Les anciennes parties relues
  // passent par la réparation (premier gardé), jamais par ce refus.
  players: z
    .array(playerSchema)
    .max(47)
    .refine((players) => new Set(players.map((p) => p.id)).size === players.length, {
      message: "identifiants de joueurs en double",
    }),
  // Catalogue 32 rôles + alias « garde » : 40 entrées laissent les
  // anciennes parties légitimes intactes et refusent un état géant
  // (100 000 clés) qui serait stocké puis rendu ligne par ligne.
  composition: z
    .record(z.string().max(40), z.number().int().min(0).max(47))
    .refine((composition) => Object.keys(composition).length <= 40, {
      message: "composition trop grande (40 rôles au plus)",
    }),
  options: z.object({
    revealRoleOnDeath: z.boolean(),
    mayorEnabled: z.boolean(),
    // How the village is shown: a second screen/projector, this same phone
    // as a code-locked collective screen, no screen at all, or the
    // projector above the table showing the living top-down village.
    // Older saved games predate the field and default to the projector mode.
    displayMode: z.enum(["projection", "appareil_unique", "sans_ecran", "table"]).default("projection"),
  }),
  // Mode « table » : la place de chaque joueur autour de la table, en
  // coordonnées normalisées (0..1) de l'écran projeté. Le narrateur place
  // un rond par joueur là où il est assis ; sa maison se dresse juste
  // devant lui, vers le centre du village. Défaut vide pour les parties
  // enregistrées avant ce champ : les places se répartissent alors en
  // cercle automatiquement.
  tableLayout: z
    .array(
      z.object({
        playerId: z.string().max(64),
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
      }),
    )
    .max(47)
    .default([]),
  mayorId: z.string().max(64).nullable(),
  nightStepIndex: z.number().int().min(0).max(50),
  // Temps vide de la projection sur la table, entre deux sorties de la
  // nuit : posé au début de chaque nuit (première étape : « tous chez
  // eux », villageois visibles au seuil de leur maison, entre la tombée
  // de la nuit et la sortie du premier rôle), puis reposé par le bouton
  // « Suivant » de la table entre chaque rôle (étapes suivantes :
  // « personne dehors », tout le monde est rentré dans sa maison, rien
  // ne se montre — Voyante, Suivant, personne dehors, Suivant, Loups…).
  // L'index de l'étape pointe déjà le prochain rôle à sortir ; le
  // « Suivant » de la table lève ce temps et le fait sortir, avancer
  // depuis un autre écran le lève aussi. Défaut pour les parties
  // enregistrées avant ce champ : leur nuit en cours ne repasse pas par
  // ce temps.
  nightfallAllHomePending: z.boolean().default(false),
  night: nightSchema,
  witchLifeUsed: z.boolean(),
  witchDeathUsed: z.boolean(),
  ancienSurvived: z.boolean().default(false),
  // Le Renard qui flaire trois voisins sans aucun loup perd son pouvoir
  // définitivement : perte permanente, posée à l'aube (pas en pleine nuit,
  // pour laisser le narrateur corriger le trio). Défaut pour les parties
  // enregistrées avant ce champ.
  renardPowerLost: z.boolean().default(false),
  // État des personnages du Pacte — tous avec défaut pour ne pas casser les
  // parties enregistrées avant leur arrivée.
  charmedIds: z.array(z.string().max(64)).max(47).default([]),
  infectUsed: z.boolean().default(false),
  pyromaneUsed: z.boolean().default(false),
  crowTargetId: z.string().max(64).nullable().default(null),
  judgeUsed: z.boolean().default(false),
  secondVotePending: z.boolean().default(false),
  sectaireHated: z.array(z.string().max(64)).max(47).default([]),
  comedienCards: z.array(z.string().max(40)).max(3).default([]),
  // Les 3 cartes du centre choisies à la préparation pour le Comédien,
  // conservées telles quelles : `comedienCards` s'épuise au fil des
  // nuits (chaque carte jouée en sort), mais « Recommencer la partie »
  // doit reposer les trois mêmes cartes au centre. Défaut vide pour les
  // parties enregistrées avant ce champ : leur redémarrage repassera
  // alors par l'écran de composition si des cartes ont déjà été jouées.
  comedienCentreCards: z.array(z.string().max(40)).max(3).default([]),
  // Nuit (round) où le Comédien a joué sa carte : une seule par nuit
  // (règle officielle), les autres cartes restent verrouillées jusqu'à la
  // nuit suivante. Défaut pour les parties enregistrées avant ce champ.
  comedienPlayedRound: z.number().int().min(1).max(999).nullable().default(null),
  // Le Bouc Émissaire, en mourant, désigne qui ne votera pas au prochain
  // vote : la désignation est demandée à l'écran de vote suivant
  // (boucDesignationPending) et les joueurs privés de vote sont conservés
  // dans noVoteIds jusqu'à la tombée de la nuit. Défauts pour les parties
  // enregistrées avant ces champs.
  noVoteIds: z.array(z.string().max(64)).max(47).default([]),
  boucDesignationPending: z.boolean().default(false),
  // Les deux cartes non distribuées que le Voleur peut prendre (définies à
  // la préparation ou saisies à son tour) et le modèle de l'Enfant Sauvage.
  // Défauts pour que les parties enregistrées avant eux restent lisibles.
  voleurCards: z.array(z.string().max(40)).max(2).default([]),
  enfantModeleId: z.string().max(64).nullable().default(null),
  pendingKnightWolfId: z.string().max(64).nullable().default(null),
  // File des loups contaminés par la rouille du Chevalier : deux
  // Chevaliers peuvent exister (carte prise par le Voleur au centre) et
  // être dévorés la même nuit (loups + Grand Méchant Loup), chacun
  // contaminant le premier loup à sa gauche. `pendingKnightWolfId` reste
  // la tête de file pour compatibilité. Défaut vide pour les parties
  // enregistrées avant ce champ (leur éventuel `pendingKnightWolfId`
  // seul est normalisé en file à un élément côté client).
  pendingKnightWolfIds: z.array(z.string().max(64)).max(47).default([]),
  rustDeathIds: z.array(z.string().max(64)).max(47).default([]),
  villagePowersLost: z.boolean().default(false),
  prevGuardTargetId: z.string().max(64).nullable().default(null),
  lastNightDeaths: z.array(z.string().max(64)).max(47),
  pendingHunterId: z.string().max(64).nullable(),
  // File d'attente des tirs de Chasseur : deux Chasseurs peuvent mourir
  // dans la même résolution (le second via la carte prise par le Voleur),
  // chacun a droit à son tir, dans l'ordre des morts. `pendingHunterId`
  // reste la tête de file pour les écrans existants. Défaut vide pour les
  // parties enregistrées avant ce champ (leur éventuel `pendingHunterId`
  // seul est normalisé en file à un élément côté client).
  pendingHunterIds: z.array(z.string().max(64)).max(47).default([]),
  pendingMayorDeath: z.boolean(),
  // "vote_resume" : un vote interrompu par une correction manuelle
  // (tir du Chasseur ou succession ouverts en plein comptage, condamné
  // réanimé pendant le tir/la succession) — l'enchaînement doit revenir
  // au vote interrompu au lieu d'enchaîner vers la nuit.
  chainFrom: z.enum(["dawn", "vote", "vote_resume"]).nullable(),
  winner: z
    .enum(["village", "loups", "amoureux", "ange", "joueur_de_flute", "loup_blanc", "sectaire", "aucun"])
    .nullable(),
  // Une très longue partie (47 joueurs, nombreuses nuits, notes du
  // narrateur) dépasse 500 entrées : à 1200, le client borne le
  // journal de façon visible (voir boundJournal côté client) bien
  // avant que l'enregistrement ne puisse échouer en pleine partie.
  journal: z.array(journalEntrySchema).max(1200),
  scene: z.enum(["day", "night", "wolves", "seer", "witch", "dawn", "vote", "victory_village", "victory_wolves", "title"]),
  // L'appel du Comédien empruntant un rôle passif (Ancien, Bouc
  // Émissaire…) dépasse 300 caractères : borne à 600.
  sceneText: z.string().max(600),
  announcement: z
    .object({
      title: z.string().max(120),
      // Une aube très meurtrière (rouille, meute, Grand Méchant Loup,
      // Loup Blanc, poison, amoureux, Ancien, Ours, Spirite) dépasse
      // 6 lignes : borne à 12, le client fusionne au-delà.
      lines: z.array(z.string().max(200)).max(12),
      // Le portrait peint affiché en grand avec l'annonce (révélation de
      // l'Idiot, tir du Chasseur, victoires solitaires, aube du Chevalier
      // ou de l'Ancien…). Défaut pour les annonces enregistrées avant lui.
      roleId: z.string().max(40).nullable().default(null),
    })
    .nullable(),
  // Image que le narrateur affiche manuellement en plein écran sur la
  // projection, choisie dans la galerie de l'onglet Projection
  // (identifiant « decor:<clé> » pour un décor, « role:<id> » pour le
  // portrait d'un personnage) ; null = la projection suit la scène du jeu.
  // Défaut pour les parties enregistrées avant ce champ.
  manualImage: z.string().max(80).nullable().default(null),
  // Révélation du vote sur la table : quand le condamné est sélectionné
  // parmi les joueurs affichés sur la projection table, son rôle
  // s'affiche en grand (portrait + nom) et y reste jusqu'au « Suivant »
  // suivant, même si la partie a déjà enchaîné (nuit suivante, tir du
  // Chasseur, succession du Maire, second vote, fin de partie) — les
  // annonces ordinaires, elles, sont effacées par ces transitions.
  // `roleId` null quand l'option « révéler le rôle des éliminés » est
  // décochée (l'Idiot gracié, lui, retourne toujours sa carte). Les
  // lignes portent les suites : amoureux mort de chagrin, pouvoirs de
  // l'Ancien perdus, grâce de l'Idiot. `servanteSwap` : la Servante
  // Dévouée a pris la place du condamné — la révélation dit l'échange
  // sans jamais nommer la carte du mort ni son nouveau rôle (`roleId`
  // reste null, le portrait affiché est celui de la Servante). Défauts
  // pour les parties enregistrées avant ces champs.
  voteReveal: z
    .object({
      playerId: z.string().max(64),
      name: z.string().max(40),
      roleId: z.string().max(40).nullable(),
      servanteSwap: z.boolean().default(false),
      title: z.string().max(120),
      // Même borne que l'annonce : 12 lignes, le client fusionne au-delà.
      lines: z.array(z.string().max(200)).max(12),
      round: z.number().int().min(1).max(999),
    })
    .nullable()
    .default(null),
  // Plan de la nuit en cours, figé au moment où elle commence (clé + titre
  // de chaque étape) : le compteur « Étape X sur Y » du narrateur et le fil
  // de sceaux s'appuient dessus, pour qu'une étape déjà faite dont le rôle
  // a disparu de la liste recalculée (Voleur après l'échange, Comédien
  // sans carte) reste affichée « fait » au lieu de faire baisser le total.
  // Défaut vide pour les parties enregistrées avant ce champ : sans plan,
  // l'écran de nuit garde son comportement d'origine.
  nightStepPlan: z
    .array(z.object({ key: z.string().max(40), title: z.string().max(80) }))
    .max(40)
    .default([]),
  // Clé de l'étape de nuit en cours (« voyante », « loups »…), posée à
  // chaque changement d'étape. La table s'en sert pour avancer sans
  // sauter de rôle quand l'étape qui vient de jouer disparaît de la
  // liste recalculée (Voleur après l'échange, Chien-Loup devenu loup,
  // Comédien sans carte) et pour distinguer la tombée de la nuit
  // (« tous chez eux ») du temps vide entre deux rôles (« personne
  // dehors »), y compris celui qui précède l'aube. Défaut pour les
  // parties enregistrées avant ce champ.
  nightStepKey: z.string().max(40).nullable().default(null),
  // Le rôle emprunté par le Comédien cette nuit : il est rappelé à
  // l'appel de ce rôle même si le vrai titulaire est absent ou mort
  // (seul, il exerce le pouvoir), et si le titulaire est en vie, ils
  // partagent ce même tour et un seul usage du pouvoir. Un rôle sans
  // appel de nuit donne un pouvoir passif jusqu'à la nuit suivante.
  // Remis à null à chaque tombée de la nuit, avant sa résolution.
  // Défaut pour les parties enregistrées avant ce champ.
  comedienBorrowedRoleId: z.string().max(40).nullable().default(null),
  // Les cartes numérotées de la Gitane encore disponibles (1 à 4) : à
  // son tour elle en choisit une, qui est retirée pour les nuits
  // suivantes ; quand il n'en reste aucune, le jeu de cartes se
  // reconstitue. Défaut : les quatre cartes, pour les parties
  // enregistrées avant ce champ.
  gitaneCards: z.array(z.number().int().min(1).max(4)).max(4).default([1, 2, 3, 4]),
  // Nuit (round) où la Gitane a choisi sa carte numérotée : une seule
  // par nuit, pouvoir commun au vrai rôle et au Comédien qui l'emprunte.
  // Défaut pour les parties enregistrées avant ce champ.
  gitanePlayedRound: z.number().int().min(1).max(999).nullable().default(null),
  // Le joueur désigné par le Bouc Émissaire en mourant pour voter
  // double au prochain vote (l'autre choix possible : ne pas voter du
  // tout, conservé dans noVoteIds). Effacé à la tombée de la nuit,
  // comme noVoteIds. Défaut pour les parties enregistrées avant ce
  // champ.
  doubleVoteId: z.string().max(64).nullable().default(null),
  // Le rôle de première nuit endossé par la Servante Dévouée au vote
  // (Cupidon, Juge Bègue, Enfant Sauvage, Chien-Loup, Voleur) : sa
  // capacité est totalement renouvelée et jouée comme s'il s'agissait
  // de la première nuit (livret « Le Pacte »), donc elle est appelée
  // à ce tour la nuit suivante, puis le champ s'efface à l'aube.
  // Défaut pour les parties enregistrées avant ce champ.
  renewedFirstNightRoleId: z.string().max(40).nullable().default(null),
});

export type GameState = z.infer<typeof gameStateSchema>;

const gameSummarySchema = z.object({
  id: z.number(),
  title: z.string(),
  status: z.enum(["setup", "playing", "finished"]),
  playerCount: z.number(),
  updatedAt: z.string(),
});

/* --------------------------------- relecture des parties anciennes
 * Une partie enregistrée par une version ancienne (champs manquants,
 * options absentes, ancien alias « garde », Pyromane présent, ancien
 * format de file du Chevalier) ou partiellement incohérente (phase ou
 * scène inconnue, textes trop longs, types approximatifs) doit se
 * rouvrir plutôt que disparaître : `parseStoredGameState` essaie
 * d'abord la lecture stricte, puis une réparation structurelle —
 * champs manquants remplis par les valeurs d'une partie neuve, énumérés
 * inconnus ramenés à une valeur jouable, bornes ramenées dans le
 * schéma — et ne renonce (null) que si l'état est vraiment illisible.
 * La réparation ne se fait qu'en mémoire, à la lecture : ouvrir une
 * partie n'écrit rien, l'original reste intact tant que le narrateur
 * n'enregistre pas une action. Et une sauvegarde qui partirait d'un
 * état stocké illisible est refusée plutôt que d'écraser l'original. */

const PHASES = [
  "setup_players",
  "setup_roles",
  "assign",
  "mayor_election",
  "night",
  "dawn",
  "day_debate",
  "day_vote",
  "hunter_shot",
  "mayor_succession",
  "game_over",
] as const;
const SCENES = ["day", "night", "wolves", "seer", "witch", "dawn", "vote", "victory_village", "victory_wolves", "title"] as const;
const DISPLAY_MODES = ["projection", "appareil_unique", "sans_ecran", "table"] as const;
const WINNERS = ["village", "loups", "amoureux", "ange", "joueur_de_flute", "loup_blanc", "sectaire", "aucun"] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// Coupe sur frontière de graphème, jamais au milieu d'un emoji ou d'un
// accent combinant, sans dépasser la borne en unités UTF-16 — même
// règle que côté client (client/src/text.ts), redite ici car le serveur
// ne peut pas importer le code du client. Repli point de code par point
// de code si Intl.Segmenter manquait.
const graphemeSegmenter: Intl.Segmenter | null =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter("fr", { granularity: "grapheme" })
    : null;

function truncateUtf16(text: string, max: number): string {
  const clean = text.replace(
    /([\uD800-\uDBFF][\uDC00-\uDFFF])|[\uD800-\uDFFF]/g,
    (match, pair: string | undefined) => (pair !== undefined ? match : ""),
  );
  if (clean.length <= max) return clean;
  if (max <= 0) return "";
  let out = "";
  if (graphemeSegmenter) {
    for (const { segment } of graphemeSegmenter.segment(clean)) {
      if (out.length + segment.length > max) break;
      out += segment;
    }
    return out;
  }
  for (const ch of clean) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.replace(/\u200D+$/, "");
}

function trunc(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length > 0 ? truncateUtf16(value, max) : null;
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function intClamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function stringList(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .slice(0, maxItems)
    .map((v) => truncateUtf16(v, maxLen));
}

function defaultStoredState(): GameState {
  return {
    version: 1,
    revision: 0,
    title: "Partie",
    phase: "setup_players",
    round: 1,
    players: [],
    composition: {},
    options: { revealRoleOnDeath: true, mayorEnabled: true, displayMode: "projection" },
    tableLayout: [],
    mayorId: null,
    nightStepIndex: 0,
    nightfallAllHomePending: false,
    night: {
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
    },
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
    sceneText: "Le village de Thiercelieux s'apprête à s'endormir…",
    announcement: null,
    manualImage: null,
    voteReveal: null,
    nightStepPlan: [],
    nightStepKey: null,
    comedienBorrowedRoleId: null,
    gitaneCards: [1, 2, 3, 4],
    gitanePlayedRound: null,
    doubleVoteId: null,
    renewedFirstNightRoleId: null,
  };
}

/** Sérialisation canonique (clés triées récursivement) pour comparer
 *  deux états sans dépendre de l'ordre des clés produit par le
 *  schéma ou par le client. */
function canonicalStateJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalStateJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStateJson(v)}`).join(",")}}`;
}

/** Ces deux états sont-ils le même, révision mise à part ? Sert à
 *  reconnaître le renvoi d'une sauvegarde déjà acceptée dont la
 *  réponse s'est perdue (voir saveGame). */
function sameStateIgnoringRevision(a: GameState, b: GameState): boolean {
  return (
    canonicalStateJson({ ...a, revision: 0 }) === canonicalStateJson({ ...b, revision: 0 })
  );
}

function parseStoredGameState(rawJson: string): GameState | null {
  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return null;
  }
  const strict = gameStateSchema.safeParse(raw);
  if (strict.success) {
    // Révélation des rôles éliminés et élection du Maire sont
    // obligatoires : une partie ancienne qui les avait décochés les
    // retrouve actifs dès la lecture.
    return {
      ...strict.data,
      options: { ...strict.data.options, revealRoleOnDeath: true, mayorEnabled: true },
    };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const d = defaultStoredState();

  const seenPlayerIds = new Set<string>();
  const players = (Array.isArray(r.players) ? r.players : [])
    .filter((p) => p !== null && typeof p === "object" && !Array.isArray(p))
    .slice(0, 47)
    .filter((p) => {
      // Doublon d'identifiant relu : le premier gagne (les références
      // pointent sur lui), comme dans l'assainissement client.
      const id = trunc(asRecord(p).id, 64);
      if (id === null) return true;
      if (seenPlayerIds.has(id)) return false;
      seenPlayerIds.add(id);
      return true;
    })
    .map((p, i) => {
      const rec = p as Record<string, unknown>;
      return {
        id: trunc(rec.id, 64) ?? `p${i + 1}`,
        name: trunc(rec.name, 40) ?? "Joueur",
        roleId: trunc(rec.roleId, 40),
        alive: boolOr(rec.alive, true),
        isMayor: boolOr(rec.isMayor, false),
        loverId: trunc(rec.loverId, 64),
        deathCause: trunc(rec.deathCause, 120),
        idiotRevealed: boolOr(rec.idiotRevealed, false),
      };
    });

  const composition: Record<string, number> = {};
  for (const [key, value] of Object.entries(asRecord(r.composition))) {
    // Même plafond qu'à l'écriture, sinon un ancien état géant
    // échouerait au parse final et deviendrait illisible.
    if (Object.keys(composition).length >= 40) break;
    composition[truncateUtf16(key, 40)] = intClamp(value, 0, 47, 0);
  }

  const optionsRaw = asRecord(r.options);
  const nightRaw = asRecord(r.night);
  const announcementRaw = r.announcement !== null && typeof r.announcement === "object" ? asRecord(r.announcement) : null;
  const voteRevealRaw =
    r.voteReveal !== null && typeof r.voteReveal === "object" && typeof asRecord(r.voteReveal).playerId === "string"
      ? asRecord(r.voteReveal)
      : null;

  const repaired: GameState = {
    ...d,
    revision: intClamp(r.revision, 0, Number.MAX_SAFE_INTEGER, 0),
    title: trunc(r.title, 80) ?? d.title,
    // Phase inconnue : on retombe sur un temps toujours jouable —
    // préparation si le registre est vide, débats sinon (le narrateur
    // peut y voter puis passer à la nuit, sans rien perdre d'autre).
    phase: (PHASES as readonly string[]).includes(r.phase as string)
      ? (r.phase as GameState["phase"])
      : players.length === 0
        ? "setup_players"
        : "day_debate",
    round: intClamp(r.round, 1, 999, 1),
    players,
    composition,
    options: {
      // Obligatoires (voir parseStoredGameState) : jamais décochés.
      revealRoleOnDeath: true,
      mayorEnabled: true,
      displayMode: (DISPLAY_MODES as readonly string[]).includes(optionsRaw.displayMode as string)
        ? (optionsRaw.displayMode as GameState["options"]["displayMode"])
        : "projection",
    },
    tableLayout: (Array.isArray(r.tableLayout) ? r.tableLayout : [])
      .filter((l) => l !== null && typeof l === "object" && typeof asRecord(l).playerId === "string")
      .slice(0, 47)
      .map((l) => {
        const rec = asRecord(l);
        return {
          playerId: truncateUtf16(rec.playerId as string, 64),
          x: Math.min(1, Math.max(0, typeof rec.x === "number" && Number.isFinite(rec.x) ? rec.x : 0.5)),
          y: Math.min(1, Math.max(0, typeof rec.y === "number" && Number.isFinite(rec.y) ? rec.y : 0.5)),
        };
      }),
    mayorId: trunc(r.mayorId, 64),
    nightStepIndex: intClamp(r.nightStepIndex, 0, 50, 0),
    nightfallAllHomePending: boolOr(r.nightfallAllHomePending, false),
    night: {
      wolfVictimId: trunc(nightRaw.wolfVictimId, 64),
      gmlVictimId: trunc(nightRaw.gmlVictimId, 64),
      seerTargetId: trunc(nightRaw.seerTargetId, 64),
      witchSaved: boolOr(nightRaw.witchSaved, false),
      witchPoisonId: trunc(nightRaw.witchPoisonId, 64),
      guardTargetId: trunc(nightRaw.guardTargetId, 64),
      foxLostPower: boolOr(nightRaw.foxLostPower, false),
      whiteWolfVictimId: trunc(nightRaw.whiteWolfVictimId, 64),
      infect: boolOr(nightRaw.infect, false),
      witchSavedVictimId: trunc(nightRaw.witchSavedVictimId, 64),
      spiriteId: trunc(nightRaw.spiriteId, 64),
      foxTargetId: trunc(nightRaw.foxTargetId, 64),
      charmedTonightIds: stringList(nightRaw.charmedTonightIds, 47, 64),
    },
    witchLifeUsed: boolOr(r.witchLifeUsed, false),
    witchDeathUsed: boolOr(r.witchDeathUsed, false),
    ancienSurvived: boolOr(r.ancienSurvived, false),
    renardPowerLost: boolOr(r.renardPowerLost, false),
    charmedIds: stringList(r.charmedIds, 47, 64),
    infectUsed: boolOr(r.infectUsed, false),
    pyromaneUsed: boolOr(r.pyromaneUsed, false),
    crowTargetId: trunc(r.crowTargetId, 64),
    judgeUsed: boolOr(r.judgeUsed, false),
    secondVotePending: boolOr(r.secondVotePending, false),
    sectaireHated: stringList(r.sectaireHated, 47, 64),
    comedienCards: stringList(r.comedienCards, 3, 40),
    comedienCentreCards: stringList(r.comedienCentreCards, 3, 40),
    comedienPlayedRound:
      r.comedienPlayedRound === null || r.comedienPlayedRound === undefined
        ? null
        : intClamp(r.comedienPlayedRound, 1, 999, 1),
    noVoteIds: stringList(r.noVoteIds, 47, 64),
    boucDesignationPending: boolOr(r.boucDesignationPending, false),
    voleurCards: stringList(r.voleurCards, 2, 40),
    enfantModeleId: trunc(r.enfantModeleId, 64),
    pendingKnightWolfId: trunc(r.pendingKnightWolfId, 64),
    pendingKnightWolfIds: stringList(r.pendingKnightWolfIds, 47, 64),
    rustDeathIds: stringList(r.rustDeathIds, 47, 64),
    villagePowersLost: boolOr(r.villagePowersLost, false),
    prevGuardTargetId: trunc(r.prevGuardTargetId, 64),
    lastNightDeaths: stringList(r.lastNightDeaths, 47, 64),
    pendingHunterId: trunc(r.pendingHunterId, 64),
    pendingHunterIds: stringList(r.pendingHunterIds, 47, 64),
    pendingMayorDeath: boolOr(r.pendingMayorDeath, false),
    chainFrom: r.chainFrom === "dawn" || r.chainFrom === "vote" || r.chainFrom === "vote_resume" ? r.chainFrom : null,
    winner: (WINNERS as readonly string[]).includes(r.winner as string)
      ? (r.winner as GameState["winner"])
      : null,
    journal: (Array.isArray(r.journal) ? r.journal : [])
      .filter((e) => e !== null && typeof e === "object" && !Array.isArray(e))
      .slice(-1200)
      .map((e, i) => {
        const rec = e as Record<string, unknown>;
        return {
          id: trunc(rec.id, 64) ?? `j${i + 1}`,
          round: intClamp(rec.round, 0, 999, 0),
          text: trunc(rec.text, 2000) ?? "—",
        };
      }),
    scene: (SCENES as readonly string[]).includes(r.scene as string)
      ? (r.scene as GameState["scene"])
      : "day",
    sceneText: typeof r.sceneText === "string" ? truncateUtf16(r.sceneText, 600) : d.sceneText,
    announcement: announcementRaw
      ? {
          title: trunc(announcementRaw.title, 120) ?? "",
          lines: stringList(announcementRaw.lines, 12, 200),
          roleId: trunc(announcementRaw.roleId, 40),
        }
      : null,
    manualImage: trunc(r.manualImage, 80),
    voteReveal: voteRevealRaw
      ? {
          playerId: truncateUtf16(voteRevealRaw.playerId as string, 64),
          name: trunc(voteRevealRaw.name, 40) ?? "Joueur",
          roleId: trunc(voteRevealRaw.roleId, 40),
          servanteSwap: boolOr(voteRevealRaw.servanteSwap, false),
          title: trunc(voteRevealRaw.title, 120) ?? "",
          lines: stringList(voteRevealRaw.lines, 12, 200),
          round: intClamp(voteRevealRaw.round, 1, 999, 1),
        }
      : null,
    nightStepPlan: (Array.isArray(r.nightStepPlan) ? r.nightStepPlan : [])
      .filter((s) => s !== null && typeof s === "object" && !Array.isArray(s))
      .slice(0, 40)
      .map((s) => {
        const rec = s as Record<string, unknown>;
        return { key: trunc(rec.key, 40) ?? "", title: trunc(rec.title, 80) ?? "" };
      }),
    nightStepKey: trunc(r.nightStepKey, 40),
    comedienBorrowedRoleId: trunc(r.comedienBorrowedRoleId, 40),
    gitaneCards: Array.isArray(r.gitaneCards)
      ? r.gitaneCards
          .filter((n): n is number => typeof n === "number" && n >= 1 && n <= 4)
          .slice(0, 4)
          .map((n) => Math.trunc(n))
      : [1, 2, 3, 4],
    gitanePlayedRound:
      r.gitanePlayedRound === null || r.gitanePlayedRound === undefined
        ? null
        : intClamp(r.gitanePlayedRound, 1, 999, 1),
    doubleVoteId: trunc(r.doubleVoteId, 64),
    renewedFirstNightRoleId: trunc(r.renewedFirstNightRoleId, 40),
  };
  const parsed = gameStateSchema.safeParse(repaired);
  return parsed.success ? parsed.data : null;
}

function statusOf(state: GameState): "setup" | "playing" | "finished" {
  if (state.phase === "game_over") return "finished";
  if (
    state.phase === "setup_players" ||
    state.phase === "setup_roles" ||
    state.phase === "assign"
  ) {
    return "setup";
  }
  return "playing";
}

export const Actions = {
  listGames: defineAction({
    description:
      "Liste les parties enregistrées, les plus récentes d'abord, avec leur statut et leur nombre de joueurs, par pages (50 par défaut) et le total du registre, pour que les parties plus anciennes restent accessibles au lieu de disparaître en silence.",
    request: z.object({
      limit: z.number().int().min(1).max(100).optional(),
      offset: z.number().int().min(0).optional(),
      // Curseur de pagination : la dernière partie déjà affichée.
      // La page suivante est strictement après elle dans le tri
      // (updatedAt, id) — une partie touchée entre deux pages remonte
      // en tête sans décaler la fenêtre, donc sans doublon ni trou,
      // là où un simple offset répétait ou sautait des parties.
      beforeUpdatedAt: z.string().datetime().optional(),
      beforeId: z.number().int().positive().optional(),
    }),
    response: z.object({ games: z.array(gameSummarySchema), total: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // Page par défaut : les 50 plus récentes — c'est aussi ce que
      // sonde l'écran de projection toutes les 3 s pour se raccrocher à
      // la partie la plus récente, sans parser tout le registre. Le
      // total (un simple count) dit à l'accueil s'il reste des parties
      // plus anciennes à charger, au lieu de les perdre en silence.
      const limit = args.limit ?? 50;
      const offset = args.offset ?? 0;
      const [totalRow] = await db.select({ value: count() }).from(schema.games);
      // Tri total et stable : updatedAt seul laisse les ex æquo (deux
      // parties touchées dans la même milliseconde) dans un ordre
      // arbitraire d'une requête à l'autre ; l'id départage toujours
      // de la même façon, et le curseur s'appuie sur ce couple.
      const cursor =
        args.beforeUpdatedAt !== undefined && args.beforeId !== undefined
          ? or(
              lt(schema.games.updatedAt, new Date(args.beforeUpdatedAt)),
              and(
                eq(schema.games.updatedAt, new Date(args.beforeUpdatedAt)),
                lt(schema.games.id, args.beforeId),
              ),
            )
          : undefined;
      // Colonnes ciblées seulement : l'état complet des 50 parties
      // n'est ni chargé ni parsé pour un simple nombre de joueurs.
      // Extraction SQL (JSON1) : entrées objets de $.players,
      // plafonnées à 47 comme la relecture tolérante ; JSON invalide
      // ou players non-tableau comptent 0, sans jamais lever.
      const rows = await db
        .select({
          id: schema.games.id,
          title: schema.games.title,
          status: schema.games.status,
          updatedAt: schema.games.updatedAt,
          playerCount: sql<number>`case when json_valid(${schema.games.state}) then case when json_type(${schema.games.state}, '$.players') = 'array' then min(47, (select count(*) from json_each(${schema.games.state}, '$.players') where json_type(${schema.games.state}, '$.players[' || key || ']') = 'object')) else 0 end else 0 end`,
        })
        .from(schema.games)
        .where(cursor)
        .orderBy(desc(schema.games.updatedAt), desc(schema.games.id))
        .limit(limit)
        .offset(cursor ? 0 : offset);
      return {
        total: totalRow?.value ?? rows.length,
        games: rows.map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          playerCount: row.playerCount,
          updatedAt: row.updatedAt.toISOString(),
        })),
      };
    },
  }),

  getGame: defineAction({
    description: "Charge l'état complet d'une partie par son identifiant.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ game: gameStateSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.games).where(eq(schema.games.id, args.id));
      if (!row) return { game: null };
      // Lecture tolérante (voir parseStoredGameState) : une ancienne
      // partie se rouvre réparée en mémoire, l'original n'est pas touché.
      return { game: parseStoredGameState(row.state) };
    },
  }),

  getGameRevision: defineAction({
    description:
      "Renvoie seulement la révision d'une partie (et si elle existe encore), pour que le sondage périodique ne recharge l'état complet que lorsqu'elle a changé ; révision illisible = null, le client recharge alors l'état complet.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ exists: z.boolean(), revision: z.number().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // Select ciblé, extraction SQL de $.revision : l'état complet
      // n'est ni chargé ni parsé pour un simple numéro de révision.
      const [row] = await db
        .select({
          revision: sql<number | null>`case when json_valid(${schema.games.state}) then json_extract(${schema.games.state}, '$.revision') else null end`,
        })
        .from(schema.games)
        .where(eq(schema.games.id, args.id));
      if (!row) return { exists: false, revision: null };
      const revision =
        typeof row.revision === "number" && Number.isFinite(row.revision) ? row.revision : null;
      return { exists: true, revision };
    },
  }),

  createGame: defineAction({
    description:
      "Crée une nouvelle partie à partir de son état initial complet et renvoie son identifiant ; si une partie encore strictement intacte (aucun joueur, aucun réglage touché) portant le nom du jour de sa création existe déjà — aujourd'hui ou un jour précédent — la plus récente est rouverte et, au besoin, renommée au nom du jour courant au lieu d'empiler un doublon vide ; une partie renommée ou déjà entamée n'est jamais réutilisée ni renommée, et aucune partie n'est supprimée.",
    request: z.object({
      state: gameStateSchema,
      // Bornes du jour local de l'appareil (début inclus, lendemain
      // exclu) et son fuseau, calculés côté client au moment du clic :
      // le titre demandé doit être celui du jour courant dans ce
      // fuseau, et le titre d'une candidate celui du jour de sa
      // création dans le même fuseau — jamais une homonyme renommée à
      // la main, ni une partie datée dans le futur.
      reusePristineFrom: z.string().datetime().optional(),
      reusePristineUntil: z.string().datetime().optional(),
      reusePristineTimeZone: z.string().min(1).max(64).optional(),
    }),
    response: z.object({ id: z.number(), reused: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const initial: GameState = { ...args.state, revision: 0 };
      const from = args.reusePristineFrom ? new Date(args.reusePristineFrom) : null;
      const until = args.reusePristineUntil ? new Date(args.reusePristineUntil) : null;
      // Réutilisation seulement si l'état demandé est exactement celui
      // d'une partie neuve (titre du jour, rien d'autre) : c'est le
      // bouton « Nouvelle partie » de l'accueil. Tout autre état crée
      // toujours une partie distincte.
      const pristine: GameState = { ...defaultStoredState(), title: initial.title };
      // Comparaison insensible à la typographie : une partie vide créée
      // avant les apostrophes courbes / espaces insécables reste
      // « intacte » face à l'état neuf qui les porte.
      const canonical = (state: GameState) =>
        JSON.stringify({ ...state, revision: 0 }).replace(/\u2019/g, "'").replace(/\u00a0/g, " ");
      // Le nom du jour d'une date, dans le fuseau de l'appareil :
      // « Partie du 15 décembre ». Sans fuseau exploitable (ancien
      // client), on retombe sur la forme du titre seule.
      const dayTitle = (date: Date): string | null => {
        if (!args.reusePristineTimeZone) return null;
        try {
          const label = new Intl.DateTimeFormat("fr-FR", {
            day: "numeric",
            month: "long",
            timeZone: args.reusePristineTimeZone,
          })
            .format(date)
            .replace(/[\u00a0\u202f]/g, " ");
          return `Partie du ${label}`;
        } catch {
          return null;
        }
      };
      const DAY_TITLE =
        /^Partie du (?:[1-9]|[12]\d|3[01]) (?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)$/;
      const titleIsDayName = (title: string, date: Date) => {
        const expected = dayTitle(date);
        return expected !== null ? title === expected : DAY_TITLE.test(title);
      };
      if (
        from &&
        until &&
        !Number.isNaN(from.getTime()) &&
        !Number.isNaN(until.getTime()) &&
        canonical(initial) === canonical(pristine) &&
        titleIsDayName(initial.title, from)
      ) {
        const candidates = await db
          .select()
          .from(schema.games)
          .where(and(eq(schema.games.status, "setup"), like(schema.games.title, "Partie du %")))
          .orderBy(desc(schema.games.updatedAt), desc(schema.games.id));
        for (const row of candidates) {
          // Jamais une partie créée après le jour courant (horloge
          // reculée, fuseau changé) : elle attendra son jour.
          if (row.createdAt >= until) continue;
          // Le titre doit être exactement le nom du jour de création :
          // une partie renommée par le narrateur, même vide, est à lui
          // et ne sera ni réutilisée ni renommée.
          if (!titleIsDayName(row.title, row.createdAt)) continue;
          const stored = parseStoredGameState(row.state);
          if (!stored || stored.title !== row.title) continue;
          // Intacte au sens strict : même état qu'à la création, titre
          // et révision mis à part. Un joueur ajouté, un mode
          // d'affichage changé, une composition touchée, un journal
          // commencé — tout cela fait une partie entamée, jamais
          // réutilisée. La plus récente des intactes gagne ; les
          // autres restent en place, intactes elles aussi.
          if (canonical({ ...stored, title: initial.title }) !== canonical(initial)) continue;
          if (row.title === initial.title && row.createdAt >= from) {
            // Créée aujourd'hui même, déjà au bon nom : on la rouvre
            // telle quelle, sans même toucher sa date.
            return { id: row.id, reused: true };
          }
          // Intacte d'un jour précédent : rien n'y a jamais été écrit,
          // on la renomme au nom du jour courant plutôt que d'empiler
          // un second vide et de laisser l'ancienne s'accumuler dans
          // le registre. La révision avance pour qu'un écran resté
          // ouvert sur l'ancien titre ne puisse pas l'écraser.
          const renamed: GameState = { ...stored, title: initial.title, revision: stored.revision + 1 };
          // Renommage conditionnel, comme saveGame : si un autre écran
          // a touché cette partie entre la lecture et l'écriture, on
          // ne l'écrase pas — on passe à la candidate suivante (ou à
          // la création) au lieu d'annoncer une réutilisation fausse.
          const updated = await db
            .update(schema.games)
            .set({ title: initial.title, state: JSON.stringify(renamed), updatedAt: new Date() })
            .where(and(eq(schema.games.id, row.id), eq(schema.games.state, row.state)))
            .returning({ id: schema.games.id });
          if (updated.length === 0) continue;
          ctx.invalidateQueries();
          return { id: row.id, reused: true };
        }
      }
      const [inserted] = await db
        .insert(schema.games)
        .values({
          title: initial.title,
          state: JSON.stringify(initial),
          status: statusOf(initial),
        })
        .returning();
      if (!inserted) throw new Error("createGame: l'insertion n'a renvoyé aucune ligne");
      ctx.invalidateQueries();
      return { id: inserted.id, reused: false };
    },
  }),

  saveGame: defineAction({
    description:
      "Enregistre l'état complet d'une partie, sauf si un autre écran l'a fait avancer entre-temps : dans ce cas la sauvegarde périmée est refusée et l'état le plus récent est renvoyé pour rechargement.",
    request: z.object({
      id: z.number().int().positive(),
      state: gameStateSchema,
      // Révision de l'état dont cet écran est parti. Absente (anciens
      // appels) : on retombe sur la révision portée par l'état envoyé.
      baseRevision: z.number().int().min(0).optional(),
    }),
    response: z.union([
      z.object({ ok: z.literal(true), revision: z.number() }),
      z.object({ ok: z.literal(false), conflict: z.literal(true), game: gameStateSchema.nullable() }),
    ]),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db.select().from(schema.games).where(eq(schema.games.id, args.id));
      if (!row) {
        // La partie a été supprimée depuis un autre écran : ne rien
        // ressusciter, l'écran appelant rechargera / repartira.
        return { ok: false as const, conflict: true as const, game: null };
      }
      const stored = parseStoredGameState(row.state);
      if (!stored) {
        // L'état enregistré est vraiment illisible : ne jamais
        // l'écraser par une sauvegarde partie d'ailleurs. L'original
        // reste en place, l'écran appelant le dira au narrateur.
        return { ok: false as const, conflict: true as const, game: null };
      }
      const storedRevision = stored.revision;
      const baseRevision = args.baseRevision ?? args.state.revision;
      if (baseRevision !== storedRevision) {
        // Réponse perdue : cette sauvegarde avait déjà été acceptée
        // (elle a créé la révision stockée), mais l'écran ne l'a
        // jamais su et la renvoie telle quelle. La reconnaître comme
        // un succès — sans réécrire, donc sans dupliquer le journal
        // ni réappliquer l'action (double mort, double potion,
        // double vote) — plutôt qu'annoncer un faux conflit qui
        // resynchroniserait l'écran et jetterait ses actions
        // suivantes encore en attente. La comparaison porte sur
        // l'état entier, options forcées comprises : tout écart,
        // même minime, retombe dans le conflit normal ci-dessous.
        const candidate: GameState = {
          ...args.state,
          options: { ...args.state.options, revealRoleOnDeath: true, mayorEnabled: true },
        };
        if (baseRevision === storedRevision - 1 && sameStateIgnoringRevision(candidate, stored)) {
          return { ok: true as const, revision: storedRevision };
        }
        // Un autre écran a fait avancer la partie depuis l'état dont
        // celui-ci est parti : refuser plutôt qu'écraser, et renvoyer
        // l'état le plus récent pour que l'écran se resynchronise.
        return { ok: false as const, conflict: true as const, game: stored };
      }
      const next: GameState = {
        ...args.state,
        // Révélation des rôles éliminés et élection du Maire sont
        // obligatoires : un écran resté sur un ancien état ne peut
        // pas les redécocher en enregistrant.
        options: { ...args.state.options, revealRoleOnDeath: true, mayorEnabled: true },
        revision: storedRevision + 1,
      };
      // Écriture atomique : la condition porte sur l'état exact lu
      // ci-dessus, pas seulement sur l'identifiant. Deux écrans partis
      // de la même révision ne peuvent plus s'écraser en annonçant
      // tous deux un succès — le second ne touche aucune ligne (la
      // révision, donc l'état enregistré, a changé entre sa lecture
      // et son écriture) et reçoit un conflit avec l'état le plus
      // récent. Même chose si la partie a été supprimée entre-temps :
      // zéro ligne, jamais un ok:true sans écriture.
      const updated = await db
        .update(schema.games)
        .set({
          title: next.title,
          state: JSON.stringify(next),
          status: statusOf(next),
          updatedAt: new Date(),
        })
        .where(and(eq(schema.games.id, args.id), eq(schema.games.state, row.state)))
        .returning({ id: schema.games.id });
      if (updated.length === 0) {
        const [latest] = await db.select().from(schema.games).where(eq(schema.games.id, args.id));
        const latestState = latest ? parseStoredGameState(latest.state) : null;
        // Même sauvegarde envoyée en double en parallèle (deux
        // onglets qui reprennent le même état en attente) : l'autre
        // envoi vient de l'enregistrer, celui-ci est un succès, pas
        // un conflit.
        if (
          latestState &&
          latestState.revision === storedRevision + 1 &&
          sameStateIgnoringRevision(next, latestState)
        ) {
          return { ok: true as const, revision: latestState.revision };
        }
        return {
          ok: false as const,
          conflict: true as const,
          game: latestState,
        };
      }
      ctx.invalidateQueries();
      return { ok: true as const, revision: next.revision };
    },
  }),

  deleteGame: defineAction({
    description: "Supprime définitivement une partie enregistrée.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.games).where(eq(schema.games.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  resetToAllRolesTestGame: defineAction({
    description:
      "Supprime toutes les parties enregistrées et crée une nouvelle partie test avec tous les rôles en jeu (mode table), prête pour l'élection du Maire. Exige le champ de confirmation littéral, pour qu'un appel accidentel sans lui soit refusé avant toute suppression.",
    request: z.object({ confirm: z.literal("SUPPRIMER TOUTES LES PARTIES") }),
    response: z.object({ id: z.number(), deletedCount: z.number(), playerCount: z.number() }),
    async handler(ctx) {
      // Tous les rôles en jeu, dans l'ordre du catalogue client
      // (client/src/game.ts), le Pyromane excepté : il est retiré des
      // nouvelles parties en attendant les parties avec bâtiments.
      // Les Deux Sœurs jouent par paire et les Trois Frères par trio :
      // 31 rôles distincts, 34 joueurs, un joueur par carte. Chaque
      // joueur porte un prénom de villageois — jamais le nom de son
      // rôle, pour que la partie test se joue comme une vraie partie,
      // sans que les maisons dévoilent qui est qui.
      const roster: Array<{ roleId: string; name: string }> = [
        { roleId: "loup_garou", name: "Marcel" },
        { roleId: "grand_mechant_loup", name: "Victor" },
        { roleId: "infect_pere_des_loups", name: "Gustave" },
        { roleId: "loup_blanc", name: "Alban" },
        { roleId: "villageois", name: "Pierre" },
        { roleId: "villageois_villageois", name: "Louis" },
        { roleId: "voyante", name: "Célestine" },
        { roleId: "sorciere", name: "Hortense" },
        { roleId: "chasseur", name: "Baptiste" },
        { roleId: "cupidon", name: "Théo" },
        { roleId: "petite_fille", name: "Lili" },
        { roleId: "voleur", name: "Rémi" },
        { roleId: "salvateur", name: "Simon" },
        { roleId: "ancien", name: "Ernest" },
        { roleId: "renard", name: "Félix" },
        { roleId: "enfant_sauvage", name: "Nino" },
        { roleId: "chien_loup", name: "Maxime" },
        { roleId: "ange", name: "Jules" },
        { roleId: "joueur_de_flute", name: "Antonin" },
        { roleId: "chevalier", name: "Paul" },
        { roleId: "bouc_emissaire", name: "Émile" },
        { roleId: "comedien", name: "Léon" },
        { roleId: "corbeau", name: "Martin" },
        { roleId: "idiot", name: "Gaspard" },
        { roleId: "montreur_d_ours", name: "Henri" },
        { roleId: "juge_begue", name: "Auguste" },
        { roleId: "deux_soeurs", name: "Rose" },
        { roleId: "deux_soeurs", name: "Violette" },
        { roleId: "trois_freres", name: "Antoine" },
        { roleId: "trois_freres", name: "Étienne" },
        { roleId: "trois_freres", name: "François" },
        { roleId: "servante", name: "Marthe" },
        { roleId: "sectaire", name: "Côme" },
        { roleId: "gitane", name: "Zélie" },
      ];
      const players = roster.map((entry, i) => ({
        id: `r${i + 1}`,
        name: entry.name,
        roleId: entry.roleId,
        alive: true,
        isMayor: false,
        loverId: null,
        deathCause: null,
        idiotRevealed: false,
      }));
      // Le paquet : une carte par joueur, plus les deux Simple
      // Villageois ajoutés parce que le Voleur est en jeu — ce sont
      // les deux cartes non distribuées posées au centre pour lui.
      const composition: Record<string, number> = {};
      for (const entry of roster) {
        composition[entry.roleId] = (composition[entry.roleId] ?? 0) + 1;
      }
      composition["villageois"] = (composition["villageois"] ?? 0) + 2;

      const state: GameState = {
        version: 1,
        revision: 0,
        title: "Partie test — tous les rôles",
        phase: "mayor_election",
        round: 1,
        players,
        composition,
        options: { revealRoleOnDeath: true, mayorEnabled: true, displayMode: "table" },
        tableLayout: [],
        mayorId: null,
        nightStepIndex: 0,
        nightfallAllHomePending: false,
        night: {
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
        },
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
        // Le groupe détesté du Sectaire : la première moitié du village.
        sectaireHated: players.slice(0, Math.floor(players.length / 2)).map((p) => p.id),
        comedienCards: ["voyante", "sorciere", "salvateur"],
        comedienCentreCards: ["voyante", "sorciere", "salvateur"],
        comedienPlayedRound: null,
        noVoteIds: [],
        boucDesignationPending: false,
        voleurCards: ["villageois", "villageois"],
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
        journal: [
          {
            id: "j-creation",
            round: 1,
            text: "Partie test créée avec tous les rôles en jeu : 31 rôles, 34 joueurs (Deux Sœurs ×2, Trois Frères ×3), chacun avec son prénom, rôles déjà attribués, mode table. Le Pyromane est retiré en attendant les parties avec bâtiments. Le Comédien a ses 3 cartes au centre, le Voleur ses 2 cartes non distribuées, et le groupe détesté du Sectaire est la première moitié du village.",
          },
        ],
        scene: "day",
        sceneText: "Le village va élire son Maire.",
        announcement: null,
        manualImage: null,
        voteReveal: null,
        nightStepPlan: [],
        nightStepKey: null,
        comedienBorrowedRoleId: null,
        gitaneCards: [1, 2, 3, 4],
        gitanePlayedRound: null,
        doubleVoteId: null,
        renewedFirstNightRoleId: null,
      };
      // Valider avant de toucher aux parties existantes : si l'état
      // construit était invalide, rien ne serait supprimé.
      const validated = gameStateSchema.parse(state);

      const db = ctx.db<typeof schema>();
      const existing = await db.select({ id: schema.games.id }).from(schema.games);
      await db.delete(schema.games);
      const [inserted] = await db
        .insert(schema.games)
        .values({
          title: validated.title,
          state: JSON.stringify(validated),
          status: statusOf(validated),
        })
        .returning();
      if (!inserted) throw new Error("resetToAllRolesTestGame: l'insertion n'a renvoyé aucune ligne");
      ctx.invalidateQueries();
      return { id: inserted.id, deletedCount: existing.length, playerCount: players.length };
    },
  }),
} satisfies ActionsModule;
