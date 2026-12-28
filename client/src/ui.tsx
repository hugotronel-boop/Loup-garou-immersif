// Shared narrator UI pieces: player chips, pickers, buttons, chapter cards.

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronUp, Crown, Heart, Maximize, Minimize, RectangleHorizontal, RectangleVertical } from "lucide-react";
import type { GameState, Player } from "./game";
import { applyPlayerRenames, movePlayerSeat, roleOf } from "./game";
import { OrnamentRule, RoleMedallion } from "./icons";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";
import { truncateUtf16 } from "./text";
import { normalizePlayerName, playerNameKey } from "./search";
import { isRovingKey, rovingRescueIndex, rovingTargetIndex, shouldRescueRovingFocus } from "./roving";

export { normalizePlayerName, playerNameKey };

/**
 * Roulette horizontale (accueil, règles, personnages, texte du
 * narrateur) : fondu discret sur le bord où
 * il reste des cartes à découvrir, et molette verticale convertie en
 * défilement horizontal quand le pointeur est dessus — sans jamais
 * piéger la page : aux extrémités, son défilement reprend ses droits.
 */
export function useRouletteEdges<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) {
      setEdges((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const left = el.scrollLeft > 4;
      const right = el.scrollLeft < max - 4;
      // Même état si les booléens n'ont pas changé : le défilement ne
      // re-rend pas la page entière à chaque pixel.
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [dep]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.deltaY === 0) return;
      // Dans les Règles, les Personnages et le Texte du narrateur, la
      // molette sur la case / carte ouverte (titre compris) fait
      // défiler le texte dedans ;
      // elle ne doit pas être convertie en swipe. Sur une case
      // refermée, elle tourne la roulette comme avant.
      if (
        e.target instanceof Element &&
        e.target.closest(".rules-card, .role-card, .narrator-card")?.querySelector('[aria-expanded="true"]')
      ) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * el.clientWidth : e.deltaY;
      const canScroll = delta > 0 ? el.scrollLeft < max - 1 : el.scrollLeft > 1;
      if (!canScroll) return;
      e.preventDefault();
      el.scrollLeft += delta;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [dep]);
  return { ref, edges };
}

/**
 * Roving tabindex d'un groupe dense : un seul arrêt Tab pour tout le
 * groupe (roulettes accueil/règles/personnages/narrateur, plaque de
 * prénoms, lignes du vote téléphone et projection, maisons de la
 * table, choix de joueur du narrateur), les flèches / Home / End /
 * PageUp / PageDown déplacent ensuite le focus dans le groupe
 * (voir roving.ts). Le hook rend une ref callback à poser sur le
 * conteneur ; `selector` désigne les éléments du groupe dedans.
 *
 * Le tabindex est géré en DOM direct (les éléments du groupe n'ont
 * pas de prop tabIndex propre) et réappliqué à chaque mutation du
 * conteneur : carte supprimée, confirmation qui remplace
 * « Éliminer », bouton « − » désactivé à zéro voix… Si l'élément
 * focalisé disparaît ou se désactive pendant une navigation au
 * clavier, le focus est reposé sur l'élément qui a pris sa place
 * plutôt que de retomber sur le corps de la page. Au doigt, rien ne
 * change : aucun anneau de focus ne surgit, le swipe des roulettes
 * et les touchers restent exactement comme avant.
 */
