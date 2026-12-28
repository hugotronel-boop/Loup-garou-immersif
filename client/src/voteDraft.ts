// Brouillon local du comptage des voix du vote du jour (et de la cible
// du Chasseur), pour survivre à un rechargement, une fermeture
// accidentelle ou un aller-retour vers un autre écran en pleine phase.
//
// Le comptage à main levée est PUBLIC : il se fait devant tout le
// village. Il peut donc vivre dans le stockage local de cet appareil,
// lié à l'instance exacte du vote (`voteInstanceKey` : tour, joueurs en
// vie, Idiot révélé). Dès que l'instance change — élimination, grâce de
// l'Idiot, second vote du Juge Bègue, correction manuelle — le brouillon
// ne correspond plus et il est jeté : jamais d'ancien comptage ressuscité.
// Aucun secret de nuit n'est persisté ici.
//
// Seule exception : l'armement de la Servante Dévouée. Sur le téléphone
// du narrateur, c'est un secret ; il est donc rangé dans un brouillon
// séparé, par surface, et ne réapparaît que sur la surface qui l'a armé
// — passer du téléphone à l'écran collectif sur le même appareil ne
// révèle pas son intention aux joueurs. La confirmation d'élimination,
// elle, n'est jamais restaurée : un rechargement ne doit pas laisser un
// bouton « Confirmer » armé sous le doigt.

import { useEffect, useRef } from "react";
import type { GameState, Player } from "./game";
import { playerHasRolePower, voteInstanceKey } from "./game";

export interface VoteDraft {
  votes: Record<string, number>;
  mayorTargetId: string | null;
  doubleTargetId: string | null;
  boucSel: string | null;
  /** Maire dont la couronne est posée : si le Maire change pendant le
   *  comptage (correction, succession), la couronne de l'ancien ne
   *  doit pas devenir celle du nouveau. */
  mayorId: string | null;
  /** Désigné du Bouc dont le ×2 est posé : même liaison, si le
   *  désigné change, le ×2 de l'ancien ne suit pas. */
  doubleVoterId: string | null;
  /** Compteur des remises à zéro explicites « Second tour » : quand
   *  il change sur l'autre écran, sa confirmation d'élimination se
   *  désarme (comme ici), mais sa Servante armée reste armée — un
   *  simple comptage revenu à zéro aux + / − ne change pas ce
   *  compteur et ne désarme rien à distance. */
  resetNonce: number;
}

const EMPTY: VoteDraft = {
  votes: {},
  mayorTargetId: null,
  doubleTargetId: null,
  boucSel: null,
  mayorId: null,
  doubleVoterId: null,
  resetNonce: 0,
};

/** Ce joueur peut-il voter à ce vote-ci ? Vivant, pas désigné « ne vote
 *  pas » par le Bouc Émissaire, et pas Idiot gracié (carte révélée : il a
 *  perdu son droit de vote). Tout le reste du village vote, Maire et
 *  désigné « vote double » compris : leur main se compte dans les + / −,
 *  la couronne / le ×2 n'ajoute que la seconde voix. */
export function canVote(game: GameState, player: Player): boolean {
  if (!player.alive) return false;
  if (game.noVoteIds.includes(player.id)) return false;
  // Gracié via l'Idiot emprunté du Comédien : la perte du vote survit
  // à l'extinction de l'emprunt, comme sur les écrans de vote qui
  // filtrent idiotRevealed seul.
  if (
    player.idiotRevealed &&
    (playerHasRolePower(game, player, "idiot") || player.roleId === "comedien")
  )
    return false;
  return true;
}

export interface VoteCountCheck {
  /** Mains levées comptées dans les + / − (vivants seulement). */
  hands: number;
  /** Joueurs qui peuvent voter à ce vote-ci. */
  eligible: number;
  /** Mains de trop par rapport aux votants possibles (0 si cohérent). */
  overBy: number;
  /** Voix de votants pas encore comptées (abstentions ou compte inachevé). */
  missing: number;
  /** La seconde voix du Maire peut s'ajouter (Maire vivant et votant). */
  mayorCounts: boolean;
  /** La seconde voix du désigné du Bouc peut s'ajouter. */
  doubleCounts: boolean;
  /** Prénom du joueur portant la couronne alors qu'aucune main n'est
   *  comptée pour lui : la main du Maire devrait y figurer. */
  mayorWithoutHand: string | null;
  /** Idem pour le ×2 du désigné du Bouc Émissaire. */
  doubleWithoutHand: string | null;
  /** Couronne / ×2 posé alors que le votant ne peut pas voter (désigné
   *  « ne vote pas », Idiot gracié) ou n'est plus là : la seconde voix
   *  ne s'ajoute pas au total. */
  mayorCannotVote: boolean;
  doubleCannotVote: boolean;
}

