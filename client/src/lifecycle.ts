// Cycle de vie de l'écran : passage en arrière-plan et retour.
//
// Les minuteurs d'un onglet caché ou gelé (téléphone verrouillé,
// application quittée, onglet mis en sommeil par le navigateur) sont
// bridés, voire suspendus : un `setTimeout` de 8 secondes peut ne
// sonner que bien après le retour au premier plan. Tout état « armé »
// qui comptait sur ce minuteur pour se désarmer tout seul —
// confirmation d'élimination, de suppression, de recommencement —
// restait donc en embuscade sous le doigt au retour, parfois des
// minutes plus tard, alors que le contexte a changé. Même piège pour
// les saisies secrètes en cours : le code collectif à moitié tapé (ou
// complet, dont la validation de 200 ms partait au retour et ouvrait
// les écrans secrets face aux joueurs) et le nom de rôle tapé par un
// joueur pendant l'attribution des cartes, lisible par le suivant.
//
// Règle : dès que la page passe en arrière-plan (`visibilitychange`
// caché, ou `pagehide` — fermeture, navigation, cache arrière-avant),
// on désarme / on efface immédiatement, sans attendre un minuteur que
// le navigateur a pu geler. Le retour au premier plan ne réarme rien :
// l'utilisateur refait son geste en connaissance de cause.

import { useEffect, useRef } from "react";

/**
 * S'abonne au passage en arrière-plan (`onHide`) et, si fourni, au
 * retour au premier plan (`onShow`, y compris restauration depuis le
 * cache arrière-avant via `pageshow` persisté, où `visibilitychange`
 * n'est pas toujours livré). Renvoie le désabonnement.
 */
export function subscribePageLifecycle(
  onHide: () => void,
  onShow?: () => void,
): () => void {
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") onHide();
    else if (document.visibilityState === "visible") onShow?.();
  };
  const onPageHide = () => onHide();
  const onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) onShow?.();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", onPageHide);
  if (onShow) window.addEventListener("pageshow", onPageShow);
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pagehide", onPageHide);
    if (onShow) window.removeEventListener("pageshow", onPageShow);
  };
}

/**
 * Désarme un état armé (confirmation en deux touchers, saisie
 * secrète…) dès que la page passe en arrière-plan, tant que `active`
 * est vrai. `onShow`, si fourni, est appelé au retour au premier
 * plan (rafraîchir un compte à rebours que les minuteurs bridés ont
 * laissé en retard, par exemple) — jamais pour réarmer.
 */
export function useDisarmOnHide(
  active: boolean,
  disarm: () => void,
  onShow?: () => void,
): void {
  const disarmRef = useRef(disarm);
  disarmRef.current = disarm;
  const onShowRef = useRef(onShow);
  onShowRef.current = onShow;
  useEffect(() => {
    if (!active) return;
    return subscribePageLifecycle(
      () => disarmRef.current(),
      onShowRef.current ? () => onShowRef.current?.() : undefined,
    );
  }, [active]);
}
