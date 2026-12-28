// Coupes de texte qui respectent les caractères tels qu'on les voit.
//
// Les bornes d'enregistrement (schéma serveur, champs maxLength) comptent
// en unités UTF-16, mais couper bêtement à l'unité près casse ce qui
// dépasse le plan de base : un emoji à la frontière devient un
// demi-surrogate affiché « � », et un accent combinant peut être séparé
// de sa lettre. On coupe donc sur des frontières de graphèmes
// (Intl.Segmenter quand il existe), sans jamais dépasser le budget
// d'unités UTF-16 demandé, ellipse comprise.

const segmenter: Intl.Segmenter | null =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter("fr", { granularity: "grapheme" })
    : null;

/** Retire les demi-surrogates orphelins (texte collé déjà cassé) : ils
 *  ne s'affichent qu'en « � » et n'ont aucun sens dans un prénom, un
 *  titre ou une note. Les paires valides sont conservées telles quelles. */
export function stripLoneSurrogates(text: string): string {
  return text.replace(/([\uD800-\uDBFF][\uDC00-\uDFFF])|[\uD800-\uDFFF]/g, (match, pair: string | undefined) =>
    pair !== undefined ? match : "",
  );
}

/**
 * Le texte ramené à `max` unités UTF-16 au plus, coupé sur une frontière
 * de graphème : jamais de demi-emoji, jamais d'accent séparé de sa
 * lettre, jamais de longueur au-delà de la borne. Repli sans
 * Intl.Segmenter : on avance point de code par point de code (les paires
 * de surrogates restent entières) et on retire un lieur final orphelin.
 */
export function truncateUtf16(text: string, max: number): string {
  const clean = stripLoneSurrogates(text);
  if (clean.length <= max) return clean;
  if (max <= 0) return "";
  let out = "";
  if (segmenter) {
    for (const { segment } of segmenter.segment(clean)) {
      if (out.length + segment.length > max) break;
      out += segment;
    }
    return out;
  }
  for (const ch of clean) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  // Un ZWJ final ne lie plus rien : il ne doit pas rester pendu au bout.
  return out.replace(/\u200D+$/, "");
}

/**
 * Ellipse au milieu, sur frontières de graphèmes : garde le début ET
 * la fin (« Joueur01…long-01 ») pour que deux prénoms longs à préfixe
 * commun restent distinguables sur une étiquette étroite, là où une
 * troncature simple les rendait identiques. Jamais de demi-emoji ni
 * d'accent séparé de sa lettre : on compte en graphèmes, pas en
 * unités UTF-16. En deçà de head + tail + 1 graphèmes, le texte
 * revient entier.
 */
export function middleEllipsis(text: string, head: number, tail: number): string {
  const clean = stripLoneSurrogates(text);
  const graphemes: string[] = [];
  if (segmenter) {
    for (const { segment } of segmenter.segment(clean)) graphemes.push(segment);
  } else {
    for (const ch of clean) graphemes.push(ch);
  }
  if (graphemes.length <= head + tail + 1) return clean;
  return `${graphemes.slice(0, head).join("")}…${graphemes.slice(-tail).join("")}`;
}

/** Coupe avec ellipse visible, ellipse comprise dans la borne : le
 *  résultat ne dépasse jamais `max` unités UTF-16. */
export function clampWithEllipsis(text: string, max: number): string {
  const clean = stripLoneSurrogates(text);
  if (clean.length <= max) return clean;
  return `${truncateUtf16(clean, max - 1).trimEnd()}…`;
}

/**
 * Accord français d'un nom compté : singulier pour 0 et 1 (« 0 joueur »,
 * « 1 joueur »), pluriel dès 2 (« 2 joueurs »). Évite les « joueur(s) »
 * paresseux dans l'interface et le journal.
 */
export function pluralFr(count: number, singular: string, plural: string): string {
  return Math.abs(count) > 1 ? plural : singular;
}
