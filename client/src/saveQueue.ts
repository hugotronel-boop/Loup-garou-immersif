// Coalescence des sauvegardes et expiration des caches négatifs :
// prédicats purs, partagés entre l'application et leurs tests.

export interface SaveQueueEntry {
  id: number;
  generation: number;
  baseMode: "chain" | "exact";
  barrier: boolean;
}

/**
 * Barrière de coalescence : un état qui porte une annonce ou une
 * révélation de vote (les autres écrans doivent la voir), un
 * changement de phase ou de scène, et une entrée exact (épinglage
 * galerie, base relue) ne sont jamais sautés.
 */
export function isSaveBarrier(
  next: { announcement: unknown; voteReveal: unknown; phase: string; scene: string },
  previous: { phase: string; scene: string } | null,
  baseMode: "chain" | "exact",
): boolean {
  return (
    baseMode === "exact" ||
    next.announcement !== null ||
    next.voteReveal !== null ||
    previous === null ||
    previous.phase !== next.phase ||
    previous.scene !== next.scene
  );
}

/**
 * État intermédiaire dépassé par un état plus récent de la même
 * partie, même génération, mode chain : il peut être sauté, le
 * dernier état contient tout. Une barrière n'est jamais dépassée.
 */
export function isSupersededSave<T extends SaveQueueEntry>(entry: T, queue: readonly T[]): boolean {
  if (entry.barrier) return false;
  return queue.some(
    (later) => later.id === entry.id && later.generation === entry.generation && later.baseMode === "chain",
  );
}

/**
 * Entrée d'une génération dépassée : un refus de conflit a resynchronisé
 * l'écran et incrémenté la génération, donc cette sauvegarde partait de
 * l'état périmé et doit être abandonnée. Elle se saute une à une —
 * surtout pas un arrêt de toute la file : une action refaite par le
 * narrateur juste après la resynchronisation (nouvelle génération,
 * déjà en file derrière les anciennes) doit partir sans attendre une
 * autre action pour relancer le traitement.
 */
export function isStaleSaveGeneration(entryGeneration: number, currentGeneration: number): boolean {
  return entryGeneration !== currentGeneration;
}

/** Durée de vie d'un échec de chargement en cache (audio, modèles 3D). */
export const NEGATIVE_CACHE_MS = 30_000;

/**
 * Un échec transitoire ne rend pas un son ou un modèle
 * définitivement absent : passé ~30 s, le prochain usage retente ;
 * avant, le résultat négatif est réutilisé (pas de tempête de
 * refetch).
 */
export function negativeCacheExpired(failedAt: number | undefined, now: number): boolean {
  return failedAt !== undefined && now - failedAt >= NEGATIVE_CACHE_MS;
}