export function useRovingTabIndex<T extends HTMLElement>(
  selector: string,
  // Maisons de la table : le village tient déjà dans l'écran, un
  // scrollIntoView ferait sauter la page projetée — le focus seul
  // suffit, l'anneau doré montre la maison.
  opts: { scrollIntoView?: boolean } = {},
) {
  const scrollIntoView = opts.scrollIntoView !== false;
  const cleanupRef = useRef<(() => void) | null>(null);
  return useCallback(
    (container: T | null) => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      if (!container) return;
      ensureModalityListeners();
      // Élément « courant » du groupe : celui qui porte l'arrêt Tab.
      // Il suit le focus (focusin) pour que Tab revienne là où on
      // était, pas au début du groupe.
      let current: HTMLElement | null = null;
      // Dernier élément focalisé du groupe et son index, pour la
      // reprise si le DOM le retire sous le focus.
      let lastFocused: HTMLElement | null = null;
      let lastFocusedIndex = -1;
      const items = (): HTMLElement[] =>
        Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
          (el) =>
            !(el as HTMLButtonElement).disabled &&
            el.closest("[hidden]") === null &&
            // display:none (carte filtrée, plaque masquée sur TV) :
            // offsetParent null, sauf position fixed.
            (el.offsetParent !== null || window.getComputedStyle(el).position === "fixed"),
        );
      const apply = () => {
        const list = items();
        if (!current || !list.includes(current)) {
          current =
            (lastFocused && list.includes(lastFocused) ? lastFocused : null) ?? list[0] ?? null;
        }
        container.querySelectorAll<HTMLElement>(selector).forEach((el) => {
          el.tabIndex = el === current ? 0 : -1;
        });
        return list;
      };
      const rescueIfFocusLost = () => {
        if (!lastFocused) return;
        const list = items();
        // Membre navigable encore présent ? Un élément masqué
        // (display:none, classe) reste dans le DOM et activé mais
        // sort de la liste — et le navigateur a déjà fait retomber
        // le focus sur le corps de la page : sans reprise, la
        // navigation au clavier repartait de zéro. Le focus vivant
        // déjà ailleurs (confirmation focalisée par son propre
        // effet, autre contrôle) n'est jamais volé, et au doigt
        // aucune reprise (voir shouldRescueRovingFocus).
        const active = document.activeElement;
        if (
          !shouldRescueRovingFocus({
            focusedStillInGroup: list.includes(lastFocused),
            focusFellToBody: !active || active === document.body,
            modality: lastInputModality,
          })
        ) return;
        const index = rovingRescueIndex(list.length, lastFocusedIndex);
        const target = index === null ? null : list[index];
        if (target) {
          current = target;
          apply();
          target.focus({ preventScroll: true });
        }
      };
      const onFocusIn = (e: FocusEvent) => {
        const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(selector);
        if (!target || !container.contains(target)) return;
        current = target;
        lastFocused = target;
        lastFocusedIndex = items().indexOf(target);
        apply();
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey || !isRovingKey(e.key)) return;
        const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(selector);
        if (!target || !container.contains(target)) return;
        const list = items();
        const from = list.indexOf(target);
        if (from < 0) return;
        const to = rovingTargetIndex(list.length, from, e.key);
        if (to === null) return;
        // Même aux extrémités : la flèche ne doit ni faire défiler
        // la page ni tourner la roulette sous le focus.
        e.preventDefault();
        const next = list[to];
        if (!next || next === target) return;
        current = next;
        apply();
        next.focus({ preventScroll: true });
        // Roulette horizontale : la carte focalisée se centre comme
        // au swipe (le scroll-margin des cartes garde une marge).
        // preventScroll ci-dessus évite le saut vertical de page ;
        // ce défilement-ci est horizontal, dans le conteneur.
        if (scrollIntoView) {
          next.scrollIntoView({
            block: "nearest",
            inline: "center",
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
              ? "auto"
              : "smooth",
          });
        }
      };
      container.addEventListener("focusin", onFocusIn);
      container.addEventListener("keydown", onKeyDown);
      // Mutations coalescées par frame : le village de la table mute
      // son DOM en continu (bulles, marqueurs), réappliquer le
      // tabindex à chaque mutation coûterait plus que le groupe.
      let frameQueued = false;
      let frameId = 0;
      const scheduleApply = () => {
        if (frameQueued) return;
        frameQueued = true;
        frameId = window.requestAnimationFrame(() => {
          frameQueued = false;
          apply();
          rescueIfFocusLost();
        });
      };
      const observer =
        typeof MutationObserver !== "undefined" ? new MutationObserver(scheduleApply) : null;
      observer?.observe(container, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "hidden", "class"],
      });
      apply();
      cleanupRef.current = () => {
        container.removeEventListener("focusin", onFocusIn);
        container.removeEventListener("keydown", onKeyDown);
        observer?.disconnect();
        if (frameQueued) window.cancelAnimationFrame(frameId);
      };
    },
    [selector, scrollIntoView],
  );
}

/**
 * Comportement d'une vraie fenêtre modale (pavé du code, placement des
 * joueurs sur la table) : l'arrière-plan ne défile plus et ne reçoit
 * plus la tabulation tant qu'elle est ouverte, Échap la referme quand
 * un `onEscape` est fourni, le focus entre dans la fenêtre à
 * l'ouverture et revient au bouton qui l'a ouverte à la fermeture —
 * au clavier comme à la télécommande, on ne se retrouve jamais perdu
 * sur le corps de la page. L'élément qui avait le focus est noté dès
 * le premier rendu, avant qu'un éventuel autoFocus intérieur ne le
 * déplace.
 */
