// Loup-Garou Immersif — the narrator's phone is the control center; the
// projection view is the collective screen. Both read the same saved game.

import { memo, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
ArrowLeft,
BookOpenText,
Clapperboard,
Crown,
Delete,
Drama,
Lock,
MonitorSmartphone,
Moon,
MoonStar,
Projector,
ScrollText,
Search,
Sun,
Trash2,
Users,
Volume2,
Vote,
} from "lucide-react";
import type { GameState } from "./game";
import { ROLES, aliveCounts, boundGameState, journal, newGameState, nightSteps, sanitizeGameState, voteInstanceKey } from "./game";
import { api, type ApiResponse } from "./api";
import { spaceTarget } from "./spaceTarget";
import { AssignRoles, MayorElection, SetupPlayers, SetupRoles } from "./Setup";
import {
DawnScreen,
DayDebateScreen,
DayVoteScreen,
GameOverScreen,
HunterShotScreen,
MayorSuccessionScreen,
NightScreen,
} from "./Play";
import { JournalPanel, PlayersPanel, ProjectionPanel, SoundsPanel, type PinPatch } from "./Panels";
import { matchesSearch } from "./search";
import { NarratorScriptPage } from "./NarratorScript";
import { Projection } from "./Projection";
import { TableProjection } from "./TableVillage";
import {
  clearPinFailures,
  getCollectiveLockGameId,
  getScreenPin,
  pinLockRemainingMs,
  recordPinFailure,
  setCollectiveLockGameId,
  setScreenPin,
} from "./screenLock";
import { useWakeLock } from "./wakeLock";
import { MAX_SAVE_RETRIES, saveRetryDelayMs } from "./saveRetry";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";
import { FullscreenButton, PrimaryButton, useFocusRescue, useLiveAnnouncement, useModalDialog } from "./ui";
import { CampTag, OrnamentRule, RoleMedallion, RolePortrait } from "./icons";
import villageNight from "./assets/village-night.jpg";

type View = "home" | "narrator" | "projection" | "collective" | "rules" | "characters" | "script";
type Tab = "partie" | "joueurs" | "projection" | "sons" | "journal";

const TABS: { id: Tab; label: string; Icon: typeof MoonStar }[] = [
  { id: "partie", label: "Partie", Icon: MoonStar },
  { id: "joueurs", label: "Joueurs", Icon: Drama },
  { id: "projection", label: "Projection", Icon: Clapperboard },
  { id: "sons", label: "Sons", Icon: Volume2 },
  { id: "journal", label: "Journal", Icon: BookOpenText },
];

type GameSummary = ApiResponse<typeof api, "listGames">["games"][number];

/** Écrans collectifs mémoïsés sur l'identité de l'état : le sondage de
 *  2 secondes ne re-rend plus tout le village projeté quand rien n'a
 *  changé (voir le cache de contenu dans App). La fonction `save` est
 *  volontairement hors comparaison : elle ne lit que des refs et
 *  l'identifiant de partie, déjà comparé. */
const MemoProjection = memo(
  Projection,
  (a, b) => a.game === b.game && a.gameId === b.gameId,
);
const MemoTableProjection = memo(
  TableProjection,
  (a, b) => a.game === b.game && a.initialPlacing === b.initialPlacing,
);

/**
 * Dernière modification d'une partie au registre : jour, mois et heure —
 * trois « Partie du 12 décembre » le même jour ne se distinguent qu'à
 * l'heure (« 12 déc. · 21:27 »). L'année s'ajoute quand elle diffère de
 * l'année en cours.
 */
function formatGameUpdatedAt(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const date = d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" as const } : {}),
  });
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return `${date} · ${time}`;
}

function phaseLabel(game: GameState): string {
  switch (game.phase) {
    case "setup_players": return "Préparation · Joueurs";
    case "setup_roles": return "Préparation · Personnages";
    case "assign": return "Préparation · Attribution";
    case "mayor_election": return `Jour ${game.round} · Élection du Maire`;
    case "night": {
      const step = nightSteps(game)[game.nightStepIndex];
      return `Nuit ${game.round}${step ? ` · ${step.title}` : ""}`;
    }
    case "dawn": return `Jour ${game.round} · Aube`;
    case "day_debate": return `Jour ${game.round} · Débats`;
    case "day_vote": return `Jour ${game.round} · Vote`;
    case "hunter_shot": return "Le Chasseur tire";
    case "mayor_succession": return "Succession du Maire";
    case "game_over": return "Partie terminée";
  }
}

