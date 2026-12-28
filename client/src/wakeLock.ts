// Maintien de l'écran allumé pendant la partie (Wake Lock).
//
// Sans cela, le téléphone du narrateur — et surtout l'écran collectif,
// la projection ou la table posés face au groupe, qu'on ne touche pas
// pendant les débats ou entre deux tours de nuit — s'éteint au bout du
// délai de veille du système, en pleine partie. On demande donc un
// verrou d'écran (« screen ») tant qu'une partie est ouverte sur un
// écran de jeu, on le réacquiert au retour au premier plan (le système
// le relâche quand l'onglet passe en arrière-plan), et on le relâche
// proprement en revenant à l'accueil ou en quittant la partie.
//
// Échec silencieux partout : API absente (anciens navigateurs), refus
// du système (batterie faible…), contexte non sécurisé — la partie
// continue exactement comme avant, sans message. Cela ne touche ni au
// verrouillage par code PIN de l'écran collectif, ni aux sons de la table.

import { useEffect } from "react";

// Types minimaux de l'API Wake Lock, déclarés localement pour ne pas
// dépendre de la version des types DOM du compilateur.
interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: "release", listener: () => void) => void;
}

interface WakeLockLike {
  request: (type: "screen") => Promise<WakeLockSentinelLike>;
}

function wakeLockApi(): WakeLockLike | null {
  if (typeof navigator === "undefined") return null;
  const api = (navigator as { wakeLock?: WakeLockLike }).wakeLock;
  return api && typeof api.request === "function" ? api : null;
}

/**
 * Garde l'écran allumé tant que `active` est vrai. À brancher sur les
 * écrans de jeu (narrateur en partie, projection, table, écran
 * collectif) ; inactif à l'accueil, dans les règles et le texte du
 * narrateur, où la veille normale reprend ses droits.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const api = wakeLockApi();
    if (!api) return;

    let sentinel: WakeLockSentinelLike | null = null;
    let disposed = false;
    let requesting = false;

    const acquire = () => {
      if (disposed || requesting || sentinel) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      requesting = true;
      api
        .request("screen")
        .then((granted) => {
          requesting = false;
          if (disposed) {
            // L'écran de jeu a été quitté pendant la demande : relâcher
            // aussitôt, ne pas garder l'écran allumé à l'accueil.
            void granted.release().catch(() => undefined);
            return;
          }
          sentinel = granted;
          granted.addEventListener("release", () => {
            // Relâché par le système (arrière-plan, batterie…) : on
            // oublie ce verrou, la réacquisition se fera au retour au
            // premier plan — jamais en boucle immédiate.
            if (sentinel === granted) sentinel = null;
          });
        })
        .catch(() => {
          // Refus silencieux : la partie continue sans maintien.
          requesting = false;
        });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") acquire();
    };
    // Restauration depuis le cache arrière-avant (retour système) et
    // reprise de focus : `visibilitychange` n'est pas toujours livré
    // dans ces cas, alors que le système a relâché le verrou pendant
    // le gel. Réacquérir ici aussi — `acquire` est gardé (verrou déjà
    // tenu ou demande en cours : rien ne se passe).
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) acquire();
    };
    const onFocus = () => acquire();

    acquire();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      const held = sentinel;
      sentinel = null;
      if (held && !held.released) void held.release().catch(() => undefined);
    };
  }, [active]);
}
