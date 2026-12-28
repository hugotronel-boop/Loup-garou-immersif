// État de partie en attente de confirmation serveur, conservé sur
// cet appareil (localStorage) pour survivre à un rechargement, une
// fermeture d'onglet ou un plantage pendant qu'une sauvegarde est en
// vol ou en reprise automatique.
//
// Sans cela, l'état non confirmé ne vivait qu'en mémoire : fermer
// l'application au mauvais moment perdait la dernière action du
// narrateur en silence (le garde `beforeunload` ne couvre ni le
// mobile, ni un plantage, ni une fermeture forcée). Au redémarrage,
// App renvoie chaque état en attente par le canal protégé par
// révision habituel : si le serveur l'avait déjà accepté (réponse
// perdue), la sauvegarde idempotente le reconnaît ; si un autre
// écran a fait avancer la partie entre-temps, le conflit refuse et
// rien n'est écrasé ; si la partie a été supprimée, rien ne
// ressuscite.
//
// L'état contient les secrets du narrateur (rôles) : il reste sur
// l'appareil du narrateur, comme le code collectif, n'est jamais
// affiché tel quel, et est effacé dès que le serveur confirme (ou
// refuse) cet état exact. Stockage indisponible (navigation
// privée) : repli mémoire + garde de fermeture, comme avant.

import type { GameState } from "./game";

const KEY = "lg-pending-saves";

/** Un état en attente plus vieux que 30 jours n'est plus renvoyé : la
 *  partie a forcément avancé ailleurs ou été abandonnée, et un état
 *  d'une version très ancienne n'a plus à risquer un conflit. */
export const PENDING_SAVE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Les entrées encore valables : forme minimale, identifiant positif,
 *  horodatage fini et dans le délai de conservation. Le contenu de
 *  l'état lui-même est réparé au renvoi (repairPendingGameState). */
export function filterPendingSaves(entries: unknown, now: number): PendingSave[] {
  if (!Array.isArray(entries)) return [];
  return entries.filter(
    (entry): entry is PendingSave =>
      typeof entry === "object" &&
      entry !== null &&
      Number.isInteger((entry as PendingSave).id) &&
      (entry as PendingSave).id > 0 &&
      typeof (entry as PendingSave).at === "number" &&
      Number.isFinite((entry as PendingSave).at) &&
      now - (entry as PendingSave).at <= PENDING_SAVE_TTL_MS &&
      (entry as PendingSave).at <= now + PENDING_SAVE_TTL_MS &&
      typeof (entry as PendingSave).state === "object" &&
      (entry as PendingSave).state !== null &&
      Array.isArray((entry as PendingSave).state.players) &&
      typeof (entry as PendingSave).state.revision === "number",
  );
}

export interface PendingSave {
  id: number;
  state: GameState;
  at: number;
}

function readAll(): PendingSave[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const kept = filterPendingSaves(parsed, Date.now());
    // Les entrées expirées ou illisibles sont retirées du stockage dès
    // la lecture : elles ne reviendront pas à chaque démarrage.
    if (Array.isArray(parsed) && kept.length !== parsed.length) writeAll(kept);
    return kept;
  } catch {
    return [];
  }
}

function writeAll(entries: PendingSave[]): void {
  try {
    if (entries.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    // Stockage indisponible ou plein : la reprise en mémoire et le
    // garde de fermeture restent le filet, comme avant.
  }
}

/** Enregistre (ou remplace) l'état en attente de cette partie. */
export function persistPendingSave(id: number, state: GameState): void {
  const entries = readAll().filter((entry) => entry.id !== id);
  entries.push({ id, state, at: Date.now() });
  writeAll(entries);
}

/** Efface l'état en attente de cette partie. Si `state` est fourni,
 *  n'efface que si c'est bien cet état exact qui attendait : la
 *  confirmation d'un état ancien ne doit pas effacer un état plus
 *  récent encore en attente derrière lui. */
export function clearPendingSave(id: number, state?: GameState): void {
  const entries = readAll();
  const kept = entries.filter((entry) => {
    if (entry.id !== id) return true;
    if (!state) return false;
    return JSON.stringify(entry.state) !== JSON.stringify(state);
  });
  if (kept.length !== entries.length) writeAll(kept);
}

/** Les états en attente au démarrage, à renvoyer par le canal
 *  protégé par révision (voir App). */
export function loadPendingSaves(): PendingSave[] {
  return readAll();
}
