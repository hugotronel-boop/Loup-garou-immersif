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
//
// Entrée / Espace MAINTENUE : la fenêtre de 450 ms ne suffit pas — la
// répétition du système (~30 clics par seconde) finit par la franchir
// et confirme seule une élimination, un « Recommencer », une
// suppression, masque un flash (Voyante comprise) ou annule la
// question de la Servante sur la table. On suit donc la touche
// maintenue : dès qu'un keydown répété (e.repeat) d'Entrée ou
// d'Espace arrive, tout `claimAdvance()` est refusé jusqu'au
// relâchement, et le clic que le relâchement d'Espace génère est
// avalé lui aussi (fenêtre de 80 ms, consommée une fois). Un appui
// délibéré distinct — relâcher puis réappuyer — repart normalement :
// son keydown non répété lève l'avalage. En plus, les boutons gardés
// portent `data-advance-guard` : leurs keydown répétés sont annulés
// à la source, avant même de générer un clic. Les touches rapprochées
// légitimes (+ / − des voix, flèches de placement) ne passent pas par
// `claimAdvance()` et ne portent pas l'attribut : les maintenir reste
// possible.

const ADVANCE_GUARD_MS = 450;

let lastAdvanceAt = Number.NEGATIVE_INFINITY;

/** Touches d'activation (Entrée, Espace) actuellement maintenues au
 *  point de répéter : tant qu'une d'elles répète, aucun avancement
 *  gardé ne part. */
const heldRepeatKeys = new Set<string>();
/** Après le relâchement d'une touche maintenue, le clic généré par ce
 *  relâchement (Espace active au keyup) doit être avalé : échéance
 *  courte, consommée par le premier `claimAdvance()` venu. */
let suppressAdvanceUntil = Number.NEGATIVE_INFINITY;

function isActivationKey(key: string): boolean {
  return key === "Enter" || key === " ";
}

if (typeof document !== "undefined") {
  document.addEventListener(
    "keydown",
    (e) => {
      if (!isActivationKey(e.key)) return;
      if (e.repeat) {
        heldRepeatKeys.add(e.key);
        // Bouton gardé ou confirmation armée : annuler la répétition
        // à la source, elle ne génère même pas de clic.
        const target = e.target as HTMLElement | null;
        if (target?.closest?.("[data-advance-guard]")) e.preventDefault();
      } else {
        // Appui délibéré distinct : il lève l'avalage du relâchement
        // précédent, même s'il arrive très vite après.
        heldRepeatKeys.delete(e.key);
        suppressAdvanceUntil = Number.NEGATIVE_INFINITY;
      }
    },
    true,
  );
  document.addEventListener(
    "keyup",
    (e) => {
      if (!isActivationKey(e.key)) return;
      if (heldRepeatKeys.delete(e.key)) {
        suppressAdvanceUntil = performance.now() + 80;
      }
    },
    true,
  );
  // Fenêtre qui perd le focus touche enfoncée : le keyup ne viendra
  // jamais, l'état maintenu ne doit pas bloquer le retour.
  window.addEventListener("blur", () => {
    heldRepeatKeys.clear();
    suppressAdvanceUntil = Number.NEGATIVE_INFINITY;
  });
}

/** Vrai si cette action d'avancement peut partir (et arme la fenêtre). */
export function claimAdvance(): boolean {
  // Entrée / Espace maintenue : la répétition ne confirme, ne masque
  // et n'avance jamais — seul un appui distinct le peut.
  if (heldRepeatKeys.size > 0) return false;
  const now = performance.now();
  if (now < suppressAdvanceUntil) {
    suppressAdvanceUntil = Number.NEGATIVE_INFINITY;
    return false;
  }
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
