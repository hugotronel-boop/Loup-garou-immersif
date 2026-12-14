// Garde anti-double-toucher pour les boutons qui font avancer la partie.
//
// Le risque est réel sur les trois surfaces : le bouton d'avancement
// occupe le même emplacement d'un écran à l'autre (« Étape suivante → »
// puis « Lever du jour » au même endroit du pied de page du téléphone,
// « Passer au tour suivant » au centre de la plaque de projection,
// « Suivant » fixe en bas à droite de la table). Un double-toucher
// rapide — ou une touche Entrée maintenue sur la télé — fait donc
// sauter une étape entière : un rôle jamais appelé, le temps
// « personne dehors » escamoté avant que tout le monde ait fermé les
// yeux, ou le flash de la Voyante masqué avant qu'elle ait lu le rôle
// dévoilé (le second toucher tombe sur le flash plein écran).
//
// Le garde est une simple fenêtre temporelle partagée par tout
// l'appareil : une action d'avancement acceptée arme la fenêtre, et
// toute autre action d'avancement pendant ~450 ms est ignorée. C'est
// plus long qu'un double-toucher (100 à 300 ms) et bien plus court que
// le temps de lire l'écran suivant et de décider — le rythme normal du
// jeu n'est pas ralenti. Les touches rapprochées légitimes ne passent
// jamais par ce garde : comptage des voix +/-, placement des maisons,
// sélection des cibles, code PIN.
//
// Deux usages :
// - `claimAdvance()` dans le gestionnaire d'une action qui fait
//   avancer ou qui est irréversible (avancer d'étape, lever du jour,
//   confirmer une élimination ou un tir, masquer un flash, recommencer
//   la partie…) : renvoie false si le toucher doit être ignoré.
// - `armAdvanceGuard()` quand un toucher fait apparaître, au même
//   endroit, le bouton qui confirmera ou masquera (« Éliminer » →
//   « Confirmer », choix d'un nom → flash à masquer, condamné touché
//   sur la table → révélation puis « Suivant ») : le second toucher du
//   double-toucher ne peut pas confirmer à la place du narrateur.

const ADVANCE_GUARD_MS = 450;

let lastAdvanceAt = Number.NEGATIVE_INFINITY;

/** Vrai si cette action d'avancement peut partir (et arme la fenêtre). */
export function claimAdvance(): boolean {
  const now = performance.now();
  if (now - lastAdvanceAt < ADVANCE_GUARD_MS) return false;
  lastAdvanceAt = now;
  return true;
}

/** Arme la fenêtre sans rien exécuter : le toucher suivant, s'il tombe
 *  trop vite sur le bouton de confirmation/masquage qui vient
 *  d'apparaître au même endroit, sera ignoré. */
export function armAdvanceGuard(): void {
  lastAdvanceAt = performance.now();
}
