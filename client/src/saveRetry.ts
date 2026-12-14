// Politique de reprise après un échec d'enregistrement.
//
// Quand `saveGame` échoue (connexion coupée), l'état local est en
// avance sur le serveur : sans reprise, si le narrateur ne fait plus
// aucune action — ou ferme l'application — le dernier état n'atteint
// jamais le serveur et les autres écrans restent sur l'ancien sans le
// savoir. On réessaie donc automatiquement, avec un délai croissant
// (2 s, 4 s, 8 s, 16 s, puis 30 s), un nombre borné de fois : pas de
// boucle infinie en arrière-plan. Au-delà, le message d'erreur reste
// affiché avec un bouton « Réessayer », et le retour de la connexion
// (événement `online`) relance un essai immédiat dans tous les cas.
//
// La reprise renvoie toujours l'état local complet le plus récent, par
// le même canal protégé par révision que les sauvegardes ordinaires :
// si un autre écran a fait avancer la partie entre-temps, le serveur
// refuse et cet écran se resynchronise — jamais de forçage.

/** Nombre maximal d'essais automatiques après un échec (hors essai
 *  initial) : avec les délais ci-dessous, environ huit minutes de
 *  reprise, puis la main revient au narrateur (bouton « Réessayer »)
 *  ou au retour de la connexion. */
export const MAX_SAVE_RETRIES = 20;

/** Délai avant le prochain essai automatique, selon le nombre d'essais
 *  déjà faits : 2 s, 4 s, 8 s, 16 s, puis 30 s au maximum. */
export function saveRetryDelayMs(attemptsDone: number): number {
  return Math.min(2000 * 2 ** Math.max(0, attemptsDone), 30000);
}
