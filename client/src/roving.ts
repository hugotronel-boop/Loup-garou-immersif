// Navigation clavier « roving tabindex » : dans un groupe dense
// (roulette de cartes, plaque de prénoms, lignes du vote, maisons de
// la table), un seul arrêt Tab pour tout le groupe, puis les flèches
// déplacent le focus d'un élément à l'autre. Sans cela, une partie à
// 47 joueurs demandait des centaines de Tab pour traverser un écran
// (jusqu'à 5 contrôles par ligne de vote, maisons + plaque en double).
// Prédicats purs, partagés entre l'application et leurs tests ; le
// branchement DOM vit dans useRovingTabIndex (ui.tsx).

/** Touches qui déplacent le focus dans le groupe. */
export type RovingKey =
  | "ArrowRight"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowUp"
  | "Home"
  | "End"
  | "PageDown"
  | "PageUp";

const ROVING_KEYS: ReadonlySet<string> = new Set([
  "ArrowRight",
  "ArrowDown",
  "ArrowLeft",
  "ArrowUp",
  "Home",
  "End",
  "PageDown",
  "PageUp",
]);

export function isRovingKey(key: string): key is RovingKey {
  return ROVING_KEYS.has(key);
}

/** Saut des touches Page : environ deux lignes de vote denses. */
export const ROVING_PAGE_STEP = 10;

/**
 * Index cible d'une touche de navigation dans un groupe de `count`
 * éléments, depuis l'index courant. Pas de bouclage : aux extrémités
 * on reste sur place (Home/End traversent le groupe), pour que le
 * D-pad d'une TV ou le clavier ne téléporte jamais le focus à
 * l'autre bout sans qu'on l'ait demandé. Renvoie null si le groupe
 * est vide ou si l'index courant est hors bornes.
 */
export function rovingTargetIndex(count: number, current: number, key: RovingKey): number | null {
  if (count <= 0 || current < 0 || current >= count) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return Math.min(count - 1, current + 1);
    case "ArrowLeft":
    case "ArrowUp":
      return Math.max(0, current - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    case "PageDown":
      return Math.min(count - 1, current + ROVING_PAGE_STEP);
    case "PageUp":
      return Math.max(0, current - ROVING_PAGE_STEP);
  }
}

/**
 * Index de reprise quand l'élément focalisé disparaît (carte de
 * partie supprimée, bouton « − » désactivé à zéro voix, confirmation
 * refermée) : l'élément qui a pris sa place, ou le dernier du
 * groupe si c'était le dernier. Null si le groupe est devenu vide —
 * le focus retombe alors naturellement, rien à reprendre.
 */
export function rovingRescueIndex(count: number, lostIndex: number): number | null {
  if (count <= 0) return null;
  if (lostIndex < 0) return 0;
  return Math.min(lostIndex, count - 1);
}

/**
 * Faut-il reprendre le focus dans le groupe ? Seulement si
 * l'élément focalisé n'est plus un membre navigable du groupe —
 * retiré du DOM, désactivé, ou masqué (display:none : il reste
 * dans le DOM, activé, mais le navigateur a déjà fait retomber le
 * focus sur le corps de la page) —, que le focus est bien tombé
 * (pas déjà reposé ailleurs par un autre contrôle), et que la
 * dernière entrée était le clavier : au doigt, un anneau de focus
 * surgissant sur la voisine ferait croire à une sélection.
 */
export function shouldRescueRovingFocus(state: {
  /** L'élément focalisé est-il encore dans la liste navigable ? */
  focusedStillInGroup: boolean;
  /** Le focus est-il retombé sur le corps de la page ? */
  focusFellToBody: boolean;
  /** Dernière modalité d'entrée connue. */
  modality: "keyboard" | "pointer" | null;
}): boolean {
  return !state.focusedStillInGroup && state.focusFellToBody && state.modality === "keyboard";
}
