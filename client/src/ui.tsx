// Shared narrator UI pieces: player chips, pickers, buttons, chapter cards.

import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Crown, Heart, Maximize, Minimize } from "lucide-react";
import type { GameState, Player } from "./game";
import { roleOf } from "./game";
import { OrnamentRule, RoleMedallion } from "./icons";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";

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
  useEffect(() => {
    const sync = () => setActive(fullscreenActive());
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    sync();
    return () => {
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
        result?.catch(() => setRefused(true));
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
        className={`flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#ece1c6]/20 bg-black/35 p-2 text-[#ece1c6]/75 backdrop-blur transition hover:bg-black/60 hover:text-[#ece1c6] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${className ?? ""}`}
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

export function PrimaryButton({
  children,
  onClick,
  disabled,
  guarded,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  guarded?: boolean;
}) {
  return (
    <button
      type="button"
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
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  className?: string;
  guarded?: boolean;
}) {
  return (
    <button
      type="button"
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
 */
export function normalizePlayerName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/** Clé de comparaison des prénoms : normalisée et sans casse. */
export function playerNameKey(raw: string): string {
  return normalizePlayerName(raw).toLowerCase();
}

/**
 * Modifier les prénoms des joueurs — proposé en fin de partie (avant de
 * recommencer) et à la distribution des cartes. Les prénoms se
 * corrigent en brouillon puis se valident d'un coup : aucun prénom
 * vide, aucun doublon, et rien n'est enregistré tant que le narrateur
 * n'a pas validé. Les joueurs gardent leur place, leur maison sur la
 * table et (à la distribution) la carte déjà attribuée.
 */
export function PlayerNamesEditor({
  game,
  save,
  onDone,
}: {
  game: GameState;
  save: (next: GameState) => void;
  onDone: () => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(game.players.map((p) => [p.id, p.name])),
  );
  const [error, setError] = useState("");
  const listRef = useRef<HTMLUListElement | null>(null);

  const validate = () => {
    const names = game.players.map((p) => normalizePlayerName(drafts[p.id] ?? ""));
    if (names.some((n) => n.length === 0)) {
      setError("Chaque joueur doit garder un prénom : l'un des champs est vide.");
      return;
    }
    const seen = new Set<string>();
    for (const n of names) {
      const key = playerNameKey(n);
      if (seen.has(key)) {
        setError(`« ${n} » est déjà dans la liste : deux joueurs ne peuvent pas porter le même prénom.`);
        return;
      }
      seen.add(key);
    }
    setError("");
    // L'éditeur se referme et la page se resserre : armer le garde pour
    // que le second toucher d'un double-toucher ne tombe pas sur le
    // bouton d'avancement remonté à cet endroit.
    armAdvanceGuard();
    save({
      ...game,
      players: game.players.map((p, i) => ({ ...p, name: names[i] ?? p.name })),
    });
    onDone();
  };

  return (
    <section className="panel texture-grain p-5" aria-label="Modifier les prénoms des joueurs">
      <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">Les joueurs</p>
      <h3 className="font-display mt-0.5 text-[21px] leading-tight">Modifier les prénoms</h3>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        Corrige les prénoms, puis valide : chacun garde sa place autour de la table.
      </p>
      <ul ref={listRef} className="mt-3 divide-y divide-[var(--border)]">
        {game.players.map((p, i) => (
          <li key={p.id} className="flex items-center gap-2 py-1.5">
            <span className="w-6 shrink-0 text-center text-sm text-[var(--dim)]">{i + 1}</span>
            <input
              aria-label={`Prénom du joueur ${i + 1} (actuellement ${p.name})`}
              value={drafts[p.id] ?? ""}
              maxLength={40}
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              enterKeyHint={i < game.players.length - 1 ? "next" : "done"}
              onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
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
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-[var(--text)]"
            />
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2.5 text-sm text-[#e88a80]">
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
  return (
    <div>
      <p className="font-sc mb-2.5 text-[13px] uppercase text-[var(--dim)]">{label}</p>
      <div className="flex flex-wrap gap-2">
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
  kicker: string;
  title: string;
  call?: string;
  children?: ReactNode;
}) {
  return (
    <section className="panel texture-grain p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span aria-hidden className="h-px w-6 bg-[#c9a24b]/50" />
        <p className="font-sc text-[12.5px] uppercase text-[var(--accent-hi)]">{kicker}</p>
      </div>
      <h2 className="font-display mt-2 text-[27px] leading-[1.15] text-[var(--parchment)]">{title}</h2>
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
