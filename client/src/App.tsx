// Loup-Garou Immersif — the narrator's phone is the control center; the
// projection view is the collective screen. Both read the same saved game.

import { memo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
ArrowLeft,
BookOpenText,
ChevronDown,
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
WifiOff,
} from "lucide-react";
import type { GameState } from "./game";
import { ROLES, aliveCounts, boundGameState, journal, newGameState, nightSteps, repairPendingGameState, sanitizeGameState, vanishedNightStep, voteInstanceKey } from "./game";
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
import { pluralFr } from "./text";
import { NarratorScriptPage } from "./NarratorScript";
import { Projection } from "./Projection";
import { TableProjection } from "./TableVillage";
import {
clearPinFailures,
getCollectiveLockGameId,
getScreenPin,
pinLockRemainingMs,
recordPinFailure,
screenLockStorageAvailable,
setCollectiveLockGameId,
setScreenPin,
subscribeScreenLock,
} from "./screenLock";
import { clearPendingSave, loadPendingSaves, persistPendingSave } from "./pendingSave";
import { useWakeLock } from "./wakeLock";
import { useDisarmOnHide } from "./lifecycle";
import { MAX_SAVE_RETRIES, saveRetryDelayMs } from "./saveRetry";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";
import { isSaveBarrier, isStaleSaveGeneration, isSupersededSave } from "./saveQueue";
import { clearHunterDraft, clearVoteDraft } from "./voteDraft";
import { FullscreenButton, OrientationButton, OrientedPublicScreen, PrimaryButton, useFocusRescue, useLiveAnnouncement, useModalDialog, useProjectionOrientation, useRouletteEdges, useRovingTabIndex } from "./ui";
import { CampTag, OrnamentRule, RoleMedallion, SafeImage } from "./icons";
import { roleArt } from "./roleArt";
import { VILLAGE_NIGHT } from "./decorArt";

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
 * Écran public en pause : le narrateur a basculé la partie en « sans
 * écran » (ou en « un seul appareil », pour un écran de projection
 * resté ouvert) en pleine histoire. La surface publique ne montre
 * alors plus rien de la partie — ni prénoms, ni annonce, ni image
 * épinglée, ni révélation de la Voyante, ni boutons de tour — juste
 * la scène de titre et ce mot. L'état de la partie, lui, ne bouge
 * pas : dès que le narrateur rebasculera vers un mode projeté, cet
 * écran reprendra l'histoire exactement où elle en est.
 */