/** Cohérence du comptage à main levée, partagée par le téléphone du
 *  narrateur et la projection classique (la table reste au toucher
 *  unique). Purement informative : rien ici ne bloque l'élimination —
 *  les abstentions existent, et le narrateur reste juge du compte.
 *  Le +2 du Corbeau n'est pas une main : il ne fausse ni le total des
 *  mains ni l'alerte « sans main », même posé sur un joueur à 0 main.
 *  Aucun secret ne transparaît : Maire, désigné du Bouc, « ne vote pas »
 *  et Idiot révélé sont déjà publics au moment du vote. */
export function voteCountCheck(
  game: GameState,
  votes: Record<string, number>,
  mayorTargetId: string | null,
  doubleTargetId: string | null,
): VoteCountCheck {
  const alive = game.players.filter((p) => p.alive);
  const hands = alive.reduce((sum, p) => sum + Math.max(0, votes[p.id] ?? 0), 0);
  const eligible = alive.filter((p) => canVote(game, p)).length;
  const mayor = alive.find((p) => p.isMayor) ?? null;
  const doubleVoter = game.doubleVoteId
    ? (alive.find((p) => p.id === game.doubleVoteId) ?? null)
    : null;
  const mayorCounts = mayor !== null && canVote(game, mayor);
  const doubleCounts = doubleVoter !== null && canVote(game, doubleVoter);
  const targetName = (id: string | null) =>
    id ? (alive.find((p) => p.id === id)?.name ?? null) : null;
  const withoutHand = (targetId: string | null, counts: boolean) =>
    counts && targetId && (votes[targetId] ?? 0) <= 0 ? targetName(targetId) : null;
  return {
    hands,
    eligible,
    overBy: Math.max(0, hands - eligible),
    missing: Math.max(0, eligible - hands),
    mayorCounts,
    doubleCounts,
    mayorWithoutHand: withoutHand(mayorTargetId, mayorCounts),
    doubleWithoutHand: withoutHand(doubleTargetId, doubleCounts),
    mayorCannotVote: mayorTargetId !== null && !mayorCounts,
    doubleCannotVote: doubleTargetId !== null && !doubleCounts,
  };
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function voteKey(gameId: number): string {
  return `lg-vote-draft:${gameId}`;
}

function servanteKey(gameId: number, surface: string): string {
  return `lg-servante-draft:${gameId}:${surface}`;
}

function hunterKey(gameId: number): string {
  return `lg-hunter-draft:${gameId}`;
}

/** Charge le brouillon de CE vote-ci, ou un brouillon vide. Un brouillon
 *  d'une autre instance (ancien vote, autre composition de vivants) est
 *  ignoré — sans supprimer la clé : une suppression vaudrait
 *  désarmement distant pour l'autre écran, alors qu'il ne s'agit que
 *  d'un reste d'ancien vote ; la prochaine écriture l'écrasera. Les
 *  voix de joueurs qui ne sont plus en vie et les cibles invalides
 *  sont filtrées. */
export function loadVoteDraft(gameId: number | null | undefined, game: GameState): VoteDraft {
  if (!gameId) return EMPTY;
  const store = storage();
  if (!store) return EMPTY;
  try {
    const raw = store.getItem(voteKey(gameId));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as { instance?: string; draft?: Partial<VoteDraft> };
    if (parsed.instance !== voteInstanceKey(game)) {
      return EMPTY;
    }
    const aliveIds = new Set(game.players.filter((p) => p.alive).map((p) => p.id));
    const votes: Record<string, number> = {};
    for (const [id, n] of Object.entries(parsed.draft?.votes ?? {})) {
      if (aliveIds.has(id) && typeof n === "number" && Number.isFinite(n)) {
        const clamped = Math.min(47, Math.max(0, Math.trunc(n)));
        if (clamped > 0) votes[id] = clamped;
      }
    }
    const aliveOrNull = (id: string | null | undefined) => (id && aliveIds.has(id) ? id : null);
    // Couronne et ×2 liés à leur votant : un brouillon posé sous un
    // autre Maire / un autre désigné (ou un ancien brouillon sans la
    // liaison) ne ressuscite pas sa seconde voix sous le nouveau.
    const mayorBound = parsed.draft?.mayorId === game.mayorId;
    const doubleBound = parsed.draft?.doubleVoterId === game.doubleVoteId;
    return {
      votes,
      mayorTargetId: mayorBound ? aliveOrNull(parsed.draft?.mayorTargetId) : null,
      doubleTargetId: doubleBound ? aliveOrNull(parsed.draft?.doubleTargetId) : null,
      boucSel: aliveOrNull(parsed.draft?.boucSel),
      mayorId: game.mayorId,
      doubleVoterId: game.doubleVoteId,
      resetNonce:
        typeof parsed.draft?.resetNonce === "number" && Number.isFinite(parsed.draft.resetNonce)
          ? Math.max(0, Math.trunc(parsed.draft.resetNonce))
          : 0,
    };
  } catch {
    return EMPTY;
  }
}

export function saveVoteDraft(gameId: number | null | undefined, game: GameState, draft: VoteDraft): void {
  if (!gameId) return;
  const store = storage();
  if (!store) return;
  try {
    // Toujours écrire, même vide : un comptage revenu à zéro est un
    // brouillon vide explicite, pas une suppression. La suppression
    // de la clé (clearVoteDraft) est réservée à l'élimination ou à
    // l'annulation explicite — elle seule désarme à distance la
    // confirmation et la Servante de l'autre écran. Confondre les
    // deux désarmait la Servante armée là-bas dès que les mains
    // retombaient à zéro ici.
    store.setItem(voteKey(gameId), JSON.stringify({ instance: voteInstanceKey(game), draft }));
  } catch {
    // Stockage indisponible : le comptage reste en mémoire, comme avant.
  }
}

/** Efface tout brouillon de vote de cette partie (élimination prononcée
 *  ou annulation explicite, sur quelque surface que ce soit de cet
 *  appareil). C'est la SEULE suppression de la clé : l'autre écran la
 *  lit comme un désarmement (confirmation + Servante). Un comptage
 *  simplement revenu à zéro passe par saveVoteDraft, qui écrit un
 *  brouillon vide explicite sans rien désarmer à distance ; le
 *  « Second tour : remettre les mains à zéro » incrémente resetNonce,
 *  ce qui désarme à distance la seule confirmation, Servante gardée,
 *  comme sur l'écran qui l'a touché. */
export function clearVoteDraft(gameId: number | null | undefined): void {
  if (!gameId) return;
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(voteKey(gameId));
    store.removeItem(servanteKey(gameId, "narrator"));
    store.removeItem(servanteKey(gameId, "projection"));
  } catch {
    // Rien à faire.
  }
}

