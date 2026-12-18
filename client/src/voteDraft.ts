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

import type { GameState, Player } from "./game";
import { playerHasRolePower, voteInstanceKey } from "./game";

export interface VoteDraft {
  votes: Record<string, number>;
  mayorTargetId: string | null;
  doubleTargetId: string | null;
  boucSel: string | null;
}

const EMPTY: VoteDraft = { votes: {}, mayorTargetId: null, doubleTargetId: null, boucSel: null };

/** Ce joueur peut-il voter à ce vote-ci ? Vivant, pas désigné « ne vote
 *  pas » par le Bouc Émissaire, et pas Idiot gracié (carte révélée : il a
 *  perdu son droit de vote). Tout le reste du village vote, Maire et
 *  désigné « vote double » compris : leur main se compte dans les + / −,
 *  la couronne / le ×2 n'ajoute que la seconde voix. */
export function canVote(game: GameState, player: Player): boolean {
  if (!player.alive) return false;
  if (game.noVoteIds.includes(player.id)) return false;
  if (player.idiotRevealed && playerHasRolePower(game, player, "idiot")) return false;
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
 *  supprimé au passage. Les voix de joueurs qui ne sont plus en vie et
 *  les cibles invalides sont filtrées. */
export function loadVoteDraft(gameId: number | null | undefined, game: GameState): VoteDraft {
  if (!gameId) return EMPTY;
  const store = storage();
  if (!store) return EMPTY;
  try {
    const raw = store.getItem(voteKey(gameId));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as { instance?: string; draft?: Partial<VoteDraft> };
    if (parsed.instance !== voteInstanceKey(game)) {
      store.removeItem(voteKey(gameId));
      store.removeItem(servanteKey(gameId, "narrator"));
      store.removeItem(servanteKey(gameId, "projection"));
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
    return {
      votes,
      mayorTargetId: aliveOrNull(parsed.draft?.mayorTargetId),
      doubleTargetId: aliveOrNull(parsed.draft?.doubleTargetId),
      boucSel: aliveOrNull(parsed.draft?.boucSel),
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
    const isEmpty =
      Object.keys(draft.votes).length === 0 && !draft.mayorTargetId && !draft.doubleTargetId && !draft.boucSel;
    if (isEmpty) {
      store.removeItem(voteKey(gameId));
      return;
    }
    store.setItem(voteKey(gameId), JSON.stringify({ instance: voteInstanceKey(game), draft }));
  } catch {
    // Stockage indisponible : le comptage reste en mémoire, comme avant.
  }
}

/** Efface tout brouillon de vote de cette partie (élimination prononcée,
 *  sur quelque surface que ce soit de cet appareil). */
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