export function useModalDialog<T extends HTMLElement>(onEscape?: () => void) {
  const ref = useRef<T | null>(null);
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const [previouslyFocused] = useState<HTMLElement | null>(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Arrière-plan inerte : tant que la fenêtre est ouverte (voile
    // secret, pavé du code collectif, popup d'attribution, placement
    // des joueurs), tout ce qui n'est pas elle — ni un ancêtre qui la
    // contient — reçoit `inert` : ni tabulation, ni clic, ni
    // navigation au lecteur d'écran vers les secrets derrière. On
    // remonte de la fenêtre au corps de la page en rendant inertes
    // les frères de chaque ancêtre ; l'état antérieur de chacun est
    // restauré à la fermeture, avant de rendre le focus, pour que le
    // bouton d'origine soit de nouveau atteignable. Les navigateurs
    // sans `inert` gardent le piège de tabulation ci-dessous.
    const inerted: { el: HTMLElement; wasInert: boolean }[] = [];
    if (ref.current) {
      let node: HTMLElement | null = ref.current;
      while (node && node !== document.body) {
        const parent: HTMLElement | null = node.parentElement;
        if (!parent) break;
        for (const sibling of Array.from(parent.children)) {
          if (sibling === node || !(sibling instanceof HTMLElement)) continue;
          const el = sibling as HTMLElement & { inert?: boolean };
          inerted.push({ el, wasInert: el.inert === true });
          el.inert = true;
        }
        node = parent;
      }
    }
    // Le focus entre dans la fenêtre (sauf si un autoFocus intérieur
    // l'y a déjà mis, comme le bouton « Terminé » du placement).
    if (ref.current && !ref.current.contains(document.activeElement)) {
      ref.current.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && escapeRef.current) {
        e.preventDefault();
        escapeRef.current();
        return;
      }
      if (e.key !== "Tab" || !ref.current) return;
      const focusables = Array.from(
        ref.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      const inside = ref.current.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = previousOverflow;
      for (const { el, wasInert } of inerted) {
        (el as HTMLElement & { inert?: boolean }).inert = wasInert;
      }
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
    // previouslyFocused est figé au premier rendu, par construction.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

/**
 * `guarded` : bouton qui fait avancer la partie ou confirme une action
 * irréversible. Un double-toucher rapide ne doit pas le déclencher deux
 * fois ni tomber sur le bouton d'avancement de l'écran suivant, au même
 * emplacement (voir tapGuard.ts). À ne jamais mettre sur les touches
 * rapprochées légitimes (comptage des voix, sélections…).
 */
/* --------------------------------- annonces d'étape et focus clavier
   Quand l'étape de nuit ou la phase change, deux choses peuvent perdre
   l'utilisateur au clavier, à la télécommande ou au lecteur d'écran :
   le bouton qui vient d'avancer disparaît et le focus retombe sur le
   corps de la page, et rien n'annonce la nouvelle étape. Les deux
   hooks ci-dessous corrigent cela sans jamais gêner le doigt :
   l'annonce est polie (aria-live) et le focus n'est repris que s'il
   est déjà perdu (corps de la page, élément démonté ou caché) et que
   la dernière interaction était au clavier — jamais pendant une
   saisie ni un comptage de voix, où le focus vit sur un contrôle
   encore présent, et jamais après un toucher, où un anneau de focus
   surgissant sur la plaque ferait croire à une sélection. */

/** Dernière modalité d'interaction sur cet appareil : un toucher ne
 *  doit pas faire surgir d'anneau de focus, une touche si. */
let lastInputModality: "keyboard" | "pointer" | null = null;
let modalityListenersInstalled = false;
function ensureModalityListeners() {
  if (modalityListenersInstalled || typeof document === "undefined") return;
  modalityListenersInstalled = true;
  document.addEventListener("keydown", () => { lastInputModality = "keyboard"; }, true);
  document.addEventListener("pointerdown", () => { lastInputModality = "pointer"; }, true);
}

/**
 * Un élément qui apparaît (flash de choix secret, par exemple) ne doit
 * prendre le focus que si l'on navigue au clavier : après un toucher,
 * un anneau de focus surgissant ferait croire à une sélection, et un
 * lecteur d'écran lirait l'étiquette du bouton focalisé. La TV passe
 * par son propre allowWhenNoModality (D-pad sans touche locale).
 */
export function shouldAutoFocus(): boolean {
  ensureModalityListeners();
  return lastInputModality === "keyboard";
}

/**
 * Annonce polie des changements d'étape/phase/écran. La région live
 * vit hors de l'arbre React (appendue au corps de la page) pour
 * survivre aux changements d'écran complet — accueil, partie,
 * projection — sans être remontée, ce qui ferait perdre l'annonce.
 * Le premier texte n'est pas annoncé (on vient d'arriver, le titre
 * est là) ; seuls les changements le sont. `null` = rien à annoncer
 * sur cet écran (la projection annonce son propre texte public, la
 * table son étiquette d'étape déjà en role=status).
 */
export function useLiveAnnouncement(text: string | null) {
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const previousRef = useRef<string | null>(null);
  const firstRef = useRef(true);
  useEffect(() => {
    const node = document.createElement("div");
    node.className = "sr-only";
    // sr-only la garerait à -1px,-1px (hors cadre, marge d'overscan TV) :
    // on la pose au centre de l'écran, toujours invisible (clip).
    node.style.position = "fixed";
    node.style.left = "50%";
    node.style.top = "50%";
    node.style.margin = "0";
    node.setAttribute("aria-live", "polite");
    node.setAttribute("aria-atomic", "true");
    document.body.appendChild(node);
    nodeRef.current = node;
    return () => {
      node.remove();
      nodeRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      previousRef.current = text;
      return;
    }
    if (text === null || text === previousRef.current) {
      previousRef.current = text;
      return;
    }
    previousRef.current = text;
    const node = nodeRef.current;
    if (!node) return;
    // Vider puis remplir dans un tick séparé : certains lecteurs
    // d'écran ignorent un remplacement de texte trop rapide.
    node.textContent = "";
    const t = window.setTimeout(() => { node.textContent = text; }, 40);
    return () => window.clearTimeout(t);
  }, [text]);
}

/**
 * Reprend le focus quand un changement d'étape/phase (la `key`) l'a
 * fait tomber : élément actif démonté, caché (onglet latéral refermé)
 * ou corps de la page. Le focus va sur la cible fournie (le titre de
 * l'écran côté narrateur, le premier bouton de la plaque côté
 * projection) sans défilement — la page ne saute pas sous le doigt.
 * `allowWhenNoModality` : sur la TV, l'avancement peut venir du
 * téléphone du narrateur sans qu'aucune touche locale ait été pressée ;
 * le D-pad doit quand même retrouver un bouton.
 */
export function useFocusRescue(
  key: string,
  findTarget: () => HTMLElement | null,
  allowWhenNoModality = false,
) {
  const previousKeyRef = useRef<string | null>(null);
  const findTargetRef = useRef(findTarget);
  findTargetRef.current = findTarget;
  useEffect(() => {
    ensureModalityListeners();
  }, []);
  useEffect(() => {
    if (previousKeyRef.current === null) {
      previousKeyRef.current = key;
      return;
    }
    if (previousKeyRef.current === key) return;
    previousKeyRef.current = key;
    const t = window.setTimeout(() => {
      if (lastInputModality === "pointer") return;
      if (lastInputModality === null && !allowWhenNoModality) return;
      const active = document.activeElement as HTMLElement | null;
      const lost =
        !active ||
        active === document.body ||
        !active.isConnected ||
        active.closest("[hidden]") !== null ||
        (active.offsetParent === null &&
          window.getComputedStyle(active).position !== "fixed");
      if (!lost) return;
      const target = findTargetRef.current();
      if (!target) return;
      if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(t);
  }, [key, allowWhenNoModality]);
}

/**
 * Menu contextuel des surfaces publiques (projection, table, écran
 * collectif) : un clic droit ou un appui long sur le décor ne doit pas
 * ouvrir le menu du navigateur par-dessus la scène projetée. Les
 * champs de saisie gardent leur menu (coller une note du Pyromane,
 * par exemple) ; la sélection de texte est déjà coupée par
 * .public-surface dans theme.css.
 */
export function preventPublicContextMenu(e: MouseEvent) {
  const target = e.target as HTMLElement | null;
  if (target?.closest("input, textarea, select")) return;
  e.preventDefault();
}

/**
 * Curseur souris sur les écrans publics (projection, table, écran
 * collectif) : après quelques secondes sans mouvement, le pointeur
 * s'efface du tableau — pendant les longs débats, il ne reste pas
 * planté sur le décor. Le moindre mouvement le ramène, un bouton
 * enfoncé (glisser d'une maison) le garde visible jusqu'au
 * relâchement, et le focus clavier n'est jamais touché : l'anneau
 * reste visible, seul le pointeur disparaît. Jamais sur le téléphone
 * du narrateur (aucun curseur là-bas, et ses écrans ne montent pas ce
 * hook) ; le minuteur démarre dès l'ouverture, pour le pointeur déjà
 * garé sur l'écran du projecteur avant même le premier mouvement.
 */
export function useIdleCursor<T extends HTMLElement>(
  ref: RefObject<T | null>,
  enabled = true,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let timer: number | undefined;
    let pointerDown = false;
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!pointerDown) el.classList.add("cursor-idle");
      }, 3500);
    };
    const show = () => {
      el.classList.remove("cursor-idle");
      arm();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || e.pointerType === "pen") show();
    };
    const onDown = () => {
      pointerDown = true;
      el.classList.remove("cursor-idle");
      window.clearTimeout(timer);
    };
    const onUp = () => {
      if (!pointerDown) return;
      pointerDown = false;
      arm();
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    arm();
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      el.classList.remove("cursor-idle");
    };
  }, [ref, enabled]);
}