export function loadServanteDraft(
  gameId: number | null | undefined,
  game: GameState,
  surface: string,
): boolean {
  if (!gameId) return false;
  const store = storage();
  if (!store) return false;
  try {
    const raw = store.getItem(servanteKey(gameId, surface));
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { instance?: string; armed?: boolean };
    if (parsed.instance !== voteInstanceKey(game)) {
      store.removeItem(servanteKey(gameId, surface));
      return false;
    }
    return parsed.armed === true;
  } catch {
    return false;
  }
}

export function saveServanteDraft(
  gameId: number | null | undefined,
  game: GameState,
  surface: string,
  armed: boolean,
): void {
  if (!gameId) return;
  const store = storage();
  if (!store) return;
  try {
    if (!armed) store.removeItem(servanteKey(gameId, surface));
    else store.setItem(servanteKey(gameId, surface), JSON.stringify({ instance: voteInstanceKey(game), armed }));
  } catch {
    // Rien à faire.
  }
}

/** La cible désignée par le Chasseur mourant, en attente du tir : choix
 *  public, lié à ce Chasseur-ci et à ce tour-ci. */
export function loadHunterDraft(gameId: number | null | undefined, game: GameState): string | null {
  if (!gameId || !game.pendingHunterId) return null;
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(hunterKey(gameId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { hunterId?: string; round?: number; targetId?: string };
    if (parsed.hunterId !== game.pendingHunterId || parsed.round !== game.round) {
      store.removeItem(hunterKey(gameId));
      return null;
    }
    const target = game.players.find((p) => p.id === parsed.targetId);
    return target && target.alive && target.id !== game.pendingHunterId ? target.id : null;
  } catch {
    return null;
  }
}

export function saveHunterDraft(
  gameId: number | null | undefined,
  game: GameState,
  targetId: string | null,
): void {
  if (!gameId) return;
  const store = storage();
  if (!store) return;
  try {
    if (!targetId || !game.pendingHunterId) store.removeItem(hunterKey(gameId));
    else
      store.setItem(
        hunterKey(gameId),
        JSON.stringify({ hunterId: game.pendingHunterId, round: game.round, targetId }),
      );
  } catch {
    // Rien à faire.
  }
}

export function clearHunterDraft(gameId: number | null | undefined): void {
  if (!gameId) return;
  try {
    storage()?.removeItem(hunterKey(gameId));
  } catch {
    // Rien à faire.
  }
}

/** Synchronisation du brouillon de vote entre onglets/écrans du même
 *  appareil (passage 51) : le comptage commencé sur le téléphone se
 *  retrouve sur la projection classique, et inversement, sans perte
 *  ni double comptage.
 *
 *  - Écriture : seulement quand le brouillon local a réellement
 *    changé depuis le dernier état synchronisé — le montage d'un
 *    écran (qui relit le brouillon) ne réécrit jamais un brouillon
 *    vide par-dessus celui que l'autre écran vient de poser, et
 *    l'application d'un brouillon reçu ne le réémet pas (pas de
 *    ping-pong entre onglets).
 *  - Réception (`storage`) : le brouillon reçu remplace le local,
 *    lié à l'instance exacte du vote courant. Un brouillon vide
 *    explicite (mains revenues à zéro) vide le comptage sans rien
 *    désarmer ; seule sa disparition (clearVoteDraft : élimination
 *    confirmée ou annulation explicite sur l'autre écran) vide
 *    aussi cet écran et désarme ce qui doit l'être (`onCleared` :
 *    confirmation, Servante). Le « Second tour » de l'autre écran
 *    (resetNonce incrémenté) désarme la seule confirmation
 *    (`onSecondTourReset`), Servante gardée, comme là-bas.
 *  - Changement d'instance pendant que l'écran reste monté (second
 *    vote du Juge Bègue prononcé depuis l'autre écran, correction
 *    manuelle…) : le comptage repart de zéro ici aussi, au lieu de
 *    fuiter dans le nouveau vote et d'y être réenregistré.
 *  Hors phase de vote, rien n'est lu ni écrit : un écran en retard
 *  d'un sondage ne doit pas jeter le brouillon de l'autre. Le
 *  brouillon ne contient que du public (mains, couronne, ×2, cible
 *  du Bouc) ; l'armement de la Servante reste par surface, jamais
 *  synchronisé vers l'écran public. */
export function useVoteDraftSync(options: {
  gameId: number | null | undefined;
  game: GameState;
  draft: VoteDraft;
  apply: (draft: VoteDraft) => void;
  onCleared: () => void;
  onSecondTourReset?: () => void;
}): void {
  const { gameId, game, draft, apply, onCleared, onSecondTourReset } = options;
  const inVote = game.phase === "day_vote";
  const instance = inVote ? voteInstanceKey(game) : null;
  const serialized = JSON.stringify(draft);
  // Dernier brouillon connu comme synchronisé (chargé au montage,
  // reçu d'un autre onglet, ou écrit par celui-ci).
  const syncedRef = useRef<string | null>(null);
  if (syncedRef.current === null) syncedRef.current = serialized;
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const onClearedRef = useRef(onCleared);
  onClearedRef.current = onCleared;
  const onSecondTourResetRef = useRef(onSecondTourReset);
  onSecondTourResetRef.current = onSecondTourReset;
  // Dernier resetNonce synchronisé : un changement reçu = « Second
  // tour » touché sur l'autre écran.
  const resetNonceRef = useRef<number | null>(null);
  if (resetNonceRef.current === null) resetNonceRef.current = draft.resetNonce;
  const gameRef = useRef(game);
  gameRef.current = game;

  // Écriture locale, uniquement sur changement réel.
  useEffect(() => {
    if (!inVote || !gameId) return;
    if (syncedRef.current === serialized) return;
    syncedRef.current = serialized;
    saveVoteDraft(gameId, gameRef.current, JSON.parse(serialized) as VoteDraft);
  }, [gameId, inVote, serialized]);

  // Changement d'instance de vote écran monté : repartir du brouillon
  // de la NOUVELLE instance (vide, sauf si l'autre écran a déjà
  // commencé à y compter).
  const instanceRef = useRef<string | null>(instance);
  useEffect(() => {
    if (instance === null) return;
    if (instanceRef.current === null) {
      instanceRef.current = instance;
      return;
    }
    if (instanceRef.current === instance) return;
    instanceRef.current = instance;
    const fresh = loadVoteDraft(gameId, gameRef.current);
    syncedRef.current = JSON.stringify(fresh);
    resetNonceRef.current = fresh.resetNonce;
    applyRef.current(fresh);
    onClearedRef.current();
  }, [gameId, instance]);

  // Réception des écritures de l'autre onglet.
  useEffect(() => {
    if (!gameId) return;
    const key = voteKey(gameId);
    const handler = (e: StorageEvent) => {
      if (e.key !== null && e.key !== key) return;
      const current = gameRef.current;
      if (current.phase !== "day_vote") return;
      if (e.key === key && e.newValue === null) {
        // Effacé ailleurs : élimination confirmée ou annulation
        // explicite (clearVoteDraft) — jamais un simple retour à
        // zéro, qui écrit un brouillon vide explicite.
        // Brouillon vide lié aux votants courants : l'application
        // locale ne le réémet pas tel quel (pas de résurrection de
        // la clé effacée par un brouillon vide explicite).
        const emptied: VoteDraft = {
          ...EMPTY,
          mayorId: current.mayorId,
          doubleVoterId: current.doubleVoteId,
        };
        syncedRef.current = JSON.stringify(emptied);
        resetNonceRef.current = EMPTY.resetNonce;
        applyRef.current(emptied);
        onClearedRef.current();
        return;
      }
      // Écriture d'une autre instance (écran en retard sur l'ancien
      // vote) : elle ne vide pas le comptage de ce vote-ci.
      if (e.key === key && e.newValue !== null) {
        try {
          const parsed = JSON.parse(e.newValue) as { instance?: string };
          if (parsed.instance !== voteInstanceKey(current)) return;
        } catch {
          return;
        }
      }
      const fresh = loadVoteDraft(gameId, current);
      const freshSerialized = JSON.stringify(fresh);
      if (freshSerialized === syncedRef.current) return;
      const secondTourReset = fresh.resetNonce !== resetNonceRef.current;
      syncedRef.current = freshSerialized;
      resetNonceRef.current = fresh.resetNonce;
      applyRef.current(fresh);
      if (secondTourReset) onSecondTourResetRef.current?.();
    };
    try {
      window.addEventListener("storage", handler);
    } catch {
      return;
    }
    return () => {
      try {
        window.removeEventListener("storage", handler);
      } catch {
        // Rien à faire.
      }
    };
  }, [gameId]);
}

/** Persiste l'armement de la Servante de CETTE surface, uniquement
 *  quand il change réellement : le montage d'un écran ne doit pas
 *  effacer un armement posé à l'instant par un autre onglet de la
 *  même surface. Jamais synchronisé entre surfaces (secret). */
export function usePersistedServanteDraft(
  gameId: number | null | undefined,
  game: GameState,
  surface: string,
  armed: boolean,
): void {
  const syncedRef = useRef<boolean | null>(null);
  if (syncedRef.current === null) syncedRef.current = armed;
  const gameRef = useRef(game);
  gameRef.current = game;
  useEffect(() => {
    if (gameRef.current.phase !== "day_vote") return;
    if (syncedRef.current === armed) return;
    syncedRef.current = armed;
    saveServanteDraft(gameId, gameRef.current, surface, armed);
  }, [gameId, surface, armed]);
}