function PausedPublicScreen({ mode }: { mode: "sans_ecran" | "appareil_unique" }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-[5] flex items-center justify-center px-safe-offset-6 py-safe-offset-16">
      <div role="status" className="rise-in max-w-xl rounded-2xl border border-[#e9d9a8]/25 bg-black/55 px-8 py-7 text-center shadow-[0_24px_70px_rgba(0,0,0,0.7)] backdrop-blur-[3px]">
        <p className="font-sc text-[clamp(0.85rem,1.9vw,1.15rem)] uppercase tracking-[0.32em] text-[#e9d9a8]">
          Thiercelieux
        </p>
        <p className="font-display mt-3 text-[clamp(1.5rem,4vw,2.4rem)] italic leading-tight text-[#f5edd6]">
          {mode === "sans_ecran"
            ? "Le village se joue sans écran"
            : "Le village se joue sur l’appareil du narrateur"}
        </p>
        <p className="mt-3 text-[clamp(0.95rem,2vw,1.1rem)] leading-relaxed text-[#e9dfc6]">
          Cet écran est en pause : rien de la partie ne s’y affiche. Il reprendra
          de lui-même si le narrateur rebascule vers un mode projeté.
        </p>
      </div>
    </div>
  );
}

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
      const title = vanishedNightStep(game)?.title ?? step?.title;
      return `Nuit ${game.round}${title ? ` · ${title}` : ""}`;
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
  // Orientation choisie pour les écrans publics (projection, table,
  // écran collectif) : paysage ou portrait, retenue sur l'appareil.
  const { orientation, toggleOrientation, rotated } = useProjectionOrientation();
  // The narrator script opens from the home page and from inside a game;
  // remember where to return so consulting it mid-game loses nothing.
  const [scriptReturn, setScriptReturn] = useState<"home" | "narrator">("home");
  const [tab, setTab] = useState<Tab>("partie");
  const [gameId, setGameId] = useState<number | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  // Époque des panneaux latéraux : « Recommencer la partie » (depuis
  // cet écran, la projection ou la table — donc aussi via le sondage)
  // remonte les panneaux vierges, pour que recherche du journal, note
  // en brouillon, éditeur de prénoms ou phrase à publier de la partie
  // précédente ne fuient pas dans la nouvelle.
  const [panelEpoch, setPanelEpoch] = useState(0);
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

  // Retour en haut de page sur le téléphone du narrateur : changer
  // d'onglet (Joueurs → Journal…) ou de phase de partie (Joueurs →
  // Composition, nuit → aube…) repart du haut, au lieu d'atterrir à
  // la hauteur de défilement de l'écran précédent. Seulement en vue
  // narrateur, seulement quand l'onglet effectif ou la phase change
  // vraiment — jamais sur un re-rendu ou un sondage à phase égale,
  // jamais en entrant dans la vue (retour du Texte du narrateur,
  // ouverture d'une partie : on retrouve sa place), et jamais sur la
  // projection ni la table, qui ne défilent pas. Le conteneur réel
  // qui défile est la racine de l'espace ([data-generated-space-root],
  // position fixe + overflow), pas la fenêtre.
  const narratorScrollRef = useRef<{ view: View; tab: Tab; phase: GameState["phase"] | null; gameId: number | null } | null>(null);
  const narratorPhase = game?.phase ?? null;
  const narratorTab: Tab = narratorPhase === "assign" ? "partie" : tab;
  useLayoutEffect(() => {
    const prev = narratorScrollRef.current;
    narratorScrollRef.current = { view, tab: narratorTab, phase: narratorPhase, gameId };
    if (!prev || view !== "narrator" || prev.view !== "narrator" || prev.gameId !== gameId) return;
    if (prev.tab === narratorTab && prev.phase === narratorPhase) return;
    // Changement de phase seul, onglet panneau actif (Joueurs, Journal…) :
    // le narrateur y lit ou y corrige pendant que la projection avance —
    // on ne le renvoie pas en haut de page. Le retour en haut vaut pour
    // le changement d'onglet, et pour la phase dans l'onglet partie.
    if (prev.tab === narratorTab && narratorTab !== "partie") return;
    document.querySelector<HTMLElement>("[data-generated-space-root]")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [view, narratorTab, narratorPhase, gameId]);

  // Every screen follows the saved state: the projection polls fast, the
  // narrator's phone and the collective screen poll too, so a turn played
  // on one screen appears on the others instead of leaving them stale
  // (a stale screen's save is refused by the server — see enqueueSave).
  const projectionQuery = useQuery({
    queryKey: ["game", gameId],
    // Sondage révision d'abord : si la révision serveur est celle du
    // cache (ou derrière lui, sauvegarde locale en vol), l'état
    // complet n'est pas rechargé. Révision changée, cache absent ou
    // révision illisible : repli sur getGame complet. Partie
    // supprimée (exists=false) : { game: null }, les détachements
    // existants s'appliquent.
    queryFn: async () => {
      if (!gameId) return { game: null };
      const cached = queryClient.getQueryData<{ game: GameState | null }>(["game", gameId]);
      if (cached?.game) {
        const { exists, revision } = await api.getGameRevision({ id: gameId });
        if (!exists) return { game: null };
        if (revision !== null && revision <= (cached.game.revision ?? 0)) return cached;
      }
      return api.getGame({ id: gameId });
    },
    enabled: gameId !== null && (view === "projection" || view === "narrator" || view === "collective"),
    refetchInterval:
      view === "projection" ? 2000 : view === "narrator" || view === "collective" ? 2500 : false,
  });

  // A projection screen opened before (or without) picking a game attaches
  // itself to the most recent one, so the projector never sits on the title
  // scene while the narrator is already playing. It also keeps following:
  // if the narrator starts a NEW game while this screen is open — or
  // reopens an older one and plays it (its last update jumps ahead of the
  // attached game's) — the screen leaves the old one and attaches to the
  // story being played instead of staying frozen on the previous game.
  // If the attached game is deleted, it falls back to the most recent
  // remaining one; if none remains, it detaches entirely and returns to
  // the title scene — never the deleted game's names or secrets.
  const gamesPollQuery = useQuery({
    queryKey: ["games"],
    queryFn: () => api.listGames({}),
    enabled: view === "projection",
    refetchInterval: view === "projection" ? 3000 : false,
  });
  // Dernière modification connue de la partie raccrochée : c'est elle qui
  // distingue « le narrateur a repris une autre partie » (une autre
  // partie passe devant avec une modification plus récente que tout ce
  // que cette partie-ci a connu depuis le raccrochage) d'un simple
  // raccrochage initial sur une partie qui n'était pas la plus récente.
  const attachedUpdatedRef = useRef<{ id: number; updatedAt: string } | null>(null);
  // Vérification d'une partie raccrochée absente de la liste sondée
  // (50 plus récentes) : elle peut simplement être plus ancienne que
  // la fenêtre, pas supprimée. On la vérifie par getGame avant de
  // basculer sur la plus récente ; signature = partie + tête de liste
  // au moment de la vérification, pour ne pas revérifier à chaque
  // sondage tant que la tête ne change pas.
  const attachedCheckRef = useRef<{ id: number; signature: string; exists: boolean } | null>(null);
  const attachedCheckInFlightRef = useRef<string | null>(null);
  useEffect(() => {
    if (view !== "projection") return;
    const list = gamesPollQuery.data?.games;
    if (!list) return;
    if (list.length === 0) {
      // Plus aucune partie au registre : celle qui était projetée a été
      // supprimée, et il n'y a rien à projeter à la place. On se
      // détache — la scène de titre, sans aucun prénom de l'ancienne.
      if (gameId !== null) {
        attachedUpdatedRef.current = null;
        setGameId(null);
        setGame(null);
        setSaveError("");
      }
      return;
    }
    const latest = list[0];
    if (!latest) return;
    if (gameId === null) {
      attachedUpdatedRef.current = { id: latest.id, updatedAt: latest.updatedAt };
      setGameId(latest.id);
      return;
    }
    const attached = list.find((g) => g.id === gameId);
    if (!attached) {
      // Absente des 50 plus récentes : supprimée, ou simplement plus
      // ancienne que la fenêtre sondée ? Vérifier par getGame avant
      // de conclure à une suppression et de basculer sur la plus
      // récente — sinon rouvrir une vieille partie sur le téléphone
      // ferait sauter la projection sur une autre histoire.
      const signature = `${gameId}:${latest.id}:${latest.updatedAt}`;
      const check = attachedCheckRef.current;
      if (check && check.id === gameId && check.signature === signature) {
        if (check.exists) {
          // Elle existe toujours : on reste raccroché. La tête de
          // liste actuelle devient le repère connu — si une partie
          // encore plus récente apparaît ensuite (nouvelle partie),
          // la bascule normale reprendra.
          const known = attachedUpdatedRef.current;
          if (!known || known.id !== gameId || latest.updatedAt > known.updatedAt) {
            attachedUpdatedRef.current = { id: gameId, updatedAt: latest.updatedAt };
          }
          return;
        }
        // Vérifiée supprimée : repli sur la plus récente.
        attachedUpdatedRef.current = { id: latest.id, updatedAt: latest.updatedAt };
        setGameId(latest.id);
        setGame(null);
        setSaveError("");
        return;
      }
      if (attachedCheckInFlightRef.current !== signature) {
        attachedCheckInFlightRef.current = signature;
        const checkedId = gameId;
        void api
          .getGame({ id: checkedId })
          .then((result) => {
            attachedCheckRef.current = {
              id: checkedId,
              signature,
              exists: result.game !== null,
            };
            // Relancer l'effet avec les mêmes données pour appliquer
            // le verdict sans attendre le prochain sondage.
            void queryClient.invalidateQueries({ queryKey: ["games"] });
          })
          .catch(() => {
            // Lecture impossible (connexion) : ne rien conclure, on
            // réessaiera au prochain sondage.
          })
          .finally(() => {
            if (attachedCheckInFlightRef.current === signature) {
              attachedCheckInFlightRef.current = null;
            }
          });
      }
      return;
    }
    const known = attachedUpdatedRef.current;
    if (!known || known.id !== gameId) {
      // Raccrochage initial (depuis l'accueil, sur une partie précise) :
      // on retient son état de modification sans basculer ailleurs.
      attachedUpdatedRef.current = { id: gameId, updatedAt: attached.updatedAt };
      return;
    }
    const knownUpdatedAt =
      attached.updatedAt > known.updatedAt ? attached.updatedAt : known.updatedAt;
    attachedUpdatedRef.current = { id: gameId, updatedAt: knownUpdatedAt };
    // The list is ordered by last update: another game at the top whose
    // last update is newer than anything the attached game has known
    // since this screen attached means the narrator has moved on to
    // that story (new game, or an older one reopened and played).
    if (latest.id !== gameId && latest.updatedAt > knownUpdatedAt) {
      attachedUpdatedRef.current = { id: latest.id, updatedAt: latest.updatedAt };
      setGameId(latest.id);
      setGame(null);
      setSaveError("");
    }
  }, [view, gameId, gamesPollQuery.data]);

  // Lectures du sondage en échec répété : si le Wi-Fi de l'ordinateur du
  // vidéoprojecteur lâche en pleine nuit, la projection restait figée
  // sur la dernière scène sans aucun signe, et le narrateur croyait
  // qu'elle suivait ; même silence sur le téléphone et l'écran
  // collectif, dont l'état périmé ne se découvrait qu'au refus de
  // sauvegarde. On signale donc, discrètement et sans bloquer, quand
  // les lectures échouent depuis quelques secondes — pas au premier
  // hoquet : le délai laisse passer les reprises automatiques de la
  // requête et au moins un sondage suivant. L'indicateur disparaît
  // tout seul dès qu'une lecture réussit à nouveau. Il ne dit rien de
  // la partie (aucun rôle, aucun choix) et coexiste avec le bandeau
  // d'échec d'enregistrement, qui reste l'affaire des écritures.
  const [readStale, setReadStale] = useState(false);
  const readErrorSinceRef = useRef<number | null>(null);
  const pollErroring =
    (view === "projection" || view === "narrator" || view === "collective") &&
    (projectionQuery.isError || (view === "projection" && gamesPollQuery.isError));
  useEffect(() => {
    if (!pollErroring) {
      readErrorSinceRef.current = null;
      setReadStale(false);
      return;
    }
    if (readErrorSinceRef.current === null) readErrorSinceRef.current = Date.now();
    const delay = readErrorSinceRef.current + 4000 - Date.now();
    if (delay <= 0) {
      setReadStale(true);
      return;
    }
    const timer = window.setTimeout(() => setReadStale(true), delay);
    return () => window.clearTimeout(timer);
  }, [pollErroring, projectionQuery.errorUpdatedAt, gamesPollQuery.errorUpdatedAt]);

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
  // Code / verrou changés depuis un autre onglet du même appareil
  // (code créé, changé ou réinitialisé, verrou posé ou levé, essais
  // comptés ailleurs) : cet écran les voit sans rechargement. Le
  // verrou React est resynchronisé et un compteur force le rendu pour
  // que l'accueil verrouillé, le voile de secret et la demande
  // d'écran collectif relisent le code à jour. La vue courante n'est
  // jamais arrachée : si cet écran est face aux joueurs (collectif),
  // il le reste — seul le code à taper pour en sortir a pu changer,
  // et il n'est affiché nulle part ici.
  const [, setPinEpoch] = useState(0);
  useEffect(
    () =>
      subscribeScreenLock(() => {
        setCollectiveLockId(getCollectiveLockGameId());
        setPinEpoch((epoch) => epoch + 1);
      }),
    [],
  );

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

  // Voile au retour d'arrière-plan : si le téléphone passe en
  // arrière-plan (appel, changement d'application, écran éteint)
  // alors qu'un secret est à l'écran — registre des rôles, journal,
  // attribution des cartes, tour de nuit en cours (choix des loups,
  // révélation de la Voyante…) — le secret ne doit pas rester affiché
  // tel quel pour quiconque reprend le téléphone. Au retour, un voile
  // discret demande un toucher pour réafficher ; pas de code (le code
  // reste celui de l'écran collectif), et aucun voile si aucun secret
  // n'était visible. En mode un seul appareil AVEC code, le
  // reverrouillage ci-dessus prend le relais ; sans code défini
  // (basculé depuis le panneau Projection ou choisi à la préparation
  // sans jamais créer de code), rien ne reverrouillerait — le voile
  // s'applique donc aussi, tant qu'aucun code n'existe. La révélation
  // de la Voyante sur la projection n'est pas concernée : elle vit
  // sur l'écran collectif, pas ici.
  const [secretVeil, setSecretVeil] = useState(false);
  const secretVisible =
    view === "narrator" &&
    game !== null &&
    (game.options.displayMode !== "appareil_unique" || !getScreenPin()) &&
    pinFlow === null &&
    (tab === "joueurs" ||
      tab === "journal" ||
      (tab === "partie" &&
        (game.phase === "assign" ||
          game.phase === "night" ||
          // Composition : la division du Sectaire s'y désigne en
          // secret. Élection du Maire : les avertissements privés sur
          // la distribution (Sectaire nommé, cartes restées au centre)
          // y sont affichés pour le narrateur seul.
          game.phase === "setup_roles" ||
          game.phase === "mayor_election")));
  useEffect(() => {
    if (!secretVisible) return;
    const veil = () => {
      if (document.visibilityState === "hidden") setSecretVeil(true);
    };
    const veilOnHide = () => setSecretVeil(true);
    // Retour système (bouton retour / avant du navigateur, geste
    // iOS) : la page peut revenir du cache arrière-avant telle
    // quelle, secret affiché — le voile se repose à la restauration,
    // même si `pagehide` n'avait pas été livré (navigation privée,
    // onglet gelé…). Aucun stockage n'est requis : tout est en
    // mémoire, donc rien ne peut planter ni piéger l'utilisateur.
    const veilOnRestore = (e: PageTransitionEvent) => {
      if (e.persisted) setSecretVeil(true);
    };
    document.addEventListener("visibilitychange", veil);
    window.addEventListener("pagehide", veilOnHide);
    window.addEventListener("pageshow", veilOnRestore);
    return () => {
      document.removeEventListener("visibilitychange", veil);
      window.removeEventListener("pagehide", veilOnHide);
      window.removeEventListener("pageshow", veilOnRestore);
    };
  }, [secretVisible]);

  // Annonce polie des changements d'étape, de phase et d'écran côté
  // narrateur (lecteur d'écran), et reprise du focus clavier quand le
  // bouton d'avancement vient de disparaître sous la touche Entrée.
  // La projection et l'écran collectif annoncent leur propre texte
  // public (voir Projection.tsx) ; la table a déjà son étiquette
  // d'étape en role=status. Aucun secret n'est annoncé ici au-delà du
  // titre d'étape déjà affiché en tête de l'écran du narrateur.
  // Recommencer la partie, détecté sur la transition d'état quelle
  // que soit la surface qui l'a déclenché : les brouillons locaux de
  // vote / Servante / Chasseur de l'ancienne partie sont effacés (une
  // instance de vote de la nouvelle partie pourrait sinon hériter
  // d'un comptage abandonné : mêmes joueurs, même tour) et les
  // panneaux latéraux repartent vierges (voir panelEpoch).
  const prevPhaseRef = useRef<GameState["phase"] | null>(null);
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = game?.phase ?? null;
    if (
      prev === "game_over" &&
      game &&
      (game.phase === "assign" || game.phase === "setup_roles")
    ) {
      clearVoteDraft(gameId);
      clearHunterDraft(gameId);
      setPanelEpoch((epoch) => epoch + 1);
    }
  }, [game, gameId]);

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
      setPinFlow({ ...pinFlow, attempt: pinFlow.attempt + 1, error: "Trop de codes faux : attends la fin du délai avant de réessayer." });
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
            ? `Code incorrect — les secrets du narrateur restent bien gardés. Nouvel essai possible dans ${Math.round(waitMs / 1000)} ${pluralFr(Math.round(waitMs / 1000), "seconde", "secondes")}.`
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
          ? `Quatre chiffres, connus de toi seul : il faudra les retaper pour quitter l’écran collectif et retrouver tes écrans secrets.${
              screenLockStorageAvailable()
                ? ""
                : " Attention : ce navigateur refuse de conserver le code (navigation privée ?) — il ne vaudra que pour cette session, et fermer l’application lèvera le verrouillage."
            }`
          : pinFlow.stage === "confirm"
            ? "Retape les mêmes quatre chiffres pour les valider."
            : "Entre ton code pour quitter l’écran collectif et retrouver l’interface du narrateur."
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
  // File de sauvegardes explicite (coalescence) : voir enqueueSave.
  const saveQueueRef = useRef<
    {
      id: number;
      next: GameState;
      generation: number;
      capturedBase: number;
      baseMode: "chain" | "exact";
      barrier: boolean;
    }[]
  >([]);
  const saveRunningRef = useRef(false);
  const lastEnqueuedRef = useRef(new Map<number, { phase: GameState["phase"]; scene: GameState["scene"] }>());
  const pendingSavesRef = useRef(0);
  const lastRevisionRef = useRef(new Map<number, number>());
  const generationRef = useRef(new Map<number, number>());
  const dirtyRef = useRef(false);
  const gameIdRef = useRef<number | null>(null);
  useEffect(() => {
    gameIdRef.current = gameId;
  }, [gameId]);
  // L'écran courant, pour les réponses de sauvegarde asynchrones : une
  // partie supprimée ne renvoie pas la projection à l'accueil (le
  // registre et ses parties n'ont rien à faire sur le tableau) — elle
  // se détache et se raccroche à la partie courante, ou à la scène de
  // titre s'il n'en reste aucune.
  const viewRef = useRef<View>(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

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
          "L’enregistrement n’a toujours pas pu partir — vérifie ta connexion, la partie continue sur cet appareil. Touche « Réessayer maintenant » quand elle revient.",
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
    // Au retour de la connexion : renvoyer l'état en attente, et relire
    // aussitôt plutôt qu'attendre le prochain sondage — l'indicateur
    // « Connexion perdue » s'éteint dès que cette lecture réussit.
    const onOnline = () => {
      retryUnsavedNow();
      void queryClient.invalidateQueries({ queryKey: ["game"] });
      void queryClient.invalidateQueries({ queryKey: ["games"] });
    };
    window.addEventListener("online", onOnline);
    // Retour au premier plan : le minuteur de reprise a pu être gelé
    // ou bridé pendant l'arrière-plan ; si un état attend toujours sa
    // confirmation, on le renvoie tout de suite plutôt qu'à la
    // prochaine échéance bridée. Rien en attente : rien ne part.
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        unsavedStateRef.current.size > 0 &&
        pendingSavesRef.current === 0
      ) {
        retryUnsavedNow();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // retryUnsavedNow ne lit que des refs et des setters stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    },
    [],
  );

  function enqueueSave(
    id: number,
    rawNext: GameState,
    isRetry = false,
    // "chain" : état construit sur cet écran à partir de l'état local
    // courant (touches rapprochées, reprise d'un état non confirmé) —
    // descendant prouvé de notre propre sauvegarde précédente, sa base
    // peut être promue à la révision qu'elle vient de créer.
    // "exact" : état reconstruit sur une relecture serveur (épinglage
    // galerie) — sa base est exactement la révision relue, jamais
    // promue : si la partie a avancé entre la relecture et l'envoi,
    // le serveur refuse au lieu d'écraser cet avancement.
    baseMode: "chain" | "exact" = "chain",
  ) {
    // Dernier garde-fou avant envoi : l'état est ramené dans les
    // bornes du schéma serveur (journal, annonces, textes…) pour
    // qu'une très longue partie ne fasse jamais échouer
    // l'enregistrement sur une limite de taille.
    const next = boundGameState(rawNext);
    const generation = generationRef.current.get(id) ?? 0;
    const capturedBase = next.revision ?? 0;
    unsavedStateRef.current.set(id, next);
    // L'état en attente survit à un rechargement / une fermeture
    // d'onglet : il est conservé sur cet appareil jusqu'à la
    // confirmation serveur, puis renvoyé au redémarrage par ce même
    // canal (voir pendingSave.ts). Effacé à l'acceptation de cet
    // état exact, ou au refus qui resynchronise l'écran.
    persistPendingSave(id, next);
    if (!isRetry) {
      // Action du narrateur : elle remplace la reprise en attente (son
      // propre échec éventuel en reprogrammera une) et repart d'un
      // compteur d'essais neuf — la borne ne s'applique qu'à partir du
      // moment où plus rien ne se passe sur cet écran.
      cancelSaveRetry();
      retryAttemptsRef.current = 0;
    }
    // Coalescence : en rafale (steppers de composition, sièges,
    // maison déplacée au clavier ~30/s), un état intermédiaire déjà
    // dépassé par un état plus récent de la même partie, même
    // génération, mode chain, n'a pas à partir sur le réseau — le
    // dernier état contient tout. Barrières, jamais sautées : un
    // état portant une annonce ou une révélation de vote (les autres
    // écrans doivent la voir), un changement de phase ou de scène,
    // et une entrée exact (épinglage galerie, base relue).
    const previous =
      lastEnqueuedRef.current.get(id) ??
      (() => {
        const cached = queryClient.getQueryData<{ game: GameState | null }>(["game", id])?.game;
        return cached ? { phase: cached.phase, scene: cached.scene } : null;
      })();
    const barrier = isSaveBarrier(next, previous, baseMode);
    lastEnqueuedRef.current.set(id, { phase: next.phase, scene: next.scene });
    pendingSavesRef.current += 1;
    syncSaveGuard();
    saveQueueRef.current.push({ id, next, generation, capturedBase, baseMode, barrier });
    void processSaveQueue();
  }

  async function processSaveQueue() {
    if (saveRunningRef.current) return;
    saveRunningRef.current = true;
    try {
      for (;;) {
        const entry = saveQueueRef.current.shift();
        if (!entry) break;
        const { id, next, generation, capturedBase, baseMode } = entry;
        // État intermédiaire dépassé : sauté sans toucher ni au
        // pending localStorage ni à unsavedStateRef (ils portent le
        // dernier état), ni à la reprise. Le dernier état garde
        // exactement le comportement d'avant en succès, conflit et
        // échec.
        const superseded = isSupersededSave(entry, saveQueueRef.current);
        if (superseded) {
          pendingSavesRef.current -= 1;
          syncSaveGuard();
          continue;
        }
        // Après un refus, les sauvegardes déjà en file partaient de
        // l'état périmé : elles sont abandonnées une à une, l'écran a
        // été resynchronisé et le narrateur refait son action au
        // propre. Surtout pas un arrêt de la file : l'action refaite
        // (nouvelle génération) peut déjà attendre derrière les
        // anciennes, elle doit partir sans qu'une autre action ait à
        // relancer le traitement.
        if (isStaleSaveGeneration(generation, generationRef.current.get(id) ?? 0)) {
          pendingSavesRef.current -= 1;
          syncSaveGuard();
          continue;
        }
      try {
        const last = lastRevisionRef.current.get(id);
        // Touches rapprochées sur cet écran : l'état local porte encore
        // l'ancienne révision, mais notre propre sauvegarde précédente
        // vient de créer la suivante — c'est elle la base. Un état venu
        // d'un sondage plus récent (révision supérieure) garde la sienne.
        const baseRevision =
          baseMode === "chain" && last !== undefined && capturedBase <= last ? last : capturedBase;
        const result = await api.saveGame({ id, state: next, baseRevision });
        if (result.ok) {
          lastRevisionRef.current.set(id, result.revision);
          // Confirmé (y compris renvoi idempotent après réponse
          // perdue) : cet état exact n'a plus à survivre sur
          // l'appareil. Un état plus récent en attente derrière lui
          // n'est pas touché.
          clearPendingSave(id, next);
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
          // Pas d'invalidation de la query : le client a déjà l'état
          // exact, la recharger re-rendrait tout le village après
          // chaque action. Si cet état confirmé est le plus récent,
          // le cache reçoit sa révision serveur : le sondage
          // « révision d'abord » le reconnaîtra sans getGame complet.
          if (unsavedStateRef.current.get(id) === undefined) {
            queryClient.setQueryData(["game", id], {
              game: { ...next, revision: result.revision },
            });
          }
        } else {
          generationRef.current.set(id, generation + 1);
          lastEnqueuedRef.current.delete(id);
          if (result.game) lastRevisionRef.current.set(id, result.game.revision);
          // Refus de conflit (ou partie supprimée) : ne jamais
          // réessayer l'état refusé, l'écran se resynchronise — ni
          // le ressusciter au prochain démarrage depuis l'appareil.
          unsavedStateRef.current.delete(id);
          clearPendingSave(id);
          cancelSaveRetry();
          retryAttemptsRef.current = 0;
          if (gameIdRef.current === id) {
            dirtyRef.current = false;
            setCanRetrySave(false);
            if (result.game) {
              setGame(result.game);
              queryClient.setQueryData(["game", id], { game: result.game });
              setSaveError(
                "Un autre écran a fait avancer la partie : cet écran s’est resynchronisé sur l’état le plus récent — refais ton action si besoin.",
              );
            } else {
              setSaveError("Cette partie n’est plus disponible : elle a été supprimée depuis un autre écran.");
              setGame(null);
              setGameId(null);
              // Sur la projection, on reste sur la projection : le
              // sondage du registre la raccrochera à la partie
              // courante (ou à la scène de titre). L'accueil, ses
              // parties et leurs secrets ne passent jamais au tableau.
              if (viewRef.current !== "projection") setView("home");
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
            "L’enregistrement a échoué — vérifie ta connexion, la partie continue sur cet appareil. Nouvel essai automatique dans quelques instants.",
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
      }
    } finally {
      saveRunningRef.current = false;
    }
  }

  // Reprise au démarrage : un état resté en attente de confirmation
  // sur cet appareil (rechargement, fermeture d'onglet, plantage
  // pendant l'envoi) est renvoyé par le canal protégé par révision.
  // Déjà accepté côté serveur (réponse perdue) : reconnu idempotent.
  // Partie avancée ailleurs entre-temps : refusé, rien n'est écrasé.
  // Partie supprimée : rien ne ressuscite. Aucun affichage de l'état
  // repris : l'accueil (verrouillé ou non) reste ce qu'il était.
  const pendingRestoredRef = useRef(false);
  useEffect(() => {
    if (pendingRestoredRef.current) return;
    pendingRestoredRef.current = true;
    for (const pending of loadPendingSaves()) {
      // Un état en attente d'une version antérieure ou abîmé est réparé
      // avec la même tolérance qu'un état relu ; illisible, il est
      // abandonné proprement (et retiré du stockage) plutôt que de
      // bloquer le démarrage ou de boucler en reprises refusées.
      try {
        const repaired = repairPendingGameState(pending.state);
        if (!repaired) {
          console.warn(`État en attente illisible pour la partie ${pending.id} : abandonné.`);
          clearPendingSave(pending.id);
          continue;
        }
        enqueueSave(pending.id, repaired, true);
      } catch (error) {
        console.warn(`Renvoi de l’état en attente de la partie ${pending.id} impossible : abandonné.`, error);
        clearPendingSave(pending.id);
      }
    }
    // enqueueSave ne lit que des refs et des setters stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Séquence des actions locales et des épinglages galerie : un
  // épinglage relit la partie de façon asynchrone — si une action
  // locale plus récente (ou un second épinglage) intervient pendant
  // la relecture, le premier épinglage abandonne au lieu d'écraser
  // l'action, et deux épinglages rapides finissent dans l'ordre du
  // dernier clic.
  const localSaveSeqRef = useRef(0);
  const pinSeqRef = useRef(0);

  const save = (rawNext: GameState) => {
    if (!gameId) return;
    localSaveSeqRef.current += 1;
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
    localSaveSeqRef.current += 1;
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
    const pinSeq = (pinSeqRef.current += 1);
    const localSeqAtStart = localSaveSeqRef.current;
    void (async () => {
      let base: GameState | null = game;
      try {
        const fresh = await api.getGame({ id });
        if (fresh.game) base = fresh.game;
      } catch {
        // Keep the phone's local copy as the base.
      }
      // Pendant la relecture, une action locale plus récente, un
      // second épinglage ou un changement de partie a eu lieu : cet
      // épinglage abandonne, il n'écrase rien. Même abandon si un
      // état local non confirmé attend encore le serveur — la base
      // relue ne le contient pas.
      const unsaved = unsavedStateRef.current.get(id);
      if (
        pinSeq !== pinSeqRef.current ||
        localSeqAtStart !== localSaveSeqRef.current ||
        gameIdRef.current !== id ||
        (unsaved !== undefined && base !== null && (unsaved.revision ?? 0) >= (base.revision ?? 0))
      ) {
        return;
      }
      if (!base) return;
      const next: GameState = { ...sanitizeGameState(base).state };
      if (patch.manualImage !== undefined) next.manualImage = patch.manualImage;
      if (patch.scene !== undefined) next.scene = patch.scene;
      if (patch.sceneText !== undefined) next.sceneText = patch.sceneText;
      if (patch.announcement !== undefined) next.announcement = patch.announcement;
      if (patch.voteReveal !== undefined) next.voteReveal = patch.voteReveal;
      const bounded = boundGameState(next);
      setGame(bounded);
      // Base exacte : la révision relue, sans promotion (voir enqueueSave).
      enqueueSave(id, bounded, false, "exact");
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
    if (!gameId) return;
    const data = projectionQuery.data;
    if (!data) return;
    if (data.game === null) {
      // Partie supprimée depuis un autre écran : on se détache tout de
      // suite, même si une sauvegarde locale était en échec ou en vol —
      // l'écran collectif ne doit pas continuer d'afficher les prénoms
      // (ni la révélation en cours) d'une partie qui n'existe plus, et
      // la reprise automatique n'a plus rien à renvoyer (le serveur
      // refuserait de toute façon, sans rien ressusciter). En mode un
      // seul appareil, l'accueil verrouillé prend le relais.
      if (game) {
        unsavedStateRef.current.delete(gameId);
        clearPendingSave(gameId);
        cancelSaveRetry();
        retryAttemptsRef.current = 0;
        dirtyRef.current = false;
        setCanRetrySave(false);
        syncSaveGuard();
        setSaveError("Cette partie n’est plus disponible : elle a été supprimée depuis un autre écran.");
        setGame(null);
        setGameId(null);
        setView("home");
      }
      return;
    }
    if (pendingSavesRef.current > 0 || dirtyRef.current) return;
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
          "Cette partie n’a pas pu être relue : son état enregistré est illisible, ou elle a été supprimée depuis un autre écran. Si elle est encore au registre, elle est conservée telle quelle, rien n’a été effacé — tu peux la supprimer depuis le registre si elle ne sert plus.",
        );
        // Le registre se relit : si elle avait été supprimée ailleurs,
        // sa carte disparaît au lieu de rester touchable pour rien.
        void queryClient.invalidateQueries({ queryKey: ["games"] });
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
                  `Partie relue et assainie à l’ouverture : ${repairs.join(" ; ")}.`,
                ),
              }
            : clean;
        setSaveError(
          repairs.length === 0
            ? ""
            : repairs.length <= 4
              ? `Cette partie a été relue avec quelques réparations : ${repairs.join(" ; ")}. L’original n’a pas été touché ; l’état assaini s’enregistrera à ta prochaine action.`
              : `Cette partie a été relue avec ${repairs.length} réparations (références à des joueurs absents retirées, liens et couronne remis en ordre…) — le détail est dans le journal. L’original n’a pas été touché ; l’état assaini s’enregistrera à ta prochaine action.`,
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
          // Même abandon pour la copie sur l'appareil — sauf si un
          // envoi est encore en vol (reprise au démarrage) : son
          // échec éventuel doit pouvoir être repris au prochain
          // démarrage plutôt que perdu en silence.
          if (pendingSavesRef.current === 0) clearPendingSave(id);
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
    onError: () => setSaveError("Impossible d’ouvrir cette partie."),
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
  // Pastille discrète des lectures en échec répété (voir pollErroring
  // plus haut) : dans le coin haut-droit, sous le bouton de retour, sans
  // jamais recouvrir la plaque de tour ni le vote, et sans capter les
  // touchers. Distincte du bandeau d'enregistrement (rouge, en haut au
  // centre) : les deux peuvent coexister sans se recouvrir.
  const readStalePill = readStale ? (
    <div
      role="status"
      className="pointer-events-none fixed right-safe-offset-4 top-safe-offset-16 z-20 flex max-w-[min(78vw,340px)] items-center gap-2 rounded-full border border-[#6d5c2e]/80 bg-[#2b2110]/92 px-3.5 py-2 text-[12.5px] leading-snug text-[#eec27a] backdrop-blur tv:right-12 tv:top-24 tv:text-sm"
    >
      <WifiOff size={15} aria-hidden className="shrink-0" />
      <span>Connexion perdue — l’écran peut ne plus être à jour.</span>
    </div>
  ) : null;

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
    // plantage ni un écran figé. La copie locale ne sert que tant que
    // le sondage n'a rien rapporté : dès qu'il rapporte « plus de
    // partie » (supprimée depuis un autre écran), on n'affiche pas
    // l'ancienne copie — ses prénoms et ses secrets ont disparu avec
    // la partie.
    const projectedRaw = projectionQuery.data ? projectionQuery.data.game : game;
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
    // Le mode d'affichage fait foi, même changé en pleine partie depuis
    // le téléphone : « sans écran » et « un seul appareil » mettent
    // cette projection en pause (scène de titre, aucun bouton de tour,
    // aucune révélation) au lieu de continuer à montrer — et piloter —
    // une partie que le narrateur a décidé de ne plus projeter ici.
    const pausedMode =
      projected &&
      (projected.options.displayMode === "sans_ecran" ||
        projected.options.displayMode === "appareil_unique")
        ? projected.options.displayMode
        : null;
    return (
      <div>
        <OrientedPublicScreen rotated={rotated}>
          {pausedMode ? (
            <>
              <MemoProjection key="paused" game={null} gameId={null} />
              <PausedPublicScreen mode={pausedMode} />
            </>
          ) : tableMode ? (
            // Keyée par partie : quand la projection se raccroche à une
            // autre histoire (nouvelle, rouverte, ou après suppression),
            // le village repart propre — aucun état local de l'ancienne
            // (maison sélectionnée, confirmation armée…) ne la suit.
            <MemoTableProjection key={gameId ?? "none"} game={projected} save={projectionSave} />
          ) : (
            <MemoProjection key={gameId ?? "none"} game={projected} save={projectionSave} gameId={gameId} />
          )}
        </OrientedPublicScreen>
        {saveError && (
          <div
            role="alert"
            className="fixed left-1/2 top-safe-offset-4 z-20 flex w-[min(92vw,560px)] -translate-x-1/2 flex-wrap items-center justify-center gap-y-1.5 rounded-xl border border-[#7c3a30] bg-[#2a1215]/95 px-4 py-2.5 text-center text-sm leading-relaxed text-[#f0b3aa] backdrop-blur"
          >
            <span>{saveError}</span>
            {retrySaveButton}
          </div>
        )}
        {readStalePill}
        {/* Plein écran navigateur : la barre du navigateur sort du
            cadre projeté. Absent là où l'API n'existe pas (iPhone).
            Sur la table, icône seule à côté de la flèche de retour —
            le coin haut-gauche y est déjà pris par « Placer les
            joueurs » ; sur la projection classique, pastille étiquetée
            en miroir du retour. À côté, la bascule paysage / portrait
            de la surface projetée (voir ui.tsx) : ces boutons du coin
            restent dans le sens de l'appareil, seule la surface pivote. */}
        {tableMode ? (
          <>
            <OrientationButton
              orientation={orientation}
              onToggle={toggleOrientation}
              variant="icon"
              className="fixed right-safe-offset-31 top-safe-offset-3 z-10 tv:right-[10rem] tv:top-8 tv:p-3"
            />
            <FullscreenButton
              variant="icon"
              className="fixed right-safe-offset-17 top-safe-offset-3 z-10 tv:right-[6.5rem] tv:top-8 tv:p-3"
            />
          </>
        ) : (
          <div className="fixed left-safe-offset-4 top-safe-offset-4 z-10 flex flex-col items-start gap-2 tv:left-12 tv:top-8">
            <FullscreenButton className="tv:min-h-0 tv:px-4 tv:py-2 tv:text-sm" />
            <OrientationButton orientation={orientation} onToggle={toggleOrientation} />
          </div>
        )}
        {/* Sur la table, aucun écran de narrateur : le retour se fait
            discret, une petite flèche dans le coin, sans texte. */}
        <button
          type="button"
          autoFocus={spaceTarget === "tv" && !tableMode && projected?.phase !== "game_over"}
          aria-label={game ? "Retour au narrateur" : "Retour à l’accueil"}
          onClick={() => setView(game ? "narrator" : "home")}
          className={
            tableMode
              ? "fixed right-safe-offset-3 top-safe-offset-3 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full border border-[#ece1c6]/25 bg-black/60 p-2 text-[#ece1c6] backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:right-12 tv:top-8 tv:p-3"
              : "fixed right-safe-offset-4 top-safe-offset-4 z-10 flex items-center gap-2 rounded-full border border-[#c9a24b]/40 bg-black/60 px-4 py-2.5 text-sm text-[#ece1c6]/90 backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:right-12 tv:top-8 tv:min-h-0 tv:px-4 tv:py-2 tv:text-sm"
          }
        >
          <ArrowLeft size={16} aria-hidden />
          {!tableMode && (game ? "Retour au narrateur" : "Retour à l’accueil")}
        </button>
      </div>
    );
  }

  // Single-device collective screen: the same public picture as the
  // projection, on this phone — and the only way back to the narrator is
  // the code pad.
  // Si le mode a été changé depuis un autre écran pendant que ce
  // téléphone est face aux joueurs, la surface suit le mode — village
  // sur la table, projection classique, ou pause nette en « sans
  // écran » — sans jamais retomber sur les écrans secrets : le code
  // reste la seule sortie.
  if (view === "collective" && game) {
    const collectiveMode = game.options.displayMode;
    return (
      <div>
        <OrientedPublicScreen rotated={rotated}>
          {collectiveMode === "sans_ecran" ? (
            <>
              <MemoProjection key="paused" game={null} gameId={null} />
              <PausedPublicScreen mode="sans_ecran" />
            </>
          ) : collectiveMode === "table" ? (
            <MemoTableProjection key={gameId ?? "none"} game={game} save={save} />
          ) : (
            <MemoProjection key={gameId ?? "none"} game={game} save={save} gameId={gameId} />
          )}
        </OrientedPublicScreen>
        {saveError && (
          <div
            role="alert"
            className="fixed left-1/2 top-safe-offset-4 z-20 flex w-[min(92vw,560px)] -translate-x-1/2 flex-wrap items-center justify-center gap-y-1.5 rounded-xl border border-[#7c3a30] bg-[#2a1215]/95 px-4 py-2.5 text-center text-sm leading-relaxed text-[#f0b3aa] backdrop-blur"
          >
            <span>{saveError}</span>
            {retrySaveButton}
          </div>
        )}
        {readStalePill}
        <div className="fixed left-safe-offset-4 top-safe-offset-4 z-10 flex flex-col items-start gap-2">
          <FullscreenButton />
          <OrientationButton orientation={orientation} onToggle={toggleOrientation} />
        </div>
        <button
          type="button"
          onClick={() => setPinFlow({ purpose: "exit", stage: "unlock", attempt: 0 })}
          className="fixed bottom-safe-offset-4 right-safe-offset-4 z-10 flex items-center gap-2 rounded-full border border-[#c9a24b]/40 bg-black/60 px-4 py-2.5 text-sm text-[#ece1c6]/90 backdrop-blur transition hover:bg-black/80 focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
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
        backLabel={backToGame ? "la partie" : "l’accueil"}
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
  // Pendant l'attribution des cartes, le téléphone circule de main en
  // main : le chrome du narrateur disparaît (onglets Joueurs/Journal —
  // le registre secret et la composition journalisée —, retour à
  // l'accueil et ses suppressions, Texte, Projection). Le joueur qui
  // tient le téléphone ne voit que la liste des prénoms et sa fenêtre
  // de saisie ; le narrateur retrouve tout dès l'élection du Maire, ou
  // en revenant à la composition. L'onglet actif est forcé sur la
  // partie : un retour à l'attribution depuis l'élection, ou un
  // recommencement, ne doit pas laisser le registre affiché.
  const assigning = game.phase === "assign";
  const activeTab: Tab = assigning ? "partie" : visibleTabs.some((t) => t.id === tab) ? tab : "partie";

  return (
    <div key={gameId ?? "none"} className="game-surface min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/92 pt-safe backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-1.5 px-safe-offset-3 py-2.5 max-[360px]:flex-wrap">
          {!assigning && (
            <button type="button" onClick={goHome} aria-label="Retour à l’accueil" className="flex min-w-11 items-center justify-center rounded-lg p-2 text-[var(--dim)]">
              <ArrowLeft size={20} aria-hidden />
            </button>
          )}
          <div className="min-w-0 flex-1 max-[360px]:order-first max-[360px]:basis-full">
            <p className="font-display line-clamp-2 break-words text-[16px] leading-tight">{game.title}</p>
            <p className="font-sc truncate text-[11.5px] uppercase text-[var(--dim)]">
              {phaseLabel(game)}
              <span className="hidden min-[420px]:inline"> · {counts.alive} en vie</span>
            </p>
          </div>
          {!assigning && (
          <button
            type="button"
            aria-label="Texte du narrateur"
            onClick={() => { setScriptReturn("narrator"); setView("script"); }}
            className="btn-ghost flex min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm max-[360px]:ml-auto"
          >
            <ScrollText size={16} aria-hidden className="text-[var(--accent-hi)]" />
            <span className="hidden min-[420px]:inline">Texte</span>
          </button>
          )}
          {!assigning && (displayMode === "projection" || displayMode === "table") && (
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
          {!assigning && displayMode === "appareil_unique" && (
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
        {readStale && (
          <div role="status" className="flex items-center justify-center gap-2 bg-[#2b2110] px-4 py-1.5 text-center text-[13px] text-[#eec27a]">
            <WifiOff size={14} aria-hidden className="shrink-0" />
            <span>Connexion perdue — cet écran peut ne plus être à jour.</span>
          </div>
        )}
      </header>

      <main className={`mx-auto max-w-3xl px-safe-offset-4 pt-5 ${assigning ? "pb-safe-offset-8" : "pb-28"}`}>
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
          <PlayersPanel key={panelEpoch} game={game} save={save} active={activeTab === "joueurs"} />
        </div>
        <div className={activeTab === "projection" ? "" : "hidden"}>
          <ProjectionPanel key={panelEpoch} game={game} save={save} pinSave={pinSave} active={activeTab === "projection"} onOpenProjection={() => setView("projection")} onOpenCollective={requestCollective} />
        </div>
        <div className={activeTab === "sons" ? "" : "hidden"}>
          <SoundsPanel active={activeTab === "sons"} />
        </div>
        <div className={activeTab === "journal" ? "" : "hidden"}>
          <JournalPanel key={`${panelEpoch}:${gameId ?? 0}`} game={game} save={save} active={activeTab === "journal"} />
        </div>
      </main>
      {pinOverlay}
      {secretVeil && <SecretVeil onReveal={() => setSecretVeil(false)} />}

      {!assigning && (
      <nav aria-label="Sections du narrateur" className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[#0a0819]/97 pb-safe backdrop-blur">
        <div aria-hidden className="h-[3px] border-t border-[#c9a24b]/25" />
        <div className={`mx-auto grid max-w-3xl px-safe-offset-0 ${visibleTabs.length === 4 ? "grid-cols-4" : "grid-cols-5"}`}>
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
      )}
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
        aria-label="Toucher pour réafficher l’écran du narrateur"
        className="flex h-full w-full flex-col items-center justify-center gap-3 px-safe-offset-8 py-safe-offset-8 text-center focus:outline-none focus:ring-4 focus:ring-inset focus:ring-[var(--accent)]"
      >
        <MoonStar size={34} aria-hidden className="text-[var(--accent-hi)]" />
        <span className="font-display text-[26px] leading-tight text-[var(--parchment)]">
          Écran du narrateur masqué
        </span>
        <span className="max-w-sm text-sm leading-relaxed text-[var(--dim)]">
          Des secrets de la partie étaient affichés quand l’application est passée en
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
  const completeTimerRef = useRef<number | null>(null);
  const cancelComplete = () => {
    if (completeTimerRef.current !== null) {
      window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }
  };
  useEffect(() => {
    cancelComplete();
    setEntry("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  useEffect(() => cancelComplete, []);
  // Arrière-plan pendant la saisie : les chiffres tapés s'effacent et
  // la validation en attente est annulée — un minuteur de 200 ms gelé
  // par le système ne doit pas ouvrir les écrans secrets au retour,
  // face aux joueurs. Au retour, le compte à rebours du verrouillage
  // est relu (les minuteurs bridés l'ont laissé en retard).
  useDisarmOnHide(
    true,
    () => {
      cancelComplete();
      setEntry("");
    },
    () => setLockRemaining(pinLockRemainingMs()),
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
      cancelComplete();
      completeTimerRef.current = window.setTimeout(() => onComplete(next), 200);
    }
  };
  // Effacer annule aussi la validation en attente : sans cela, le
  // minuteur de 200 ms validait le code de 4 chiffres que le narrateur
  // venait justement de corriger.
  const erase = () => {
    cancelComplete();
    setEntry((prev) => prev.slice(0, -1));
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
        erase();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // press lit entry/lockRemaining du rendu courant : réabonné à chaque changement.
  });
  return (
    // Fond opaque, pas translucide : sortir de l'écran collectif en
    // pleine révélation (vote, tir, carte de la Voyante) ne doit pas
    // laisser le secret transparaître derrière le pavé de code, face
    // aux joueurs.
    <div ref={dialogRef} tabIndex={-1} className="game-surface fixed inset-0 z-50 flex overflow-y-auto bg-[#060512] px-safe-offset-5 py-safe-offset-5" role="dialog" aria-modal="true" aria-label={heading}>
      <div className="panel texture-grain frame-engraved m-auto w-full max-w-sm p-6 text-center">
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
        <p className="sr-only" aria-live="polite">{entry.length} {pluralFr(entry.length, "chiffre saisi", "chiffres saisis")} sur 4</p>
        {error && <p role="alert" className="mt-3 text-sm text-[#f0b3aa]">{error}</p>}
        {lockRemaining > 0 && (
          <p role="status" className="mt-3 text-sm text-[#eec27a]">
            Pavé verrouillé encore {Math.ceil(lockRemaining / 1000)} {pluralFr(Math.ceil(lockRemaining / 1000), "seconde", "secondes")} après plusieurs codes faux.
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
            onClick={erase}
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
            Code oublié ? Il n’y a pas de passe-droit tant que la partie verrouillée est en cours : elle reste
            entièrement jouable sur l’écran collectif jusqu’à la fin. Une fois la partie terminée, l’accueil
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
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-safe-offset-5 py-safe-offset-10 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#c9a24b]/50 bg-[#241d0e] text-[var(--accent-hi)]">
          <Lock size={30} strokeWidth={1.6} aria-hidden />
        </span>
        <p className="font-sc mt-5 text-[12px] uppercase tracking-[0.3em] text-[var(--accent-hi)]">
          Écran collectif verrouillé
        </p>
        <h1 className="font-display mt-2 text-[30px] leading-tight">
          {gone
            ? "La partie verrouillée n’existe plus"
            : finished
              ? "La partie verrouillée est terminée"
              : "Ce téléphone est face aux joueurs"}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--dim)]">
          {gone
            ? "Elle a été supprimée depuis un autre écran. Entre ton code pour retrouver l’accueil, ou redéfinis-en un nouveau."
            : finished
              ? `« ${lockedTitle} » est terminée et ses secrets sont révélés. Entre ton code pour retrouver l’accueil, ou redéfinis-en un nouveau si tu l’as oublié.`
              : `La partie${lockedTitle ? ` « ${lockedTitle} »` : ""} se joue sur l’écran collectif de ce téléphone. Les écrans secrets du narrateur — et toutes les autres parties — ne se rouvrent qu’avec ton code.`}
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
                Reprendre l’écran collectif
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
              Code oublié : en redéfinir un nouveau
            </button>
          )}
        </div>
        {!gone && !finished && (
          <p className="mt-6 text-xs leading-relaxed text-[var(--dim)]">
            Code oublié ? La partie reste entièrement jouable sur l’écran collectif jusqu’à la fin ; la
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
  const [createError, setCreateError] = useState("");
  // Parties plus anciennes que la première page (50 plus récentes),
  // chargées à la demande : le registre ne s'arrête plus en silence à
  // 50, le total renvoyé par le serveur dit combien il en reste.
  const [olderGames, setOlderGames] = useState<GameSummary[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState("");
  const [olderExhausted, setOlderExhausted] = useState(false);
  const firstPage = games.data?.games ?? [];
  const totalGames = games.data?.total ?? firstPage.length;
  // Fusion dédupliquée : si une partie a été touchée entre deux pages,
  // elle peut réapparaître — on ne la montre qu'une fois, à sa place la
  // plus récente, et jamais deux fois dans les pages anciennes.
  const shownGames = [
    ...firstPage,
    ...olderGames.filter(
      (g, i) =>
        !firstPage.some((f) => f.id === g.id) && olderGames.findIndex((o) => o.id === g.id) === i,
    ),
  ];
  const loadOlderGames = async () => {
    if (loadingOlder) return;
    // Curseur plutôt que décalage : la page suivante part de la
    // dernière partie affichée dans le tri (updatedAt, id). Une
    // partie touchée entre-temps remonte en première page sans
    // décaler la fenêtre — aucun doublon, aucun trou dans le registre.
    const last = shownGames[shownGames.length - 1];
    if (!last) return;
    setLoadingOlder(true);
    setOlderError("");
    try {
      const page = await api.listGames({
        limit: 50,
        beforeUpdatedAt: last.updatedAt,
        beforeId: last.id,
      });
      if (page.games.length < 50) setOlderExhausted(true);
      setOlderGames((prev) => {
        const known = new Set([...firstPage.map((g) => g.id), ...prev.map((g) => g.id)]);
        return [...prev, ...page.games.filter((g) => !known.has(g.id))];
      });
    } catch {
      setOlderError("Impossible de charger les parties plus anciennes. Réessaie dans un instant.");
    } finally {
      setLoadingOlder(false);
    }
  };

  const create = useMutation({
    mutationFn: async () => {
      // Le titre, les bornes du jour et le fuseau partent du même
      // instant, lu au moment du clic dans le fuseau local de
      // l'appareil (jamais UTC, jamais figé au chargement de
      // l'accueil) : un accueil resté ouvert au passage de minuit
      // crée la partie du nouveau jour, sans rechargement. Si une
      // partie encore strictement intacte portant le nom du jour de
      // sa création existe — aujourd'hui (toucher accidentel ou
      // répété) ou un jour précédent (créée puis abandonnée vide) —
      // le serveur rouvre la plus récente et la renomme au besoin au
      // nom du jour courant, au lieu d'empiler un doublon vide et de
      // laisser l'ancienne s'accumuler dans la roulette ; une partie
      // renommée ou entamée n'est jamais réutilisée (voir createGame).
      const now = new Date();
      const title = `Partie du ${now.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
      const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      return api.createGame({
        state: boundGameState(newGameState(title)),
        reusePristineFrom: dayStart.toISOString(),
        reusePristineUntil: dayEnd.toISOString(),
        reusePristineTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    },
    onSuccess: (data) => {
      setCreateError("");
      onOpen(data.id);
    },
    onError: () => setCreateError("La création a échoué. Réessaie dans un instant."),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => api.deleteGame({ id }),
    // Les pages anciennes chargées repartent de zéro : après une
    // suppression, leurs décalages ne correspondent plus au registre.
    onSuccess: (_data, id) => {
      setOlderGames([]);
      setOlderExhausted(false);
      // Les brouillons locaux de la partie supprimée (vote, Servante,
      // Chasseur, état en attente) partent avec elle : rien ne doit
      // ressusciter ni hériter d'un comptage abandonné.
      clearVoteDraft(id);
      clearHunterDraft(id);
      clearPendingSave(id);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["games"] }),
    onError: () => {},
  });
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  // Désarmement (délai, Échap, arrière-plan) : si le focus vivait sur
  // « Supprimer ? », il revient à la corbeille de la même partie.
  const [restoreDeleteFocusId, setRestoreDeleteFocusId] = useState<number | null>(null);
  const disarmDelete = () => {
    if (confirmDelete !== null) {
      const active = document.activeElement as HTMLElement | null;
      if (active && active.id === `confirm-delete-${confirmDelete}`) {
        setRestoreDeleteFocusId(confirmDelete);
      }
    }
    setConfirmDelete(null);
  };
  useEffect(() => {
    if (restoreDeleteFocusId === null || confirmDelete !== null) return;
    document.getElementById(`delete-game-${restoreDeleteFocusId}`)?.focus({ preventScroll: true });
    setRestoreDeleteFocusId(null);
  }, [restoreDeleteFocusId, confirmDelete]);
  // La confirmation de suppression se désarme toute seule après quelques
  // secondes : un bouton « Confirmer » armé oublié à côté de « Reprendre »
  // ne doit pas supprimer une partie en cours sur une touche distraite.
  useEffect(() => {
    if (confirmDelete === null) return;
    const t = window.setTimeout(disarmDelete, 8000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") disarmDelete();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [confirmDelete]);
  // Passage en arrière-plan : la confirmation se désarme tout de
  // suite, sans attendre un minuteur que le navigateur a pu geler.
  useDisarmOnHide(confirmDelete !== null, disarmDelete);

  const { ref: rouletteRef, edges: rouletteEdges } = useRouletteEdges<HTMLUListElement>(shownGames.length);
  // Registre au clavier : un seul arrêt Tab pour toutes les cartes,
  // flèches pour passer de Projeter / Supprimer / Reprendre à la
  // carte suivante ; après suppression, le focus se repose sur la
  // carte qui prend la place (voir useRovingTabIndex).
  const gamesRovingRef = useRovingTabIndex<HTMLUListElement>("button");

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      {/* Title page: the village under the full moon, like a book cover. */}
      <header
        className="relative overflow-hidden"
        style={{ background: "radial-gradient(ellipse 90% 75% at 50% 0%, #2b2350 0%, #141126 58%, #080716 100%)" }}
      >
        <SafeImage
          src={VILLAGE_NIGHT.src}
          srcSet={VILLAGE_NIGHT.srcSet}
          sizes="100vw"
          alt="Le village de Thiercelieux sous la pleine lune"
          fetchPriority="high"
          className="absolute inset-0 h-full w-full object-cover object-[center_30%]"
        />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#080716]/55 via-transparent to-[var(--bg)]" />
        <div aria-hidden className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/45 to-transparent" />
        <div className="relative mx-auto flex max-w-3xl flex-col items-center px-safe-offset-4 pb-10 pt-16 text-center min-[360px]:px-safe-offset-6 sm:pt-20">
          <p className="font-sc flex items-center gap-2 text-[13px] uppercase tracking-[0.28em] text-[#e9d9a8] drop-shadow-[0_1px_8px_rgba(0,0,0,0.9)] min-[360px]:gap-3 min-[360px]:tracking-[0.42em]">
            <span aria-hidden className="h-px w-5 bg-[#e9d9a8]/70 min-[360px]:w-8" />
            Thiercelieux
            <span aria-hidden className="h-px w-5 bg-[#e9d9a8]/70 min-[360px]:w-8" />
          </p>
          <h1 className="font-display mt-3 text-[clamp(2.35rem,15vw,56px)] leading-[0.95] text-[#f5edd6] drop-shadow-[0_3px_22px_rgba(0,0,0,0.85)] sm:text-[76px]">
            Loup-Garou
          </h1>
          <p className="font-display mt-2 text-[clamp(1.05rem,6vw,21px)] italic text-[#e6dcc0] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-2xl">
            l’expérience immersive
          </p>
          <OrnamentRule className="mt-6 w-44 min-[360px]:w-56" />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-safe-offset-4 pb-12">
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

        {/* Le grimoire et l'écran seul — quatre logos seuls, sur une même ligne */}
        {/* flex-wrap : à très faible largeur (195 px, zoom 200 %), quatre
            cibles de 44 px ne tiennent pas sur une ligne — elles se
            replient au lieu de déborder ; dès 320 px, une seule ligne. */}
        <div className="mb-6 flex flex-wrap items-center justify-center gap-3 min-[360px]:gap-5" role="group" aria-label="Grimoire et écran de projection">
          <button
            type="button"
            onClick={onShowRules}
            aria-label="Règles du jeu"
            title="Règles du jeu"
            className="flex h-11 w-11 items-center justify-center rounded-full min-[360px]:h-14 min-[360px]:w-14 border border-[#c9a24b]/50 bg-[#241d0e] text-[var(--accent-hi)] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)] transition active:scale-95"
          >
            <BookOpenText size={26} strokeWidth={1.6} aria-hidden />
          </button>
          <button
            type="button"
            onClick={onShowCharacters}
            aria-label="Personnages & pouvoirs"
            title="Personnages & pouvoirs"
            className="flex h-11 w-11 items-center justify-center rounded-full min-[360px]:h-14 min-[360px]:w-14 border border-[#584a7d] bg-[#1d1733] text-[#cdbcf2] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)] transition active:scale-95"
          >
            <Users size={26} strokeWidth={1.6} aria-hidden />
          </button>
          <button
            type="button"
            onClick={onShowScript}
            aria-label="Texte du narrateur"
            title="Texte du narrateur"
            className="flex h-11 w-11 items-center justify-center rounded-full min-[360px]:h-14 min-[360px]:w-14 border border-[#c9a24b]/60 bg-[#2b2110] text-[var(--accent-hi)] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)] transition active:scale-95"
          >
            <ScrollText size={26} strokeWidth={1.6} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => onEnterProjection(null)}
            aria-label="Écran seul"
            title="Écran seul"
            className="flex h-11 w-11 items-center justify-center rounded-full min-[360px]:h-14 min-[360px]:w-14 border border-[#5b7aa8]/70 bg-[#16233a] text-[#b9d2f2] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8)] transition active:scale-95"
          >
            <Projector size={26} strokeWidth={1.6} aria-hidden />
          </button>
        </div>

        <PrimaryButton guarded autoFocus={spaceTarget === "tv"} disabled={create.isPending} onClick={() => create.mutate()}>
          Nouvelle partie
        </PrimaryButton>
        {createError && <p role="alert" className="mt-2 text-center text-sm text-[#f0b3aa]">{createError}</p>}

        <section className="mt-9">
          <div className="flex flex-wrap items-end justify-between gap-3 px-1">
            <div>
              <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">Le registre</p>
              <h2 className="font-display mt-0.5 text-[24px]">Parties enregistrées</h2>
            </div>
          </div>
          {games.isPending && <p className="mt-4 px-1 text-[var(--dim)]">Chargement des parties…</p>}
          {games.error && <p className="mt-4 px-1 text-[#f0b3aa]">Impossible de charger les parties enregistrées.</p>}
          {games.data && games.data.games.length === 0 && (
            <p className="mt-4 px-1 text-[var(--dim)]">Le registre est vierge. Touche « Nouvelle partie » ci-dessus pour la première histoire.</p>
          )}
          {shownGames.length > 0 && (
            <div className="relative -mx-4 mt-4">
              <ul
                ref={(el) => {
                  rouletteRef.current = el;
                  gamesRovingRef(el);
                }}
                aria-label="Parties enregistrées, à faire défiler horizontalement"
                className="games-roulette flex snap-x snap-proximity gap-3 overflow-x-auto px-4 pb-2"
              >
                {shownGames.map((g) => {
                  const statusLabel =
                    g.status === "finished" ? "Histoire terminée" : g.status === "playing" ? "En cours" : "En préparation";
                  // Deux parties au même titre se distinguent par le
                  // statut, le nombre de joueurs et l'heure — à l'écran
                  // comme au lecteur d'écran.
                  const detail = `${statusLabel}, ${g.playerCount} ${pluralFr(g.playerCount, "joueur", "joueurs")}, dernière modification ${formatGameUpdatedAt(g.updatedAt)}`;
                  return (
                    <li key={g.id} className="panel flex w-[82%] shrink-0 snap-center flex-wrap items-center gap-2 px-4 py-3.5 sm:w-[340px]">
                <ScrollText size={19} aria-hidden className="shrink-0 text-[var(--accent)]" />
                {/* min-w : sur téléphone, le titre garde une vraie
                    colonne et les boutons passent dessous, au lieu
                    d'écraser le titre mot à mot — surtout quand
                    « Supprimer ? » remplace la corbeille. */}
                <div className="min-w-[min(11rem,100%)] flex-1">
                  <p title={g.title} className="font-display line-clamp-2 break-words text-[17px] leading-tight">{g.title}</p>
                  <p className="font-sc mt-0.5 text-[11.5px] uppercase text-[var(--dim)]">
                    {statusLabel} · {g.playerCount} {pluralFr(g.playerCount, "joueur", "joueurs")} ·{" "}
                    {formatGameUpdatedAt(g.updatedAt)}
                  </p>
                </div>
                <button type="button" onClick={() => onEnterProjection(g.id)} aria-label={`Projeter ${g.title} — ${detail}`} className="btn-ghost ml-auto flex min-w-11 items-center justify-center rounded-lg p-2.5">
                  <Projector size={16} aria-hidden />
                </button>
                {confirmDelete === g.id ? (
                  <button
                    type="button"
                    autoFocus
                    id={`confirm-delete-${g.id}`}
                    data-advance-guard=""
                    aria-label={`Confirmer la suppression définitive de ${g.title} — ${detail}`}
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
                    Supprimer ?
                  </button>
                ) : (
                  <button
                    type="button"
                    id={`delete-game-${g.id}`}
                    onClick={() => {
                      armAdvanceGuard();
                      setConfirmDelete(g.id);
                    }}
                    aria-label={`Supprimer ${g.title} — ${detail}`}
                    className="flex min-w-11 items-center justify-center rounded-lg p-2.5 text-[var(--dim)]"
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                )}
                <button type="button" onClick={() => onOpen(g.id)} aria-label={`Reprendre ${g.title} — ${detail}`} className="btn-primary font-sc shrink-0 rounded-lg px-3.5 py-2 text-[15px]">
                  Reprendre
                </button>
                    </li>
                  );
                })}
              </ul>
              {/* Fondu de bord : seulement du côté où il reste des
                  cartes, sans capter ni le doigt ni le focus. */}
              <div
                aria-hidden
                className={`pointer-events-none absolute inset-y-0 left-0 z-10 w-9 bg-gradient-to-r from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rouletteEdges.left ? "opacity-100" : "opacity-0"}`}
              />
              <div
                aria-hidden
                className={`pointer-events-none absolute inset-y-0 right-0 z-10 w-9 bg-gradient-to-l from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rouletteEdges.right ? "opacity-100" : "opacity-0"}`}
              />
            </div>
          )}
          {games.data && shownGames.length < totalGames && !olderExhausted && (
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

      </main>
    </div>
  );
}

/* ------------------------------------------------------------- règles */

function DocHeader({ title, kicker, onBack }: { title: string; kicker: string; onBack: () => void }) {
  return (
    <header className="no-print sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-2 px-safe-offset-3 py-3">
        <button type="button" onClick={onBack} aria-label="Retour à l’accueil" className="btn-ghost flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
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
  // Les cases des règles vivent sur une même ligne, en roulette
  // horizontale : la case en face (la plus proche du centre) est
  // ouverte d'office, les autres sont refermées sur leur titre. En
  // swipant, l'ancienne se referme et celle qui arrive en face
  // s'ouvre. Le texte défile verticalement dans sa case (hauteur
  // fixe), jamais dans la page.
  const [openSection, setOpenSection] = useState(0);
  const openSectionRef = useRef(0);
  openSectionRef.current = openSection;
  const { ref: rulesRouletteRef, edges: rulesEdges } = useRouletteEdges<HTMLDivElement>(null);
  // Titres des chapitres : un seul arrêt Tab, flèches pour changer
  // de chapitre (le focus ouvre et centre la case, comme le swipe).
  // Le texte ouvert garde son propre arrêt pour défiler aux flèches.
  const rulesRovingRef = useRovingTabIndex<HTMLDivElement>(".rules-card-title");
  // Cible d'un défilement déclenché par un toucher sur un titre : le
  // temps de l'animation, la synchronisation au centre ne doit pas
  // refermer la case demandée avant qu'elle arrive en face.
  const scrollTargetRef = useRef<{ index: number; left: number } | null>(null);
  const scrollTargetTimerRef = useRef<number | null>(null);
  const syncOpenSection = () => {
    const el = rulesRouletteRef.current;
    if (!el) return;
    const center = el.getBoundingClientRect().left + el.clientWidth / 2;
    let closest = 0;
    let closestDistance = Number.POSITIVE_INFINITY;
    el.querySelectorAll<HTMLElement>(".rules-card").forEach((card, index) => {
      const rect = card.getBoundingClientRect();
      const distance = Math.abs(rect.left + rect.width / 2 - center);
      if (distance < closestDistance) {
        closestDistance = distance;
        closest = index;
      }
    });
    const target = scrollTargetRef.current;
    if (target) {
      if (closest === target.index && Math.abs(el.scrollLeft - target.left) < 4) {
        scrollTargetRef.current = null;
      } else {
        return;
      }
    }
    setOpenSection((prev) => (prev === closest ? prev : closest));
  };
  // Amène une case exactement en face et l'ouvre : toucher sur son
  // titre, focus clavier (Tab) ou recentrage après rotation. Le
  // garde-fou scrollTarget empêche la synchronisation au centre de
  // refermer la case demandée pendant le trajet.
  const centreSection = (index: number, card: HTMLElement | null | undefined, behaviour?: ScrollBehavior) => {
    setOpenSection(index);
    const el = rulesRouletteRef.current;
    if (!el || !card) return;
    const left = Math.max(0, card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2);
    scrollTargetRef.current = { index, left };
    if (scrollTargetTimerRef.current !== null) window.clearTimeout(scrollTargetTimerRef.current);
    scrollTargetTimerRef.current = window.setTimeout(() => {
      scrollTargetRef.current = null;
      syncOpenSection();
    }, 900);
    el.scrollTo({
      left,
      behavior:
        behaviour ??
        (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"),
    });
  };
  useEffect(() => {
    syncOpenSection();
    // Rotation / redimensionnement : la case ouverte reste la case
    // ouverte, recentrée dans la nouvelle largeur. Recalculer « la
    // plus proche du centre » à scrollLeft inchangé ferait sauter
    // l'ouverture sur une voisine (la largeur des cases change avec
    // l'écran), voire revenir à la première.
    const onResize = () => {
      const el = rulesRouletteRef.current;
      const card = el?.querySelectorAll<HTMLElement>(".rules-card")[openSectionRef.current];
      centreSection(openSectionRef.current, card, "auto");
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (scrollTargetTimerRef.current !== null) window.clearTimeout(scrollTargetTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const showSection = (index: number) => (e: ReactMouseEvent<HTMLButtonElement>) => {
    centreSection(index, e.currentTarget.closest<HTMLElement>(".rules-card"));
  };
  // Au clavier, Tab sur un titre amène sa case en face et l'ouvre,
  // comme le swipe : sans cela le focus se garait au bord d'une case
  // refermée, dont le texte restait hors d'atteinte jusqu'à Entrée.
  const focusSection = (index: number) => (e: { currentTarget: HTMLButtonElement }) => {
    centreSection(index, e.currentTarget.closest<HTMLElement>(".rules-card"));
  };
  return (
    <div className="print-reference selectable-text min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <DocHeader title="Règles du jeu" kicker="Le grimoire · Thiercelieux" onBack={onBack} />
      <main className="mx-auto max-w-3xl px-safe-offset-4 pb-6 pt-6">
        <p className="font-display text-center text-[22px] leading-tight text-[var(--text)]">
          Règles officielles du livret « Le Pacte »
        </p>

        <div className="relative -mx-4 mt-6">
          <div
            ref={(el) => {
              rulesRouletteRef.current = el;
              rulesRovingRef(el);
            }}
            aria-label="Chapitres des règles, à faire défiler horizontalement"
            onScroll={(e) => {
              if (e.target === e.currentTarget) syncOpenSection();
            }}
            className="games-roulette rules-roulette flex snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-2"
          >

            <section className="panel texture-grain print-chapter rules-card flex h-[min(640px,max(180px,calc(100dvh-12rem)))] min-h-[min(340px,max(180px,calc(100dvh-12rem)))] w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 min-[360px]:p-5 sm:p-6">
              <h2 className="shrink-0">
                <button
                  type="button"
                  aria-expanded={openSection === 0}
                  aria-current={openSection === 0 ? "true" : undefined}
                  aria-controls="rules-section-0"
                  onClick={showSection(0)}
                  onFocus={focusSection(0)}
                  className="rules-card-title font-display flex w-full items-center gap-2.5 text-left text-[20px] leading-tight min-[360px]:text-[22px]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5"><Users size={20} className="text-[var(--accent-hi)]" aria-hidden /> Le but du jeu</span>
                  <ChevronDown
                    size={20}
                    aria-hidden
                    className={`rules-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${openSection === 0 ? "rotate-180" : ""}`}
                  />
                </button>
              </h2>
              <div
                id="rules-section-0"
                role="region"
                aria-label="Texte : Le but du jeu"
                tabIndex={openSection === 0 ? 0 : -1}
                className={`rules-card-content min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${openSection === 0 ? "" : "hidden"}`}
              >
    <div className="mt-3 space-y-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
                <p><strong className="text-[var(--text)]">Le Village</strong> gagne s’il élimine tous les Loups-Garous.</p>
                <p><strong className="text-[#e8a49b]">Les Loups-Garous</strong> gagnent s’ils égalent ou dépassent le nombre de villageois encore en vie à l’aube — la meute dévore alors le village.</p>
                <p><strong className="text-[#cdbcf2]">Les solitaires</strong> ont leur propre victoire : l’Ange s’il est éliminé au premier tour, le Joueur de Flûte s’il charme tous les vivants, le Loup-Garou Blanc s’il reste seul survivant, l’Abominable Sectaire s’il élimine tout le groupe qu’il déteste, et les Amoureux liés (un loup + un villageois, ou le Flûtiste + un villageois) s’ils sont les deux derniers en vie.</p>
              </div>
              </div>
            </section>

            <section className="panel texture-grain print-chapter rules-card flex h-[min(640px,max(180px,calc(100dvh-12rem)))] min-h-[min(340px,max(180px,calc(100dvh-12rem)))] w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 min-[360px]:p-5 sm:p-6">
              <h2 className="shrink-0">
                <button
                  type="button"
                  aria-expanded={openSection === 1}
                  aria-current={openSection === 1 ? "true" : undefined}
                  aria-controls="rules-section-1"
                  onClick={showSection(1)}
                  onFocus={focusSection(1)}
                  className="rules-card-title font-display flex w-full items-center gap-2.5 text-left text-[20px] leading-tight min-[360px]:text-[22px]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">1 · Préparation</span>
                  <ChevronDown
                    size={20}
                    aria-hidden
                    className={`rules-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${openSection === 1 ? "rotate-180" : ""}`}
                  />
                </button>
              </h2>
              <div
                id="rules-section-1"
                role="region"
                aria-label="Texte : Préparation"
                tabIndex={openSection === 1 ? 0 : -1}
                className={`rules-card-content min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${openSection === 1 ? "" : "hidden"}`}
              >
    <ol className="mt-3 list-none space-y-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
                <li><span className="font-display text-[var(--accent-hi)]">I.</span> Le narrateur crée la partie, ajoute les prénoms et choisit les personnages en jeu. Pour débuter : 1 Voyante, 1 Sorcière et environ 1 Loup pour 4 à 5 joueurs.</li>
                <li><span className="font-display text-[var(--accent-hi)]">II.</span> Il distribue les <strong className="text-[var(--text)]">vraies cartes physiques</strong> au hasard, face cachée. Chacun découvre secrètement la sienne.</li>
                <li><span className="font-display text-[var(--accent-hi)]">III.</span> Chaque joueur passe à tour de rôle sur le téléphone du narrateur pour enregistrer secrètement son personnage. L’application connaît alors la composition exacte — personne d’autre ne la voit.</li>
                <li><span className="font-display text-[var(--accent-hi)]">IV.</span> Choisis le mode d’affichage : <em>Avec projection</em> (deux écrans), <em>Projecteur sur la table</em> (le village vivant vu du dessus, projeté sur la table : place chaque joueur là où il est assis, sa maison se dresse devant lui, les villageois se baladent le jour, rentrent la nuit et sortent à leur tour), <em>Un seul appareil</em> (ce téléphone posé face aux joueurs, retour narrateur protégé par un code à 4 chiffres) ou <em>Sans écran</em> (carnet secret du narrateur uniquement).</li>
              </ol>
              <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
                <strong className="text-[var(--text)]">Nombre de joueurs :</strong> le jeu officiel « Le Pacte » se joue de <strong className="text-[var(--text)]">9 à 47 joueurs</strong>, plus le narrateur. L’application accepte les parties dès 4 joueurs, mais en dessous de 9 il s’agit d’une variante maison : la partie est plus courte et moins équilibrée, avec peu de place pour le bluff.
              </p>
              <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
                <strong className="text-[var(--text)]">L’ordre de préparation du livret</strong> (page « Les tours de jeu »), repris tel quel : distribution des cartes Personnage ; distribution des bâtiments <em>(le Village n’est pas géré par l’application)</em> ; séparation du village en deux groupes pour l’Abominable Sectaire ; cartes de la Gitane (sans Philtre) ; cartes du Garde Champêtre <em>(non gérées par l’application)</em> ; cartes du Comédien puis cartes du Voleur ; élection du Capitaine — le Maire de l’application — avant la première nuit ou plus tard dans la partie.
              </p>
              </div>
            </section>

            <section className="panel texture-grain print-chapter rules-card flex h-[min(640px,max(180px,calc(100dvh-12rem)))] min-h-[min(340px,max(180px,calc(100dvh-12rem)))] w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 min-[360px]:p-5 sm:p-6">
              <h2 className="shrink-0">
                <button
                  type="button"
                  aria-expanded={openSection === 2}
                  aria-current={openSection === 2 ? "true" : undefined}
                  aria-controls="rules-section-2"
                  onClick={showSection(2)}
                  onFocus={focusSection(2)}
                  className="rules-card-title font-display flex w-full items-center gap-2.5 text-left text-[20px] leading-tight min-[360px]:text-[22px]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5"><Crown size={20} className="text-[var(--accent-hi)]" aria-hidden /> 2 · Le Maire</span>
                  <ChevronDown
                    size={20}
                    aria-hidden
                    className={`rules-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${openSection === 2 ? "rotate-180" : ""}`}
                  />
                </button>
              </h2>
              <div
                id="rules-section-2"
                role="region"
                aria-label="Texte : Le Maire"
                tabIndex={openSection === 2 ? 0 : -1}
                className={`rules-card-content min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${openSection === 2 ? "" : "hidden"}`}
              >
    <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
                Avant la première nuit, le village élit un Maire au vote à main levée. Sa voix compte <strong className="text-[var(--text)]">double</strong> lors des votes du jour et il tranche en cas d’égalité. S’il meurt, il désigne son successeur avant de quitter le village. L’Idiot du Village gracié perd son droit de vote et, s’il était Maire, sa fonction — définitivement, sans succession.
              </p>
              </div>
            </section>

            <section className="panel texture-grain print-chapter rules-card flex h-[min(640px,max(180px,calc(100dvh-12rem)))] min-h-[min(340px,max(180px,calc(100dvh-12rem)))] w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 min-[360px]:p-5 sm:p-6">
              <h2 className="shrink-0">
                <button
                  type="button"
                  aria-expanded={openSection === 3}
                  aria-current={openSection === 3 ? "true" : undefined}
                  aria-controls="rules-section-3"
                  onClick={showSection(3)}
                  onFocus={focusSection(3)}
                  className="rules-card-title font-display flex w-full items-center gap-2.5 text-left text-[20px] leading-tight min-[360px]:text-[22px]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5"><Moon size={20} className="text-[var(--accent-hi)]" aria-hidden /> 3 · La nuit</span>
                  <ChevronDown
                    size={20}
                    aria-hidden
                    className={`rules-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${openSection === 3 ? "rotate-180" : ""}`}
                  />
                </button>
              </h2>
              <div
                id="rules-section-3"
                role="region"
                aria-label="Texte : La nuit"
                tabIndex={openSection === 3 ? 0 : -1}
                className={`rules-card-content min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${openSection === 3 ? "" : "hidden"}`}
              >
    <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
                Le village s’endort, les yeux fermés. Le narrateur appelle les personnages <strong className="text-[var(--text)]">un par un, dans l’ordre officiel</strong> ci-dessous. Celui qui est appelé ouvre les yeux, désigne silencieusement sa ou ses cibles, puis se rendort. Sur l’écran collectif, chaque tour affiche l’image du personnage et les boutons des joueurs : le narrateur touche le prénom désigné, le choix s’affiche, puis disparaît au toucher suivant.
              </p>
              <p className="mt-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
                La première nuit comporte des tours supplémentaires, dans cet ordre : le Voleur (on a ajouté deux cartes Simple Villageois au paquet, deux cartes restent au centre pour son échange), Cupidon, puis la Voyante et le Renard — appelés plus tôt qu’à l’accoutumée —, les Amoureux qui se reconnaissent, le Juge Bègue et son signe, l’Enfant Sauvage qui choisit son modèle, et le Chien-Loup qui choisit son camp juste avant l’appel de la meute. Les Deux Sœurs et les Trois Frères, eux, se réveillent chaque nuit. Le Montreur d’Ours ne se réveille pas la nuit : au réveil du village, son ours grogne — « grrrr » — si un Loup-Garou vivant est l’un de ses voisins. Toute la meute se réveille ensemble pour dévorer : Loups-Garous, Grand Méchant Loup, Infect Père des Loups et Loup-Garou Blanc.
              </p>
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-black/20 p-4">
                <p className="font-sc text-[12px] uppercase text-[var(--accent-hi)]">Ordre d’appel officiel — Le Pacte, page « Les tours de jeu »</p>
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
              </div>
            </section>

            <section className="panel texture-grain print-chapter rules-card flex h-[min(640px,max(180px,calc(100dvh-12rem)))] min-h-[min(340px,max(180px,calc(100dvh-12rem)))] w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 min-[360px]:p-5 sm:p-6">
              <h2 className="shrink-0">
                <button
                  type="button"
                  aria-expanded={openSection === 4}
                  aria-current={openSection === 4 ? "true" : undefined}
                  aria-controls="rules-section-4"
                  onClick={showSection(4)}
                  onFocus={focusSection(4)}
                  className="rules-card-title font-display flex w-full items-center gap-2.5 text-left text-[20px] leading-tight min-[360px]:text-[22px]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5"><Sun size={20} className="text-[var(--accent-hi)]" aria-hidden /> 4 · L’aube</span>
                  <ChevronDown
                    size={20}
                    aria-hidden
                    className={`rules-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${openSection === 4 ? "rotate-180" : ""}`}
                  />
                </button>
              </h2>
              <div
                id="rules-section-4"
                role="region"
                aria-label="Texte : L’aube"
                tabIndex={openSection === 4 ? 0 : -1}
                className={`rules-card-content min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${openSection === 4 ? "" : "hidden"}`}
              >
    <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
                Le village se réveille. Le narrateur annonce les victimes de la nuit — l’application a déjà résolu les protections du Salvateur, les potions de la Sorcière, la survie de l’Ancien à sa première morsure et l’infection éventuelle. Les morts révèlent leur carte (selon l’option choisie). Puis, dans l’ordre du livret : l’ours du Montreur d’Ours grogne si un loup est voisin de son maître, et le Spirite désigné la veille par la Gitane pose sa question au premier éliminé. Si le Chasseur meurt, il tire immédiatement sur un joueur. Si un Amoureux meurt, l’autre meurt de chagrin.
              </p>
              </div>
            </section>

            <section className="panel texture-grain print-chapter rules-card flex h-[min(640px,max(180px,calc(100dvh-12rem)))] min-h-[min(340px,max(180px,calc(100dvh-12rem)))] w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 min-[360px]:p-5 sm:p-6">
              <h2 className="shrink-0">
                <button
                  type="button"
                  aria-expanded={openSection === 5}
                  aria-current={openSection === 5 ? "true" : undefined}
                  aria-controls="rules-section-5"
                  onClick={showSection(5)}
                  onFocus={focusSection(5)}
                  className="rules-card-title font-display flex w-full items-center gap-2.5 text-left text-[20px] leading-tight min-[360px]:text-[22px]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5"><Vote size={20} className="text-[var(--accent-hi)]" aria-hidden /> 5 · Le jour : débats et vote</span>
                  <ChevronDown
                    size={20}
                    aria-hidden
                    className={`rules-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${openSection === 5 ? "rotate-180" : ""}`}
                  />
                </button>
              </h2>
              <div
                id="rules-section-5"
                role="region"
                aria-label="Texte : Le jour : débats et vote"
                tabIndex={openSection === 5 ? 0 : -1}
                className={`rules-card-content min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${openSection === 5 ? "" : "hidden"}`}
              >
    <div className="mt-3 space-y-2.5 text-[15px] leading-relaxed text-[#ddd3b8]">
                <p>Les survivants débattent : qui est un Loup-Garou ? Chacun peut bluffer, accuser, se défendre — la Voyante doit rester discrète.</p>
                <p>Le village vote ensuite contre un suspect. Le joueur qui recueille le plus de voix est éliminé et révèle sa carte. La voix du Maire compte double ; en cas d’égalité, le Maire tranche — sauf si le Bouc Émissaire est en jeu : c’est lui qui est éliminé à la place des ex æquo, et en mourant il désigne un joueur qui, au prochain vote, votera double ou ne votera pas du tout. Le joueur désigné par le Corbeau part avec deux voix de plus contre lui — sa carte reste devant sa maison jusqu’après le vote. Si l’Ange est éliminé à ce premier vote de la partie, il remporte la partie sur-le-champ ; s’il survit, il devient Simple Villageois. Le Juge Bègue peut, une fois dans la partie, exiger un vote supplémentaire dans la foulée, qui élimine une personne de plus.</p>
                <p>La Servante Dévouée peut, juste avant la révélation, prendre la place du joueur éliminé par le vote et endosser secrètement son rôle.</p>
              </div>
              </div>
            </section>

            <section className="panel texture-grain print-chapter rules-card flex h-[min(640px,max(180px,calc(100dvh-12rem)))] min-h-[min(340px,max(180px,calc(100dvh-12rem)))] w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 min-[360px]:p-5 sm:p-6">
              <h2 className="shrink-0">
                <button
                  type="button"
                  aria-expanded={openSection === 6}
                  aria-current={openSection === 6 ? "true" : undefined}
                  aria-controls="rules-section-6"
                  onClick={showSection(6)}
                  onFocus={focusSection(6)}
                  className="rules-card-title font-display flex w-full items-center gap-2.5 text-left text-[20px] leading-tight min-[360px]:text-[22px]"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">6 · Enchaînement &amp; fin de partie</span>
                  <ChevronDown
                    size={20}
                    aria-hidden
                    className={`rules-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${openSection === 6 ? "rotate-180" : ""}`}
                  />
                </button>
              </h2>
              <div
                id="rules-section-6"
                role="region"
                aria-label="Texte : Enchaînement et fin de partie"
                tabIndex={openSection === 6 ? 0 : -1}
                className={`rules-card-content min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 ${openSection === 6 ? "" : "hidden"}`}
              >
    <p className="mt-3 text-[15px] leading-relaxed text-[#ddd3b8]">
                Nuit et jour alternent jusqu’à ce qu’une condition de victoire soit remplie. L’application vérifie la victoire après chaque aube et chaque vote, tient le journal de la partie et annonce le vainqueur en plein écran sur la projection. Le narrateur peut à tout moment corriger une fiche joueur depuis l’onglet Joueurs — c’est lui qui reste maître du jeu. En fin de partie, le bouton « Recommencer la partie » repart à la distribution des cartes, avec les mêmes joueurs, la même composition et les mêmes places autour de la table ; les prénoms des joueurs peuvent être modifiés à ce moment-là, comme à la distribution. Si le Sectaire est en jeu, la division du village est d’abord redemandée en privé sur le téléphone du narrateur : la carte change de main, l’ancienne division ne suit pas.
              </p>
              </div>
            </section>
          </div>
          <div
            aria-hidden
            className={`no-print pointer-events-none absolute inset-y-0 left-0 z-10 w-9 bg-gradient-to-r from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rulesEdges.left ? "opacity-100" : "opacity-0"}`}
          />
          <div
            aria-hidden
            className={`no-print pointer-events-none absolute inset-y-0 right-0 z-10 w-9 bg-gradient-to-l from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rulesEdges.right ? "opacity-100" : "opacity-0"}`}
          />
        </div>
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
  // Le personnage dont le texte est ouvert (un seul à la fois), ou aucun :
  // toucher une carte l'amène en face et ouvre son texte, la retoucher
  // le referme.
  const [openId, setOpenId] = useState<string | null>(null);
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
  // Même ordre que l'ancienne page groupée : le Village, puis les
  // Loups-Garous, puis les Solitaires, sur une seule roulette.
  const ordered = [
    ...filtered.filter((r) => r.camp === "village"),
    ...filtered.filter((r) => r.camp === "loups"),
    ...filtered.filter((r) => r.camp === "solo"),
  ];
  const { ref: rouletteRef, edges: rouletteEdges } = useRouletteEdges<HTMLUListElement>(
    `${camp}:${query}:${ordered.length}`,
  );
  // Cartes-portraits : un seul arrêt Tab pour les 31 personnages,
  // flèches pour passer d'une carte à l'autre. Le texte ouvert et
  // son bouton fermer gardent leurs arrêts propres.
  const rolesRovingRef = useRovingTabIndex<HTMLUListElement>(".role-card-button");
  // Recherche ou catégorie changée : la roulette repart du premier
  // personnage trouvé, texte refermé, plutôt que de rester garée au
  // milieu d'une liste qui vient de changer.
  useEffect(() => {
    setOpenId(null);
    rouletteRef.current?.scrollTo({ left: 0, behavior: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camp, query]);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const centreRole = (card: HTMLElement | null | undefined, behaviour?: ScrollBehavior) => {
    const el = rouletteRef.current;
    if (!el || !card) return;
    const left = Math.max(0, card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2);
    el.scrollTo({
      left,
      behavior:
        behaviour ??
        (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"),
    });
  };
  const toggleRole = (id: string) => (e: ReactMouseEvent<HTMLButtonElement>) => {
    setOpenId((prev) => (prev === id ? null : id));
    centreRole(e.currentTarget.closest<HTMLElement>(".role-card"));
  };
  // Au clavier, Tab sur une carte l'amène en face (sans l'ouvrir :
  // Entrée ou Espace ouvre le texte, comme le toucher).
  const focusRole = (e: { currentTarget: HTMLButtonElement }) => {
    centreRole(e.currentTarget.closest<HTMLElement>(".role-card"));
  };
  // Fermer le texte (bouton de fermeture ou Échap) rend le focus à la
  // carte : sans cela, le bouton de fermeture disparaît avec le texte
  // et le focus clavier retombe en haut de page, loin de la roulette.
  const closeRole = (id: string) => {
    setOpenId(null);
    rouletteRef.current
      ?.querySelector<HTMLButtonElement>(`[aria-controls="role-text-${id}"]`)
      ?.focus({ preventScroll: true });
  };
  const escapeRole = (id: string) => (e: { key: string; preventDefault: () => void }) => {
    if (e.key !== "Escape" || openId !== id) return;
    e.preventDefault();
    closeRole(id);
  };
  // Échap ferme d'abord la carte ouverte, quel que soit le focus dans
  // la roulette (filtre, autre carte…), avant de quitter la page.
  // Dans un champ de saisie, Échap garde son sens local (effacer la
  // recherche d'abord).
  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      e.stopPropagation();
      closeRole(openId);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
    // closeRole lit rouletteRef, stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);
  // Rotation / redimensionnement : la carte ouverte reste la carte
  // ouverte, recentrée dans la nouvelle largeur (comme les Règles) —
  // à scrollLeft inchangé, le snap sauterait sur une voisine.
  useEffect(() => {
    if (!openId) return;
    const onResize = () => {
      const card = rouletteRef.current
        ?.querySelector<HTMLButtonElement>(`[aria-controls="role-text-${openId}"]`)
        ?.closest<HTMLElement>(".role-card");
      centreRole(card, "auto");
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const countOf = (c: CampFilter) =>
    c === "tous" ? visibleRoles.length : visibleRoles.filter((r) => r.camp === c).length;
  const filters: { id: CampFilter; label: string }[] = [
    { id: "tous", label: `Tous (${countOf("tous")})` },
    { id: "village", label: `Village (${countOf("village")})` },
    { id: "loups", label: `Loups (${countOf("loups")})` },
    { id: "solo", label: `Solitaires (${countOf("solo")})` },
  ];

  return (
    <div className="print-reference selectable-text min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <DocHeader title="Personnages & pouvoirs" kicker={`Le grimoire · ${visibleRoles.length} personnages`} onBack={onBack} />
      <main className="mx-auto max-w-3xl px-safe-offset-4 pb-6 pt-6">
        <h1 className="font-display text-center text-[22px] leading-tight text-[var(--text)]">
          Les {visibleRoles.length} personnages
        </h1>

        <div className="no-print sticky top-[calc(var(--twsa-safe-area-inset-top)+68px)] z-10 -mx-1 mt-4 bg-[var(--bg)]/95 px-1 py-2 backdrop-blur">
          <label className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-1">
            <Search size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="sr-only">Rechercher un personnage</span>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
              placeholder="Rechercher : Voyante, potion, infection…"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none"
            />
          </label>
          <div className="mt-2.5 flex flex-wrap justify-center gap-2" role="group" aria-label="Filtrer par camp">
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

        {ordered.length === 0 && (
          <div className="no-print mt-8 text-center">
            <p className="text-[var(--dim)]">Aucun personnage ne correspond à cette recherche.</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCamp("tous");
                searchRef.current?.focus();
              }}
              className="btn-ghost mt-3 rounded-full px-4 py-2 text-sm font-medium text-[var(--text)] transition active:scale-[0.97]"
            >
              Tout afficher
            </button>
          </div>
        )}

        {ordered.length > 0 && (
          <div className="no-print relative -mx-4 mt-4">
            <ul
              ref={(el) => {
                rouletteRef.current = el;
                rolesRovingRef(el);
              }}
              aria-label="Personnages, à faire défiler horizontalement"
              className="games-roulette roles-roulette flex snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-2"
            >
              {ordered.map((r) => {
                const open = openId === r.id;
                const art = roleArt(r.id);
                return (
                  <li
                    key={r.id}
                    data-open={open ? "true" : undefined}
                    className="panel texture-grain print-card role-card relative h-[min(500px,max(400px,calc(100dvh-18rem)))] w-[min(84vw,380px)] shrink-0 snap-center overflow-hidden [@media(max-height:500px)]:h-[max(220px,calc(100dvh-11rem))]"
                  >
                    <h2 className="absolute inset-0">
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={`role-text-${r.id}`}
                        onClick={toggleRole(r.id)}
                        onFocus={focusRole}
                        onKeyDown={escapeRole(r.id)}
                        className="role-card-button relative block h-full w-full text-left"
                      >
                        {/* Médaillon gravé derrière le portrait : si
                            l'image échoue, la carte garde son emblème
                            au lieu d'un fond vide. */}
                        <span aria-hidden className="role-card-portrait absolute inset-0 flex items-center justify-center">
                          <RoleMedallion roleId={r.id} camp={r.camp} size="lg" />
                        </span>
                        {art && (
                          <SafeImage
                            src={art}
                            alt=""
                            loading="lazy"
                            className="role-card-portrait absolute inset-0 h-full w-full object-cover"
                          />
                        )}
                        <span aria-hidden className="role-card-gradient absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" />
                        <span className="role-card-name absolute inset-x-0 bottom-0 flex items-end gap-3 p-5">
                          <span className="min-w-0 flex-1">
                            <span className="font-display block text-[26px] leading-tight text-[#f5edd6] [text-shadow:0_2px_10px_rgba(0,0,0,0.8)]">
                              {r.name}
                            </span>
                            <CampTag camp={r.camp} />
                          </span>
                          <ChevronDown
                            size={24}
                            aria-hidden
                            className={`role-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
                          />
                        </span>
                      </button>
                    </h2>
                    <div
                      id={`role-text-${r.id}`}
                      role="region"
                      aria-label={`Texte : ${r.name}`}
                      tabIndex={open ? 0 : -1}
                      onKeyDown={escapeRole(r.id)}
                      className={`role-card-content absolute inset-x-3 bottom-3 max-h-[66%] overflow-y-auto overscroll-contain rounded-2xl border border-[#c9a24b]/40 bg-[#100d22]/95 p-4 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.85)] backdrop-blur-sm ${open ? "rules-card-content" : "hidden"}`}
                    >
                      <div className="no-print flex items-start gap-3">
                        <p className="font-display min-w-0 flex-1 text-[20px] leading-tight">{r.name}</p>
                        <button
                          type="button"
                          aria-label={`Fermer le texte : ${r.name}`}
                          onClick={() => closeRole(r.id)}
                          onKeyDown={escapeRole(r.id)}
                          className="btn-ghost -mr-1 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                        >
                          <ChevronDown size={20} aria-hidden className="rotate-180 text-[var(--accent-hi)]" />
                        </button>
                      </div>
                      <p className="mt-1.5 text-[15px] leading-relaxed text-[#ddd3b8]">{r.description}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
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
                );
              })}
            </ul>
            <div
              aria-hidden
              className={`no-print pointer-events-none absolute inset-y-0 left-0 z-10 w-9 bg-gradient-to-r from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rouletteEdges.left ? "opacity-100" : "opacity-0"}`}
            />
            <div
              aria-hidden
              className={`no-print pointer-events-none absolute inset-y-0 right-0 z-10 w-9 bg-gradient-to-l from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rouletteEdges.right ? "opacity-100" : "opacity-0"}`}
            />
          </div>
        )}

        {/* Impression : toujours les 31 fiches dépliées, même si une
            recherche ou un camp filtre la roulette à l'écran — le
            papier reçoit le grimoire entier, pas le filtre du moment. */}
        <div className="hidden print:block" aria-hidden>
          {[
            ...visibleRoles.filter((r) => r.camp === "village"),
            ...visibleRoles.filter((r) => r.camp === "loups"),
            ...visibleRoles.filter((r) => r.camp === "solo"),
          ].map((r) => (
            <section key={r.id} className="panel print-card mb-4 p-4">
              <h2 className="font-display text-[20px] leading-tight">{r.name}</h2>
              <p className="mt-0.5 text-[13px]">
                {r.camp === "village" ? "Village" : r.camp === "loups" ? "Loups-Garous" : "Solitaire"}
                {" · "}
                {nightLabel(r, nightRank)}
                {r.max === 1 ? " · Exemplaire unique" : r.max === 2 ? " · À prendre par paire" : r.max === 3 ? " · À prendre par trio" : ""}
              </p>
              <p className="mt-1.5 text-[15px] leading-relaxed">{r.description}</p>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