/* Plein écran navigateur des écrans publics : sur l'ordinateur relié
   au vidéoprojecteur (ou à la table), la barre du navigateur et les
   onglets sortent du cadre, le décor tient tout l'écran. Safari
   desktop parle encore le préfixe webkit ; l'iPhone, lui, ne connaît
   le plein écran que pour les vidéos — le bouton ne s'y montre pas. */
type FullscreenDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => void;
};

function fullscreenAvailable(): boolean {
  const doc = document as FullscreenDocument;
  const el = document.documentElement as FullscreenElement;
  return Boolean(
    (doc.fullscreenEnabled && el.requestFullscreen) ||
      (doc.webkitFullscreenEnabled && el.webkitRequestFullscreen),
  );
}

function fullscreenActive(): boolean {
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/**
 * Bascule plein écran, discrète, dans le coin de l'écran public —
 * pastille étiquetée sur la projection et l'écran collectif, simple
 * icône sur la table, comme la flèche de retour. Absente là où l'API
 * n'existe pas ; si le navigateur ou l'iframe refuse malgré tout, le
 * bouton se retire en silence plutôt que d'offrir un geste mort.
 * Échap sort aussi (comportement natif) et l'état suit les sorties
 * faites par le navigateur lui-même.
 */
export function FullscreenButton({
  variant = "label",
  className,
}: {
  variant?: "label" | "icon";
  className?: string;
}) {
  const [available] = useState(fullscreenAvailable);
  const [refused, setRefused] = useState(false);
  const [active, setActive] = useState(fullscreenActive);
  // La demande de plein écran est asynchrone : si l'écran public se
  // referme avant sa réponse, le refus ne doit pas rappeler
  // setRefused sur un bouton démonté.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    const sync = () => setActive(fullscreenActive());
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    sync();
    return () => {
      mountedRef.current = false;
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);
  if (!available || refused) return null;
  const toggle = () => {
    const doc = document as FullscreenDocument;
    const el = document.documentElement as FullscreenElement;
    try {
      if (fullscreenActive()) {
        const result = doc.exitFullscreen
          ? (doc.exitFullscreen() as Promise<void> | undefined)
          : (doc.webkitExitFullscreen?.(), undefined);
        result?.catch(() => {});
      } else if (el.requestFullscreen) {
        const result = el.requestFullscreen() as Promise<void> | undefined;
        result?.catch(() => { if (mountedRef.current) setRefused(true); });
      } else {
        el.webkitRequestFullscreen?.();
      }
    } catch {
      setRefused(true);
    }
  };
  const label = active ? "Quitter le plein écran" : "Plein écran";
  const Icon = active ? Minimize : Maximize;
  if (variant === "icon") {
    return (
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={toggle}
        className={`flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#ece1c6]/25 bg-black/60 p-2 text-[#ece1c6] backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${className ?? ""}`}
      >
        <Icon size={16} aria-hidden />
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={toggle}
      className={`flex items-center gap-2 rounded-full border border-[#c9a24b]/40 bg-black/60 px-4 py-2.5 text-sm text-[#ece1c6]/90 backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${className ?? ""}`}
    >
      <Icon size={16} aria-hidden />
      {label}
    </button>
  );
}

/* Orientation de l'écran public, au choix du narrateur : « Paysage »
   ou « Portrait », quel que soit le sens dans lequel l'appareil est
   tenu. L'API d'orientation du navigateur est inutilisable ici
   (plein écran exigé sur Android, absente sur iPhone) : quand le sens
   choisi ne correspond pas à celui de l'écran, la surface publique
   pivote d'un quart de tour en CSS, dimensions échangées — le décor,
   les plaques et les touches suivent, les boutons du coin (plein
   écran, retour, ce bouton) restent dans le sens de l'appareil pour
   rester lisibles et touchables. Le choix est retenu sur l'appareil,
   TV comprise : la télécommande bascule comme le doigt. */
export type ProjectionOrientation = "paysage" | "portrait";

const ORIENTATION_KEY = "loup-garou-projection-orientation";

function storedOrientation(): ProjectionOrientation | null {
  try {
    const raw = window.localStorage.getItem(ORIENTATION_KEY);
    return raw === "paysage" || raw === "portrait" ? raw : null;
  } catch {
    return null;
  }
}

function viewportIsPortrait(): boolean {
  return window.matchMedia("(orientation: portrait)").matches;
}

export function useProjectionOrientation(): {
  orientation: ProjectionOrientation;
  toggleOrientation: () => void;
  rotated: boolean;
} {
  const [orientation, setOrientation] = useState<ProjectionOrientation>(
    () => storedOrientation() ?? (viewportIsPortrait() ? "portrait" : "paysage"),
  );
  const [viewportPortrait, setViewportPortrait] = useState(viewportIsPortrait);
  useEffect(() => {
    const query = window.matchMedia("(orientation: portrait)");
    const sync = () => setViewportPortrait(query.matches);
    query.addEventListener("change", sync);
    sync();
    return () => query.removeEventListener("change", sync);
  }, []);
  const toggleOrientation = () => {
    setOrientation((prev) => {
      const next: ProjectionOrientation = prev === "paysage" ? "portrait" : "paysage";
      try {
        window.localStorage.setItem(ORIENTATION_KEY, next);
      } catch {
        // Stockage refusé : le choix vaut pour cette session.
      }
      return next;
    });
  };
  // Pivot seulement quand le sens choisi diffère de celui de l'écran :
  // tourner physiquement l'appareil dans le sens choisi déplie la
  // surface toute seule, sans toucher au bouton.
  const rotated = (orientation === "paysage") === viewportPortrait;
  return { orientation, toggleOrientation, rotated };
}

/** La surface publique, pivotée d'un quart de tour quand l'orientation
 *  choisie ne correspond pas à celle de l'écran. Le transform fait de
 *  ce cadre le repère des enfants en `fixed inset-0` (projection,
 *  table, écran en pause, placement des joueurs) : ils remplissent le
 *  cadre pivoté, pas l'écran physique. */
export function OrientedPublicScreen({ rotated, children }: { rotated: boolean; children: ReactNode }) {
  if (!rotated) return <>{children}</>;
  return (
    <div className="fixed left-1/2 top-1/2 z-0 h-[100dvw] w-[100dvh] origin-center -translate-x-1/2 -translate-y-1/2 rotate-90 overflow-hidden bg-black">
      {children}
    </div>
  );
}

/** Bascule paysage / portrait de la projection, dans le coin de
 *  l'écran public, à côté du plein écran — pastille étiquetée sur la
 *  projection classique et l'écran collectif, simple icône sur la
 *  table. L'étiquette dit le sens vers lequel on bascule. */
export function OrientationButton({
  orientation,
  onToggle,
  variant = "label",
  className,
}: {
  orientation: ProjectionOrientation;
  onToggle: () => void;
  variant?: "label" | "icon";
  className?: string;
}) {
  const next: ProjectionOrientation = orientation === "paysage" ? "portrait" : "paysage";
  const label = next === "paysage" ? "Paysage" : "Portrait";
  const Icon = next === "paysage" ? RectangleHorizontal : RectangleVertical;
  if (variant === "icon") {
    return (
      <button
        type="button"
        aria-label={`Passer la projection en ${next}`}
        title={`Projection en ${next}`}
        onClick={onToggle}
        className={`flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#ece1c6]/25 bg-black/60 p-2 text-[#ece1c6] backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${className ?? ""}`}
      >
        <Icon size={16} aria-hidden />
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-label={`Passer la projection en ${next}`}
      title={`Projection en ${next}`}
      onClick={onToggle}
      className={`flex items-center gap-2 rounded-full border border-[#c9a24b]/40 bg-black/60 px-4 py-2.5 text-sm text-[#ece1c6]/90 backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${className ?? ""}`}
    >
      <Icon size={16} aria-hidden />
      {label}
    </button>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  guarded,
  autoFocus,
  ariaLabel,
  id,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  guarded?: boolean;
  autoFocus?: boolean;
  ariaLabel?: string;
  id?: string;
}) {
  return (
    <button
      type="button"
      id={id}
      aria-label={ariaLabel}
      data-advance-guard={guarded ? "" : undefined}
      autoFocus={autoFocus}
      onClick={() => {
        if (guarded && !claimAdvance()) return;
        onClick();
      }}
      disabled={disabled}
      className="btn-primary font-sc w-full rounded-xl px-5 py-3.5 text-[17px] transition enabled:active:scale-[0.98] disabled:cursor-not-allowed"
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  disabled,
  danger,
  className,
  guarded,
  ariaLabel,
  id,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  className?: string;
  guarded?: boolean;
  ariaLabel?: string;
  id?: string;
}) {
  return (
    <button
      type="button"
      id={id}
      aria-label={ariaLabel}
      data-advance-guard={guarded ? "" : undefined}
      onClick={() => {
        if (guarded && !claimAdvance()) return;
        onClick();
      }}
      disabled={disabled}
      className={`btn-ghost rounded-xl px-4 py-2.5 text-sm font-medium transition enabled:active:scale-[0.97] disabled:opacity-40 ${
        danger ? "border-[#6e2a22] text-[#e8a49b]" : "text-[var(--text)]"
      } ${className ?? ""}`}
    >
      {children}
    </button>
  );
}

/**
 * Un prénom tel qu'il sera enregistré : espaces de bord retirés et
 * espaces intérieurs réduits à un seul, pour que « Jean  Luc »,
 * « jean luc » et « Jean Luc » soient reconnus comme le même prénom
 * partout où on renomme (préparation, distribution, fin de partie).
 *
 * La normalisation et la clé de comparaison vivent dans search.ts
 * (normalizePlayerName / playerNameKey, ré-exportées ci-dessus) :
 * invisibles retirés hors séquences emoji, accents dépliés et
 * confusables fondus dans la clé, pour qu'aucun quasi-doublon visuel
 * ne cohabite sur deux boutons identiques à l'œil.
 */
/**
 * Modifier les prénoms des joueurs — proposé à la distribution des
 * cartes, en pleine partie (panneau Joueurs du narrateur) et en fin de
 * partie (avant de recommencer). Les prénoms se corrigent en brouillon
 * puis se valident d'un coup : aucun prénom vide, aucun doublon, et
 * rien n'est enregistré tant que le narrateur n'a pas validé. Les
 * joueurs gardent leur place, leur maison sur la table, leur carte,
 * leurs amoureux et la couronne ; la correction est journalisée et
 * l'annonce en cours suit le nouveau prénom (voir applyPlayerRenames).
 */
export function PlayerNamesEditor({
  game,
  save,
  onDone,
  seatOrder = false,
}: {
  game: GameState;
  save: (next: GameState) => void;
  onDone: () => void;
  /** Flèches d'ordre assis dans chaque ligne (attribution, élection du
   *  Maire : là où aucun autre écran ne les propose sans quitter le
   *  fil). Les brouillons de prénoms suivent par identifiant, un
   *  échange de places ne les perd pas. */
  seatOrder?: boolean;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(game.players.map((p) => [p.id, p.name])),
  );
  const [error, setError] = useState("");
  // Champs en erreur (vides ou doublons) : marqués aria-invalid,
  // reliés au message, et le focus va au premier d'entre eux.
  const [errorIds, setErrorIds] = useState<ReadonlySet<string>>(new Set());
  const listRef = useRef<HTMLUListElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  // Focus à l'ouverture sur le titre (le lecteur d'écran annonce
  // l'éditeur, le clavier part du haut), retour au bouton d'ouverture
  // à la fermeture au lieu de retomber sur le corps de la page.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  const failValidation = (message: string, ids: string[]) => {
    setError(message);
    setErrorIds(new Set(ids));
    const firstIndex = game.players.findIndex((p) => ids.includes(p.id));
    const input = listRef.current?.querySelectorAll("input")[firstIndex];
    input?.focus();
    input?.select();
  };

  const validate = () => {
    const names = game.players.map((p) => normalizePlayerName(drafts[p.id] ?? ""));
    const emptyIds = game.players.filter((_, i) => (names[i] ?? "").length === 0).map((p) => p.id);
    if (emptyIds.length > 0) {
      failValidation("Chaque joueur doit garder un prénom : l’un des champs est vide.", emptyIds);
      return;
    }
    const seen = new Map<string, string>();
    for (let i = 0; i < names.length; i++) {
      const n = names[i] ?? "";
      const key = playerNameKey(n);
      const firstId = seen.get(key);
      if (firstId) {
        const dupId = game.players[i]?.id;
        failValidation(
          `« ${n} » est déjà dans la liste : deux joueurs ne peuvent pas porter le même prénom.`,
          dupId ? [firstId, dupId] : [firstId],
        );
        return;
      }
      const id = game.players[i]?.id;
      if (id) seen.set(key, id);
    }
    setError("");
    setErrorIds(new Set());
    // L'éditeur se referme et la page se resserre : armer le garde pour
    // que le second toucher d'un double-toucher ne tombe pas sur le
    // bouton d'avancement remonté à cet endroit.
    armAdvanceGuard();
    // Renommage par le helper du moteur : journal de la correction dès
    // que les cartes sont distribuées, annonce projetée / révélation
    // du vote / cause de mort resynchronisées sur le nouveau prénom,
    // historique du journal intact.
    save(
      applyPlayerRenames(
        game,
        game.players.map((p, i) => ({ id: p.id, name: names[i] ?? p.name })),
      ),
    );
    onDone();
  };

  return (
    <section className="panel texture-grain p-5" aria-label="Modifier les prénoms des joueurs">
      <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">Les joueurs</p>
      <h3 ref={titleRef} tabIndex={-1} className="font-display mt-0.5 text-[21px] leading-tight outline-none">
        {seatOrder ? "Modifier les prénoms et les places" : "Modifier les prénoms"}
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        Corrige les prénoms, puis valide : chacun garde sa carte et ses liens. La correction est
        notée au journal ; les anciennes entrées gardent l’ancien prénom.
        {seatOrder &&
          " Les flèches corrigent l’ordre assis (voisins de l’ours, trio du Renard, premier loup à gauche du Chevalier et ellipse de la table suivent ; les maisons déjà placées à la main restent attachées à leur joueur)."}
      </p>
      <ul ref={listRef} className="mt-3 divide-y divide-[var(--border)]">
        {game.players.map((p, i) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 py-1.5">
            <span className="w-6 shrink-0 text-center text-sm text-[var(--dim)]">{i + 1}</span>
            <input
              aria-label={`Prénom du joueur ${i + 1} (actuellement ${p.name})`}
              aria-invalid={errorIds.has(p.id) || undefined}
              aria-describedby={errorIds.has(p.id) ? "names-editor-error" : undefined}
              value={drafts[p.id] ?? ""}
              maxLength={40}
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              enterKeyHint={i < game.players.length - 1 ? "next" : "done"}
              onChange={(e) => {
                setDrafts((d) => ({ ...d, [p.id]: truncateUtf16(e.target.value, 40) }));
                if (errorIds.has(p.id)) {
                  setErrorIds((prev) => {
                    const next = new Set(prev);
                    next.delete(p.id);
                    return next;
                  });
                }
              }}
              onKeyDown={(e) => {
                // Entrée enchaîne sur le prénom suivant sans refermer
                // le clavier ; sur le dernier, elle valide la liste.
                if (e.key !== "Enter") return;
                e.preventDefault();
                const inputs = listRef.current?.querySelectorAll("input");
                const next = inputs?.[i + 1];
                if (next) next.focus();
                else validate();
              }}
              className={`min-w-[8rem] flex-1 rounded-lg border bg-[var(--surface-2)] px-3 py-2 text-[var(--text)] ${errorIds.has(p.id) ? "border-[#a83226]" : "border-[var(--border)]"}`}
            />
            {seatOrder && (
              <span className="ml-auto shrink-0">
                <SeatOrderButtons game={game} player={p} index={i} save={save} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p id="names-editor-error" role="alert" className="mt-2.5 text-sm text-[#e88a80]">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <GhostButton onClick={onDone}>Annuler</GhostButton>
        <div className="flex-1">
          <PrimaryButton onClick={validate}>Valider les prénoms</PrimaryButton>
        </div>
      </div>
    </section>
  );
}

/**
 * Flèches de correction de l'ordre assis : échangent le joueur avec
 * son voisin dans la liste (voir movePlayerSeat). Proposées à la
 * préparation et dans le panneau Joueurs du narrateur — jamais sur
 * une surface publique. Cibles de 44 px, extrémités désactivées.
 */
export function SeatOrderButtons({
  game,
  player,
  index,
  save,
}: {
  game: GameState;
  player: Player;
  index: number;
  save: (next: GameState) => void;
}) {
  const buttonClass =
    "flex min-w-11 shrink-0 items-center justify-center rounded-lg px-1 py-1.5 text-[var(--dim)] transition hover:text-[var(--accent-hi)] disabled:opacity-25";
  return (
    <span className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label={`Monter ${player.name} dans l’ordre des places`}
        title={`Monter ${player.name} dans l’ordre des places`}
        disabled={index <= 0}
        onClick={() => save(movePlayerSeat(game, player.id, -1))}
        className={buttonClass}
      >
        <ChevronUp size={18} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`Descendre ${player.name} dans l’ordre des places`}
        title={`Descendre ${player.name} dans l’ordre des places`}
        disabled={index >= game.players.length - 1}
        onClick={() => save(movePlayerSeat(game, player.id, 1))}
        className={buttonClass}
      >
        <ChevronDown size={18} aria-hidden />
      </button>
    </span>
  );
}

export function PlayerChip({ player, showRole }: { player: Player; showRole?: boolean }) {
  const role = roleOf(player);
  return (
    <span
      className={`inline-flex max-w-full items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm ${
        player.alive
          ? "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]"
          : "border-transparent bg-black/30 text-[var(--dim)]"
      }`}
    >
      <RoleMedallion roleId={player.roleId} camp={role?.camp ?? "village"} size="sm" dimmed={!player.alive} />
      <span className={`min-w-0 [overflow-wrap:anywhere] ${player.alive ? "" : "line-through"}`}>{player.name}</span>
      {player.isMayor && <Crown size={14} className="text-[var(--accent-hi)]" aria-label="Maire" />}
      {player.loverId && <Heart size={13} className="fill-[#c05a7a] text-[#c05a7a]" aria-label="Amoureux" />}
      {showRole && role && <span className="text-[var(--dim)] no-underline">· {role.name}</span>}
    </span>
  );
}

/** Tap-to-select list of players. `selectedId` highlights the current choice. */
export function PlayerPicker({
  game,
  selectedId,
  onPick,
  aliveOnly = true,
  excludeId,
  excludeIds,
  label,
}: {
  game: GameState;
  selectedId: string | null;
  onPick: (id: string | null) => void;
  aliveOnly?: boolean;
  excludeId?: string;
  excludeIds?: string[];
  label: string;
}) {
  const candidates = game.players.filter(
    (p) => (!aliveOnly || p.alive) && p.id !== excludeId && !(excludeIds ?? []).includes(p.id),
  );
  // Un seul arrêt Tab pour la grille de prénoms, flèches ensuite :
  // à 47 joueurs, chaque tour de nuit demandait sinon 47 Tab.
  const rovingRef = useRovingTabIndex<HTMLDivElement>("button");
  return (
    <div>
      <p className="font-sc mb-2.5 text-[13px] uppercase text-[var(--dim)]">{label}</p>
      <div ref={rovingRef} className="flex flex-wrap gap-2">
        {candidates.map((p) => {
          const role = roleOf(p);
          const selected = p.id === selectedId;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onPick(selected ? null : p.id)}
              className={`flex min-h-[3.25rem] max-w-full items-center gap-2.5 rounded-full border py-1.5 pl-1.5 pr-4 text-left transition active:scale-[0.97] ${
                selected
                  ? "border-[var(--accent)] bg-[#2b2110] font-semibold text-[#ffe9ad] shadow-[0_0_0_1px_var(--accent),0_8px_20px_-8px_rgba(201,162,75,0.6)]"
                  : "border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]"
              }`}
            >
              <RoleMedallion roleId={p.roleId} camp={role?.camp ?? "village"} size="sm" selected={selected} dimmed={!p.alive} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {p.name}
                {p.isMayor && <Crown size={13} className="ml-1.5 inline text-[var(--accent-hi)]" aria-label="Maire" />}
                {!p.alive && <span className="ml-1.5 text-xs opacity-70">(éliminé)</span>}
              </span>
            </button>
          );
        })}
        {candidates.length === 0 && <p className="text-sm text-[var(--dim)]">Aucun joueur disponible.</p>}
      </div>
    </div>
  );
}

/** A chapter of the story: ornamented heading, then the narrator's call in italics. */
export function StepCard({
  kicker,
  title,
  call,
  children,
}: {
  kicker?: string;
  title: string;
  call?: string;
  children?: ReactNode;
}) {
  return (
    <section className="panel texture-grain p-5 sm:p-6">
      {kicker && (
        <div className="flex items-center gap-3">
          <span aria-hidden className="h-px w-6 bg-[#c9a24b]/50" />
          <p className="font-sc text-[12.5px] uppercase text-[var(--accent-hi)]">{kicker}</p>
        </div>
      )}
      <h2 className={`font-display text-[27px] leading-[1.15] text-[var(--parchment)] ${kicker ? "mt-2" : ""}`}>{title}</h2>
      {call && (
        <p className="font-display mt-2.5 text-[17.5px] italic leading-snug text-[#d9cfb2]">
          <span aria-hidden className="mr-1 text-[var(--accent)]">«&nbsp;</span>
          {call}
          <span aria-hidden className="ml-1 text-[var(--accent)]">&nbsp;»</span>
        </p>
      )}
      {children && (
        <>
          <OrnamentRule className="my-4 opacity-70" />
          <div className="space-y-4">{children}</div>
        </>
      )}
    </section>
  );
}
