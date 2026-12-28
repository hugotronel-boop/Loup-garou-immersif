// Recherche en français, pensée pour un narrateur qui tape vite en pleine
// partie, souvent sans accents : « sorciere », « flute », « comedien »,
// « bete » doivent trouver Sorcière, Joueur de Flûte, Comédien…
//
// Normalisation partagée par toutes les recherches de l'app (personnages,
// texte du narrateur, journal) : minuscules, accents retirés (décomposition
// Unicode NFD puis suppression des diacritiques combinants), œ/æ dépliés
// (ils ne se décomposent pas en NFD), apostrophes et traits d'union ramenés
// à des espaces — « l'ancien », « l ancien » et « Ancien » se rejoignent,
// « loup-garou » et « loup garou » aussi.

export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    // Lettres sans décomposition NFD : dépliées comme dans les
    // confusables des prénoms, pour que « strasse », « lukasz »,
    // « o » ou « d » trouvent Straße, Łukasz, ø et đ.
    .replace(/[ßøłđ]/g, (ch) => CONFUSABLES[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2018\u2019\u02bc`-]/g, " ");
}

/**
 * Vrai si chaque mot de la requête se retrouve dans l'un des champs
 * cherchés (nom, description…) : « loup blanc » trouve le Loup-Garou
 * Blanc, « potion sorciere » aussi. Une requête vide correspond à tout.
 */
export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeSearchText(fields.filter(Boolean).join(" "));
  return words.every((word) => haystack.includes(word));
}

/* ------------------------------------------------------------ prénoms */

// Caractères invisibles qui n'ont rien à faire dans un prénom : ils
// rendent deux boutons identiques à l'œil pendant l'attribution des
// rôles (fuite de secret), et un copier-coller les transporte sans
// qu'on les voie. Le lieur ZWJ (U+200D) et les sélecteurs de variante
// ne sont retirés que hors séquence emoji légitime : « 👩‍💻 » ou « ❤️ »
// restent entiers, un ZWJ glissé entre deux lettres disparaît.
const INVISIBLE_RE =
  /[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\u00AD\u061C\u180E\u034F\u115F\u1160\u17B4\u17B5\u2800\u3164\uFFA0]/g;
/** Caractères « tag » invisibles (U+E0001, U+E0020–U+E007F) : retirés,
 *  sauf une séquence drapeau de subdivision légitime après U+1F3F4
 *  (ex. Angleterre : drapeau noir + tags + U+E007F), préservée comme
 *  le ZWJ emoji légitime. */
const isTagChar = (code: number) => code === 0xe0001 || (code >= 0xe0020 && code <= 0xe007f);
const PICTOGRAPHIC_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u20E3]/u;

/** Le prénom tel qu'il sera affiché : espaces resserrés, invisibles
 *  retirés, emoji composés préservés, accents et casse intacts. */
export function normalizePlayerName(name: string): string {
  const chars = [...name.normalize("NFC").replace(INVISIBLE_RE, "")];
  let out = "";
  // Tags encore autorisés dans la séquence drapeau en cours
  // (corps + terminateur U+E007F), 0 hors séquence légitime.
  let tagAllowance = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i] ?? "";
    const chCode = ch.codePointAt(0) ?? 0;
    if (isTagChar(chCode)) {
      if (tagAllowance > 0) {
        out += ch;
        tagAllowance--;
      }
      continue;
    }
    if (chCode === 0x1f3f4) {
      // Drapeau de subdivision légitime seulement si un corps de
      // tags (U+E0020–U+E007E) suit immédiatement, fermé par
      // U+E007F ; sinon les tags qui suivent sont de simples
      // invisibles et disparaissent.
      let j = i + 1;
      while (j < chars.length) {
        const c = chars[j]?.codePointAt(0) ?? 0;
        if (c < 0xe0020 || c > 0xe007e) break;
        j++;
      }
      tagAllowance =
        j > i + 1 && (chars[j]?.codePointAt(0) ?? 0) === 0xe007f ? j - i : 0;
      out += ch;
      continue;
    }
    tagAllowance = 0;
    if (ch === "\u200D") {
      const prev = [...out].pop() ?? "";
      const next = chars[i + 1] ?? "";
      // ZWJ légitime seulement entre deux éléments d'emoji.
      if (PICTOGRAPHIC_RE.test(prev) || prev === "\uFE0F") {
        if (PICTOGRAPHIC_RE.test(next)) out += ch;
      }
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0xfe00 && code <= 0xfe0f) || (code >= 0xe0100 && code <= 0xe01ef)) {
      const prev = [...out].pop() ?? "";
      // Sélecteur de variante légitime : présentation emoji (FE0F) ou
      // texte (FE0E) d'un pictogramme, ou touche de clavier (1️⃣).
      if ((ch === "\uFE0F" || ch === "\uFE0E") && (PICTOGRAPHIC_RE.test(prev) || /[0-9#*]/.test(prev))) {
        out += ch;
      }
      continue;
    }
    out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

// Confusables courants (cyrillique, grec, lettres spéciales) ramenés à
// leur sosie latin : « Léа » avec un а cyrillique et « Léa » doivent
// être refusés comme quasi-doublons, pas cohabiter sur deux boutons
// identiques à l'œil.
const CONFUSABLES: Record<string, string> = {
  // Cyrillique
  а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c",
  т: "t", х: "x", у: "y", і: "i", ј: "j", ѕ: "s", һ: "h", ԁ: "d", ԝ: "w",
  ѵ: "v", ӏ: "l", ъ: "b", ы: "bl", ь: "b", э: "e", ю: "io", я: "r",
  // Grec
  α: "a", β: "b", ε: "e", η: "n", ι: "i", κ: "k", μ: "u", ν: "v", ο: "o",
  ρ: "p", τ: "t", υ: "u", χ: "x", ω: "w", ϲ: "c", ϳ: "j", γ: "y", λ: "l",
  π: "n", φ: "o", θ: "o", ζ: "z", ξ: "e", ψ: "y",
  // Lettres latines spéciales sans décomposition
  æ: "ae", œ: "oe", ß: "ss", ø: "o", đ: "d", ł: "l", þ: "th", ð: "d",
  ŋ: "n", ħ: "h", ŧ: "t", ƒ: "f", ɑ: "a", ɡ: "g", ℓ: "l",
};

/**
 * Clé de comparaison d'un prénom, volontairement plus stricte que
 * l'affichage : accents dépliés, pleine largeur et ligatures ramenées
 * (NFKC), confusables cyrilliques/grecs fondus dans leur sosie latin,
 * lieurs et sélecteurs de variante ignorés. Deux prénoms de même clé
 * sont indistinguables à l'œil (ou presque) : la saisie les refuse,
 * l'affichage garde accents et emoji tels quels.
 */
// Majuscules confusables : Ν grec ressemble à N, mais son minuscule ν
// ressemble à v — la casse change le sosie, on les fond avant de
// passer en minuscules.
const CONFUSABLES_UPPER: Record<string, string> = {
  // Grec
  Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M",
  Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Χ: "X", Υ: "Y",
  // Cyrillique
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P",
  С: "C", Т: "T", Х: "X", І: "I", Ј: "J", Ѕ: "S",
};

export function playerNameKey(name: string): string {
  const folded = [...normalizePlayerName(name).normalize("NFKC")]
    .map((ch) => CONFUSABLES_UPPER[ch] ?? ch)
    .join("")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036F]/g, "");
  let out = "";
  for (const ch of folded) {
    if (ch === "\u200D") continue;
    const code = ch.codePointAt(0) ?? 0;
    // Invisibles et tags ignorés dans la clé, y compris ceux d'un
    // drapeau de subdivision préservé à l'affichage : « Léa » suivi
    // d'un invisible a la même clé que « Léa » (quasi-doublon refusé).
    if (isTagChar(code)) continue;
    if (
      code === 0x034f || code === 0x115f || code === 0x1160 || code === 0x17b4 ||
      code === 0x17b5 || code === 0x2800 || code === 0x3164 || code === 0xffa0 ||
      code === 0x200b || code === 0x200c || code === 0xfeff || code === 0x00ad
    ) {
      continue;
    }
    if ((code >= 0xfe00 && code <= 0xfe0f) || (code >= 0xe0100 && code <= 0xe01ef)) continue;
    out += CONFUSABLES[ch] ?? ch;
  }
  return out.replace(/\s+/g, " ").trim();
}

export type NameRefusalReason = "duplicate" | "lookalike" | "full" | "long";
export interface NameListResult {
  accepted: string[];
  /** Premiers refus détaillés (plafonnés), le reste est compté. */
  refused: { name: string; reason: NameRefusalReason }[];
  /** Refus au-delà de la liste détaillée, comptés sans être listés. */
  refusedOverflow: number;
  /** L'entrée collée dépassait le plafond traité (caractères ou noms). */
  truncated: boolean;
}

/** Plafonds d'un collage de prénoms : au-delà, on compte sans traiter,
 *  pour qu'un collage massif ne gèle jamais l'onglet. */
export const NAME_LIST_MAX_CHARS = 10_000;
export const NAME_LIST_MAX_TOKENS = 200;
const NAME_LIST_MAX_REFUSED_SHOWN = 12;

/**
 * Une liste de prénoms collée (lignes, virgules, points-virgules)
 * confrontée aux joueurs déjà là : doublons exacts, quasi-doublons
 * visuels et plafond de joueurs refusés explicitement, entrée bornée
 * en caractères et en nombre de noms avant tout traitement.
 */
export function parsePlayerNameList(
  raw: string,
  existingNames: string[],
  currentCount: number,
  maxPlayers: number,
): NameListResult {
  const truncatedChars = raw.length > NAME_LIST_MAX_CHARS;
  const text = truncatedChars ? raw.slice(0, NAME_LIST_MAX_CHARS) : raw;
  const tokens = text
    .split(/[\n\r,;\t]+/)
    .map((t) => normalizePlayerName(t))
    .filter((t) => t.length > 0);
  const truncated = truncatedChars || tokens.length > NAME_LIST_MAX_TOKENS;
  const exact = new Set(existingNames.map((n) => normalizePlayerName(n).toLowerCase()));
  const keys = new Set(existingNames.map((n) => playerNameKey(n)));
  const accepted: string[] = [];
  const refused: NameListResult["refused"] = [];
  let refusedOverflow = 0;
  const refuse = (name: string, reason: NameRefusalReason) => {
    if (refused.length < NAME_LIST_MAX_REFUSED_SHOWN) refused.push({ name, reason });
    else refusedOverflow++;
  };
  for (const name of tokens.slice(0, NAME_LIST_MAX_TOKENS)) {
    if (name.length > 40) {
      refuse(name, "long");
      continue;
    }
    if (currentCount + accepted.length >= maxPlayers) {
      refuse(name, "full");
      continue;
    }
    if (exact.has(name.toLowerCase())) {
      refuse(name, "duplicate");
      continue;
    }
    const key = playerNameKey(name);
    if (keys.has(key)) {
      refuse(name, "lookalike");
      continue;
    }
    exact.add(name.toLowerCase());
    keys.add(key);
    accepted.push(name);
  }
  if (tokens.length > NAME_LIST_MAX_TOKENS) {
    refusedOverflow += tokens.length - NAME_LIST_MAX_TOKENS;
  }
  return { accepted, refused, refusedOverflow, truncated };
}
