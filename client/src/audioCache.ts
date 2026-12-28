// Cache borné des sons décodés de la table : chaque enregistrement
// décodé en mémoire (Float32 par canal) pèse bien plus que son MP3 —
// les deux ambiances en boucle à elles seules font plusieurs
// mégaoctets, et les 28 sons de la banque, tous décodés au fil d'une
// longue soirée, restaient en mémoire jusqu'au rechargement. On borne
// donc le cache : au-delà du plafond, les sons les moins récemment
// utilisés sont évincés (ils seront re-décodés proprement au prochain
// usage, depuis l'asset local), sauf ceux qu'on ne doit jamais
// évincer : boucle d'ambiance active ou en fondu, son en cours de
// lecture. Prédicats purs, partagés entre l'application et leurs
// tests ; le branchement vit dans tableSfx.ts.

/** Plafond du cache décodé : les deux ambiances + les sons récents
 *  d'une nuit tiennent dedans ; le reste se re-décode à la demande. */
export const AUDIO_CACHE_CAP_BYTES = 24 * 1024 * 1024;

/** Poids mémoire d'un AudioBuffer décodé (Float32, 4 octets par
 *  échantillon et par canal). */
export function decodedBufferBytes(buffer: { length: number; numberOfChannels: number }): number {
  return buffer.length * buffer.numberOfChannels * 4;
}

export interface AudioCacheEntry {
  name: string;
  bytes: number;
  /** Horloge monotone d'utilisation (plus grand = plus récent). */
  lastUsedAt: number;
}

/**
 * Quels sons évincer pour repasser sous le plafond : les moins
 * récemment utilisés d'abord, jamais un nom protégé (boucle active,
 * lecture en cours). Si les protégés dépassent à eux seuls le
 * plafond, tout le reste part et on s'arrête là — mieux vaut un
 * cache temporairement au-dessus du plafond qu'une ambiance coupée.
 * L'ordre renvoyé est l'ordre d'éviction.
 */
export function planAudioEvictions(
  entries: readonly AudioCacheEntry[],
  capBytes: number,
  protectedNames: ReadonlySet<string>,
): string[] {
  let total = 0;
  for (const entry of entries) total += entry.bytes;
  if (total <= capBytes) return [];
  const evictable = entries
    .filter((entry) => entry.bytes > 0 && !protectedNames.has(entry.name))
    .sort((a, b) => a.lastUsedAt - b.lastUsedAt || a.name.localeCompare(b.name));
  const evicted: string[] = [];
  for (const entry of evictable) {
    if (total <= capBytes) break;
    evicted.push(entry.name);
    total -= entry.bytes;
  }
  return evicted;
}
