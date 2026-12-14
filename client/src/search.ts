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