export function App() {
  const queryClient = useQueryClient();
  const [view, setView] = useState<View>(spaceTarget === "tv" ? "projection" : "home");
  // The narrator script opens from the home page and from inside a game;
  // remember where to return so consulting it mid-game loses nothing.
  const [scriptReturn, setScriptReturn] = useState<"home" | "narrator">("home");
  const [tab, setTab] = useState<Tab>("partie");
  const [gameId, setGameId] = useState<number | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [saveError, setSaveError] = useState("");
  // Un enregistrement a échoué et l'état local n'a pas encore atteint le
  // serveur : le bandeau d'erreur propose alors « Réessayer maintenant »
  // en plus de la reprise automatique (voir enqueueSave).
  const [canRetrySave, setCanRetrySave] = useState(false);
  // Une sauvegarde est en cours, en échec ou en reprise automatique :
  // fermer ou recharger l'onglet perdrait le dernier état, le
  // navigateur doit avertir (beforeunload, plus bas). Faux en usage
  // normal, quand tout est enregistré — aucun avertissement parasite.
  const [saveGuardActive, setSaveGuardActive] = useState(false);

  // Écran maintenu allumé tant qu'une partie est ouverte sur un écran de
  // jeu — narrateur, projection, table, écran collectif, et le texte du
  // narrateur consulté en pleine partie. À l'accueil, dans les règles et
  // les personnages, la veille normale reprend ses droits. Échec
  // silencieux si l'appareil ne connaît pas le Wake Lock.
  useWakeLock(
    view === "narrator" ||
      view === "projection" ||
      view === "collective" ||
      (view === "script" && scriptReturn === "narrator"),
  );

  // Every screen follows the saved state: the projection polls fast, the
  // narrator's phone and the collective screen poll too, so a turn played
  // on one screen appears on the others instead of leaving them stale
  // (a stale screen's save is refused by the server — see enqueueSave).
  const projectionQuery = useQuery({
    queryKey: ["game", gameId],
    queryFn: () => (gameId ? api.getGame({ id: gameId }) : Promise.resolve({ game: null })),
    enabled: gameId !== null && (view === "projection" || view === "narrator" || view === "collective"),
    refetchInterval:
      view === "projection" ? 2000 : view === "narrator" || view === "collective" ? 2500 : false,
  });

  // A projection screen opened before (or without) picking a game attaches
  // itself to the most recent one, so the projector never sits on the title
  // scene while the narrator is already playing. It also keeps following:
  // if the narrator starts a NEW game while this screen is open, the screen
  // leaves the old one and attaches to the new story instead of staying
  // frozen on the finished game.
  const gamesPollQuery = useQuery({
    queryKey: ["games"],
    queryFn: () => api.listGames({}),
    enabled: view === "projection",
    refetchInterval: view === "projection" ? 3000 : false,
  });
  useEffect(() => {
    if (view !== "projection") return;
    const list = gamesPollQuery.data?.games;
    if (!list || list.length === 0) return;
    const latest = list[0];
    if (!latest) return;
    if (gameId === null) {
      setGameId(latest.id);
      return;
    }
    const attached = list.find((g) => g.id === gameId);
    if (!attached) {
      // The attached game was deleted: fall back to the most recent one.
      setGameId(latest.id);
      setGame(null);
      return;
    }
    // The list is ordered by last update: a different, newer-created game
    // at the top means the narrator has moved on to a new story.
    if (latest.id !== gameId && latest.id > gameId) {
      setGameId(latest.id);
      setGame(null);
    }
  }, [view, gameId, gamesPollQuery.data]);

  /* --------------------------------------- single-device collective screen
     The phone itself becomes the public screen; coming back to the secret
     narrator views requires the narrator's 4-digit code (device-local). */
  type PinFlow = {
    // enter: first code creation before turning the phone to the players;
    // exit: back from the collective screen to the narrator views;
    // home: unlock the locked home after a reload/close;
    // reset: redefine a forgotten code, only once the locked game is
    // finished or gone (its secrets are revealed anyway).
    purpose: "enter" | "exit" | "home" | "reset";
    stage: "create" | "confirm" | "unlock";
    firstPin?: string;
    error?: string;
    attempt: number;
  };
  const [pinFlow, setPinFlow] = useState<PinFlow | null>(null);
  // The collective lock, mirrored in React state so the locked home
  // appears/disappears without a reload when it is set or cleared.
  const [collectiveLockId, setCollectiveLockId] = useState<number | null>(() =>
    getCollectiveLockGameId(),
  );
  const updateCollectiveLock = (id: number | null) => {
    setCollectiveLockGameId(id);
    setCollectiveLockId(id);
  };

  // Entering the collective screen is remembered on this device: if the
  // app is closed and reopened, it lands on a locked home (resume this
  // collective screen, or type the code) — the other games, their
  // deletion and the code settings stay behind the code.
  const enterCollective = () => {
    if (gameId) updateCollectiveLock(gameId);
    setView("collective");
  };

  // Reverrouillage automatique : en mode un seul appareil, si
  // l'application passe en arrière-plan (écran éteint, appel, changement
  // d'application) pendant que les écrans secrets du narrateur sont
  // ouverts, le téléphone revient face aux joueurs sur l'écran
  // collectif — rouvrir les secrets redemandera le code, comme si le
  // narrateur avait lui-même basculé. Sans code défini, rien à verrouiller.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") return;
      const secretOpen =
        view === "narrator" || (view === "script" && scriptReturn === "narrator");
      if (!secretOpen || !gameId || game?.options.displayMode !== "appareil_unique") return;
      if (!getScreenPin()) return;
      updateCollectiveLock(gameId);
      setView("collective");
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
    // updateCollectiveLock ne lit que des setters stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, scriptReturn, gameId, game?.options.displayMode]);

  // Voile au retour d'arrière-plan, hors mode un seul appareil : si le
  // téléphone passe en arrière-plan (appel, changement d'application,
  // écran éteint) alors qu'un secret est à l'écran — registre des
  // rôles, journal, attribution des cartes, tour de nuit en cours
  // (choix des loups, révélation de la Voyante…) — le secret ne doit
  // pas rester affiché tel quel pour quiconque reprend le téléphone.
  // Au retour, un voile discret demande un toucher pour réafficher ;
  // pas de code (le code reste celui de l'écran collectif), et aucun
  // voile si aucun secret n'était visible. En mode un seul appareil,
  // le reverrouillage ci-dessus prend déjà le relais. La révélation
  // de la Voyante sur la projection n'est pas concernée : elle vit
  // sur l'écran collectif, pas ici.
  const [secretVeil, setSecretVeil] = useState(false);
  const secretVisible =
    view === "narrator" &&
    game !== null &&
    game.options.displayMode !== "appareil_unique" &&
    pinFlow === null &&
    (tab === "joueurs" ||
      tab === "journal" ||
      (tab === "partie" && (game.phase === "assign" || game.phase === "night")));
  useEffect(() => {
    if (!secretVisible) return;
    const veil = () => {
      if (document.visibilityState === "hidden") setSecretVeil(true);
    };
    const veilOnHide = () => setSecretVeil(true);
    document.addEventListener("visibilitychange", veil);
    window.addEventListener("pagehide", veilOnHide);
    return () => {
      document.removeEventListener("visibilitychange", veil);
      window.removeEventListener("pagehide", veilOnHide);
    };
  }, [secretVisible]);

  // Annonce polie des changements d'étape, de phase et d'écran côté
  // narrateur (lecteur d'écran), et reprise du focus clavier quand le
  // bouton d'avancement vient de disparaître sous la touche Entrée.
  // La projection et l'écran collectif annoncent leur propre texte
  // public (voir Projection.tsx) ; la table a déjà son étiquette
  // d'étape en role=status. Aucun secret n'est annoncé ici au-delà du
  // titre d'étape déjà affiché en tête de l'écran du narrateur.
  const lockedHome = view === "home" && collectiveLockId !== null && getScreenPin() !== null;
  useLiveAnnouncement(
    view === "narrator" && game
      ? tab === "partie"
        ? phaseLabel(game)
        : `${TABS.find((t) => t.id === tab)?.label ?? tab} · ${phaseLabel(game)}`
      : lockedHome
        ? "Écran collectif verrouillé"
        : view === "home"
          ? "Accueil · Loup-Garou Immersif"
          : view === "rules"
            ? "Règles du jeu"
            : view === "characters"
              ? "Personnages"
              : view === "script"
                ? "Texte du narrateur"
                : null,
  );
  useFocusRescue(
    `${view}:${tab}:${gameId ?? ""}:${game?.phase ?? ""}:${game?.round ?? ""}:${game?.nightStepIndex ?? ""}:${
      game?.phase === "day_vote"
        ? voteInstanceKey(game)
        : game?.phase === "hunter_shot"
          ? (game.pendingHunterId ?? "")
          : ""
    }`,
    () => {
      // Une fenêtre modale ouverte (code, voile) garde son focus.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return null;
      const headings = Array.from(document.querySelectorAll<HTMLElement>("main h1, main h2, h1"));
      for (const h of headings) {
        if (h.offsetParent !== null) return h;
      }
      return null;
    },
  );

  const requestCollective = () => {
    if (getScreenPin()) {
      enterCollective();
    } else {
      // First time: the narrator chooses the code before the phone can be
      // turned toward the players, so they can always get back in.
      setPinFlow({ purpose: "enter", stage: "create", attempt: 0 });
    }
  };

  const handlePinComplete = (pin: string) => {
    if (!pinFlow) return;
    if (pinFlow.stage === "create") {
      setPinFlow({ ...pinFlow, stage: "confirm", firstPin: pin, error: undefined, attempt: pinFlow.attempt + 1 });
      return;
    }
    if (pinFlow.stage === "confirm") {
      if (pin === pinFlow.firstPin) {
        setScreenPin(pin);
        clearPinFailures();
        setPinFlow(null);
        if (pinFlow.purpose === "reset") {
          updateCollectiveLock(null);
          setView("home");
        } else {
          enterCollective();
        }
      } else {
        setPinFlow({ purpose: pinFlow.purpose, stage: "create", attempt: pinFlow.attempt + 1, error: "Les deux codes ne correspondent pas — recommençons." });
      }
      return;
    }
    // unlock — essais limités : après trois codes faux, une attente
    // croissante s'applique, même après rechargement (voir screenLock).
    if (pinLockRemainingMs() > 0) {
      setPinFlow({ ...pinFlow, attempt: pinFlow.attempt + 1, error: "Trop de codes faux : attends la fin du délai avant de réessayer." });
      return;
    }
    if (pin === getScreenPin()) {
      clearPinFailures();
      setPinFlow(null);
      updateCollectiveLock(null);
      setView(pinFlow.purpose === "home" ? "home" : "narrator");
    } else {
      const waitMs = recordPinFailure();
      setPinFlow({
        ...pinFlow,
        attempt: pinFlow.attempt + 1,
        error:
          waitMs > 0
            ? `Code incorrect — les secrets du narrateur restent bien gardés. Nouvel essai possible dans ${Math.round(waitMs / 1000)} secondes.`
            : "Code incorrect — les secrets du narrateur restent bien gardés.",
      });
    }
  };



  const pinOverlay = pinFlow ? (
    <PinOverlay
      resetKey={`${pinFlow.stage}-${pinFlow.attempt}`}
      heading={
        pinFlow.stage === "create"
          ? "Choisis ton code de narrateur"
          : pinFlow.stage === "confirm"
            ? "Confirme ton code"
            : "Code du narrateur"
      }
      sub={
        pinFlow.stage === "create"
          ? "Quatre chiffres, connus de toi seul : il faudra les retaper pour quitter l'écran collectif et retrouver tes écrans secrets."
          : pinFlow.stage === "confirm"
            ? "Retape les mêmes quatre chiffres pour les valider."
            : "Entre ton code pour quitter l'écran collectif et retrouver l'interface du narrateur."
      }
      error={pinFlow.error}
      forgotHint={pinFlow.stage === "unlock"}
      onComplete={handlePinComplete}
      onCancel={() => setPinFlow(null)}
    />
  ) : null;

  /* --------------------------------- sauvegardes multi-écrans protégées
     Téléphone du narrateur, projection classique, table et écran
     collectif peuvent être ouverts en même temps sur la même partie.
     Chaque sauvegarde annonce la révision de l'état dont cet écran est
     parti ; le serveur refuse une sauvegarde périmée (un autre écran a
     fait avancer la partie entre-temps) au lieu d'écraser l'état le plus
     récent — pas de retour en arrière silencieux, pas de mort
     ressuscité, pas de potion réutilisable, pas de journal écrasé.
     L'écran refusé se resynchronise aussitôt sur l'état renvoyé et le
     dit au narrateur, qui refait son action si besoin. Les
     sauvegardes d'un même écran sont sérialisées : des touches rapides
     et rapprochées partent dans l'ordre, chacune sur la révision que
     la précédente vient de créer. */
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const pendingSavesRef = useRef(0);
  const lastRevisionRef = useRef(new Map<number, number>());
  const generationRef = useRef(new Map<number, number>());
  const dirtyRef = useRef(false);
  const gameIdRef = useRef<number | null>(null);
  useEffect(() => {
    gameIdRef.current = gameId;
  }, [gameId]);

  /* --------------------------- reprise après un échec d'enregistrement
     Si saveGame échoue (connexion coupée), l'état local est en avance
     sur le serveur. Sans reprise, si le narrateur ne fait plus aucune
     action — ou ferme l'application — le dernier état n'atteint jamais
     le serveur et les autres écrans restent sur l'ancien sans le
     savoir. On réessaie donc automatiquement, délai croissant et
     nombre d'essais borné (saveRetry.ts), en renvoyant l'état local
     complet le plus récent par le même canal protégé par révision :
     un refus de conflit pendant la reprise resynchronise comme
     d'habitude, jamais de forçage. Le retour de la connexion
     (événement `online`) et le bouton « Réessayer maintenant » du
     bandeau relancent un essai immédiat. */
  // Dernier état local de chaque partie pas encore confirmé par le
  // serveur : c'est lui que la reprise renvoie, jamais un instantané
  // périmé. Retiré dès qu'une sauvegarde de cet état (ou d'un plus
  // récent) est acceptée, ou dès qu'un conflit resynchronise l'écran.
  const unsavedStateRef = useRef(new Map<number, GameState>());
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptsRef = useRef(0);

  // Garde de fermeture : actif exactement quand un état local n'a pas
  // encore été confirmé par le serveur — sauvegarde en vol
  // (pendingSavesRef), en échec ou en reprise automatique
  // (unsavedStateRef, qui ne se vide qu'à l'acceptation ou à la
  // resynchronisation). Recalculé à chaque transition du canal de
  // sauvegarde, donc levé dès que la sauvegarde aboutit.
  function syncSaveGuard() {
    setSaveGuardActive(pendingSavesRef.current > 0 || unsavedStateRef.current.size > 0);
  }

  useEffect(() => {
    if (!saveGuardActive) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // Le texte affiché est celui du navigateur ; preventDefault +
      // returnValue suffisent à déclencher son avertissement.
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [saveGuardActive]);

  function cancelSaveRetry() {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }

  function scheduleSaveRetry(id: number) {
    cancelSaveRetry();
    if (!unsavedStateRef.current.has(id)) return;
    if (retryAttemptsRef.current >= MAX_SAVE_RETRIES) {
      // Reprise automatique épuisée : pas de boucle infinie. Le
      // bandeau reste, avec son bouton « Réessayer maintenant », et le
      // retour de la connexion relancera quand même un essai.
      if (gameIdRef.current === id || gameIdRef.current === null) {
        setSaveError(
          "L'enregistrement n'a toujours pas pu partir — vérifie ta connexion, la partie continue sur cet appareil. Touche « Réessayer maintenant » quand elle revient.",
        );
        setCanRetrySave(true);
      }
      return;
    }
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      const state = unsavedStateRef.current.get(id);
      if (!state) return;
      retryAttemptsRef.current += 1;
      enqueueSave(id, state, true);
    }, saveRetryDelayMs(retryAttemptsRef.current));
  }

  // Réessai immédiat, à la demande du narrateur ou au retour de la
  // connexion : renvoie l'état local le plus récent de chaque partie en
  // attente (en pratique une seule), compteur d'essais remis à zéro.
  function retryUnsavedNow() {
    for (const [id, state] of unsavedStateRef.current) {
      enqueueSave(id, state);
    }
  }

  useEffect(() => {
    const onOnline = () => retryUnsavedNow();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
    // retryUnsavedNow ne lit que des refs et des setters stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    },
    [],
  );

  function enqueueSave(id: number, rawNext: GameState, isRetry = false) {
    // Dernier garde-fou avant envoi : l'état est ramené dans les
    // bornes du schéma serveur (journal, annonces, textes…) pour
    // qu'une très longue partie ne fasse jamais échouer
    // l'enregistrement sur une limite de taille.
    const next = boundGameState(rawNext);
    const generation = generationRef.current.get(id) ?? 0;
    const capturedBase = next.revision ?? 0;
    unsavedStateRef.current.set(id, next);
    if (!isRetry) {
      // Action du narrateur : elle remplace la reprise en attente (son
      // propre échec éventuel en reprogrammera une) et repart d'un
      // compteur d'essais neuf — la borne ne s'applique qu'à partir du
      // moment où plus rien ne se passe sur cet écran.
      cancelSaveRetry();
      retryAttemptsRef.current = 0;
    }
    pendingSavesRef.current += 1;
    syncSaveGuard();
    const run = async () => {
      try {
        // Après un refus, les sauvegardes déjà en file partaient de
        // l'état périmé : elles sont abandonnées, l'écran a été
        // resynchronisé et le narrateur refait son action au propre.
        if ((generationRef.current.get(id) ?? 0) !== generation) return;
        const last = lastRevisionRef.current.get(id);
        // Touches rapprochées sur cet écran : l'état local porte encore
        // l'ancienne révision, mais notre propre sauvegarde précédente
        // vient de créer la suivante — c'est elle la base. Un état venu
        // d'un sondage plus récent (révision supérieure) garde la sienne.
        const baseRevision = last !== undefined && capturedBase <= last ? last : capturedBase;
        const result = await api.saveGame({ id, state: next, baseRevision });
        if (result.ok) {
          lastRevisionRef.current.set(id, result.revision);
          // Cet état est confirmé : si aucun état plus récent n'attend
          // derrière, la reprise n'a plus rien à renvoyer.
          if (unsavedStateRef.current.get(id) === next) {
            unsavedStateRef.current.delete(id);
            cancelSaveRetry();
            retryAttemptsRef.current = 0;
            if (gameIdRef.current === id || gameIdRef.current === null) {
              dirtyRef.current = false;
              setSaveError("");
              setCanRetrySave(false);
            }
          }
          void queryClient.invalidateQueries({ queryKey: ["game", id] });
        } else {
          generationRef.current.set(id, generation + 1);
          if (result.game) lastRevisionRef.current.set(id, result.game.revision);
          // Refus de conflit (ou partie supprimée) : ne jamais
          // réessayer l'état refusé, l'écran se resynchronise.
          unsavedStateRef.current.delete(id);
          cancelSaveRetry();
          retryAttemptsRef.current = 0;
          if (gameIdRef.current === id) {
            dirtyRef.current = false;
            setCanRetrySave(false);
            if (result.game) {
              setGame(result.game);
              queryClient.setQueryData(["game", id], { game: result.game });
              setSaveError(
                "Un autre écran a fait avancer la partie : cet écran s'est resynchronisé sur l'état le plus récent — refais ton action si besoin.",
              );
            } else {
              setSaveError("Cette partie n'est plus disponible : elle a été supprimée depuis un autre écran.");
              setGame(null);
              setGameId(null);
              setView("home");
            }
          }
        }
      } catch {
        // L'état local est en avance sur le serveur : le sondage ne
        // doit pas le remplacer tant qu'une sauvegarde n'a pas réussi.
        // La reprise automatique renverra l'état complet le plus
        // récent, même si le narrateur ne touche plus à rien.
        if (gameIdRef.current === id || gameIdRef.current === null) {
          dirtyRef.current = true;
          setSaveError(
            "L'enregistrement a échoué — vérifie ta connexion, la partie continue sur cet appareil. Nouvel essai automatique dans quelques instants.",
          );
          setCanRetrySave(true);
        }
        scheduleSaveRetry(id);
      } finally {
        pendingSavesRef.current -= 1;
        // Succès ou resynchronisation : l'état non confirmé a été
        // retiré ci-dessus, le garde tombe. Échec : il reste dans
        // unsavedStateRef le temps de la reprise, le garde tient.
        syncSaveGuard();
      }
    };
    saveChainRef.current = saveChainRef.current.then(run, run);
  }

  const save = (rawNext: GameState) => {
    if (!gameId) return;
    // L'écran affiche l'état borné, le même que celui enregistré :
    // pas de divergence silencieuse entre local et serveur.
    const next = boundGameState(rawNext);
    setGame(next);
    enqueueSave(gameId, next);
  };

  // The collective screen pilots the game too (turn-by-turn name buttons):
  // its choices go through the same protected save channel, applied
  // optimistically to the polled query so the screen reacts at once. If
  // the narrator's phone advanced the game (or pinned a gallery image)
  // after this screen's last poll, the save is refused and this screen
  // resynchronises instead of crushing that advance.
  const projectionSave = (rawNext: GameState) => {
    if (!gameId) return;
    const next = boundGameState(rawNext);
    queryClient.setQueryData(["game", gameId], { game: next });
    if (game) setGame(next);
    enqueueSave(gameId, next);
  };

  // Gallery pins, décor changes and caption publishing from the narrator's
  // Projection tab: the patch is applied onto the FRESHEST saved state
  // (re-read just before saving), never onto the phone's possibly stale
  // copy — a turn the projection screen just played is never rolled back
  // by pinning an image, and the pin lands on the current game.
  const pinSave = (patch: PinPatch) => {
    if (!gameId) return;
    const id = gameId;
    void (async () => {
      let base: GameState | null = game;
      try {
        const fresh = await api.getGame({ id });
        if (fresh.game) base = fresh.game;
      } catch {
        // Keep the phone's local copy as the base.
      }
      if (!base) return;
      const next: GameState = { ...sanitizeGameState(base).state, manualImage: patch.manualImage };
      if (patch.scene !== undefined) next.scene = patch.scene;
      if (patch.sceneText !== undefined) next.sceneText = patch.sceneText;
      if (patch.announcement !== undefined) next.announcement = patch.announcement;
      const bounded = boundGameState(next);
      setGame(bounded);
      enqueueSave(id, bounded);
    })();
  };

  // Resynchronisation du téléphone et de l'écran collectif : quand le
  // sondage rapporte une révision plus récente que l'état local (un tour
  // joué sur la projection ou la table, ou notre propre sauvegarde qui
  // vient d'être acceptée), on adopte l'état enregistré — sauf pendant
  // qu'une sauvegarde est en vol ou après un échec d'enregistrement,
  // où l'état local est en avance et ne doit pas être écrasé.
  useEffect(() => {
    if (view !== "narrator" && view !== "collective") return;
    if (!gameId || pendingSavesRef.current > 0 || dirtyRef.current) return;
    const data = projectionQuery.data;
    if (!data) return;
    if (data.game === null) {
      if (game) {
        setSaveError("Cette partie n'est plus disponible : elle a été supprimée depuis un autre écran.");
        setGame(null);
        setGameId(null);
        setView("home");
      }
      return;
    }
    const fresh = data.game;
    const last = lastRevisionRef.current.get(gameId) ?? 0;
    if (fresh.revision > last) lastRevisionRef.current.set(gameId, fresh.revision);
    // L'état adopté est assaini comme à l'ouverture (références
    // pendantes retirées) : la prochaine sauvegarde du narrateur
    // enregistrera l'état propre, sans bandeau répété à chaque sondage.
    if (game && fresh.revision > (game.revision ?? 0)) setGame(sanitizeGameState(fresh).state);
  }, [view, gameId, projectionQuery.data, game]);

  const openGame = useMutation({
    mutationFn: async (id: number) => api.getGame({ id }),
    onSuccess: (data, id) => {
      if (!data.game) {
        // État vraiment illisible (même après la réparation serveur) :
        // le dire clairement plutôt que ne rien faire. La partie reste
        // enregistrée telle quelle — rien n'est effacé ni écrasé.
        setSaveError(
          "Cette partie n'a pas pu être relue : son état enregistré est illisible. Elle est conservée telle quelle, rien n'a été effacé — tu peux la supprimer depuis le registre si elle ne sert plus.",
        );
        return;
      }
      if (data.game) {
        lastRevisionRef.current.set(id, data.game.revision ?? 0);
        dirtyRef.current = false;
        setCanRetrySave(false);
        // Ancienne partie ou état partiellement incohérent : on retire
        // ce qui pointe dans le vide (files, charmes, amoureux, Maire…)
        // et on le dit au narrateur, bandeau + journal. L'ouverture
        // seule n'écrit rien : l'état assaini s'enregistrera à la
        // prochaine action, l'original reste intact jusque-là.
        const { state: clean, repairs } = sanitizeGameState(data.game);
        const opened =
          repairs.length > 0
            ? {
                ...clean,
                journal: journal(
                  clean,
                  `Partie relue et assainie à l'ouverture : ${repairs.join(" ; ")}.`,
                ),
              }
            : clean;
        setSaveError(
          repairs.length === 0
            ? ""
            : repairs.length <= 4
              ? `Cette partie a été relue avec quelques réparations : ${repairs.join(" ; ")}. L'original n'a pas été touché ; l'état assaini s'enregistrera à ta prochaine action.`
              : `Cette partie a été relue avec ${repairs.length} réparations (références à des joueurs absents retirées, liens et couronne remis en ordre…) — le détail est dans le journal. L'original n'a pas été touché ; l'état assaini s'enregistrera à ta prochaine action.`,
        );
        // Rouvrir une partie, c'est repartir de l'état du serveur : un
        // état local jamais confirmé (échec d'enregistrement puis
        // retour à l'accueil) ne doit pas être renvoyé par la reprise
        // par-dessus ce que les autres écrans ont pu faire entre-temps.
        // Le narrateur voit l'état enregistré et refait son action si
        // besoin, comme après une resynchronisation.
        if (unsavedStateRef.current.delete(id)) {
          cancelSaveRetry();
          retryAttemptsRef.current = 0;
          syncSaveGuard();
        }
        setSecretVeil(false);
        setGameId(id);
        setGame(opened);
        setTab("partie");
        // This device was left facing the players on this very game
        // (single-device mode): reopening it lands back on the collective
        // screen — the secret narrator views stay behind the code.
        // Le verrou prime sur le mode d'affichage enregistré : même si
        // le mode a été changé depuis un autre écran pendant que ce
        // téléphone était face aux joueurs, rouvrir cette partie ici
        // retombe sur l'écran collectif, jamais sur les secrets.
        if (getScreenPin() !== null && getCollectiveLockGameId() === id) {
          setView("collective");
        } else {
          setView("narrator");
        }
      }
    },
    onError: () => setSaveError("Impossible d'ouvrir cette partie."),
  });

  // Échap au clavier referme ce qui est ouvert, sans quitter la partie
  // ni perdre l'étape en cours : depuis les règles, les personnages ou
  // le texte du narrateur, il revient d'où l'on venait ; dans la
  // partie, depuis un onglet latéral (Sons, Journal…) il ramène à
  // l'onglet Partie. Il ne fait rien quand une fenêtre modale est
  // ouverte (pavé du code, placement : elles gèrent leur propre Échap),
  // ni pendant une saisie (les recherches effacent d'abord leur texte).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) return;
      if (view === "rules" || view === "characters") setView("home");
      else if (view === "script") setView(scriptReturn === "narrator" && game ? "narrator" : "home");
      else if (view === "narrator" && tab !== "partie") setTab("partie");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [view, scriptReturn, game, tab]);

  const goHome = () => {
    setSecretVeil(false);
    setView("home");
    setGame(null);
    setGameId(null);
    void queryClient.invalidateQueries({ queryKey: ["games"] });
  };

  const projectedCacheRef = useRef<{ id: number | null; rawJson: string; state: GameState } | null>(null);

  // Bouton de réessai immédiat, dans le bandeau d'échec d'enregistrement :
  // la reprise automatique tourne déjà, mais le narrateur qui vient de
  // retrouver sa connexion n'a pas à attendre le prochain délai.
  const retrySaveButton = canRetrySave ? (
    <button
      type="button"
      onClick={retryUnsavedNow}
      className="ml-2 shrink-0 rounded-full border border-[#f0b3aa]/60 px-3 py-1 font-semibold text-[#ffd9d2] underline-offset-2 transition hover:bg-[#f0b3aa]/15 active:scale-95"
    >
      Réessayer maintenant
    </button>
  ) : null;

  if (view === "projection") {
    // Même assainissement qu'à l'ouverture du narrateur : un écran de
    // projection ouvert seul sur une ancienne partie incohérente
    // affiche l'état propre (et ses actions l'enregistrent), jamais un
    // plantage ni un écran figé.
    const projectedRaw = projectionQuery.data?.game ?? game;
    // Le sondage rapporte un nouvel objet toutes les 2 secondes, même
    // quand rien n'a bougé : sans ce cache, tout le village projeté
    // (34 maisons, figurines, plaque de tour) se re-rendait à chaque
    // sondage pour rien. Même partie, même contenu : même objet,
    // aucun re-rendu (les écrans collectifs sont mémoïsés dessus).
    const cache = projectedCacheRef.current;
    let projected: GameState | null;
    if (!projectedRaw) {
      projected = null;
    } else {
      // Identité par contenu : une sauvegarde optimiste de cet écran
      // garde l'ancienne révision le temps que le serveur confirme,
      // donc la révision seule ne distingue pas « rien n'a bougé »
      // d'un tour qui vient d'être joué ici.
      const rawJson = JSON.stringify(projectedRaw);
      if (cache && gameId !== null && cache.id === gameId && cache.rawJson === rawJson) {
        projected = cache.state;
      } else {
        projected = sanitizeGameState(projectedRaw).state;
        projectedCacheRef.current = { id: gameId, rawJson, state: projected };
      }
    }
    const tableMode = projected?.options.displayMode === "table";
    return (
      <div>
        {tableMode ? (
          <MemoTableProjection game={projected} save={projectionSave} />
        ) : (
          <MemoProjection game={projected} save={projectionSave} gameId={gameId} />
        )}
        {saveError && (
          <div
            role="alert"
            className="fixed left-1/2 top-safe-offset-4 z-20 flex w-[min(92vw,560px)] -translate-x-1/2 flex-wrap items-center justify-center gap-y-1.5 rounded-xl border border-[#7c3a30] bg-[#2a1215]/95 px-4 py-2.5 text-center text-sm leading-relaxed text-[#f0b3aa] backdrop-blur"
          >
            <span>{saveError}</span>
            {retrySaveButton}
          </div>
        )}
        {/* Plein écran navigateur : la barre du navigateur sort du
            cadre projeté. Absent là où l'API n'existe pas (iPhone).
            Sur la table, icône seule à côté de la flèche de retour —
            le coin haut-gauche y est déjà pris par « Placer les
            joueurs » ; sur la projection classique, pastille étiquetée
            en miroir du retour. */}
        <FullscreenButton
          variant={tableMode ? "icon" : "label"}
          className={
            tableMode
              ? "fixed right-[4.25rem] top-safe-offset-3 z-10 tv:right-[6.5rem] tv:top-8 tv:p-3"
              : "fixed left-4 top-safe-offset-4 z-10 tv:left-12 tv:top-8 tv:min-h-0 tv:px-4 tv:py-2 tv:text-sm"
          }
        />
        {/* Sur la table, aucun écran de narrateur : le retour se fait
            discret, une petite flèche dans le coin, sans texte. */}
        <button
          type="button"
          autoFocus={spaceTarget === "tv" && !tableMode && projected?.phase !== "game_over"}
          aria-label={game ? "Retour au narrateur" : "Retour à l'accueil"}
          onClick={() => setView(game ? "narrator" : "home")}
          className={
            tableMode
              ? "fixed right-3 top-safe-offset-3 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#ece1c6]/20 bg-black/35 p-2 text-[#ece1c6]/75 backdrop-blur transition hover:bg-black/60 hover:text-[#ece1c6] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:right-12 tv:top-8 tv:p-3"
              : "fixed right-4 top-safe-offset-4 z-10 flex items-center gap-2 rounded-full border border-[#c9a24b]/40 bg-black/60 px-4 py-2.5 text-sm text-[#ece1c6]/90 backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:right-12 tv:top-8 tv:min-h-0 tv:px-4 tv:py-2 tv:text-sm"
          }
        >
          <ArrowLeft size={16} aria-hidden />
          {!tableMode && (game ? "Retour au narrateur" : "Retour à l'accueil")}
        </button>
      </div>
    );
  }

  // Single-device collective screen: the same public picture as the
  // projection, on this phone — and the only way back to the narrator is
  // the code pad. Ambience sounds started in the Sons tab keep playing.
  if (view === "collective" && game) {
    return (
      <div>
        <MemoProjection game={game} save={save} gameId={gameId} />
        {saveError && (
          <div
            role="alert"
            className="fixed left-1/2 top-safe-offset-4 z-20 flex w-[min(92vw,560px)] -translate-x-1/2 flex-wrap items-center justify-center gap-y-1.5 rounded-xl border border-[#7c3a30] bg-[#2a1215]/95 px-4 py-2.5 text-center text-sm leading-relaxed text-[#f0b3aa] backdrop-blur"
          >
            <span>{saveError}</span>
            {retrySaveButton}
          </div>
        )}
        <FullscreenButton className="fixed left-4 top-safe-offset-4 z-10" />
        <button
          type="button"
          onClick={() => setPinFlow({ purpose: "exit", stage: "unlock", attempt: 0 })}
          className="fixed bottom-safe-offset-4 right-4 z-10 flex items-center gap-2 rounded-full border border-[#c9a24b]/40 bg-black/60 px-4 py-2.5 text-sm text-[#ece1c6]/90 backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
        >
          <Lock size={15} aria-hidden />
          Narrateur
        </button>
        {pinOverlay}
      </div>
    );
  }

  if (view === "script") {
    const backToGame = scriptReturn === "narrator" && game !== null;
    return (
      <NarratorScriptPage
        backLabel={backToGame ? "la partie" : "l'accueil"}
        onBack={() => setView(backToGame ? "narrator" : "home")}
      />
    );
  }

  if (view === "rules") {
    return <RulesPage onBack={() => setView("home")} />;
  }

  if (view === "characters") {
    return <CharactersPage onBack={() => setView("home")} />;
  }

  // Accueil verrouillé : ce téléphone a été laissé face aux joueurs sur
  // une partie en mode un seul appareil. Tant que le code n'a pas été
  // retapé, ni les autres parties (leurs secrets, leur suppression), ni
  // le texte du narrateur, ni les réglages du code ne sont accessibles —
  // fermer ou recharger l'application, ou changer de partie, ne contourne
  // plus le verrouillage. Seules issues : reprendre l'écran collectif,
  // ou le code.
  if (view === "home" && collectiveLockId !== null && getScreenPin() !== null) {
    return (
      <>
        <LockedHome
          lockedGameId={collectiveLockId}
          onResume={() => openGame.mutate(collectiveLockId)}
          onUnlock={() => setPinFlow({ purpose: "home", stage: "unlock", attempt: 0 })}
          onResetCode={() => setPinFlow({ purpose: "reset", stage: "create", attempt: 0 })}
          error={saveError}
        />
        {pinOverlay}
      </>
    );
  }

  if (view === "home" || !game) {
    return (
      <Home
        onOpen={(id) => openGame.mutate(id)}
        onEnterProjection={(id) => { setGameId(id); setView("projection"); }}
        onShowRules={() => setView("rules")}
        onShowCharacters={() => setView("characters")}
        onShowScript={() => { setScriptReturn("home"); setView("script"); }}
        error={saveError}
        onRetrySave={canRetrySave ? retryUnsavedNow : undefined}
      />
    );
  }

  const counts = aliveCounts(game);
  const displayMode = game.options.displayMode;
  // The projection tab stays reachable in every mode: it carries the
  // display-mode switcher, so a game started without a screen (or with
  // the classic projection) can move to the table village mid-story.
  const visibleTabs = TABS;
  const activeTab: Tab = visibleTabs.some((t) => t.id === tab) ? tab : "partie";

  return (
    <div key={gameId ?? "none"} className="game-surface min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/92 pt-safe backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-1.5 px-3 py-2.5 max-[360px]:flex-wrap">
          <button type="button" onClick={goHome} aria-label="Retour à l'accueil" className="flex min-w-11 items-center justify-center rounded-lg p-2 text-[var(--dim)]">
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div className="min-w-0 flex-1 max-[360px]:order-first max-[360px]:basis-full">
            <p className="font-display line-clamp-2 break-words text-[16px] leading-tight">{game.title}</p>
            <p className="font-sc truncate text-[11.5px] uppercase text-[var(--dim)]">
              {phaseLabel(game)}
              <span className="hidden min-[420px]:inline"> · {counts.alive} en vie</span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Texte du narrateur"
            onClick={() => { setScriptReturn("narrator"); setView("script"); }}
            className="btn-ghost flex min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm max-[360px]:ml-auto"
          >
            <ScrollText size={16} aria-hidden className="text-[var(--accent-hi)]" />
            <span className="hidden min-[420px]:inline">Texte</span>
          </button>
          {(displayMode === "projection" || displayMode === "table") && (
            <button
              type="button"
              aria-label={displayMode === "table" ? "Village sur la table" : "Projection"}
              onClick={() => setView("projection")}
              className="btn-ghost flex min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm"
            >
              <Projector size={16} aria-hidden className="text-[var(--accent-hi)]" />
              <span className="hidden min-[420px]:inline">{displayMode === "table" ? "Table" : "Projection"}</span>
            </button>
          )}
          {displayMode === "appareil_unique" && (
            <button
              type="button"
              aria-label="Écran collectif"
              onClick={requestCollective}
              className="btn-ghost flex min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm"
            >
              <MonitorSmartphone size={16} aria-hidden className="text-[var(--accent-hi)]" />
              <span className="hidden min-[420px]:inline">Écran collectif</span>
            </button>
          )}
        </div>
        <div aria-hidden className="h-[3px] border-t border-[#c9a24b]/25" />
        {saveError && (
          <div role="alert" className="flex flex-wrap items-center justify-center gap-y-1 bg-[#3d1712] px-4 py-1.5 text-center text-[13px] text-[#f0b3aa]">
            <span>{saveError}</span>
            {retrySaveButton}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-28 pt-5">
        <div className={activeTab === "partie" ? "" : "hidden"}>
          <PartieTab game={game} save={save} onHome={goHome} gameId={gameId} />
        </div>
        {/* Les panneaux latéraux restent montés (leurs brouillons —
            note du journal, phrase à publier, recherche — survivent aux
            allers-retours d'onglet) mais ne rendent rien tant qu'ils
            sont cachés : sinon la galerie cachée chargeait ses 38
            images et la liste des joueurs se re-rendait à chaque
            sauvegarde, pour un écran que personne ne regarde. */}
        <div className={activeTab === "joueurs" ? "" : "hidden"}>
          <PlayersPanel game={game} save={save} active={activeTab === "joueurs"} />
        </div>
        <div className={activeTab === "projection" ? "" : "hidden"}>
          <ProjectionPanel game={game} save={save} pinSave={pinSave} active={activeTab === "projection"} onOpenProjection={() => setView("projection")} onOpenCollective={requestCollective} />
        </div>
        <div className={activeTab === "sons" ? "" : "hidden"}>
          <SoundsPanel active={activeTab === "sons"} />
        </div>
        <div className={activeTab === "journal" ? "" : "hidden"}>
          <JournalPanel game={game} save={save} active={activeTab === "journal"} />
        </div>
      </main>
      {pinOverlay}
      {secretVeil && <SecretVeil onReveal={() => setSecretVeil(false)} />}

      <nav aria-label="Sections du narrateur" className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[#0a0819]/97 pb-safe backdrop-blur">
        <div aria-hidden className="h-[3px] border-t border-[#c9a24b]/25" />
        <div className={`mx-auto grid max-w-3xl ${visibleTabs.length === 4 ? "grid-cols-4" : "grid-cols-5"}`}>
          {visibleTabs.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            const TabIcon =
              id === "projection" && displayMode === "appareil_unique"
                ? MonitorSmartphone
                : id === "projection" && displayMode === "sans_ecran"
                  ? BookOpenText
                  : Icon;
            const tabLabel =
              id === "projection" && displayMode === "appareil_unique"
                ? "Écran"
                : id === "projection" && displayMode === "table"
                  ? "Table"
                  : id === "projection" && displayMode === "sans_ecran"
                    ? "Affichage"
                    : label;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                aria-label={tabLabel}
                onClick={() => setTab(id)}
                className={`relative flex min-w-0 flex-col items-center gap-1 px-0.5 py-2.5 text-center text-[11px] font-medium [overflow-wrap:anywhere] transition ${
                  active ? "text-[var(--accent-hi)]" : "text-[var(--dim)]"
                }`}
              >
                {active && (
                  <span aria-hidden className="absolute top-[5px] block h-[5px] w-[5px] rotate-45 bg-[var(--accent)]" />
                )}
                <TabIcon size={21} strokeWidth={1.7} className="mt-1" />
                <span className="max-[300px]:sr-only">{tabLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function PartieTab({ game, save, onHome, gameId }: { game: GameState; save: (g: GameState) => void; onHome: () => void; gameId: number | null }) {
  switch (game.phase) {
    case "setup_players": return <SetupPlayers game={game} save={save} />;
    case "setup_roles": return <SetupRoles game={game} save={save} />;
    case "assign": return <AssignRoles game={game} save={save} />;
    case "mayor_election": return <MayorElection game={game} save={save} />;
    case "night": return <NightScreen game={game} save={save} />;
    case "dawn": return <DawnScreen game={game} save={save} />;
    // Keyed by the shot/vote instance: if the first shot/elimination is
    // done from another screen (projection, table) while this screen
    // stays mounted, the second Hunter shot / second Judge vote starts
    // blank instead of inheriting the local target / counting.
    case "hunter_shot": return <HunterShotScreen key={`hunter:${game.pendingHunterId ?? ""}`} game={game} save={save} gameId={gameId} />;
    case "mayor_succession": return <MayorSuccessionScreen game={game} save={save} />;
    case "day_debate": return <DayDebateScreen game={game} save={save} />;
    case "day_vote": return <DayVoteScreen key={`vote:${voteInstanceKey(game)}`} game={game} save={save} gameId={gameId} />;
    case "game_over": return <GameOverScreen game={game} save={save} onHome={onHome} />;
  }
}

/**
 * Voile de retour d'arrière-plan : un secret du narrateur était à
 * l'écran quand l'application est passée en arrière-plan (hors mode
 * un seul appareil, qui reverrouille sur l'écran collectif). Le voile
 * couvre tout, prend le focus et piège la tabulation comme une
 * fenêtre modale ; un toucher n'importe où — ou Échap — réaffiche
 * l'écran. Aucun code : il s'agit d'éviter l'œil par-dessus l'épaule
 * au moment de reprendre le téléphone, pas de verrouiller la partie.
 */
function SecretVeil({ onReveal }: { onReveal: () => void }) {
  const dialogRef = useModalDialog<HTMLDivElement>(onReveal);
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Écran du narrateur masqué"
      className="game-surface fixed inset-0 z-[60] bg-[#060512]"
    >
      <button
        type="button"
        autoFocus
        onClick={onReveal}
        aria-label="Toucher pour réafficher l'écran du narrateur"
        className="flex h-full w-full flex-col items-center justify-center gap-3 px-8 text-center focus:outline-none focus:ring-4 focus:ring-inset focus:ring-[var(--accent)]"
      >
        <MoonStar size={34} aria-hidden className="text-[var(--accent-hi)]" />
        <span className="font-display text-[26px] leading-tight text-[var(--parchment)]">
          Écran du narrateur masqué
        </span>
        <span className="max-w-sm text-sm leading-relaxed text-[var(--dim)]">
          Des secrets de la partie étaient affichés quand l'application est passée en
          arrière-plan.
        </span>
        <span className="font-sc mt-2 rounded-full border border-[#c9a24b]/60 px-5 py-2.5 text-[15px] text-[#ffe9ad]">
          Toucher pour réafficher
        </span>
      </button>
    </div>
  );
}

/* ------------------------------------------------------------- code pad */

/** Four-digit code pad in the book's manner — create, confirm, or unlock. */
function PinOverlay({
  heading,
  sub,
  error,
  forgotHint,
  resetKey,
  onComplete,
  onCancel,
}: {
  heading: string;
  sub: string;
  error?: string;
  forgotHint?: boolean;
  /** Change à chaque étape/tentative : la saisie repart à zéro sans
      remonter la fenêtre (le focus et le verrou de défilement de la
      modale survivent d'une tentative à l'autre). */
  resetKey: string;
  onComplete: (pin: string) => void;
  onCancel: () => void;
}) {
  const [entry, setEntry] = useState("");
  useEffect(() => {
    setEntry("");
  }, [resetKey]);
  const dialogRef = useModalDialog<HTMLDivElement>(onCancel);
  // Attente après codes faux répétés : le pavé se désactive et compte à
  // rebours, le délai survit au rechargement (voir screenLock.ts).
  const [lockRemaining, setLockRemaining] = useState(() => pinLockRemainingMs());
  useEffect(() => {
    if (lockRemaining <= 0) return;
    const t = window.setInterval(() => setLockRemaining(pinLockRemainingMs()), 1000);
    return () => window.clearInterval(t);
  }, [lockRemaining > 0]);
  const completeTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (completeTimerRef.current !== null) window.clearTimeout(completeTimerRef.current);
    },
    [],
  );
  const press = (d: string) => {
    // Revérifié à l'instant du toucher : si l'application était en
    // arrière-plan, le compte à rebours affiché peut être en retard sur
    // le délai réel, déjà écoulé — le pavé ne doit pas rester bloqué.
    const remaining = pinLockRemainingMs();
    if (remaining !== lockRemaining) setLockRemaining(remaining);
    if (remaining > 0 || entry.length >= 4) return;
    const next = entry + d;
    setEntry(next);
    if (next.length === 4) {
      completeTimerRef.current = window.setTimeout(() => onComplete(next), 200);
    }
  };
  const digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  // Clavier physique (ordinateur, télécommande) : les chiffres tapent
  // le code, Retour arrière efface — Échap est géré par la modale.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        press(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setEntry((prev) => prev.slice(0, -1));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // press lit entry/lockRemaining du rendu courant : réabonné à chaque changement.
  });
  return (
    <div ref={dialogRef} tabIndex={-1} className="game-surface fixed inset-0 z-50 flex items-center justify-center bg-[#060512]/92 px-5 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={heading}>
      <div className="panel texture-grain frame-engraved w-full max-w-sm p-6 text-center">
        <Lock size={22} aria-hidden className="mx-auto text-[var(--accent-hi)]" />
        <h2 className="font-display mt-3 text-[24px] leading-tight">{heading}</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{sub}</p>
        <div aria-hidden className="mt-5 flex justify-center gap-3">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={`block h-3.5 w-3.5 rotate-45 border ${
                i < entry.length ? "border-[var(--accent)] bg-[var(--accent)]" : "border-[var(--border)] bg-transparent"
              }`}
            />
          ))}
        </div>
        <p className="sr-only" aria-live="polite">{entry.length} chiffre(s) saisi(s) sur 4</p>
        {error && <p role="alert" className="mt-3 text-sm text-[#f0b3aa]">{error}</p>}
        {lockRemaining > 0 && (
          <p role="status" className="mt-3 text-sm text-[#eec27a]">
            Pavé verrouillé encore {Math.ceil(lockRemaining / 1000)} seconde(s) après plusieurs codes faux.
          </p>
        )}
        <div className="mx-auto mt-5 grid max-w-[240px] grid-cols-3 gap-2">
          {digits.map((d) => (
            <button
              key={d}
              type="button"
              aria-label={`Chiffre ${d}`}
              aria-disabled={lockRemaining > 0}
              onClick={() => press(d)}
              className={`btn-ghost font-display rounded-xl py-3 text-[20px] transition active:scale-95 ${lockRemaining > 0 ? "opacity-35" : ""}`}
            >
              {d}
            </button>
          ))}
          <span aria-hidden />
          <button
            type="button"
            aria-label="Chiffre 0"
            aria-disabled={lockRemaining > 0}
            onClick={() => press("0")}
            className={`btn-ghost font-display rounded-xl py-3 text-[20px] transition active:scale-95 ${lockRemaining > 0 ? "opacity-35" : ""}`}
          >
            0
          </button>
          <button
            type="button"
            aria-label="Effacer le dernier chiffre"
            onClick={() => setEntry((prev) => prev.slice(0, -1))}
            className="btn-ghost flex items-center justify-center rounded-xl py-3 transition active:scale-95"
          >
            <Delete size={19} aria-hidden />
          </button>
        </div>
        <button type="button" onClick={onCancel} className="mt-5 text-sm text-[var(--dim)] underline underline-offset-4">
          Annuler
        </button>
        {forgotHint && (
          <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
            Code oublié ? Il n'y a pas de passe-droit tant que la partie verrouillée est en cours : elle reste
            entièrement jouable sur l'écran collectif jusqu'à la fin. Une fois la partie terminée, l'accueil
            verrouillé proposera de redéfinir un code.
          </p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ home */

/* ---------------------------------------------------------- locked home */

/**
 * L'accueil quand ce téléphone a été laissé face aux joueurs (mode un
 * seul appareil) et que l'application a été fermée, rechargée ou
 * rouverte : rien d'autre n'est accessible que la reprise de l'écran
 * collectif de la partie verrouillée, ou le code du narrateur. Les
 * autres parties, leur suppression, le texte du narrateur et les
 * réglages du code restent derrière le code. Si la partie verrouillée
 * est terminée (secrets révélés) ou a disparu, redéfinir un code
 * devient possible — c'est la seule issue à un code oublié.
 */
function LockedHome({
  lockedGameId,
  onResume,
  onUnlock,
  onResetCode,
  error,
}: {
  lockedGameId: number;
  onResume: () => void;
  onUnlock: () => void;
  onResetCode: () => void;
  error: string;
}) {
  const games = useQuery({ queryKey: ["games"], queryFn: () => api.listGames({}) });
  const locked = games.data?.games.find((g) => g.id === lockedGameId);
  // La liste ne montre que les 50 parties les plus récentes : une partie
  // verrouillée plus ancienne n'y figure pas sans avoir disparu. Avant de
  // la déclarer supprimée (ce qui ouvrirait la redéfinition du code), on
  // la cherche directement par son identifiant.
  const lockedFallback = useQuery({
    queryKey: ["game", lockedGameId],
    queryFn: () => api.getGame({ id: lockedGameId }),
    enabled: games.data !== undefined && locked === undefined,
  });
  const fallbackGame = lockedFallback.data?.game ?? null;
  const gone =
    games.data !== undefined && locked === undefined && lockedFallback.data !== undefined && !fallbackGame;
  const finished = locked ? locked.status === "finished" : fallbackGame?.phase === "game_over";
  const lockedTitle = locked?.title ?? fallbackGame?.title;
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-5 py-10 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#c9a24b]/50 bg-[#241d0e] text-[var(--accent-hi)]">
          <Lock size={30} strokeWidth={1.6} aria-hidden />
        </span>
        <p className="font-sc mt-5 text-[12px] uppercase tracking-[0.3em] text-[var(--accent-hi)]">
          Écran collectif verrouillé
        </p>
        <h1 className="font-display mt-2 text-[30px] leading-tight">
          {gone
            ? "La partie verrouillée n'existe plus"
            : finished
              ? "La partie verrouillée est terminée"
              : "Ce téléphone est face aux joueurs"}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--dim)]">
          {gone
            ? "Elle a été supprimée depuis un autre écran. Entre ton code pour retrouver l'accueil, ou redéfinis-en un nouveau."
            : finished
              ? `« ${lockedTitle} » est terminée et ses secrets sont révélés. Entre ton code pour retrouver l'accueil, ou redéfinis-en un nouveau si tu l'as oublié.`
              : `La partie${lockedTitle ? ` « ${lockedTitle} »` : ""} se joue sur l'écran collectif de ce téléphone. Les écrans secrets du narrateur — et toutes les autres parties — ne se rouvrent qu'avec ton code.`}
        </p>
        {error && (
          <p role="alert" className="mt-4 text-sm text-[#f0b3aa]">
            {error}
          </p>
        )}
        <div className="mt-7 flex w-full flex-col gap-3">
          {!gone && (
            <PrimaryButton onClick={onResume}>
              <span className="inline-flex items-center justify-center gap-2">
                <MonitorSmartphone size={18} aria-hidden />
                Reprendre l'écran collectif
              </span>
            </PrimaryButton>
          )}
          <button
            type="button"
            onClick={onUnlock}
            className="btn-ghost flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-[15px] transition active:scale-[0.98]"
          >
            <Lock size={16} aria-hidden className="text-[var(--accent-hi)]" />
            Je suis le narrateur — entrer mon code
          </button>
          {(gone || finished) && (
            <button
              type="button"
              onClick={onResetCode}
              className="text-sm text-[var(--dim)] underline underline-offset-4"
            >
              Code oublié : en redéfinir un nouveau
            </button>
          )}
        </div>
        {!gone && !finished && (
          <p className="mt-6 text-xs leading-relaxed text-[var(--dim)]">
            Code oublié ? La partie reste entièrement jouable sur l'écran collectif jusqu'à la fin ; la
            redéfinition du code sera proposée ici une fois la partie terminée.
          </p>
        )}
      </main>
    </div>
  );
}

function Home({
  onOpen,
  onEnterProjection,
  onShowRules,
  onShowCharacters,
  onShowScript,
  error,
  onRetrySave,
}: {
  onOpen: (id: number) => void;
  onEnterProjection: (id: number | null) => void;
  onShowRules: () => void;
  onShowCharacters: () => void;
  onShowScript: () => void;
  error: string;
  // Présent quand un enregistrement de la partie qu'on vient de quitter
  // n'a pas encore atteint le serveur : la reprise automatique continue
  // en arrière-plan, ce bouton la relance tout de suite.
  onRetrySave?: () => void;
}) {
  const queryClient = useQueryClient();
  const games = useQuery({ queryKey: ["games"], queryFn: () => api.listGames({}) });
  const [title, setTitle] = useState("");
  const [createError, setCreateError] = useState("");
  // Parties plus anciennes que la première page (50 plus récentes),
  // chargées à la demande : le registre ne s'arrête plus en silence à
  // 50, le total renvoyé par le serveur dit combien il en reste.
  const [olderGames, setOlderGames] = useState<GameSummary[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState("");
  const firstPage = games.data?.games ?? [];
  const totalGames = games.data?.total ?? firstPage.length;
  // Fusion dédupliquée : si une partie a été touchée entre deux pages,
  // elle peut réapparaître — on ne la montre qu'une fois, à sa place la
  // plus récente.
  const shownGames = [...firstPage, ...olderGames.filter((g) => !firstPage.some((f) => f.id === g.id))];
  const loadOlderGames = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    setOlderError("");
    try {
      const page = await api.listGames({ limit: 50, offset: firstPage.length + olderGames.length });
      setOlderGames((prev) => [...prev, ...page.games]);
    } catch {
      setOlderError("Impossible de charger les parties plus anciennes. Réessaie dans un instant.");
    } finally {
      setLoadingOlder(false);
    }
  };

  const create = useMutation({
    mutationFn: async (name: string) => api.createGame({ state: boundGameState(newGameState(name)) }),
    onSuccess: (data) => {
      setTitle("");
      onOpen(data.id);
    },
    onError: () => setCreateError("La création a échoué. Réessaie dans un instant."),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => api.deleteGame({ id }),
    // Les pages anciennes chargées repartent de zéro : après une
    // suppression, leurs décalages ne correspondent plus au registre.
    onSuccess: () => setOlderGames([]),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["games"] }),
    onError: () => {},
  });
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  // La confirmation de suppression se désarme toute seule après quelques
  // secondes : un bouton « Confirmer » armé oublié à côté de « Reprendre »
  // ne doit pas supprimer une partie en cours sur une touche distraite.
  useEffect(() => {
    if (confirmDelete === null) return;
    const t = window.setTimeout(() => setConfirmDelete(null), 8000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmDelete(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [confirmDelete]);

  const defaultTitle = () => {
    const d = new Date();
    return `Partie du ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      {/* Title page: the village under the full moon, like a book cover. */}
      <header className="relative overflow-hidden">
        <img draggable={false}
          src={villageNight}
          alt="Le village de Thiercelieux sous la pleine lune"
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-[center_30%]"
        />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#080716]/55 via-transparent to-[var(--bg)]" />
        <div aria-hidden className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/45 to-transparent" />
        <div className="relative mx-auto flex max-w-3xl flex-col items-center px-6 pb-14 pt-16 text-center sm:pt-20">
          <p className="font-sc flex items-center gap-3 text-[13px] uppercase tracking-[0.42em] text-[#e9d9a8] drop-shadow-[0_1px_8px_rgba(0,0,0,0.9)]">
            <span aria-hidden className="h-px w-8 bg-[#e9d9a8]/70" />
            Thiercelieux
            <span aria-hidden className="h-px w-8 bg-[#e9d9a8]/70" />
          </p>
          <h1 className="font-display mt-3 text-[56px] leading-[0.95] text-[#f5edd6] drop-shadow-[0_3px_22px_rgba(0,0,0,0.85)] sm:text-[76px]">
            Loup-Garou
          </h1>
          <p className="font-display mt-2 text-[21px] italic text-[#e6dcc0] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-2xl">
            l'expérience immersive
          </p>
          <OrnamentRule className="mt-6 w-56" />
          <p className="mt-5 max-w-md text-[16.5px] leading-relaxed text-[#ddd3b8] drop-shadow-[0_1px_10px_rgba(0,0,0,0.95)]">
            Les cartes restent physiques, le narrateur reste maître du jeu. L'application suit la partie, guide les
            nuits et fait vivre le village sur un écran — vidéoprojecteur, ou ce même téléphone posé face aux joueurs.
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-12">
        {error && (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-center gap-y-1.5 text-center text-sm text-[#f0b3aa]">
            <span>{error}</span>
            {onRetrySave && (
              <button
                type="button"
                onClick={onRetrySave}
                className="ml-2 shrink-0 rounded-full border border-[#f0b3aa]/60 px-3 py-1 font-semibold text-[#ffd9d2] transition hover:bg-[#f0b3aa]/15 active:scale-95"
              >
                Réessayer maintenant
              </button>
            )}
          </div>
        )}

        {/* Le grimoire — accès direct aux règles et aux personnages */}
        <div className="mb-5 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2" aria-label="Consulter le grimoire">
          <button
            type="button"
            onClick={onShowRules}
            className="panel texture-grain group flex items-start gap-4 p-5 text-left transition active:scale-[0.98]"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#c9a24b]/50 bg-[#241d0e] text-[var(--accent-hi)]">
              <BookOpenText size={24} strokeWidth={1.6} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-display block text-[20px] leading-tight">Règles du jeu</span>
              <span className="mt-1 block text-[13.5px] leading-snug text-[var(--dim)]">
                But du jeu, préparation, nuit, aube, débats, vote, Maire et conditions de victoire.
              </span>
              <span className="font-sc mt-2.5 inline-block text-[12px] uppercase tracking-wide text-[var(--accent-hi)]">
                Ouvrir les règles →
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onShowCharacters}
            className="panel texture-grain group flex items-start gap-4 p-5 text-left transition active:scale-[0.98]"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#584a7d] bg-[#1d1733] text-[#cdbcf2]">
              <Users size={24} strokeWidth={1.6} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-display block text-[20px] leading-tight">Personnages &amp; pouvoirs</span>
              <span className="mt-1 block text-[13.5px] leading-snug text-[var(--dim)]">
                Les 31 personnages disponibles pour une nouvelle partie : leur camp, leur pouvoir et quand ils agissent la nuit.
              </span>
              <span className="font-sc mt-2.5 inline-block text-[12px] uppercase tracking-wide text-[#cdbcf2]">
                Voir les personnages →
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onShowScript}
            className="panel texture-grain frame-engraved group flex items-start gap-4 p-5 text-left transition active:scale-[0.98] min-[480px]:col-span-2"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#c9a24b]/60 bg-[#2b2110] text-[var(--accent-hi)]">
              <ScrollText size={24} strokeWidth={1.6} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-display block text-[20px] leading-tight">Texte du narrateur</span>
              <span className="mt-1 block text-[13.5px] leading-snug text-[var(--dim)]">
                Tout ce que tu dois dire, du début de la partie jusqu'à la fin — présentation, cartes, Maire, chaque
                nuit, aube, débats, vote, victoires — et le texte exact pour appeler chacun des rôles. Aussi
                accessible pendant la partie, par le bouton « Texte » en haut de l'écran du narrateur.
              </span>
              <span className="font-sc mt-2.5 inline-block text-[12px] uppercase tracking-wide text-[var(--accent-hi)]">
                Ouvrir le texte →
              </span>
            </span>
          </button>
        </div>

        <section className="panel texture-grain frame-engraved p-5 pt-6 sm:p-7">
          <p className="font-sc text-center text-[12px] uppercase text-[var(--accent-hi)]">Chapitre premier</p>
          <h2 className="font-display mt-1 text-center text-[26px]">Nouvelle partie</h2>
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate(title.trim() || defaultTitle());
            }}
          >
            <input
              aria-label="Nom de la partie"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              autoCapitalize="sentences"
              enterKeyHint="go"
              placeholder={defaultTitle()}
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2.5 text-[var(--text)] placeholder:text-[var(--dim)]"
            />
            <button type="submit" disabled={create.isPending} className="btn-primary font-sc shrink-0 rounded-xl px-5 py-2.5 text-[16px] disabled:opacity-50">
              Ouvrir le livre
            </button>
          </form>
          {createError && <p role="alert" className="mt-2 text-sm text-[#f0b3aa]">{createError}</p>}
          <ol className="mx-auto mt-5 max-w-lg space-y-2 text-[15px] leading-relaxed text-[#c9bfa5]">
            <li className="flex gap-3">
              <span className="font-display text-[var(--accent-hi)]">I.</span>
              Ajoute les joueurs et choisis les personnages.
            </li>
            <li className="flex gap-3">
              <span className="font-display text-[var(--accent-hi)]">II.</span>
              Distribue les vraies cartes, puis chacun enregistre secrètement la sienne.
            </li>
            <li className="flex gap-3">
              <span className="font-display text-[var(--accent-hi)]">III.</span>
              Branche le vidéoprojecteur — face aux joueurs, ou au-dessus de la table pour le village vivant vu du
              dessus —, pose ce téléphone en écran collectif verrouillé par ton code, ou joue sans écran — et que la
              nuit tombe…
            </li>
          </ol>
        </section>

        <section className="mt-9">
          <div className="flex items-end justify-between gap-3 px-1">
            <div>
              <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">Le registre</p>
              <h2 className="font-display mt-0.5 text-[24px]">Parties enregistrées</h2>
            </div>
            <button
              type="button"
              onClick={() => onEnterProjection(null)}
              className="btn-ghost flex min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm"
            >
              <Projector size={15} aria-hidden className="text-[var(--accent-hi)]" />
              Écran seul
            </button>
          </div>
          {games.isPending && <p className="mt-4 px-1 text-[var(--dim)]">Chargement des parties…</p>}
          {games.error && <p className="mt-4 px-1 text-[#f0b3aa]">Impossible de charger les parties enregistrées.</p>}
          {games.data && games.data.games.length === 0 && (
            <p className="mt-4 px-1 text-[var(--dim)]">Le registre est vierge. Ouvre le livre ci-dessus pour la première histoire.</p>
          )}
          <ul className="mt-4 space-y-2.5">
            {shownGames.map((g) => (
              <li key={g.id} className="panel flex flex-wrap items-center gap-2 px-4 py-3.5">
                <ScrollText size={19} aria-hidden className="shrink-0 text-[var(--accent)]" />
                {/* min-w : sur téléphone, le titre garde une vraie
                    colonne et les boutons passent dessous, au lieu
                    d'écraser le titre mot à mot — surtout quand
                    « Supprimer ? » remplace la corbeille. */}
                <div className="min-w-[11rem] flex-1">
                  <p className="font-display line-clamp-2 break-words text-[17px] leading-tight">{g.title}</p>
                  <p className="font-sc mt-0.5 text-[11.5px] uppercase text-[var(--dim)]">
                    {g.status === "finished" ? "Histoire terminée" : g.status === "playing" ? "En cours" : "En préparation"} ·{" "}
                    {g.playerCount} joueur(s) · {formatGameUpdatedAt(g.updatedAt)}
                  </p>
                </div>
                <button type="button" onClick={() => onEnterProjection(g.id)} aria-label={`Projeter ${g.title}`} className="btn-ghost ml-auto flex min-w-11 items-center justify-center rounded-lg p-2.5">
                  <Projector size={16} aria-hidden />
                </button>
                {confirmDelete === g.id ? (
                  <button
                    type="button"
                    autoFocus
                    aria-label={`Confirmer la suppression définitive de ${g.title}`}
                    onClick={() => {
                      // Le bouton de confirmation apparaît à la place de
                      // la corbeille : un double-toucher sur la
                      // corbeille ne doit pas confirmer la suppression.
                      if (!claimAdvance()) return;
                      setConfirmDelete(null);
                      remove.mutate(g.id);
                    }}
                    className="rounded-lg bg-[var(--blood)] px-3 py-2 text-sm font-semibold text-white"
                  >
                    Supprimer ?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      armAdvanceGuard();
                      setConfirmDelete(g.id);
                    }}
                    aria-label={`Supprimer ${g.title}`}
                    className="flex min-w-11 items-center justify-center rounded-lg p-2.5 text-[var(--dim)]"
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                )}
                <button type="button" onClick={() => onOpen(g.id)} className="btn-primary font-sc shrink-0 rounded-lg px-3.5 py-2 text-[15px]">
                  Reprendre
                </button>
              </li>
            ))}
          </ul>
          {games.data && shownGames.length < totalGames && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => void loadOlderGames()}
                disabled={loadingOlder}
                className="btn-ghost rounded-xl px-5 py-2.5 text-[15px] transition active:scale-[0.98] disabled:opacity-50"
              >
                {loadingOlder ? "Chargement…" : "Afficher les parties plus anciennes"}
              </button>
              <p className="font-sc mt-2 text-[12px] uppercase text-[var(--dim)]">
                {shownGames.length} partie{shownGames.length > 1 ? "s" : ""} affichée{shownGames.length > 1 ? "s" : ""} sur {totalGames}
              </p>
              {olderError && (
                <p role="alert" className="mt-2 text-sm text-[#f0b3aa]">
                  {olderError}
                </p>
              )}
            </div>
          )}
        </section>

        <div className="mt-9">
          <PrimaryButton onClick={() => onEnterProjection(games.data?.games[0]?.id ?? null)}>
            Ouvrir l'écran de projection
          </PrimaryButton>
          <p className="mt-2.5 text-center text-sm text-[var(--dim)]">
            À ouvrir sur l'appareil relié au vidéoprojecteur : il se raccroche tout seul à ta partie la plus récente
            et la suit en direct — en mode « Projecteur sur la table », il projette le village vivant vu du dessus,
            avec la maison de chaque joueur devant lui. Pas de projecteur ? Choisis « Un seul appareil » ou « Sans
            écran » à la création de la partie.
          </p>
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------- règles */

function DocHeader({ title, kicker, onBack }: { title: string; kicker: string; onBack: () => void }) {
  return (
    <header className="no-print sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-3">
        <button type="button" onClick={onBack} aria-label="Retour à l'accueil" className="btn-ghost flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
          <ArrowLeft size={17} aria-hidden />
          Accueil
        </button>
        <div className="min-w-0 flex-1 text-right">
          <p className="font-sc text-[11px] uppercase text-[var(--accent-hi)]">{kicker}</p>
          <p className="font-display truncate text-[19px] leading-tight">{title}</p>
        </div>
      </div>
      <div aria-hidden className="h-[3px] border-t border-[#c9a24b]/25" />
    </header>
  );
}

function RulesPage({ onBack }: { onBack: () => void }) {
  const nightRoles = [...ROLES].filter((r) => !r.hidden && r.nightOrder !== null).sort((a, b) => (a.nightOrder ?? 0) - (b.nightOrder ?? 0));
  return (
    <div className="print-reference selectable-text min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <DocHeader title="Règles du jeu" kicker="Le grimoire · Thiercelieux" onBack={onBack} />
      <main className="mx-auto max-w-3xl space-y-5 px-4 pb-16 pt-6">
        <div className="text-center">
          <p className="font-display text-[28px] leading-tight">Comment se joue une partie ?</p>
          <p className="mx-auto mt-2 max-w-lg text-[15px] leading-relaxed text-[var(--dim)]">
            Règles officielles du livret « Le Pacte » (Asmodée). Les cartes restent physiques, le narrateur reste maître du jeu — l'application guide, enregistre et projette.
          </p>
          <OrnamentRule className="mx-auto mt-4 w-48" />
        </div>

        <section className="panel texture-grain print-chapter p-5 sm:p-6">
          <h2 className="font-display flex items-center gap-2.5 text-[22px]"><Users size={20} className="text-[var(--accent-hi)]" aria-hidden /> Le but du jeu</h2>
          <div className="mt-3 space-y-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
            <p><strong className="text-[var(--text)]">Le Village</strong> gagne s'il élimine tous les Loups-Garous.</p>
            <p><strong className="text-[#e8a49b]">Les Loups-Garous</strong> gagnent s'ils égalent ou dépassent le nombre de villageois encore en vie à l'aube — la meute dévore alors le village.</p>
            <p><strong className="text-[#cdbcf2]">Les solitaires</strong> ont leur propre victoire : l'Ange s'il est éliminé au premier tour, le Joueur de Flûte s'il charme tous les vivants, le Loup-Garou Blanc s'il reste seul survivant, l'Abominable Sectaire s'il élimine tout le groupe qu'il déteste, et les Amoureux liés (un loup + un villageois, ou le Flûtiste + un villageois) s'ils sont les deux derniers en vie.</p>
          </div>
        </section>

        <section className="panel texture-grain print-chapter p-5 sm:p-6">
          <h2 className="font-display text-[22px]">1 · Préparation</h2>
          <ol className="mt-3 list-none space-y-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
            <li><span className="font-display text-[var(--accent-hi)]">I.</span> Le narrateur crée la partie, ajoute les prénoms et choisit les personnages en jeu. Pour débuter : 1 Voyante, 1 Sorcière et environ 1 Loup pour 4 à 5 joueurs.</li>
            <li><span className="font-display text-[var(--accent-hi)]">II.</span> Il distribue les <strong className="text-[var(--text)]">vraies cartes physiques</strong> au hasard, face cachée. Chacun découvre secrètement la sienne.</li>
            <li><span className="font-display text-[var(--accent-hi)]">III.</span> Chaque joueur passe à tour de rôle sur le téléphone du narrateur pour enregistrer secrètement son personnage. L'application connaît alors la composition exacte — personne d'autre ne la voit.</li>
            <li><span className="font-display text-[var(--accent-hi)]">IV.</span> Choisis le mode d'affichage : <em>Avec projection</em> (deux écrans), <em>Projecteur sur la table</em> (le village vivant vu du dessus, projeté sur la table : place chaque joueur là où il est assis, sa maison se dresse devant lui, les villageois se baladent le jour, rentrent la nuit et sortent à leur tour), <em>Un seul appareil</em> (ce téléphone posé face aux joueurs, retour narrateur protégé par un code à 4 chiffres) ou <em>Sans écran</em> (carnet secret du narrateur uniquement).</li>
          </ol>
          <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
            <strong className="text-[var(--text)]">Nombre de joueurs :</strong> le jeu officiel « Le Pacte » se joue de <strong className="text-[var(--text)]">9 à 47 joueurs</strong>, plus le narrateur. L'application accepte les parties dès 4 joueurs, mais en dessous de 9 il s'agit d'une variante maison : la partie est plus courte et moins équilibrée, avec peu de place pour le bluff.
          </p>
          <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
            <strong className="text-[var(--text)]">L'ordre de préparation du livret</strong> (page « Les tours de jeu »), repris tel quel : distribution des cartes Personnage ; distribution des bâtiments <em>(le Village n'est pas géré par l'application)</em> ; séparation du village en deux groupes pour l'Abominable Sectaire ; cartes de la Gitane (sans Philtre) ; cartes du Garde Champêtre <em>(non gérées par l'application)</em> ; cartes du Comédien puis cartes du Voleur ; élection du Capitaine — le Maire de l'application — avant la première nuit ou plus tard dans la partie.
          </p>
        </section>

        <section className="panel texture-grain print-chapter p-5 sm:p-6">
          <h2 className="font-display flex items-center gap-2.5 text-[22px]"><Crown size={20} className="text-[var(--accent-hi)]" aria-hidden /> 2 · Le Maire</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
            Avant la première nuit, le village élit un Maire au vote à main levée. Sa voix compte <strong className="text-[var(--text)]">double</strong> lors des votes du jour et il tranche en cas d'égalité. S'il meurt, il désigne son successeur avant de quitter le village. L'Idiot du Village gracié perd son droit de vote et, s'il était Maire, sa fonction.
          </p>
        </section>

        <section className="panel texture-grain print-chapter p-5 sm:p-6">
          <h2 className="font-display flex items-center gap-2.5 text-[22px]"><Moon size={20} className="text-[var(--accent-hi)]" aria-hidden /> 3 · La nuit</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
            Le village s'endort, les yeux fermés. Le narrateur appelle les personnages <strong className="text-[var(--text)]">un par un, dans l'ordre officiel</strong> ci-dessous. Celui qui est appelé ouvre les yeux, désigne silencieusement sa ou ses cibles, puis se rendort. Sur l'écran collectif, chaque tour affiche l'image du personnage et les boutons des joueurs : le narrateur touche le prénom désigné, le choix s'affiche, puis disparaît au toucher suivant.
          </p>
          <p className="mt-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
            La première nuit comporte des tours supplémentaires, dans cet ordre : le Voleur (on a ajouté deux cartes Simple Villageois au paquet, deux cartes restent au centre pour son échange), Cupidon, puis la Voyante et le Renard — appelés plus tôt qu'à l'accoutumée —, les Amoureux qui se reconnaissent, le Juge Bègue et son signe, l'Enfant Sauvage qui choisit son modèle, et le Chien-Loup qui choisit son camp juste avant l'appel de la meute. Les Deux Sœurs et les Trois Frères, eux, se réveillent chaque nuit. Le Montreur d'Ours ne se réveille pas la nuit : au réveil du village, son ours grogne — « grrrr » — si un Loup-Garou vivant est l'un de ses voisins. Toute la meute se réveille ensemble pour dévorer : Loups-Garous, Grand Méchant Loup, Infect Père des Loups et Loup-Garou Blanc.
          </p>
          <div className="mt-4 rounded-xl border border-[var(--border)] bg-black/20 p-4">
            <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">Ordre d'appel officiel — Le Pacte, page « Les tours de jeu »</p>
            <ol className="mt-3 space-y-2">
              {nightRoles.map((r, i) => (
                <li key={r.id} className="flex items-center gap-3 text-[14.5px]">
                  <span className="font-display w-6 shrink-0 text-center text-[var(--accent-hi)]">{i + 1}</span>
                  <RoleMedallion roleId={r.id} camp={r.camp} size="sm" />
                  <span className="flex-1">{r.name}{r.firstNightOnly ? <span className="text-[var(--dim)]"> · première nuit seulement</span> : null}</span>
                  {r.id === "loup_blanc" && <span className="text-xs text-[var(--dim)]">une nuit sur deux</span>}
                </li>
              ))}
              <li className="flex items-center gap-3 text-[14.5px] text-[var(--dim)]">
                <span className="font-display w-6 shrink-0 text-center">+</span>
                <span className="flex-1 pl-11">Les Amoureux se reconnaissent après le Renard (première nuit), et les joueurs charmés après le Joueur de Flûte. Pendant le tour des Loups-Garous, la Petite Fille peut espionner la meute.</span>
              </li>
            </ol>
          </div>
        </section>

        <section className="panel texture-grain print-chapter p-5 sm:p-6">
          <h2 className="font-display flex items-center gap-2.5 text-[22px]"><Sun size={20} className="text-[var(--accent-hi)]" aria-hidden /> 4 · L'aube</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
            Le village se réveille. Le narrateur annonce les victimes de la nuit — l'application a déjà résolu les protections du Salvateur, les potions de la Sorcière, la survie de l'Ancien à sa première morsure et l'infection éventuelle. Les morts révèlent leur carte (selon l'option choisie). Puis, dans l'ordre du livret : l'ours du Montreur d'Ours grogne si un loup est voisin de son maître, et le Spirite désigné la veille par la Gitane pose sa question au premier éliminé. Si le Chasseur meurt, il tire immédiatement sur un joueur. Si un Amoureux meurt, l'autre meurt de chagrin.
          </p>
        </section>

        <section className="panel texture-grain print-chapter p-5 sm:p-6">
          <h2 className="font-display flex items-center gap-2.5 text-[22px]"><Vote size={20} className="text-[var(--accent-hi)]" aria-hidden /> 5 · Le jour : débats et vote</h2>
          <div className="mt-3 space-y-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
            <p>Les survivants débattent : qui est un Loup-Garou ? Chacun peut bluffer, accuser, se défendre — la Voyante doit rester discrète.</p>
            <p>Le village vote ensuite contre un suspect. Le joueur qui recueille le plus de voix est éliminé et révèle sa carte. La voix du Maire compte double ; en cas d'égalité, le Maire tranche — sauf si le Bouc Émissaire est en jeu : c'est lui qui est éliminé à la place des ex æquo, et en mourant il désigne un joueur qui, au prochain vote, votera double ou ne votera pas du tout. Le joueur désigné par le Corbeau part avec deux voix de plus contre lui — sa carte reste devant sa maison jusqu'après le vote. Si l'Ange est éliminé à ce premier vote de la partie, il remporte la partie sur-le-champ ; s'il survit, il devient Simple Villageois. Le Juge Bègue peut, une fois dans la partie, exiger un vote supplémentaire dans la foulée, qui élimine une personne de plus.</p>
            <p>La Servante Dévouée peut, juste avant la révélation, prendre la place du joueur éliminé par le vote et endosser secrètement son rôle.</p>
          </div>
        </section>

        <section className="panel texture-grain print-chapter p-5 sm:p-6">
          <h2 className="font-display text-[22px]">6 · Enchaînement &amp; fin de partie</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
            Nuit et jour alternent jusqu'à ce qu'une condition de victoire soit remplie. L'application vérifie la victoire après chaque aube et chaque vote, tient le journal de la partie et annonce le vainqueur en plein écran sur la projection. Le narrateur peut à tout moment corriger une fiche joueur depuis l'onglet Joueurs — c'est lui qui reste maître du jeu. En fin de partie, le bouton « Recommencer la partie » repart à la distribution des cartes, avec les mêmes joueurs, la même composition et les mêmes places autour de la table ; les prénoms des joueurs peuvent être modifiés à ce moment-là, comme à la distribution. Si le Sectaire est en jeu, la division du village est d'abord redemandée en privé sur le téléphone du narrateur : la carte change de main, l'ancienne division ne suit pas.
          </p>
          <button type="button" onClick={onBack} className="btn-primary font-sc mt-5 w-full rounded-xl px-5 py-3 text-[16px]">Retour à l'accueil</button>
        </section>
      </main>
    </div>
  );
}

/* ---------------------------------------------------------- personnages */

type CampFilter = "tous" | "village" | "loups" | "solo";

function nightLabel(role: (typeof ROLES)[number], nightRank: Map<string, number>): string {
  if (role.nightOrder === null) return "Ne se réveille pas la nuit";
  const rank = nightRank.get(role.id);
  const base = rank ? `La nuit · ${rank}e appelé` : "La nuit";
  if (role.id === "loup_blanc") return `${base} · une nuit sur deux`;
  if (role.firstNightOnly) return `${base} · première nuit seulement`;
  return `${base} · chaque nuit`;
}

function CharactersPage({ onBack }: { onBack: () => void }) {
  const [query, setQuery] = useState("");
  const [camp, setCamp] = useState<CampFilter>("tous");
  const visibleRoles = ROLES.filter((r) => !r.hidden);
  const nightRank = new Map(
    [...visibleRoles].filter((r) => r.nightOrder !== null).sort((a, b) => (a.nightOrder ?? 0) - (b.nightOrder ?? 0)).map((r, i) => [r.id, i + 1] as const),
  );
  // Recherche insensible aux accents et à la casse, multi-mots :
  // « sorciere », « flute », « loup blanc » trouvent leur personnage.
  const filtered = visibleRoles.filter((r) => {
    if (camp !== "tous" && r.camp !== camp) return false;
    return matchesSearch(query, r.name, r.description);
  });
  const groups: { camp: CampFilter; title: string; roles: typeof filtered }[] = (
    [
      { camp: "village" as const, title: "Le Village", roles: filtered.filter((r) => r.camp === "village") },
      { camp: "loups" as const, title: "Les Loups-Garous", roles: filtered.filter((r) => r.camp === "loups") },
      { camp: "solo" as const, title: "Les Solitaires", roles: filtered.filter((r) => r.camp === "solo") },
    ] as const
  ).filter((g) => g.roles.length > 0);

  const filters: { id: CampFilter; label: string }[] = [
    { id: "tous", label: `Tous (${visibleRoles.length})` },
    { id: "village", label: "Village" },
    { id: "loups", label: "Loups" },
    { id: "solo", label: "Solitaires" },
  ];

  return (
    <div className="print-reference selectable-text min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <DocHeader title="Personnages & pouvoirs" kicker={`Le grimoire · ${visibleRoles.length} personnages`} onBack={onBack} />
      <main className="mx-auto max-w-3xl px-4 pb-16 pt-5">
        <p className="text-[15px] leading-relaxed text-[var(--dim)]">
          Les {visibleRoles.length} personnages disponibles pour une nouvelle partie, chacun avec son portrait peint pour ce livre de contes — on y reconnaît chaque carte du vrai jeu à ses signes distinctifs : la lune du Loup-Garou, la boule de cristal de la Voyante, les deux potions de la Sorcière, l'épée rouillée du Chevalier… Avec leur camp, leur pouvoir exact et le moment où ils agissent. Touche un filtre ou cherche un nom pour retrouver un personnage pendant une partie. Le Pyromane du livret n'est pas proposé pour l'instant : il attend les parties avec les bâtiments du Village — une partie ancienne qui le contient continue de le jouer comme avant.
        </p>

        <div className="no-print sticky top-[68px] z-10 -mx-1 mt-4 bg-[var(--bg)]/95 px-1 py-2 backdrop-blur">
          <label className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-1">
            <Search size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="sr-only">Rechercher un personnage</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
              placeholder="Rechercher : Voyante, potion, infection…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none"
            />
          </label>
          <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Filtrer par camp">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={camp === f.id}
                onClick={() => setCamp(f.id)}
                className={`rounded-full px-4 py-2 text-sm font-medium transition active:scale-[0.97] ${
                  camp === f.id ? "btn-primary" : "btn-ghost text-[var(--text)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 && (
          <p className="mt-8 text-center text-[var(--dim)]">Aucun personnage ne correspond à cette recherche.</p>
        )}

        {groups.map((g) => (
          <section key={g.camp} className="print-chapter mt-7">
            <div className="flex items-baseline gap-3 px-1">
              <h2 className="font-display text-[23px]">{g.title}</h2>
              <span className="font-sc text-[12px] uppercase text-[var(--dim)]">{g.roles.length} personnage{g.roles.length > 1 ? "s" : ""}</span>
            </div>
            <OrnamentRule className="mt-2 opacity-60" />
            <ul className="mt-4 space-y-3">
              {g.roles.map((r) => (
                <li key={r.id} className="panel print-card flex gap-4 p-4 sm:p-5">
                  <RolePortrait roleId={r.id} camp={r.camp} size="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <h3 className="font-display text-[19px] leading-tight">{r.name}</h3>
                      <CampTag camp={r.camp} />
                    </div>
                    <p className="mt-1.5 text-[14.5px] leading-relaxed text-[#ddd3b8]">{r.description}</p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-black/25 px-2.5 py-1 text-[12px] text-[var(--dim)]">
                        <Moon size={12} aria-hidden />
                        {nightLabel(r, nightRank)}
                      </span>
                      {r.max === 1 && (
                        <span className="rounded-full border border-[var(--border)] bg-black/25 px-2.5 py-1 text-[12px] text-[var(--dim)]">Exemplaire unique</span>
                      )}
                      {r.max === 2 && (
                        <span className="rounded-full border border-[var(--border)] bg-black/25 px-2.5 py-1 text-[12px] text-[var(--dim)]">À prendre par paire</span>
                      )}
                      {r.max === 3 && (
                        <span className="rounded-full border border-[var(--border)] bg-black/25 px-2.5 py-1 text-[12px] text-[var(--dim)]">À prendre par trio</span>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <button type="button" onClick={onBack} className="btn-primary font-sc mt-10 w-full rounded-xl px-5 py-3 text-[16px]">Retour à l'accueil</button>
      </main>
    </div>
  );
}
