// The collective screen: what the video projector shows — or, in
// single-device mode, what this phone shows the players. It displays the
// current scene and the announcement the narrator chose to publish.
// Phases keep their titles only — no explanatory text under them; live
// game state the narrator must act on (the Witch's victim, the vote
// count, a tie) stays. Roles stay secret here, except inside a dawn
// announcement, on the eliminated player's own page after the vote
// (held until « Suivant »), when the game's reveal option is on — and,
// by the narrator's correction, at the Seer's turn, where the probed
// role is shown large so she can read it.
//
// The screen is also pilotable, turn by turn, as the narrator asked: during
// each night step (and the day's pick moments), buttons bearing the players'
// NAMES appear in a plaque docked at the BOTTOM of the screen, so the
// painted universe stays full-screen above them. The narrator touches the
// name the awake character designated; the choice is recorded in the shared
// game state and shown large; one more touch masks it and hands the screen
// to the next character. For most turns only names are shown — never a role.
// Exception, at the narrator's explicit correction: at the Seer's turn the
// probed player's role IS revealed large on this screen (medallion +
// « X est … ») so the Seer herself can read it; the next touch masks it
// before the screen moves to the following turn. The narrator's private
// view shows the same revelation. All other turns keep « choix enregistré »
// without any role.
// Every turn is pilotable here — including the ones that change a role:
// the Voleur exchanges his card against one of the two centre cards from
// this screen (the centre cards are named only during his turn, while the
// village's eyes are closed, exactly like the Seer's revelation), the
// Renard names his three neighbours, the Enfant Sauvage's model is stored,
// and the day vote carries the full counting (hands, Mayor's double voice,
// Crow's +2, Judge's second vote, Servante's swap) — nothing is left to
// the narrator's phone alone.
// Every role also has its projected moment: each night plaque carries the
// called role's painted portrait, the Comédien's borrowed card is flashed
// large with its portrait, the Bouc Émissaire gets a tie button and a
// designation panel at the next vote (who may not vote), and the central
// announcement plate shows a portrait for the moments that belong to one
// role — the Idiot's pardon, the Hunter's shot, the Knight's rust and the
// Elder's fate at dawn, the Servante's swap, and the solo victories
// (Ange, Sectaire, Loup-Garou Blanc, Joueur de Flûte, Amoureux).
// On top of the automatic scenes, the narrator can pin ANY image of the
// game on this screen from his Projection tab's gallery (`manualImage` in
// the saved state): one of the six paintings full-frame, or one of the 31
// character portraits as a large framed plate over its own blurred echo.
// The pinned image replaces the scene painting until he removes it;
// announcements, the verdict and the turn plaques still layer above it.
//
// Presentation: a living storybook painting — slow drift on the artwork,
// drifting ground mist at night, film grain, a vignette, and an engraved
// double frame. Typography is set like a printed book plate (IM Fell).

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Crown, Minus, Plus, RotateCcw, Shield, Sunrise, X } from "lucide-react";
import type { Camp, GameState, Player, Scene } from "./game";
import { aliveRolePowerHolders, canJudgeDemandSecondVote, cupidonCanLink, cupidonLinkState, livingLovers, isMayorSuccessorEligible, idiotGraceLabel, BORROWED_STEP_KEYS, comedienBorrowNote, fluteCandidates, fluteTurnDone, foxTrioCentre, gitaneCardsOf, isWolfRole, journal, neighbourTrioPartners, nightStepPlanOf, nightSteps, nightWithGmlVictim, nightWithWolfVictim, playerHasRolePower, vanishedNightStep, voteInstanceKey, restartGameState, roleOf, ROLE_MAP, ROLES, winnerLabel, witchPoisonWastedReason, witchSaveWastedReason } from "./game";
import {
continueFlow,
continueFlowEndsGame,
dawnFromNight,
goToStepState,
hunterShotState,
hunterSkipState,
mayorSuccessionState,
voleurExchangeState,
voteEliminationState,
} from "./Play";
import { OrnamentRule, RoleMedallion, RolePortrait, SafeImage } from "./icons";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";
import { useDisarmOnHide } from "./lifecycle";
import { galleryImage } from "./gallery";
import {
clearHunterDraft,
clearVoteDraft,
loadHunterDraft,
loadServanteDraft,
loadVoteDraft,
saveHunterDraft,
usePersistedServanteDraft,
useVoteDraftSync,
voteCountCheck,
} from "./voteDraft";
import { spaceTarget } from "./spaceTarget";
import { middleEllipsis, pluralFr, truncateUtf16 } from "./text";
import { preventPublicContextMenu, shouldAutoFocus, useFocusRescue, useIdleCursor, useLiveAnnouncement, useRovingTabIndex } from "./ui";
import { DAWN_PAINTING, SEER_PAINTING, VILLAGE_DAY, VILLAGE_NIGHT, WITCH_PAINTING, WOLVES_FOREST, type DecorPainting } from "./decorArt";

const SCENE_IMAGES: Record<Scene, DecorPainting> = {
  title: VILLAGE_NIGHT,
  day: VILLAGE_DAY,
  night: VILLAGE_NIGHT,
  wolves: WOLVES_FOREST,
  seer: SEER_PAINTING,
  witch: WITCH_PAINTING,
  dawn: DAWN_PAINTING,
  vote: VILLAGE_DAY,
  victory_village: VILLAGE_DAY,
  victory_wolves: WOLVES_FOREST,
};

const SCENE_ALT: Record<Scene, string> = {
  title: "Le village de Thiercelieux sous la pleine lune",
  day: "La place du village de Thiercelieux au grand jour",
  night: "Le village endormi sous la pleine lune",
  wolves: "La forêt sombre où rôdent les loups",
  seer: "La boule de cristal de la Voyante",
  witch: "Les potions de la Sorcière dans sa chaumière",
  dawn: "L’aube se lève sur les toits du village",
  vote: "La place du village, le jour du vote",
  victory_village: "Le village libéré, au grand jour",
  victory_wolves: "La forêt des loups, victorieuse",
};

/** Mist belongs to the night, the wolves and the small hours of dawn. */
const MIST_SCENES: Scene[] = ["title", "night", "wolves", "dawn"];

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E\")";

/** Phases the collective screen can drive itself, turn by turn. */
const PILOT_PHASES: GameState["phase"][] = [
  "mayor_election",
  "night",
  "dawn",
  "hunter_shot",
  "mayor_succession",
  "day_debate",
  "day_vote",
];

/**
 * Le décor plein écran, en fondu enchaîné : l'ancien tableau reste
 * affiché sous le nouveau pendant que celui-ci se charge et apparaît
 * (animation scene-in), au lieu d'être démonté d'un coup — un décor
 * pas encore en cache ne laisse plus un flash noir sur le
 * vidéoprojecteur. Au plus deux couches, l'ancienne part après le
 * fondu.
 */
function SceneBackdrop({
  layerKey,
  src,
  srcSet,
  alt,
  blurred,
}: {
  layerKey: string;
  src: string;
  /** Décors plein cadre uniquement : variantes 480 / 1024 / pleine
   *  taille, le navigateur choisit selon l'écran (téléphone en mode
   *  un seul appareil, projecteur/TV en pleine taille). Le fond
   *  flouté d'un portrait épinglé n'en a pas : sa vignette suffit. */
  srcSet?: string;
  alt: string;
  blurred?: boolean;
}) {
  type Layer = { key: string; src: string; srcSet?: string; alt: string; blurred?: boolean };
  const [layers, setLayers] = useState<Layer[]>([{ key: layerKey, src, srcSet, alt, blurred }]);
  useEffect(() => {
    setLayers((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.key === layerKey && top.src === src) return prev;
      return [...prev.slice(-1), { key: layerKey, src, srcSet, alt, blurred }];
    });
  }, [layerKey, src, srcSet, alt, blurred]);
  useEffect(() => {
    if (layers.length < 2) return;
    const t = window.setTimeout(() => setLayers((l) => l.slice(-1)), 2400);
    return () => window.clearTimeout(t);
  }, [layers]);
  return (
    <>
      {layers.map((layer, i) => {
        const top = i === layers.length - 1;
        return (
          <div key={`${layer.key}:${i}`} className={`${top ? "scene-layer " : ""}absolute inset-0`} aria-hidden={!top || undefined}>
            <SafeImage
              src={layer.src}
              srcSet={layer.srcSet}
              sizes={layer.srcSet ? "100vw" : undefined}
              alt={top ? layer.alt : ""}
              fetchPriority={top ? "high" : "low"}
              className={
                layer.blurred
                  ? "h-full w-full scale-110 object-cover opacity-40 blur-2xl"
                  : "kenburns h-full w-full object-cover"
              }
            />
            {layer.blurred && <div aria-hidden className="absolute inset-0 bg-black/40" />}
          </div>
        );
      })}
    </>
  );
}

export function Projection({
  game,
  save,
  gameId,
}: {
  game: GameState | null;
  save?: (next: GameState) => void;
  gameId?: number | null;
}) {
  const scene: Scene = game?.scene ?? "title";
  const img = SCENE_IMAGES[scene];
  const announcement = game?.announcement ?? null;
  // Une aube très meurtrière peut porter jusqu'à 12 lignes : la plaque
  // se resserre par paliers pour que tout tienne sur l'écran projeté
  // (TV comprise, sans défilement ni marge d'overscan franchie).
  const announcementDense = (announcement?.lines.length ?? 0) > 4;
  const announcementVeryDense = (announcement?.lines.length ?? 0) > 7;
  // La révélation du tir du Chasseur reste affichée pendant que la
  // plaque du tour suivant occupe déjà le bas de l'écran : la plaque
  // d'annonce se resserre (portrait et textes un cran plus petits)
  // pour que titre et lignes tiennent au-dessus d'elle, sans
  // défilement — à largeur téléphone comme sur TV.
  const announcementReveal =
    announcement?.title === "Le Chasseur a tiré !" ||
    announcement?.title === "Le Chasseur renonce à tirer";
  const announcementCompact = announcementDense || announcementReveal;
  const winner = game?.phase === "game_over" ? game.winner : null;
  // Après le vote, une page à part entière annonce l'éliminé : elle
  // tient tout l'écran — ni plaque du tour suivant, ni verdict, ni
  // image épinglée — jusqu'au « Suivant » qui la masque et découvre
  // la suite déjà enchaînée derrière (nuit, tir du Chasseur,
  // succession, second vote ou verdict). Les anciennes parties où
  // l'élimination n'avait laissé que l'annonce, sans voteReveal,
  // montrent la même page composée depuis l'annonce.
  const voteReveal = game?.voteReveal ?? null;
  const legacyVoteAnnouncement =
    !voteReveal && announcement?.title === "Le village a tranché" ? announcement : null;
  const votePage = voteReveal !== null || legacyVoteAnnouncement !== null;
  const votePageRoleId = voteReveal
    ? voteReveal.servanteSwap
      ? "servante"
      : voteReveal.roleId
    : (legacyVoteAnnouncement?.roleId ?? null);
  const votePageRole = votePageRoleId ? (ROLE_MAP[votePageRoleId] ?? null) : null;
  // Image choisie à la main par le narrateur dans la galerie : elle remplace
  // le décor de la scène tant qu'il ne la retire pas. Les annonces, le
  // verdict final et les plaques de tour restent affichés par-dessus.
  const manual = galleryImage(game?.manualImage);
  // Recommencer efface le verdict affiché : confirmation en deux
  // touchers, comme la suppression d'une partie — un toucher distrait
  // sur l'écran public ne relance plus la partie tout seul. La
  // confirmation se désarme seule après quelques secondes, ou à Échap.
  const [confirmRestart, setConfirmRestart] = useState(false);
  useEffect(() => {
    if (!confirmRestart) return;
    const t = window.setTimeout(() => setConfirmRestart(false), 8000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmRestart(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [confirmRestart]);
  useDisarmOnHide(confirmRestart, () => setConfirmRestart(false));
  const mist = manual
    ? manual.kind === "role" || manual.id === "decor:night" || manual.id === "decor:wolves"
    : MIST_SCENES.includes(scene);
  const controls =
    game && save && !winner && !votePage && PILOT_PHASES.includes(game.phase) ? (
      <TurnControls
        // Keyed by the vote/shot instance as well as the phase: an
        // elimination or Hunter shot done from another screen (phone,
        // table) while this screen stays mounted must remount blank
        // controls for the second Judge vote / second Hunter, instead
        // of leaking the counting / selected target. Activating the
        // second vote or resolving the Bouc designation mid-vote does
        // not change voteInstanceKey, so the counting is preserved.
        key={`${gameId ?? ""}:${game.phase}:${game.round}:${game.nightStepIndex}:${
          game.phase === "day_vote"
            ? voteInstanceKey(game)
            : game.phase === "hunter_shot"
              ? (game.pendingHunterId ?? "")
              : ""
        }`}
        game={game}
        save={save}
        gameId={gameId}
      />
    ) : null;

  // Annonce polie du seul texte public de la scène (lecteur d'écran sur
  // l'écran collectif) : titre et lignes de l'annonce affichée, verdict,
  // ou titre public du tour en cours — jamais un choix enregistré ni un
  // rôle, y compris la révélation de la Voyante, qui reste un moment
  // visuel lu par la Voyante elle-même jusqu'au toucher suivant.
  const publicStepLabel = !game
    ? "Le village de Thiercelieux vous attend…"
    : game.phase === "night"
      ? `Nuit ${game.round} · ${vanishedNightStep(game)?.title ?? nightSteps(game)[Math.min(game.nightStepIndex, Math.max(0, nightSteps(game).length - 1))]?.title ?? "Tout le monde dort"}`
      : game.phase === "mayor_election"
        ? `Jour ${game.round} · Élection du Maire`
        : game.phase === "dawn"
          ? `Jour ${game.round} · L’aube`
          : game.phase === "hunter_shot"
            ? "Dernière volonté du Chasseur"
            : game.phase === "mayor_succession"
              ? "Succession du Maire"
              : game.phase === "day_debate"
                ? `Jour ${game.round} · Débats`
                : game.phase === "day_vote"
                  ? `Jour ${game.round} · Le vote`
                  : (game.sceneText ?? "Le village de Thiercelieux vous attend…");
  useLiveAnnouncement(
    voteReveal
      ? `${voteReveal.title}. ${voteReveal.name} ${
          voteReveal.servanteSwap
            ? "est condamné, la Servante Dévouée prend sa place"
            : votePageRole
              ? `était ${votePageRole.name}`
              : "a été éliminé"
        }. ${voteReveal.lines.join(" ")}`
      : announcement
        ? `${announcement.title}. ${announcement.lines.join(" ")}`
        : winner
          ? `${winnerLabel(winner)}. ${game?.sceneText ?? ""}`
          : manual
            ? `Image épinglée par le narrateur : ${manual.label}. ${publicStepLabel}`
            : publicStepLabel,
  );
  // Reprise du focus quand la plaque change sous la télécommande ou le
  // clavier (le bouton du tour précédent vient de disparaître) : le
  // premier bouton de la nouvelle plaque, sans défilement. Après un
  // toucher, rien — pas d'anneau surgissant sur un prénom. Sur la TV,
  // l'avancement peut venir du téléphone : le D-pad retrouve quand
  // même un bouton.
  // Écran public : le pointeur souris s'efface du tableau après
  // quelques secondes d'immobilité (voir useIdleCursor).
  const rootRef = useRef<HTMLDivElement | null>(null);
  useIdleCursor(rootRef);
  const dockRef = useRef<HTMLDivElement | null>(null);
  useFocusRescue(
    `${game?.phase ?? ""}:${game?.round ?? ""}:${game?.nightStepIndex ?? ""}:${announcement?.title ?? ""}:${winner ?? ""}:${voteReveal?.playerId ?? ""}:${
      game?.phase === "day_vote"
        ? voteInstanceKey(game)
        : game?.phase === "hunter_shot"
          ? (game.pendingHunterId ?? "")
          : ""
    }`,
    () => dockRef.current?.querySelector<HTMLElement>("button:not([disabled])") ?? null,
    spaceTarget === "tv",
  );

  return (
    <div ref={rootRef} onContextMenu={preventPublicContextMenu} className="public-surface fixed inset-0 overflow-hidden bg-black text-[var(--text)]">
      {/* Fond de repli du livre de contes : si le décor peint échoue à
          charger, la projection reste une nuit plumée sous la lune,
          jamais un noir troué ni un texte alternatif en pleine page. */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: "radial-gradient(ellipse 80% 60% at 72% 18%, #3a2f63 0%, #1d1836 45%, #080716 100%)" }}
      />
      {/* Keyed by scene so each change crossfades via the scene-in animation;
          the inner layer drifts very slowly (ken burns) while it lives.
          Une image de galerie choisie par le narrateur prend la place du
          décor : en plein cadre pour un décor ; pour un portrait, le même
          portrait flouté et assombri sert de fond et le portrait net est
          dressé en planche au centre de l'écran. */}
      {manual ? (
        <SceneBackdrop
          layerKey={`manual:${manual.id}`}
          // Décor épinglé : plein cadre responsive, pleine taille au
          // projecteur. Portrait épinglé : ce fond est flouté et
          // assombri à 40 % d'opacité, la vignette 192 px y est
          // indiscernable — la planche nette, elle, garde la pleine
          // taille (voir plus bas).
          src={manual.kind === "role" ? manual.thumbSrc : manual.src}
          srcSet={manual.kind === "decor" ? manual.srcSet : undefined}
          alt={manual.kind === "decor" ? manual.alt : ""}
          blurred={manual.kind === "role"}
        />
      ) : (
        <SceneBackdrop layerKey={scene} src={img.src} srcSet={img.srcSet} alt={SCENE_ALT[scene]} />
      )}

      {/* Legibility gradient + vignette, like a theatre backdrop. */}
      <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/5 to-black/30" />
      <div
        aria-hidden
        className="absolute inset-0"
        style={{ background: "radial-gradient(ellipse 105% 90% at 50% 42%, transparent 58%, rgba(2,2,10,0.5) 100%)" }}
      />

      {/* Ground mist, night scenes only. */}
      {mist && (
        <>
          <div
            aria-hidden
            className="mist absolute -inset-x-1/4 bottom-[-4%] h-[26%]"
            style={{ background: "radial-gradient(ellipse 60% 100% at 50% 100%, rgba(214,224,244,0.20), transparent 70%)", filter: "blur(14px)" }}
          />
          <div
            aria-hidden
            className="mist-slow absolute -inset-x-1/4 bottom-[2%] h-[18%]"
            style={{ background: "radial-gradient(ellipse 45% 100% at 60% 100%, rgba(190,200,230,0.14), transparent 70%)", filter: "blur(18px)" }}
          />
        </>
      )}

      {/* Film grain over everything photographic. */}
      <div aria-hidden className="absolute inset-0 opacity-[0.05] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />

      {/* Engraved double frame — kept inside the TV overscan margin. When
          the narrator has pinned an image, the frame turns bright gold so
          the pin is visible even when the pinned painting is the very one
          the scene was already showing. */}
      <div aria-hidden className={`pointer-events-none absolute inset-3 border tv:inset-x-[5.5%] tv:inset-y-[5.5%] ${manual ? "border-[#e3c169]/60" : "border-[#e9d9a8]/25"}`} />
      <div aria-hidden className={`pointer-events-none absolute inset-[18px] border tv:inset-x-[calc(5.5%+6px)] tv:inset-y-[calc(5.5%+6px)] ${manual ? "border-[#e3c169]/30" : "border-[#e9d9a8]/12"}`} />

      <div className="absolute inset-0 flex flex-col px-[7%] text-center tv:px-[10%]">
        {/* Announcements and the final verdict keep the centre of the painting. */}
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 pb-4 pt-[max(1rem,var(--twsa-safe-area-inset-top))]">
          {/* Page de l'éliminé, après le vote : portrait, prénom en
              très grand, rôle révélé (ou échange de la Servante, carte
              du mort jamais montrée), suites en chaîne, puis
              « Suivant » découvre la phase déjà enchaînée derrière. */}
          {votePage && game && (
            <div
              key={`vote-page-${voteReveal?.playerId ?? "legacy"}-${voteReveal?.round ?? game.round}`}
              role="status"
              aria-label={
                voteReveal
                  ? `${voteReveal.title} : ${voteReveal.name} ${
                      voteReveal.servanteSwap
                        ? "est condamné, la Servante Dévouée prend sa place"
                        : voteReveal.roleId && ROLE_MAP[voteReveal.roleId]
                          ? `était ${ROLE_MAP[voteReveal.roleId]?.name}`
                          : "a été éliminé"
                    }. ${voteReveal.lines.join(" ")}`
                  : `${legacyVoteAnnouncement?.title}. ${legacyVoteAnnouncement?.lines.join(" ")}`
              }
              className="rise-in max-h-full min-h-0 w-full max-w-5xl overflow-y-auto rounded-sm bg-black/52 px-5 py-8 shadow-[0_0_80px_rgba(0,0,0,0.45)] backdrop-blur-[3px] sm:px-8 tv:px-14 tv:py-8"
            >
              <OrnamentRule className="mx-auto w-64 max-w-full" />
              {votePageRole && (
                <div className="mt-6 flex justify-center tv:mt-4">
                  <span className="flicker inline-flex">
                    <RolePortrait roleId={votePageRole.id} camp={votePageRole.camp} size="xl" />
                  </span>
                </div>
              )}
              <p className="font-sc mt-6 text-[clamp(0.95rem,2.4vw,1.5rem)] uppercase tracking-[0.32em] text-[#e9d9a8] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] tv:mt-4">
                {voteReveal?.title ?? legacyVoteAnnouncement?.title}
              </p>
              {voteReveal ? (
                <>
                  <p className="font-display mt-2 text-[clamp(2.4rem,8vw,5.2rem)] leading-[1.05] text-[#f5edd6] [overflow-wrap:anywhere] drop-shadow-[0_3px_20px_rgba(0,0,0,0.9)]">
                    {voteReveal.name}
                  </p>
                  <p className="font-sc mt-2 text-[clamp(1.15rem,3.2vw,2rem)] uppercase tracking-wide text-[#ffe9ad] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
                    {voteReveal.servanteSwap
                      ? "la Servante Dévouée prend sa place"
                      : voteReveal.roleId && ROLE_MAP[voteReveal.roleId]
                        ? `était ${ROLE_MAP[voteReveal.roleId]?.name}`
                        : "a été éliminé"}
                  </p>
                </>
              ) : null}
              {(voteReveal?.lines ?? legacyVoteAnnouncement?.lines ?? []).map((line, i) => (
                <p
                  key={i}
                  className="font-display mt-4 text-[clamp(1.1rem,2.8vw,1.9rem)] italic leading-snug text-[#e9dfc6] [overflow-wrap:anywhere] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]"
                >
                  {line}
                </p>
              ))}
              {save && (
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    if (!claimAdvance()) return;
                    save({ ...game, announcement: null, voteReveal: null });
                  }}
                  className="btn-primary font-sc mt-8 rounded-xl px-10 py-3.5 text-[clamp(1.05rem,2.6vw,1.5rem)] transition active:scale-[0.98] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:mt-6"
                >
                  Suivant
                </button>
              )}
              <OrnamentRule className="mx-auto mt-7 w-64 max-w-full" />
            </div>
          )}
          {announcement && !votePage && (
            <div key={announcement.title} className={`rise-in max-h-full min-h-0 w-full max-w-5xl overflow-y-auto rounded-sm bg-black/52 px-5 shadow-[0_0_80px_rgba(0,0,0,0.45)] sm:px-8 backdrop-blur-[3px] tv:px-14 ${announcementReveal ? "py-5 tv:py-4" : announcementVeryDense ? "py-5 tv:py-6" : announcementCompact ? "py-7 tv:py-8" : manual?.kind === "role" ? "py-6 tv:py-8" : "py-9 tv:py-12"}`}>
              <OrnamentRule className="mx-auto w-64 max-w-full" />
              {announcement.roleId && ROLE_MAP[announcement.roleId] && (
                // Annonce très dense (beaucoup de morts) sur TV 960×540 :
                // le portrait cède la place au texte, qui doit tenir
                // sans défilement à l'autre bout de la pièce.
                <div className={`${announcementReveal ? "mt-3 tv:hidden" : announcementVeryDense ? "mt-3 tv:hidden" : "mt-6"} flex justify-center`}>
                  <span className="flicker inline-flex">
                    {/* One size down when a pinned portrait shares the
                        centre, so the two plates and the text always fit
                        the screen height without clipping. */}
                    <RolePortrait
                      roleId={announcement.roleId}
                      camp={ROLE_MAP[announcement.roleId]?.camp ?? "village"}
                      size={announcementReveal || announcementVeryDense ? "md" : manual?.kind === "role" || announcementCompact ? "lg" : "xl"}
                    />
                  </span>
                </div>
              )}
              <p className={`font-sc leading-[1.08] text-[#f5edd6] drop-shadow-[0_2px_18px_rgba(0,0,0,0.9)] ${announcementReveal ? "mt-3 text-[clamp(1.35rem,4vw,2.6rem)] tv:mt-2 tv:text-[1.6rem]" : announcementVeryDense ? "mt-3 text-[clamp(1.35rem,3.4vw,2.4rem)]" : announcementCompact ? "mt-4 text-[clamp(1.6rem,4.4vw,3.4rem)]" : "mt-6 text-[clamp(1.9rem,5.6vw,4.4rem)]"}`}>
                {announcement.title}
              </p>
              {announcement.lines.map((line, i) => (
                <p
                  key={i}
                  className={`font-display italic text-[#e9dfc6] [overflow-wrap:anywhere] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] ${announcementReveal ? "mt-2 text-[clamp(1rem,2.2vw,1.5rem)] leading-snug tv:mt-1 tv:text-[1.05rem]" : announcementVeryDense ? "mt-2 text-[clamp(0.95rem,1.9vw,1.3rem)] leading-tight" : announcementCompact ? "mt-3 text-[clamp(1.05rem,2.5vw,1.8rem)] leading-snug" : "mt-5 text-[clamp(1.2rem,3.2vw,2.5rem)] leading-snug"}`}
                >
                  {line}
                </p>
              ))}
              {!announcementReveal && <OrnamentRule className={`mx-auto w-64 max-w-full ${announcementCompact ? "mt-4" : "mt-7"}`} />}
            </div>
          )}
          {/* A pinned portrait stays on screen even when an announcement
              or the final verdict takes the centre — it only steps down to
              a smaller plate above them instead of vanishing and leaving
              nothing but its own blurred echo. */}
          {manual?.kind === "role" && !votePage && (
            <div className="rise-in flex shrink-0 flex-col items-center">
              <span className="flicker inline-flex">
                <span
                  className={`relative inline-block overflow-hidden rounded-2xl border-2 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.9),inset_0_0_0_2px_rgba(227,193,105,0.35)] ${
                    manual.camp === "loups" ? "border-[#7c3a30]" : manual.camp === "solo" ? "border-[#584a7d]" : "border-[#6d5c2e]"
                  } bg-[#141126]`}
                >
                  <span aria-hidden className="absolute inset-0 flex items-center justify-center">
                    <RoleMedallion roleId={manual.roleId ?? null} camp={manual.camp ?? "village"} size="lg" />
                  </span>
                  <SafeImage
                    src={manual.src}
                    alt={manual.alt}
                          className={`relative block object-cover ${
                      announcement || winner
                        ? "h-24 w-24 sm:h-28 sm:w-28 tv:h-[132px] tv:w-[132px]"
                        : "h-52 w-52 sm:h-64 sm:w-64 tv:h-[300px] tv:w-[300px]"
                    }`}
                  />
                </span>
              </span>
            </div>
          )}
          {/* The pinned marker rides directly under the plate, as its own
              item of the centred column — it can never be overlapped by
              the plate or the dock, whatever the screen height. It stays
              OUTSIDE the plate's rise-in/flicker layers: text rendered
              inside those animated layers comes out smeared. */}
          {manual?.kind === "role" && !votePage && (
            <p className="font-sc pointer-events-none relative max-w-full shrink-0 rounded-full border border-[#e3c169]/70 bg-black/85 px-4 py-1.5 text-center text-[clamp(0.7rem,1.6vw,1rem)] uppercase tracking-[0.22em] text-[#ffe9ad]">
              Image épinglée par le narrateur · {manual.label}
            </p>
          )}
          {!announcement && !votePage && winner && (
            <div className="rise-in max-h-full min-h-0 w-full max-w-5xl overflow-y-auto rounded-sm bg-black/52 px-8 py-9 backdrop-blur-[3px] tv:px-14 tv:py-12">
              <OrnamentRule className="mx-auto w-64 max-w-full" />
              <p className="font-sc mt-6 text-[clamp(2.1rem,6.6vw,5.4rem)] leading-[1.05] text-[#f5edd6] drop-shadow-[0_2px_18px_rgba(0,0,0,0.9)]">
                {winnerLabel(winner)}
              </p>
              <p className="font-display mt-6 text-[clamp(1.1rem,2.6vw,2rem)] italic text-[#e9dfc6] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
                {game?.sceneText}
              </p>
              <OrnamentRule className="mx-auto mt-7 w-64 max-w-full" />
            </div>
          )}
        </div>

        {/* Bottom dock: the turn controls live here so the painted universe
            stays full-screen above them. With no controls to show, the
            scene caption takes the same place. The bottom padding clears
            the floating narrator button on phones and stays inside the
            TV overscan margin. A pinned décor's marker sits at the head
            of the dock (a pinned portrait carries its own, under its
            plate in the centre), so a pin is announced whatever else the
            screen is showing: turn plaques, announcements, verdict. */}
        <div ref={dockRef} className="flex flex-col items-center gap-3 pb-safe-offset-16 tv:pb-[28px]">
          {/* A pinned décor has no plate in the centre, so its marker
              lives here, at the head of the dock; a pinned portrait
              carries its own marker under its plate (see the centre). */}
          {manual?.kind === "decor" && !votePage && (
            <p className="font-sc pointer-events-none relative max-w-full rounded-full border border-[#e3c169]/70 bg-black/85 px-4 py-1.5 text-center text-[clamp(0.7rem,1.6vw,1rem)] uppercase tracking-[0.22em] text-[#ffe9ad] backdrop-blur-[2px]">
              Image épinglée par le narrateur · {manual.label}
            </p>
          )}
          {/* Fin de partie : recommencer avec les mêmes joueurs et la
              même composition, retour direct à la distribution des
              cartes sur le téléphone du narrateur. */}
          {game && save && !votePage && game.phase === "game_over" && (
            <button
              type="button"
              autoFocus={spaceTarget === "tv"}
              onClick={() => {
                if (!confirmRestart) {
                  armAdvanceGuard();
                  setConfirmRestart(true);
                  return;
                }
                if (!claimAdvance()) return;
                setConfirmRestart(false);
                save(restartGameState(game));
              }}
              className="btn-primary font-display flex min-h-11 items-center justify-center gap-2.5 rounded-full px-7 py-3 text-[clamp(1.05rem,2.6vw,1.5rem)] font-semibold leading-tight transition active:scale-[0.97] focus:outline-none focus:ring-4 focus:ring-[var(--accent)] tv:px-10 tv:py-4"
            >
              <RotateCcw size={20} aria-hidden />
              {confirmRestart ? "Confirmer : recommencer ?" : "Recommencer la partie"}
            </button>
          )}
          {controls ??
            (!announcement && !winner && !votePage ? (
              <div className="max-w-4xl">
                <div className="rounded-sm bg-black/48 px-7 py-5 backdrop-blur-[2.5px] tv:px-10 tv:py-7">
                  <p className="font-sc text-[clamp(0.85rem,1.9vw,1.4rem)] uppercase tracking-[0.38em] text-[#e9d9a8] drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                    {manual
                      ? "Thiercelieux"
                      : scene === "day" || scene === "vote" || scene === "title"
                        ? "Thiercelieux"
                        : scene === "dawn"
                          ? "Le jour se lève"
                          : "La nuit tombe sur Thiercelieux"}
                  </p>
                  {/* Titre seul, sans texte de phase ; une image
                      épinglée garde son nom, c'est son titre. */}
                  {manual && (
                    <p className="font-display mt-2.5 text-[clamp(1.3rem,3.4vw,2.7rem)] italic leading-snug text-[#f5edd6] [overflow-wrap:anywhere] drop-shadow-[0_2px_14px_rgba(0,0,0,0.95)]">
                      {manual.label}
                    </p>
                  )}
                  {game && game.phase !== "setup_players" && game.phase !== "setup_roles" && game.phase !== "assign" && (
                    <p className="moon-pulse font-sc mt-4 text-[clamp(0.8rem,1.7vw,1.2rem)] uppercase tracking-[0.28em] text-[#ccd6f2]">
                      {game.phase === "night" ? `Nuit ${game.round}` : `Jour ${game.round}`}
                      <span aria-hidden className="mx-2.5 inline-block h-[5px] w-[5px] rotate-45 bg-[#c9a24b] align-middle" />
                      {game.players.filter((p) => p.alive).length} {pluralFr(game.players.filter((p) => p.alive).length, "âme", "âmes")} en vie
                    </p>
                  )}
                </div>
              </div>
            ) : null)}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------- turn-by-turn piloting */

/** « plaque » : la projection classique, plaque au bas du tableau peint.
 *  « table » : le village vu du dessus projeté sur la table — la plaque se
 *  fait plus basse et plus translucide pour laisser le village respirer,
 *  et le choix enregistré se montre en barre discrète au lieu de prendre
 *  le centre de l'écran (la carte de la Voyante se retourne devant le
 *  joueur sondé, les loups sortent de leurs maisons…). */
export type ControlsVariant = "plaque" | "table";
const ControlsVariantContext = createContext<ControlsVariant>("plaque");

/** The translucent book-plate that carries one turn's controls, docked at
 *  the bottom of the screen; it scrolls internally rather than ever
 *  covering the painting above it. */
function ControlPlaque({ children }: { children: ReactNode }) {
  // Alpha des plaques : sur les peintures claires (jour, aube), un voile
  // trop léger laisse le kicker doré sous le seuil lisible, surtout sur
  // vidéoprojecteur délavé — 52 % garde la peinture visible derrière
  // tout en tenant le texte au-dessus de 4,5:1 sur les zones claires.
  const variant = useContext(ControlsVariantContext);
  if (variant === "table") {
    return (
      <div className="rise-in max-h-[46vh] w-full overflow-y-auto rounded-2xl border border-[#e9d9a8]/25 bg-black/55 px-4 py-3.5 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.85)] backdrop-blur-[4px] sm:px-6 tv:max-h-[62vh] tv:px-10">
        {children}
      </div>
    );
  }
  return (
    <div className="rise-in max-h-[60vh] w-full max-w-5xl overflow-y-auto rounded-sm bg-black/52 px-6 py-5 max-[480px]:px-3.5 shadow-[0_0_80px_rgba(0,0,0,0.5)] backdrop-blur-[3px] tv:max-h-[90vh] tv:px-8 tv:py-2.5">
      {children}
    </div>
  );
}

/** Titre de phase seul — portrait du rôle appelé et titre, sans texte
 *  dessous. Le titre prend un cran de plus, il porte la plaque. */
function PlaqueHead({ kicker, portraitRoleId }: { kicker: string; portraitRoleId?: string | null }) {
  const variant = useContext(ControlsVariantContext);
  const portraitDef = portraitRoleId ? ROLE_MAP[portraitRoleId] : null;
  return (
    <>
      {portraitDef && (
        <div className={`flex justify-center tv:mb-1.5 ${variant === "table" ? "mb-1.5" : "mb-3"}`}>
          <span className="flicker inline-flex tv:[zoom:0.55]">
            <RolePortrait roleId={portraitDef.id} camp={portraitDef.camp} size={variant === "table" ? "thumb" : "lg"} />
          </span>
        </div>
      )}
      <p className="font-sc text-[clamp(1.05rem,2.8vw,1.9rem)] uppercase tracking-[0.3em] text-[#e9d9a8] [overflow-wrap:anywhere] drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] tv:text-[1.15rem]">
        {kicker}
      </p>
    </>
  );
}

/** A player's name as a large touch target — names only, never a role. */
function NameButton({
  player,
  selected,
  onClick,
  dense = 0,
}: {
  player: Player;
  selected?: boolean;
  onClick: () => void;
  /** 1 = beaucoup de vivants, 2 = très grande partie (34+) : la plaque
   *  TV se resserre pour tenir sans défilement à 960×540. */
  dense?: 0 | 1 | 2;
}) {
  const variant = useContext(ControlsVariantContext);
  const tvSize =
    dense === 2
      ? "tv:min-h-0 tv:px-2.5 tv:py-[3px] tv:text-[0.82rem]"
      : dense === 1
        ? "tv:min-h-0 tv:px-3 tv:py-1 tv:text-[0.92rem]"
        : "tv:min-h-0 tv:px-4 tv:py-1.5 tv:text-[1.05rem]";
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`font-display max-w-full rounded-full border leading-tight [overflow-wrap:anywhere] backdrop-blur-[2px] transition active:scale-95 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${tvSize} ${variant === "table" ? "px-4 py-2 text-[clamp(0.95rem,2vw,1.25rem)]" : "px-5 py-3 text-[clamp(1.05rem,2.5vw,1.65rem)]"} ${
        selected
          ? "border-[var(--accent)] bg-[#c9a24b]/90 font-semibold text-[#221806] shadow-[0_10px_26px_-8px_rgba(201,162,75,0.8)]"
          : "border-[#e9d9a8]/35 bg-black/50 text-[#f5edd6] hover:bg-black/65"
      }`}
    >
      {player.name}
      {player.isMayor && <Crown size={17} aria-label="Maire" className={`ml-2 inline ${selected ? "text-[#221806]" : "text-[var(--accent-hi)]"}`} />}
    </button>
  );
}

function NameGrid({
  players,
  selectedIds,
  onTap,
}: {
  players: Player[];
  selectedIds: string[];
  onTap: (p: Player) => void;
}) {
  const variant = useContext(ControlsVariantContext);
  const dense: 0 | 1 | 2 = players.length >= 34 ? 2 : players.length >= 21 ? 1 : 0;
  // Plaque de prénoms au clavier / D-pad : un seul arrêt Tab pour
  // tous les prénoms, flèches ensuite — à 47 joueurs, traverser la
  // plaque ne demande plus 47 Tab. Les prénoms seuls, jamais un rôle.
  const rovingRef = useRovingTabIndex<HTMLDivElement>("button");
  return (
    <div ref={rovingRef} className={`flex flex-wrap items-center justify-center ${dense === 2 ? "tv:mt-1.5 tv:gap-1" : dense === 1 ? "tv:mt-2 tv:gap-1.5" : "tv:mt-2 tv:gap-2"} ${variant === "table" ? "mt-3 gap-2" : "mt-5 gap-2.5"}`}>
      {players.map((p) => (
        <NameButton key={p.id} player={p} selected={selectedIds.includes(p.id)} onClick={() => onTap(p)} dense={dense} />
      ))}
    </div>
  );
}

/**
 * `guarded` : bouton qui fait avancer la partie ou confirme une action
 * irréversible (lever du jour, ouvrir les débats, passer au vote,
 * éliminer, tirer…). Un double-toucher rapide ne doit pas le déclencher
 * deux fois ni tomber sur le bouton d'avancement de l'écran suivant, au
 * même emplacement de la plaque (voir tapGuard.ts). Les avancements de
 * nuit passent par `advanceNight`, déjà gardé : ne pas doubler. À ne
 * jamais mettre sur les touches rapprochées légitimes (comptage des
 * voix, sélections, bascules réversibles…).
 */
function ActionButton({
  children,
  onClick,
  disabled,
  danger,
  guarded,
  compactTv,
  autoFocus,
  id,
  ariaLabel,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  guarded?: boolean;
  compactTv?: boolean;
  autoFocus?: boolean;
  id?: string;
  ariaLabel?: string;
}) {
  const handleClick = () => {
    if (guarded && !claimAdvance()) return;
    onClick();
  };
  if (danger) {
    return (
      <button
        type="button"
        id={id}
        aria-label={ariaLabel}
        data-advance-guard={guarded ? "" : undefined}
        autoFocus={autoFocus}
        disabled={disabled}
        onClick={handleClick}
        className={`font-sc rounded-xl border border-[#7c3a30] bg-[#a83226]/85 px-6 py-3 text-[clamp(1rem,2.2vw,1.3rem)] text-white shadow-[0_12px_28px_-10px_rgba(168,50,38,0.8)] transition enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus:ring-4 focus:ring-[#e88a80] ${compactTv ? "tv:min-h-0 tv:px-3.5 tv:py-1 tv:text-[0.92rem]" : ""}`}
      >
        {children}
      </button>
    );
  }
  return (
    <button
      type="button"
      id={id}
      aria-label={ariaLabel}
      data-advance-guard={guarded ? "" : undefined}
      autoFocus={autoFocus}
      disabled={disabled}
      onClick={handleClick}
      className={`btn-primary font-sc rounded-xl px-6 py-3 text-[clamp(1rem,2.2vw,1.3rem)] transition enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${compactTv ? "tv:min-h-0 tv:px-3.5 tv:py-1.5 tv:text-[0.92rem]" : ""}`}
    >
      {children}
    </button>
  );
}

function GhostAction({ children, onClick, pressed, disabled, guarded, compactTv, ariaLabel, id }: { children: ReactNode; onClick: () => void; pressed?: boolean; disabled?: boolean; guarded?: boolean; compactTv?: boolean; ariaLabel?: string; id?: string }) {
  const variant = useContext(ControlsVariantContext);
  return (
    <button
      type="button"
      id={id}
      aria-label={ariaLabel}
      data-advance-guard={guarded ? "" : undefined}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={() => {
        if (guarded && !claimAdvance()) return;
        onClick();
      }}
      className={`font-display rounded-full border leading-tight backdrop-blur-[2px] transition enabled:active:scale-95 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 ${variant === "table" ? "px-4 py-2 text-[clamp(0.92rem,1.9vw,1.15rem)]" : "px-5 py-3 text-[clamp(1rem,2.3vw,1.45rem)]"} ${compactTv ? "tv:min-h-0 tv:px-3 tv:py-[3px] tv:text-[0.92rem]" : ""} ${
        pressed
          ? "border-[var(--accent)] bg-[#c9a24b]/90 font-semibold text-[#221806]"
          : "border-[#e9d9a8]/35 bg-black/50 text-[#f5edd6] hover:bg-black/65"
      }`}
    >
      {children}
    </button>
  );
}

/** The turn-by-turn controls, shared by the classic projection and the
 *  top-down table village (variant "table": lower plaque, discreet
 *  recorded-choice bar — the village itself tells the story). */
export function TurnControls({
  game,
  save,
  variant = "plaque",
  gameId,
}: {
  game: GameState;
  save: (next: GameState) => void;
  variant?: ControlsVariant;
  gameId?: number | null;
}) {
  return (
    <ControlsVariantContext.Provider value={variant}>
      <TurnControlsInner game={game} save={save} gameId={gameId} />
    </ControlsVariantContext.Provider>
  );
}

function TurnControlsInner({
  game,
  save,
  gameId,
}: {
  game: GameState;
  save: (next: GameState) => void;
  gameId?: number | null;
}) {
  const variant = useContext(ControlsVariantContext);
  // Lignes du vote (plaque) : un seul arrêt Tab pour tous les
  // contrôles des lignes, flèches / PageUp / PageDown ensuite. Le
  // bouton « − » qui se désactive à zéro voix ne perd plus le focus.
  const voteRovingRef = useRovingTabIndex<HTMLDivElement>("button");
  // The choice currently shown large, waiting for the masking touch. `base`
  // is the state that already records the choice, so masking advances from
  // exactly what was saved — never from a stale poll.
  const [flash, setFlash] = useState<{
    kicker: string;
    big: string;
    base: GameState;
    roleId?: string | null;
    camp?: Camp;
    // The step that was just played, captured at pick time: while the flash
    // is on screen the 2s poll swaps `game` for the already-saved `base`,
    // whose step list may have shifted (a role change removes the played
    // step), so the masking advance must anchor on this, not on `game`.
    stepKey: string;
    stepIndex: number;
  } | null>(null);
  const [multiSel, setMultiSel] = useState<string[]>([]);
  // pickSel sert à la cible du Chasseur (restaurée après rechargement,
  // choix public lié à ce Chasseur-ci) et, au vote, à la confirmation
  // d'élimination — celle-ci repart toujours désarmée, jamais restaurée.
  const [pickSel, setPickSel] = useState<string | null>(() =>
    game.phase === "hunter_shot" ? loadHunterDraft(gameId, game) : null,
  );
  // Au vote, armée depuis la ligne du joueur, la confirmation prend le
  // focus (télécommande) ; armée depuis le gros bouton du bas ou celui
  // du Bouc, elle ne le prend pas — la plaque ne doit pas sauter
  // jusqu'à la ligne du condamné sous le doigt qui va confirmer.
  const [confirmFocusId, setConfirmFocusId] = useState<string | null>(null);
  const armConfirm = (id: string, focusRow: boolean) => {
    setPickSel(id);
    setConfirmFocusId(focusRow ? id : null);
  };
  // Désarmement (délai, Échap, Annuler) : si le focus vivait sur
  // « Confirmer » / « Annuler », il revient au bouton « Éliminer » de
  // la même ligne au lieu de tomber sur le corps de la page.
  const [restoreFocusId, setRestoreFocusId] = useState<string | null>(null);
  const disarmConfirm = () => {
    if (pickSel && game.phase === "day_vote") {
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.id === `confirm-eliminate-projection-${pickSel}` ||
          active.id === `cancel-eliminate-projection-${pickSel}`)
      ) {
        setRestoreFocusId(`eliminate-projection-${pickSel}`);
      }
    }
    setPickSel(null);
    setConfirmFocusId(null);
  };
  useEffect(() => {
    if (!restoreFocusId || pickSel) return;
    document.getElementById(restoreFocusId)?.focus({ preventScroll: true });
    setRestoreFocusId(null);
  }, [restoreFocusId, pickSel]);
  // Full day-vote counting, at parity with the narrator's screen.
  // Comptage restauré après rechargement de cet écran, lié à l'instance
  // exacte du vote (voir voteDraft.ts).
  const [initialDraft] = useState(() => loadVoteDraft(gameId, game));
  const [votes, setVotes] = useState<Record<string, number>>(initialDraft.votes);
  const [mayorTargetId, setMayorTargetId] = useState<string | null>(initialDraft.mayorTargetId);
  const [servanteSwap, setServanteSwap] = useState(() => loadServanteDraft(gameId, game, "projection"));
  const [pyroNote, setPyroNote] = useState("");
  // La désignation du Bouc Émissaire : le joueur qu'il désigne en
  // mourant, en train d'être touché sur cet écran — puis le choix :
  // vote double, ou pas de vote du tout à ce vote.
  const [boucSel, setBoucSel] = useState<string | null>(initialDraft.boucSel);
  // Le joueur pour lequel vote le désigné du Bouc Émissaire quand il
  // vote double (sa seconde voix, comme la couronne du Maire).
  const [doubleTargetId, setDoubleTargetId] = useState<string | null>(initialDraft.doubleTargetId);
  // Remises à zéro « Second tour » (voir voteDraft.ts) : le compteur
  // voyage dans le brouillon pour désarmer la confirmation de
  // l'autre écran sans désarmer sa Servante.
  const [voteResetNonce, setVoteResetNonce] = useState(initialDraft.resetNonce);
  // Brouillon public synchronisé entre onglets du même appareil :
  // comptage commencé sur le téléphone retrouvé ici, et inversement,
  // effacé partout après confirmation/annulation (voir voteDraft.ts).
  // Hors vote, le hook ne lit ni n'écrit rien.
  useVoteDraftSync({
    gameId,
    game,
    draft: { votes, mayorTargetId, doubleTargetId, boucSel, mayorId: game.mayorId, doubleVoterId: game.doubleVoteId, resetNonce: voteResetNonce },
    apply: (draft) => {
      setVotes(draft.votes);
      setMayorTargetId(draft.mayorId === game.mayorId ? draft.mayorTargetId : null);
      setDoubleTargetId(draft.doubleVoterId === game.doubleVoteId ? draft.doubleTargetId : null);
      setBoucSel(draft.boucSel);
      setVoteResetNonce(draft.resetNonce);
    },
    onCleared: () => {
      disarmConfirm();
      setServanteSwap(false);
    },
    // « Second tour » touché sur l'autre écran : confirmation
    // désarmée ici aussi, Servante armée gardée, comme là-bas.
    onSecondTourReset: () => {
      disarmConfirm();
    },
  });
  usePersistedServanteDraft(gameId, game, "projection", servanteSwap);
  // Maire / désigné du Bouc changé pendant le comptage : couronne et
  // ×2 de l'ancien votant s'effacent (voir le téléphone).
  const [boundMayorId, setBoundMayorId] = useState(game.mayorId);
  if (boundMayorId !== game.mayorId) {
    setBoundMayorId(game.mayorId);
    if (mayorTargetId !== null) setMayorTargetId(null);
  }
  const [boundDoubleVoterId, setBoundDoubleVoterId] = useState(game.doubleVoteId);
  if (boundDoubleVoterId !== game.doubleVoteId) {
    setBoundDoubleVoterId(game.doubleVoteId);
    if (doubleTargetId !== null) setDoubleTargetId(null);
  }
  // Confirmation d'élimination armée au vote : Échap ou le bouton
  // « Annuler » la désarment sans toucher au comptage des voix, et
  // elle se désarme seule après quelques secondes — une confirmation
  // oubliée ne doit pas rester en embuscade sur l'écran public.
  useEffect(() => {
    if (game.phase !== "day_vote" || !pickSel) return;
    const t = window.setTimeout(disarmConfirm, 8000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") disarmConfirm();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
    // disarmConfirm ne lit que des setters stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.phase, pickSel]);
  // Arrière-plan : désarmement immédiat, minuteur gelé ou non.
  useDisarmOnHide(game.phase === "day_vote" && Boolean(pickSel), disarmConfirm);
  useEffect(() => {
    if (!confirmFocusId) return;
    document
      .getElementById(`confirm-eliminate-projection-${confirmFocusId}`)
      ?.focus({ preventScroll: true });
  }, [confirmFocusId]);
  useEffect(() => {
    if (game.phase !== "hunter_shot") return;
    saveHunterDraft(gameId, game, pickSel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, game.phase, pickSel, game.pendingHunterId, game.round]);

  const alive = game.players.filter((p) => p.alive);
  const nameOf = (id: string | null | undefined) => game.players.find((p) => p.id === id)?.name ?? "";
  const cardLabel = (id: string) => ROLE_MAP[id]?.name ?? id;

  // The state after this turn, WITHOUT saving: callers fold their own
  // change (a journal line, a role swap…) into `base` first, then save the
  // result of this helper ONCE — two racing whole-state saves can land out
  // of order and silently undo the advance.
  // Advance by step KEY, not by raw index: a turn can change its holder's
  // role (the Voleur takes a centre card, the Chien-Loup joins the pack),
  // which removes the current step from the recomputed list — an index+1
  // would then silently skip the following turn (e.g. the Voyante right
  // after the Voleur's exchange).
  const advancedState = (base: GameState): GameState => {
    // Tour déjà joué et disparu de la liste (choix enregistré depuis
    // le téléphone ou la table) : avancer amène le rôle suivant, à
    // l'index même — pas celui d'après.
    const alreadyVanished = vanishedNightStep(game);
    if (alreadyVanished && base.nightStepKey === game.nightStepKey) {
      const steps = nightSteps(base);
      return alreadyVanished.successorIndex < steps.length
        ? goToStepState(base, alreadyVanished.successorIndex)
        : dawnFromNight(base);
    }
    const beforeSteps = nightSteps(game);
    const curIdx = Math.min(game.nightStepIndex, Math.max(0, beforeSteps.length - 1));
    const curKey = beforeSteps[curIdx]?.key;
    const nextKey = beforeSteps[curIdx + 1]?.key;
    const steps = nightSteps(base);
    if (steps.length === 0) return dawnFromNight(base);
    const curPos = curKey ? steps.findIndex((s) => s.key === curKey) : -1;
    if (curPos === -1) {
      // The current step vanished with the role change: the following turn
      // now sits at the same index (or the night is over).
      return curIdx < steps.length ? goToStepState(base, curIdx) : dawnFromNight(base);
    }
    if (!nextKey) return dawnFromNight(base);
    const target = steps.findIndex((s) => s.key === nextKey);
    if (target === -1) return dawnFromNight(base);
    // A step may have appeared just after the current one (the pack's call
    // when the Chien-Loup joins it): never jump past it.
    return goToStepState(base, Math.min(curPos + 1, target));
  };

  // Tous les avancements de nuit passent par ici (« Passer au tour
  // suivant », « Elle se rendort », masquage de la révélation de la
  // Voyante…) : un double-toucher rapide sur le bouton, au même
  // emplacement de la plaque d'un tour à l'autre, ne doit pas sauter un
  // rôle entier. Le garde ignore le second toucher (voir tapGuard.ts).
  const advanceNight = (base: GameState) => {
    if (!claimAdvance()) return;
    save(advancedState(base));
  };

  // A pick is recorded at once, then shown large until the masking touch.
  // For the Seer, `reveal` carries the probed role so the flash can show
  // its medallion large — the Seer reads it directly on this screen.
  const pickAndFlash = (next: GameState, kicker: string, big: string, reveal?: { roleId: string | null; camp: Camp }) => {
    const stepsNow = nightSteps(game);
    const idxNow = Math.min(game.nightStepIndex, Math.max(0, stepsNow.length - 1));
    // Le flash qui va s'afficher couvre l'écran : armer le garde pour
    // que le second toucher d'un double-toucher sur le nom ne le masque
    // pas avant que le personnage éveillé ait lu le choix (ou, pour la
    // Voyante, le rôle dévoilé).
    armAdvanceGuard();
    save(next);
    setFlash({
      kicker,
      big,
      base: next,
      roleId: reveal?.roleId,
      camp: reveal?.camp,
      stepKey: stepsNow[idxNow]?.key ?? "",
      stepIndex: game.nightStepIndex,
    });
  };

  // Masking advance for the flash: from the step captured at pick time.
  // If that step still exists in the recorded state's list, go to the one
  // after it; if it vanished (its holder changed role — Voleur, Chien-Loup),
  // the following turn now sits at the captured index.
  const advanceFromFlash = (base: GameState, stepKey: string, stepIndex: number): GameState => {
    const steps = nightSteps(base);
    if (steps.length === 0) return dawnFromNight(base);
    const pos = steps.findIndex((s) => s.key === stepKey);
    if (pos === -1) {
      return stepIndex < steps.length ? goToStepState(base, stepIndex) : dawnFromNight(base);
    }
    return pos + 1 < steps.length ? goToStepState(base, pos + 1) : dawnFromNight(base);
  };

  if (flash) {
    // Sur la table, le village raconte le choix (carte qui se retourne
    // devant le joueur sondé, loups devant la maison de leur victime…) :
    // la barre du bas ne fait que nommer le choix et attendre le toucher
    // qui le masque.
    if (variant === "table") {
      return (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-safe-offset-3 pb-safe tv:bottom-8">
          <button
            type="button"
            autoFocus={spaceTarget === "tv" || shouldAutoFocus()}
            aria-label="Choix enregistré. Toucher pour masquer et passer à la suite."
            data-advance-guard=""
            onClick={() => {
              // Masquer fait avancer : gardé contre le double-toucher
              // (le choix vient d'être touché, le flash couvre l'écran).
              if (!claimAdvance()) return;
              const { base, stepKey, stepIndex } = flash;
              setFlash(null);
              save(advanceFromFlash(base, stepKey, stepIndex));
            }}
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-[#e3c169]/60 bg-black/78 px-5 py-3 text-center shadow-[0_16px_44px_-10px_rgba(0,0,0,0.9)] backdrop-blur-[4px] transition active:scale-[0.98] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
          >
            <span className="font-sc text-[clamp(0.8rem,1.8vw,1.05rem)] uppercase tracking-[0.24em] text-[#e9d9a8]">
              {flash.kicker}
            </span>
            <span className="font-display text-[clamp(1.15rem,2.8vw,1.8rem)] leading-none text-[#f5edd6]">
              {flash.big}
            </span>
          </button>
        </div>
      );
    }
    // The recorded choice is a display moment, not a control: it keeps the
    // centre of the painting, large, until the masking touch.
    return (
      <div className="absolute inset-0 z-10 flex items-center justify-center px-[7%] tv:px-[10%]">
        <ControlPlaque>
          <button
            type="button"
            autoFocus={spaceTarget === "tv" || shouldAutoFocus()}
            aria-label="Choix enregistré. Toucher pour masquer et passer à la suite."
            data-advance-guard=""
            onClick={() => {
              // Masquer fait avancer : gardé contre le double-toucher
              // (le choix vient d'être touché, le flash couvre l'écran).
              if (!claimAdvance()) return;
              const { base, stepKey, stepIndex } = flash;
              setFlash(null);
              save(advanceFromFlash(base, stepKey, stepIndex));
            }}
            className="block w-full rounded-sm focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
          >
            <OrnamentRule className="mx-auto w-56 max-w-full" />
            <p className="font-sc mt-5 text-[clamp(1rem,2.6vw,1.7rem)] uppercase tracking-[0.3em] text-[#e9d9a8]">
              {flash.kicker}
            </p>
            {flash.roleId !== undefined && flash.camp && (
              <div className="mt-5 flex justify-center">
                <span className="flicker inline-flex">
                  <RolePortrait roleId={flash.roleId} camp={flash.camp} size="xl" />
                </span>
              </div>
            )}
            <p className="font-display mt-3 text-[clamp(2.2rem,7vw,4.6rem)] leading-[1.05] text-[#f5edd6] drop-shadow-[0_3px_20px_rgba(0,0,0,0.9)]">
              {flash.big}
            </p>
            <OrnamentRule className="mx-auto mt-5 w-56 max-w-full" />
          </button>
        </ControlPlaque>
      </div>
    );
  }

  // Seer revelation driven from the narrator's phone: when the choice was
  // recorded in the private view, the shared state carries seerTargetId
  // while this screen never flashed locally. Show the same large
  // revelation here so the Seer can read it on the projection; touching
  // it masks the role and advances to the next turn, like the local flash.
  if (game.phase === "night" && game.night.seerTargetId) {
    const stepsNow = nightSteps(game);
    const idxNow = Math.min(game.nightStepIndex, Math.max(0, stepsNow.length - 1));
    if (stepsNow[idxNow]?.key === "voyante") {
      const target = game.players.find((p) => p.id === game.night.seerTargetId);
      const role = target ? roleOf(target) : null;
      if (target && role) {
        const big = `${target.name} est ${role.name}`;
        // Sur la table, la carte se retourne devant le joueur sondé (le
        // village s'en charge) : ici, seulement la barre qui masque.
        if (variant === "table") {
          return (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-safe-offset-3 pb-safe tv:bottom-8">
              <button
                type="button"
                autoFocus={spaceTarget === "tv" || shouldAutoFocus()}
                aria-label="Choix enregistré. Toucher pour masquer et passer à la suite."
            data-advance-guard=""
                onClick={() => advanceNight(game)}
                className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-[#e3c169]/60 bg-black/78 px-5 py-3 text-center shadow-[0_16px_44px_-10px_rgba(0,0,0,0.9)] backdrop-blur-[4px] transition active:scale-[0.98] focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
              >
                <span className="font-sc text-[clamp(0.8rem,1.8vw,1.05rem)] uppercase tracking-[0.24em] text-[#e9d9a8]">
                  La Voyante découvre
                </span>
                <span className="font-display text-[clamp(1.15rem,2.8vw,1.8rem)] leading-none text-[#f5edd6]">
                  {big}
                </span>
              </button>
            </div>
          );
        }
        return (
          <div className="absolute inset-0 z-10 flex items-center justify-center px-[7%] tv:px-[10%]">
            <ControlPlaque>
              <button
                type="button"
                autoFocus={spaceTarget === "tv" || shouldAutoFocus()}
                aria-label="Choix enregistré. Toucher pour masquer et passer à la suite."
            data-advance-guard=""
                onClick={() => advanceNight(game)}
                className="block w-full rounded-sm focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
              >
                <OrnamentRule className="mx-auto w-56 max-w-full" />
                <p className="font-sc mt-5 text-[clamp(1rem,2.6vw,1.7rem)] uppercase tracking-[0.3em] text-[#e9d9a8]">
                  La Voyante découvre
                </p>
                <div className="mt-5 flex justify-center">
                  <span className="flicker inline-flex">
                    <RolePortrait roleId={role.id} camp={role.camp} size="xl" />
                  </span>
                </div>
                <p className="font-display mt-3 text-[clamp(2.2rem,7vw,4.6rem)] leading-[1.05] text-[#f5edd6] drop-shadow-[0_3px_20px_rgba(0,0,0,0.9)]">
                  {big}
                </p>
                <OrnamentRule className="mx-auto mt-5 w-56 max-w-full" />
              </button>
            </ControlPlaque>
          </div>
        );
      }
    }
  }

  /* ------------------------------------------------------------ the night */

  if (game.phase === "night") {
    const steps = nightSteps(game);
    const idx = Math.min(game.nightStepIndex, Math.max(0, steps.length - 1));
    const step = steps[idx];
    if (!step) {
      return (
        <ControlPlaque>
          <PlaqueHead kicker={`Nuit ${game.round} · Tout le monde dort`} />
          <div className="mt-6">
            <ActionButton guarded onClick={() => save(dawnFromNight(game))}>
              <span className="inline-flex items-center gap-2">Lever du jour <Sunrise size={19} aria-hidden /></span>
            </ActionButton>
          </div>
        </ControlPlaque>
      );
    }

    // Tour joué puis disparu de la liste (Voleur après l'échange,
    // Comédien sans carte, Chien-Loup devenu loup), choix enregistré
    // depuis un autre écran : la plaque reste sur ce tour terminé —
    // pas sur les boutons du rôle suivant — jusqu'à l'avancement, qui
    // amène ce rôle suivant sans le sauter. Sur la table, le village
    // raconte déjà ce temps (« personne dehors ») avec son « Suivant ».
    const vanished = variant === "table" ? null : vanishedNightStep(game);
    if (vanished) {
      return (
        <ControlPlaque>
          <PlaqueHead kicker={`Nuit ${game.round} · ${vanished.title}`} />
          <div className="mt-6">
            {vanished.successorIndex < steps.length ? (
              <ActionButton onClick={() => advanceNight(game)}>Passer au tour suivant</ActionButton>
            ) : (
              <ActionButton guarded onClick={() => save(dawnFromNight(game))}>
                <span className="inline-flex items-center gap-2">Lever du jour <Sunrise size={19} aria-hidden /></span>
              </ActionButton>
            )}
          </div>
        </ControlPlaque>
      );
    }

    const head = (
      <PlaqueHead
        kicker={`Nuit ${game.round} · ${step.title}`}
        portraitRoleId={BORROWED_STEP_KEYS.has(step.key) ? "comedien" : step.roleId}
      />
    );
    const toggleMulti = (p: Player) =>
      setMultiSel((prev) => (prev.includes(p.id) ? prev.filter((x) => x !== p.id) : prev.length >= 2 ? prev : [...prev, p.id]));

    // One return per step, so each turn reads like its own book plate.
    switch (step.key) {
      case "voleur":
      case "voleur_emprunt": {
        const actorRoleId = step.key === "voleur_emprunt" ? "comedien" : "voleur";
        const cards = game.voleurCards;
        const bothWolves = cards.length === 2 && cards.every((c) => ROLE_MAP[c]?.camp === "loups");
        const canAdd = (roleId: string) => {
          if (cards.length >= 2) return false;
          const def = ROLE_MAP[roleId];
          if (def?.max === 1 && cards.includes(roleId)) return false;
          return true;
        };
        if (cards.length < 2) {
          return (
            <ControlPlaque>
              {head}
              <p className="font-sc mt-4 text-[clamp(0.9rem,2.2vw,1.2rem)] uppercase tracking-[0.24em] text-[#e9d9a8]">
                Cartes du centre · {cards.length} / 2
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {ROLES.filter((r) => !r.hidden).map((r) => (
                  <GhostAction key={r.id} disabled={!canAdd(r.id)} onClick={() => save({ ...game, voleurCards: [...cards, r.id] })}>
                    {r.name}
                  </GhostAction>
                ))}
              </div>
              {cards.length > 0 && (
                <div className="mt-5">
                  <GhostAction onClick={() => save({ ...game, voleurCards: [] })}>Recommencer la saisie</GhostAction>
                </div>
              )}
            </ControlPlaque>
          );
        }
        return (
          <ControlPlaque>
            {head}
            <p className="font-sc mt-4 text-[clamp(0.9rem,2.2vw,1.2rem)] uppercase tracking-[0.24em] text-[#e9d9a8] tv:mt-2">
              Au centre : {cards.map((c) => cardLabel(c)).join(" · ")}
            </p>
            {bothWolves && (
              <p className="mt-3 text-[clamp(0.9rem,2vw,1.1rem)] text-[#eec27a] tv:mt-1.5 tv:text-[0.95rem]">
                Échange obligatoire
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3 tv:mt-3">
              <GhostAction
                compactTv
                disabled={bothWolves}
                onClick={() => pickAndFlash(voleurExchangeState(game, null, actorRoleId), actorRoleId === "comedien" ? "Le Comédien a fait son choix" : "Le Voleur a fait son choix", "Son destin est scellé")}
              >
                {actorRoleId === "comedien" ? "Il garde sa carte de Comédien" : "Il garde sa carte de Voleur"}
              </GhostAction>
              {cards.map((cardId, i) => (
                <GhostAction
                  compactTv
                  key={`${cardId}-take-${i}`}
                  onClick={() =>
                    pickAndFlash(voleurExchangeState(game, cardId, actorRoleId), actorRoleId === "comedien" ? "Le Comédien a fait son choix" : "Le Voleur a fait son choix", "Son destin est scellé")
                  }
                >
                  Il prend : {cardLabel(cardId)}
                </GhostAction>
              ))}
            </div>
          </ControlPlaque>
        );
      }
      case "comedien": {
        // Une seule carte par nuit (règle officielle) : dès qu'une carte
        // est jouée, les autres se verrouillent jusqu'à la nuit suivante,
        // même si l'on revient en arrière sur cette étape.
        const comedienAlreadyPlayed = game.comedienPlayedRound === game.round;
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {game.comedienCards.map((cardId) => (
                <GhostAction
                  key={cardId}
                  disabled={comedienAlreadyPlayed}
                  onClick={() => {
                    const next: GameState = {
                      ...game,
                      comedienCards: game.comedienCards.filter((c) => c !== cardId),
                      comedienPlayedRound: game.round,
                      comedienBorrowedRoleId: cardId,
                      journal: journal(
                        game,
                        `Le Comédien joue la carte ${cardLabel(cardId)} cette nuit. ${comedienBorrowNote(game, cardId)}`,
                      ),
                    };
                    // Le pouvoir emprunté est projeté en grand, portrait de
                    // la carte à l'appui (les yeux du village sont fermés,
                    // comme pour le Voleur) ; le toucher qui masque
                    // l'affiche passe au tour suivant.
                    pickAndFlash(next, "Le Comédien emprunte un pouvoir", cardLabel(cardId), {
                      roleId: cardId,
                      camp: ROLE_MAP[cardId]?.camp ?? "village",
                    });
                  }}
                >
                  Jouer : {cardLabel(cardId)}
                </GhostAction>
              ))}
              <GhostAction onClick={() => advanceNight(game)}>Il ne joue aucune carte</GhostAction>
            </div>
            {comedienAlreadyPlayed && game.comedienBorrowedRoleId && (
              <p className="font-sc mt-4 text-[clamp(0.9rem,2.2vw,1.2rem)] uppercase tracking-[0.24em] text-[#eec27a]">
                Carte jouée : {cardLabel(game.comedienBorrowedRoleId)}
              </p>
            )}
          </ControlPlaque>
        );
      }
      case "corbeau":
        return (
          <ControlPlaque>
            {head}
            <NameGrid
              players={alive}
              selectedIds={[]}
              onTap={(p) => pickAndFlash({ ...game, crowTargetId: p.id }, "Le Corbeau désigne", p.name)}
            />
          </ControlPlaque>
        );
      case "pyromane":
        return (
          <ControlPlaque>
            {head}
            <div className="mt-5 flex justify-center">
              <input
                aria-label="Bâtiment incendié par le Pyromane et son occupant"
                value={pyroNote}
                onChange={(e) => setPyroNote(truncateUtf16(e.target.value, 200))}
                placeholder="Bâtiment incendié et son occupant… (optionnel)"
                maxLength={200}
                autoCapitalize="sentences"
                enterKeyHint="done"
                className="w-full max-w-xl rounded-xl border border-[#e9d9a8]/35 bg-black/50 px-4 py-3 text-center text-[clamp(1rem,2.3vw,1.3rem)] text-[#f5edd6] placeholder:text-[#b9c2dc]"
              />
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <GhostAction
                guarded
                onClick={() => {
                  const note = pyroNote.trim();
                  const next: GameState = {
                    ...game,
                    pyromaneUsed: true,
                    journal: journal(
                      game,
                      note
                        ? `Le Pyromane incendie : ${note}`
                        : "Le Pyromane incendie un bâtiment cette nuit (bâtiment et occupant notés par le narrateur).",
                    ),
                  };
                  save(advancedState(next));
                }}
              >
                Il incendie un bâtiment
              </GhostAction>
              <GhostAction onClick={() => advanceNight(game)}>Il ne brûle rien ce soir</GhostAction>
            </div>
          </ControlPlaque>
        );
      case "salvateur": {
        const prev = game.prevGuardTargetId;
        return (
          <ControlPlaque>
            {head}
            <NameGrid
              players={alive.filter((p) => p.id !== prev)}
              selectedIds={[]}
              onTap={(p) => pickAndFlash({ ...game, night: { ...game.night, guardTargetId: p.id } }, "Le Salvateur protège", p.name)}
            />
          </ControlPlaque>
        );
      }
      case "voyante": {
        // Une seule carte par nuit, comme sur le téléphone et la table :
        // dès qu'un joueur est sondé, sa carte est retournée et on ne
        // peut plus en sonder un autre cette nuit, même en revenant
        // en arrière sur cette étape.
        if (game.night.seerTargetId) {
          return (
            <ControlPlaque>
              {head}
              <div className="mt-6">
                <ActionButton onClick={() => advanceNight(game)}>Passer au tour suivant</ActionButton>
              </div>
            </ControlPlaque>
          );
        }
        return (
          <ControlPlaque>
            {head}
            <NameGrid
              players={alive}
              selectedIds={[]}
              onTap={(p) => {
                const role = roleOf(p);
                pickAndFlash(
                  { ...game, night: { ...game.night, seerTargetId: p.id } },
                  "La Voyante découvre",
                  `${p.name} est ${role?.name ?? "…"}`,
                  role ? { roleId: role.id, camp: role.camp } : undefined,
                );
              }}
            />
          </ControlPlaque>
        );
      }
      case "loups": {
        // Les loups ne dévorent jamais un des leurs : seuls les
        // villageois apparaissent. En revenant en arrière, si la meute
        // change sa victime pour celle du Grand Méchant Loup, sa
        // seconde victime est effacée — pas de doublon silencieux.
        return (
          <ControlPlaque>
            {head}
            <NameGrid
              players={alive.filter((p) => !isWolfRole(p.roleId))}
              selectedIds={[]}
              onTap={(p) =>
                pickAndFlash(
                  { ...game, night: nightWithWolfVictim(game.night, p.id) },
                  "Les Loups-Garous ont désigné",
                  p.name,
                )
              }
            />
          </ControlPlaque>
        );
      }
      case "loup_blanc": {
        // Le Loup-Garou Blanc ne peut éliminer qu'un Loup-Garou de la meute :
        // jamais un villageois, jamais lui-même.
        const wolves = game.players.filter((p) => p.alive && isWolfRole(p.roleId) && p.roleId !== "loup_blanc");
        return (
          <ControlPlaque>
            {head}
            {wolves.length > 0 ? (
              <NameGrid
                players={wolves}
                selectedIds={[]}
                onTap={(p) => pickAndFlash({ ...game, night: { ...game.night, whiteWolfVictimId: p.id } }, "Le Loup-Garou Blanc a désigné", p.name)}
              />
            ) : null}
            <div className="mt-5">
              <GhostAction onClick={() => advanceNight(game)}>Il n’élimine personne</GhostAction>
            </div>
          </ControlPlaque>
        );
      }
      case "infect": {
        const victim = game.night.wolfVictimId ? game.players.find((p) => p.id === game.night.wolfVictimId) : null;
        const blocked = victim !== null && victim !== undefined && playerHasRolePower(game, victim, "ancien") && !game.ancienSurvived;
        return (
          <ControlPlaque>
            {head}
            <p className="font-display mt-4 text-[clamp(1.1rem,2.7vw,1.8rem)] leading-snug text-[#e9dfc6]">
              Victime des loups : <strong className="text-[#f5edd6]">{victim ? victim.name : "— aucune —"}</strong>
            </p>
            {blocked && (
              <p className="mt-3 text-[clamp(0.9rem,2vw,1.1rem)] text-[#eec27a]">
                Infection impossible
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <GhostAction
                pressed={game.night.infect}
                onClick={() => victim && !blocked && save({ ...game, night: { ...game.night, infect: !game.night.infect } })}
              >
                {game.night.infect ? "Noté : la victime sera infectée" : "Infecter la victime au lieu de la dévorer"}
              </GhostAction>
              <ActionButton onClick={() => advanceNight(game)}>Valider — passer au tour suivant</ActionButton>
            </div>
          </ControlPlaque>
        );
      }
      case "gml": {
        // Seconde victime, jamais un loup, jamais la victime déjà
        // choisie par la meute : ni les uns ni l'autre n'apparaissent.
        return (
          <ControlPlaque>
            {head}
            <NameGrid
              players={alive.filter((p) => !isWolfRole(p.roleId) && p.id !== game.night.wolfVictimId)}
              selectedIds={[]}
              onTap={(p) => pickAndFlash({ ...game, night: nightWithGmlVictim(game.night, p.id) }, "Le Grand Méchant Loup a désigné", p.name)}
            />
          </ControlPlaque>
        );
      }
      case "cupidon": {
        // Relier dès qu'aucun couple de deux vivants n'existe
        // (Cupidon emprunté ou renouvelé, ancien couple mort) et
        // pour la Servante devenue Cupidon ; un couple vivant déjà
        // lié verrouille le tour (voir game.ts).
        if (!cupidonCanLink(game)) {
          return (
            <ControlPlaque>
              {head}
              <div className="mt-6">
                <ActionButton onClick={() => advanceNight(game)}>Passer au tour suivant</ActionButton>
              </div>
            </ControlPlaque>
          );
        }
        const [a, b] = multiSel;
        return (
          <ControlPlaque>
            {head}
            <NameGrid players={alive} selectedIds={multiSel} onTap={toggleMulti} />
            <div className="mt-5">
              <ActionButton
                disabled={!a || !b}
                onClick={() => {
                  if (!a || !b) return;
                  const next: GameState = cupidonLinkState(game, a, b);
                  pickAndFlash(next, "Cupidon a lié deux cœurs", `${nameOf(a)} et ${nameOf(b)}`);
                }}
              >
                Lier ces deux amoureux
              </ActionButton>
            </div>
          </ControlPlaque>
        );
      }
      case "chien_loup":
      case "chien_loup_emprunt": {
        const actorRoleId = step.key === "chien_loup_emprunt" ? "comedien" : "chien_loup";
        const chien = game.players.find((p) => p.roleId === actorRoleId);
        const choose = (becomesWolf: boolean) => {
          if (!chien) return;
          const next: GameState = becomesWolf
            ? {
                ...game,
                players: game.players.map((x) => (x.id === chien.id ? { ...x, roleId: "loup_garou" } : x)),
                comedienBorrowedRoleId: actorRoleId === "comedien" ? null : game.comedienBorrowedRoleId,
                journal: journal(
                  game,
                  actorRoleId === "comedien"
                    ? `${chien.name} (Comédien, Chien-Loup emprunté) a choisi de devenir Loup-Garou.`
                    : `${chien.name} (Chien-Loup) a choisi de devenir Loup-Garou.`,
                ),
              }
            : {
                ...game,
                comedienBorrowedRoleId: actorRoleId === "comedien" ? null : game.comedienBorrowedRoleId,
                journal: journal(
                  game,
                  actorRoleId === "comedien"
                    ? `${chien.name} (Comédien, Chien-Loup emprunté) reste fidèle au village.`
                    : `${chien.name} (Chien-Loup) reste fidèle au village.`,
                ),
              };
          // The screen never says which way he chose — only that it is sealed.
          pickAndFlash(next, actorRoleId === "comedien" ? "Le Comédien a fait son choix" : "Le Chien-Loup a fait son choix", "Son destin est scellé");
        };
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <GhostAction onClick={() => choose(true)}>Pouce levé — il devient Loup-Garou</GhostAction>
              <GhostAction onClick={() => choose(false)}>{actorRoleId === "comedien" ? "Pouce baissé — il reste Comédien" : "Pouce baissé — il reste villageois"}</GhostAction>
            </div>
          </ControlPlaque>
        );
      }
      case "renard": {
        // Un seul flair par nuit : si le verdict est déjà tombé (ici, sur
        // le téléphone ou sur la table), le tour est terminé — on ne
        // re-flaire pas jusqu'à trouver un trio avec loup. L'écran ne
        // dit toujours pas s'il y avait un loup.
        if (game.night.foxTargetId || game.night.foxLostPower) {
          return (
            <ControlPlaque>
              {head}
              <div className="mt-6">
                <ActionButton onClick={() => advanceNight(game)}>Passer au tour suivant</ActionButton>
              </div>
            </ControlPlaque>
          );
        }
        // Le Renard ne peut flairer que trois joueurs voisins les uns des
        // autres autour de la table : un toucher n'est accepté que s'il
        // peut encore compléter un trio de places consécutives (le Renard
        // lui-même peut faire partie du trio).
        const toggleRenard = (p: Player) => {
          if (multiSel.includes(p.id)) {
            setMultiSel(multiSel.filter((x) => x !== p.id));
            return;
          }
          if (multiSel.length >= 3) return;
          if (!neighbourTrioPartners(game, multiSel).includes(p.id)) return;
          setMultiSel([...multiSel, p.id]);
        };
        const trioNames = multiSel.map((id) => nameOf(id)).filter(Boolean);
        return (
          <ControlPlaque>
            {head}
            <NameGrid players={alive} selectedIds={multiSel} onTap={toggleRenard} />
            <p className="font-sc mt-4 text-[clamp(0.9rem,2.2vw,1.2rem)] uppercase tracking-[0.24em] text-[#e9d9a8]">
              Flairés : {trioNames.length} / 3
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {/* Le verdict est calculé par l'application, comme sur le
                  téléphone et la table : le narrateur n'a pas à le
                  trancher lui-même au risque de faire perdre son
                  pouvoir au Renard par erreur. Il s'affiche en grand
                  pour le Renard, yeux ouverts à son tour. */}
              <ActionButton
                guarded
                disabled={multiSel.length !== 3}
                onClick={() => {
                  const hasWolf = multiSel.some((id) => {
                    const p = game.players.find((x) => x.id === id);
                    return p ? isWolfRole(p.roleId) : false;
                  });
                  const next: GameState = {
                    ...game,
                    night: {
                      ...game.night,
                      foxTargetId: foxTrioCentre(game, multiSel),
                      foxLostPower: !hasWolf,
                    },
                    journal: journal(
                      game,
                      `Le Renard flaire ${trioNames.join(", ")} : ${hasWolf ? "un loup rôde parmi eux, il garde son pouvoir." : "aucun loup — il perd son pouvoir."}`,
                    ),
                  };
                  pickAndFlash(
                    next,
                    "Le Renard a flairé",
                    hasWolf ? "Un loup rôde parmi les trois" : "Aucun loup — il perd son pouvoir",
                  );
                }}
              >
                Valider le flair
              </ActionButton>
            </div>
          </ControlPlaque>
        );
      }
      case "sorciere": {
        const night = game.night;
        const victim = night.wolfVictimId ? game.players.find((p) => p.id === night.wolfVictimId) : null;
        const gmlVictim = night.gmlVictimId ? game.players.find((p) => p.id === night.gmlVictimId) : null;
        const guarded = victim !== null && victim !== undefined && night.guardTargetId === victim.id;
        const savedId = night.witchSavedVictimId ?? (night.witchSaved ? night.wolfVictimId : null);
        // Défense : un ancien état où la meute et le Grand Méchant Loup
        // auraient désigné la même victime ne doit proposer qu'un seul
        // bouton potion de vie pour elle (pas de doublon, pas de clé
        // React dupliquée).
        const saveOptions = [victim, gmlVictim]
          .filter((p): p is NonNullable<typeof p> => Boolean(p))
          .filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i);
        // Une victime qui survivrait déjà sans la potion ne doit pas la gaspiller.
        const wastedReasons = new Map(saveOptions.map((p) => [p.id, witchSaveWastedReason(game, p.id)]));
        const anySaveUseful = saveOptions.some((p) => wastedReasons.get(p.id) === null);
        return (
          <ControlPlaque>
            {head}
            <p className="font-display mt-4 text-[clamp(1.1rem,2.7vw,1.8rem)] leading-snug text-[#e9dfc6] tv:mt-2">
              Victime des loups :{" "}
              <strong className="text-[#f5edd6]">{victim ? victim.name : "— aucune —"}</strong>
              {gmlVictim && gmlVictim.id !== victim?.id ? ` et ${gmlVictim.name} (Grand Méchant Loup)` : ""}
              {guarded && (
                <span className="ml-1 inline-flex items-center gap-1 text-[#c4dd96]">
                  · <Shield size={16} aria-hidden /> protégée par le Salvateur
                </span>
              )}
            </p>
            {!game.witchLifeUsed && saveOptions.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3 tv:mt-3">
                {saveOptions.map((p) => {
                  const selected = savedId === p.id;
                  const wasted = wastedReasons.get(p.id) !== null;
                  // Même garde-fou que sur le téléphone : sauver une victime
                  // déjà visée par la potion de mort gaspillerait les deux
                  // potions — désactivé tant que le poison n'est pas retiré.
                  const poisoned = night.witchPoisonId === p.id;
                  return (
                    <GhostAction
                      key={p.id}
                      pressed={selected}
                      disabled={wasted || poisoned}
                      onClick={() =>
                        save({
                          ...game,
                          night: {
                            ...night,
                            witchSavedVictimId: selected ? null : p.id,
                            witchSaved: !selected && p.id === night.wolfVictimId,
                          },
                        })
                      }
                    >
                      {selected ? (
                        <span className="inline-flex items-center gap-2"><Check size={17} aria-hidden /> Potion de vie : elle sauve {p.name}</span>
                      ) : (
                        `Potion de vie : sauver ${p.name}`
                      )}
                    </GhostAction>
                  );
                })}
              </div>
            )}
            {!game.witchLifeUsed &&
              saveOptions.map((p) => {
                const reason = wastedReasons.get(p.id);
                if (reason) {
                  return (
                    <p key={p.id} className="mt-3 text-[clamp(0.85rem,1.9vw,1.05rem)] leading-relaxed text-[#b9c2dc]">
                      {p.name} : {reason}
                    </p>
                  );
                }
                if (night.witchPoisonId === p.id) {
                  return (
                    <p key={p.id} className="mt-3 text-[clamp(0.85rem,1.9vw,1.05rem)] leading-relaxed text-[#b9c2dc]">
                      {p.name} : déjà visée par la potion de mort
                    </p>
                  );
                }
                return null;
              })}
            {!game.witchLifeUsed && saveOptions.length > 0 && !anySaveUseful && (
              <p className="mt-3 text-[clamp(0.95rem,2.1vw,1.2rem)] font-medium text-[#c4dd96]">
                Aucune potion de vie nécessaire
              </p>
            )}
            {saveOptions.length > 1 && anySaveUseful && (
              <p className="mt-3 text-[clamp(0.85rem,1.9vw,1.05rem)] text-[#b9c2dc]">
                Deux victimes : une seule peut être sauvée
              </p>
            )}
            {!game.witchDeathUsed && (
              <>
                <p className="font-sc mt-6 text-[clamp(0.85rem,2vw,1.15rem)] uppercase tracking-[0.24em] text-[#e9d9a8] tv:mt-3">
                  Potion de mort
                </p>
                {(() => {
                  // Même garde-fou que sur le téléphone du narrateur : un
                  // joueur qui mourra déjà cette nuit — ou que la Sorcière
                  // vient de sauver — ne figure pas parmi les cibles, pour
                  // ne pas gaspiller la potion de mort.
                  const poisonWasted = new Map(alive.map((p) => [p.id, witchPoisonWastedReason(game, p.id)] as const));
                  const poisonTargets = alive.filter((p) => poisonWasted.get(p.id) === null);
                  const poisonExcluded = alive.filter((p) => poisonWasted.get(p.id) !== null);
                  return (
                    <>
                      <NameGrid
                        players={poisonTargets}
                        selectedIds={night.witchPoisonId ? [night.witchPoisonId] : []}
                        onTap={(p) => save({ ...game, night: { ...night, witchPoisonId: night.witchPoisonId === p.id ? null : p.id } })}
                      />
                      {poisonExcluded.map((p) => {
                        const reason = poisonWasted.get(p.id);
                        if (!reason) return null;
                        return (
                          <p key={p.id} className="mt-3 text-[clamp(0.85rem,1.9vw,1.05rem)] leading-relaxed text-[#b9c2dc]">
                            {p.name} : {reason}
                          </p>
                        );
                      })}
                    </>
                  );
                })()}
              </>
            )}
            <div className="mt-6 tv:mt-3">
              <ActionButton onClick={() => advanceNight(game)}>Valider — passer au tour suivant</ActionButton>
            </div>
          </ControlPlaque>
        );
      }
      case "enfant_sauvage": {
        const enfantHolders = aliveRolePowerHolders(game, "enfant_sauvage");
        return (
          <ControlPlaque>
            {head}
            <NameGrid
              players={alive.filter((p) => !enfantHolders.some((h) => h.id === p.id))}
              selectedIds={[]}
              onTap={(p) =>
                pickAndFlash(
                  {
                    ...game,
                    enfantModeleId: p.id,
                    journal: journal(game, `L’Enfant Sauvage a choisi son modèle : ${p.name}.`),
                  },
                  "L’Enfant Sauvage a choisi son modèle",
                  p.name,
                )
              }
            />
          </ControlPlaque>
        );
      }
      case "gitane": {
        const cards = gitaneCardsOf(game);
        const gitaneAlreadyPlayed =
          game.gitanePlayedRound === game.round ||
          game.journal.some((e) => e.round === game.round && e.text.startsWith("La Gitane choisit sa carte"));
        return (
          <ControlPlaque>
            {head}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {cards.map((n) => (
                <GhostAction
                  key={n}
                  disabled={gitaneAlreadyPlayed}
                  onClick={() =>
                    save({
                      ...game,
                      gitaneCards: cards.filter((c) => c !== n),
                      gitanePlayedRound: game.round,
                      journal: journal(game, `La Gitane choisit sa carte ${n}.`),
                    })
                  }
                >
                  Carte {n}
                </GhostAction>
              ))}
            </div>
            <p className="font-sc mt-6 text-[clamp(0.9rem,2.2vw,1.2rem)] uppercase tracking-[0.24em] text-[#e9d9a8]">
              Spirite
            </p>
            <NameGrid
              players={alive}
              selectedIds={[]}
              onTap={(p) => pickAndFlash({ ...game, night: { ...game.night, spiriteId: p.id } }, "La Gitane désigne le Spirite", p.name)}
            />
            <div className="mt-5">
              <GhostAction onClick={() => advanceNight(game)}>Elle se rendort</GhostAction>
            </div>
          </ControlPlaque>
        );
      }
      case "flute": {
        // Deux charmes par nuit, pas un de plus : dès que les deux sont
        // posés — ou qu'il ne reste aucun candidat non charmé — le tour
        // est terminé, ici comme sur la table et le téléphone. Les
        // joueurs déjà charmés ne sont plus proposés.
        if (fluteTurnDone(game)) {
          return (
            <ControlPlaque>
              {head}
              <div className="mt-6">
                <ActionButton onClick={() => advanceNight(game)}>Passer au tour suivant</ActionButton>
              </div>
            </ControlPlaque>
          );
        }
        const candidates = fluteCandidates(game);
        const remaining = 2 - game.night.charmedTonightIds.length;
        const toggleFlute = (p: Player) =>
          setMultiSel((prev) =>
            prev.includes(p.id) ? prev.filter((x) => x !== p.id) : prev.length >= remaining ? prev : [...prev, p.id],
          );
        return (
          <ControlPlaque>
            {head}
            <NameGrid players={candidates} selectedIds={multiSel} onTap={toggleFlute} />
            {game.charmedIds.length > 0 && (
              <p className="mt-4 text-[clamp(0.85rem,1.9vw,1.05rem)] text-[#b9c2dc]">
                Déjà charmés : {game.charmedIds.map((id) => nameOf(id)).filter(Boolean).join(", ")}
              </p>
            )}
            <div className="mt-5">
              <ActionButton
                guarded
                disabled={multiSel.length === 0}
                onClick={() => {
                  const fresh = multiSel.filter((id) => !game.charmedIds.includes(id)).slice(0, remaining);
                  if (fresh.length === 0) return;
                  const next: GameState = {
                    ...game,
                    charmedIds: [...new Set([...game.charmedIds, ...fresh])],
                    night: { ...game.night, charmedTonightIds: [...game.night.charmedTonightIds, ...fresh] },
                    journal: journal(game, `Le Joueur de Flûte charme ${fresh.map((id) => nameOf(id)).join(" et ")}.`),
                  };
                  save(advancedState(next));
                }}
              >
                Valider — passer au tour suivant
              </ActionButton>
            </div>
          </ControlPlaque>
        );
      }
      case "emprunt_passif":
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6">
              <ActionButton onClick={() => advanceNight(game)}>Il se rendort — tour suivant</ActionButton>
            </div>
          </ControlPlaque>
        );
      case "amoureux":
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6">
              <ActionButton onClick={() => advanceNight(game)}>
                {livingLovers(game) ? "Ils se sont reconnus — tour suivant" : "Passer au tour suivant"}
              </ActionButton>
            </div>
          </ControlPlaque>
        );
      case "juge_begue":
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6">
              <ActionButton onClick={() => advanceNight(game)}>Signe noté — tour suivant</ActionButton>
            </div>
          </ControlPlaque>
        );
      case "deux_soeurs":
      case "trois_freres":
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6">
              <ActionButton onClick={() => advanceNight(game)}>
                {step.key === "deux_soeurs"
                  ? "Elles se sont reconnues — tour suivant"
                  : "Ils se sont reconnus — tour suivant"}
              </ActionButton>
            </div>
          </ControlPlaque>
        );
      case "charmes":
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6">
              <ActionButton onClick={() => advanceNight(game)}>Ils se sont reconnus — tour suivant</ActionButton>
            </div>
          </ControlPlaque>
        );
      default:
        // Safety net for any future step key: the screen holds the scene,
        // then hands over to the next turn.
        return (
          <ControlPlaque>
            {head}
            <div className="mt-6">
              <ActionButton onClick={() => advanceNight(game)}>Passer au tour suivant</ActionButton>
            </div>
          </ControlPlaque>
        );
    }
  }

  /* -------------------------------------------------------------- the day */

  if (game.phase === "mayor_election") {
    return (
      <ControlPlaque>
        <PlaqueHead kicker={`Jour ${game.round} · Élection du Maire`} />
        <NameGrid
          players={alive}
          selectedIds={game.mayorId ? [game.mayorId] : []}
          onTap={(p) =>
            save({ ...game, mayorId: p.id, players: game.players.map((x) => ({ ...x, isMayor: x.id === p.id })) })
          }
        />
        <div className="mt-6">
          <ActionButton
            guarded
            disabled={!game.mayorId}
            onClick={() => {
              const mayor = game.players.find((p) => p.id === game.mayorId);
              save({
                ...game,
                phase: "night",
                nightStepIndex: 0,
                nightStepKey: nightSteps(game)[0]?.key ?? null,
                // La nuit tombe : sur la table, tous chez eux d'abord,
                // le premier rôle ne sort qu'au « Suivant » suivant.
                nightfallAllHomePending: true,
                // La première nuit commence : plan figé pour le compteur
                // et le fil d'étapes du narrateur.
                nightStepPlan: nightStepPlanOf(game),
                scene: "night",
                sceneText: "La nuit tombe sur Thiercelieux… Le village s’endort.",
                journal: journal(game, `${mayor?.name ?? "?"} est élu Maire du village.`),
              });
            }}
          >
            La nuit tombe
          </ActionButton>
        </div>
      </ControlPlaque>
    );
  }

  if (game.phase === "dawn") {
    return (
      <ControlPlaque>
        <PlaqueHead kicker={`Jour ${game.round} · L’aube`} />
        <div className="mt-5">
          <ActionButton guarded onClick={() => save(continueFlow(game, "debate"))}>
            {continueFlowEndsGame(game)
              ? "Continuer"
              : game.pendingHunterId
                ? "Le Chasseur va tirer"
                : game.pendingMayorDeath
                  ? "Succession du Maire"
                  : "Ouvrir les débats"}
          </ActionButton>
        </div>
      </ControlPlaque>
    );
  }

  if (game.phase === "hunter_shot") {
    const hunter = game.players.find((p) => p.id === game.pendingHunterId);
    const target = game.players.find((p) => p.id === pickSel);
    if (!hunter || alive.filter((p) => p.id !== hunter.id).length === 0) {
      // Tir sans Chasseur ou sans cible : terminer proprement.
      return (
        <ControlPlaque>
          <PlaqueHead kicker="Dernière volonté du Chasseur" portraitRoleId="chasseur" />
          <div className="mt-6">
            <ActionButton
              guarded
              onClick={() =>
                save(
                  continueFlow(
                    { ...game, pendingHunterId: null, pendingHunterIds: [] },
                    game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate",
                  ),
                )
              }
            >
              Continuer la partie
            </ActionButton>
          </div>
        </ControlPlaque>
      );
    }
    return (
      <ControlPlaque>
        <PlaqueHead kicker="Dernière volonté du Chasseur" portraitRoleId="chasseur" />
        <NameGrid players={alive.filter((p) => p.id !== hunter?.id)} selectedIds={pickSel ? [pickSel] : []} onTap={(p) => setPickSel(p.id)} />
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <ActionButton
            guarded
            danger
            disabled={!pickSel}
            onClick={() => {
              if (!pickSel) return;
              const next = hunterShotState(game, pickSel);
              // Chasseur abattant un Chasseur : la phase (et donc la key
              // de TurnControls) ne change pas — sans ce reset, la cible
              // déjà morte resterait sélectionnée et le second tir
              // partirait sans nouveau choix.
              setPickSel(null);
              clearHunterDraft(gameId);
              save(next);
            }}
          >
            {target ? `Le Chasseur tire sur ${target.name}` : "Le Chasseur tire"}
          </ActionButton>
          {/* Le tir est facultatif : renoncement explicite, gardé
              comme le tir, brouillon de cible effacé comme après un
              tir. */}
          <GhostAction
            guarded
            onClick={() => {
              const next = hunterSkipState(game);
              setPickSel(null);
              clearHunterDraft(gameId);
              save(next);
            }}
          >
            Ne pas tirer
          </GhostAction>
        </div>
      </ControlPlaque>
    );
  }

  if (game.phase === "mayor_succession") {
    const successors = alive.filter(isMayorSuccessorEligible);
    if (successors.length === 0) {
      return (
        <ControlPlaque>
          <PlaqueHead kicker="Succession du Maire" />
          <div className="mt-6">
            <ActionButton
              guarded
              onClick={() =>
                save(
                  continueFlow(
                    { ...game, pendingMayorDeath: false, mayorId: null },
                    game.chainFrom === "vote" || game.chainFrom === "vote_resume" ? "night" : "debate",
                  ),
                )
              }
            >
              Continuer la partie
            </ActionButton>
          </div>
        </ControlPlaque>
      );
    }
    return (
      <ControlPlaque>
        <PlaqueHead kicker="Succession du Maire" />
        <NameGrid
          players={successors}
          selectedIds={[]}
          onTap={(p) => {
            // Désignation immédiate, sans confirmation : le second
            // toucher d'un double-toucher ne doit pas retomber sur
            // l'écran suivant et le faire avancer.
            if (!claimAdvance()) return;
            save(mayorSuccessionState(game, p.id));
          }}
        />
      </ControlPlaque>
    );
  }

  if (game.phase === "day_debate") {
    return (
      <ControlPlaque>
        <PlaqueHead kicker={`Jour ${game.round} · Débats`} />
        {/* Sur la table, les prénoms sont déjà sur les maisons : pas de
            rangée de noms, la plaque reste basse. */}
        {variant !== "table" && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {alive.map((p) => (
            <span key={p.id} className="font-display rounded-full border border-[#e9d9a8]/25 bg-black/40 px-4 py-1.5 text-[clamp(0.95rem,2.2vw,1.3rem)] text-[#e9dfc6]">
              {p.name}
              {p.isMayor && <Crown size={15} aria-label="Maire" className="ml-1.5 inline text-[var(--accent-hi)]" />}
            </span>
          ))}
        </div>
        )}
        <div className={variant === "table" ? "mt-3" : "mt-6"}>
          <ActionButton guarded onClick={() => save({ ...game, phase: "day_vote", scene: "vote", announcement: null, sceneText: "Le village passe au vote. Qui sera condamné ?" })}>
            Passer au vote
          </ActionButton>
        </div>
      </ControlPlaque>
    );
  }

  if (game.phase === "day_vote") {
    // Le même vote que sur le téléphone du narrateur : comptage des mains
    // levées (+ / −), couronne pour la voix double du Maire, +2 du Corbeau
    // déjà ajoutées, second vote du Juge Bègue et échange de la Servante.
    const mayor = alive.find((p) => p.isMayor) ?? null;
    const crowTarget = game.crowTargetId ? alive.find((p) => p.id === game.crowTargetId) : null;
    const judge = alive.find((p) => playerHasRolePower(game, p, "juge_begue"));
    const servante = alive.find((p) => playerHasRolePower(game, p, "servante") && !p.loverId);
    const bouc = alive.find((p) => playerHasRolePower(game, p, "bouc_emissaire"));
    const doubleVoter = game.doubleVoteId ? alive.find((p) => p.id === game.doubleVoteId) : null;
    // Densité de la plaque sur TV (960×540, sans défilement) : jusqu'à
    // 4 vivants, la belle plaque une colonne ; de 5 à 12, deux colonnes
    // de lignes confortables (à 6 vivants en une colonne, avec le
    // Corbeau et la Servante en plus, les dernières lignes sortaient de
    // l'écran) ; au-delà, deux colonnes resserrées — noms
    // toujours lisibles de loin, comptage, couronne, ×2 et élimination
    // toujours sous le doigt / la télécommande. Sur téléphone, la
    // plaque garde sa colonne unique qui défile.
    const voteTwoColTv = alive.length >= 5;
    const voteDenseTv = alive.length >= 13;
    // Très grande partie : à 25 vivants, deux colonnes de lignes de
    // 28 px dépassent les 540 px de la TV (13 lignes × 28 + en-tête,
    // statut et bouton) — trois colonnes dès 25, lignes encore
    // resserrées dès 37 (13 lignes à 47 vivants), bouton du bas masqué
    // sur TV à ce palier (chaque ligne garde son « Éliminer »).
    const voteThreeColTv = alive.length >= 25;
    const voteVeryDenseTv = alive.length >= 37;
    // Classes TV mutuellement exclusives par densité : empiler
    // tv:py-1.5 et tv:py-[3px] laisserait l'ordre de la feuille de
    // style décider, et la plaque déborderait sans qu'on sache pourquoi.
    const voteBtnTv = voteVeryDenseTv
      ? "tv:h-[22px] tv:min-h-0 tv:w-[22px]"
      : voteDenseTv
        ? "tv:h-[26px] tv:min-h-0 tv:w-[26px]"
        : voteTwoColTv
          ? "tv:h-8 tv:min-h-0 tv:w-8"
          : "tv:h-9 tv:min-h-0 tv:w-9";
    // Cohérence du compte, comme sur le téléphone : mains comparées aux
    // votants possibles (« ne vote pas » du Bouc et Idiot gracié exclus,
    // déjà publics) ; seconde voix du Maire / du désigné seulement s'il
    // peut voter. Le +2 du Corbeau n'est pas une main.
    const check = voteCountCheck(game, votes, mayorTargetId, doubleTargetId);
    const totalFor = (p: Player) => {
      let total = votes[p.id] ?? 0;
      if (check.mayorCounts && mayorTargetId === p.id) total += 1;
      if (check.doubleCounts && doubleTargetId === p.id) total += 1;
      if (p.id === game.crowTargetId) total += 2;
      return total;
    };
    const maxTotal = Math.max(0, ...alive.map(totalFor));
    const leaders = alive.filter((p) => totalFor(p) === maxTotal && maxTotal > 0);
    const tied = leaders.length > 1;
    const leader = leaders[0];
    const eliminate = (targetId: string) => {
      const t = game.players.find((p) => p.id === targetId);
      if (!t) return;
      const next = voteEliminationState(
        game,
        targetId,
        `Le village condamne ${t.name} (${roleOf(t)?.name ?? "?"}) par ${totalFor(t)} voix.`,
        servanteSwap && servante?.id !== targetId,
      );
      // Second vote du Juge Bègue : la phase reste « day_vote » (même
      // élimination normale ou Idiot gracié) et la key de TurnControls
      // (phase:round:nightStepIndex) ne change pas — sans ce reset,
      // voix comptées, couronne du Maire, Servante armée et confirmation
      // en cours fuiraient dans le second vote. Le reset vaut pour
      // toutes les issues : le prochain vote démarre toujours à zéro.
      setVotes({});
      setMayorTargetId(null);
      setDoubleTargetId(null);
      setServanteSwap(false);
      disarmConfirm();
      setBoucSel(null);
      setVoteResetNonce(0);
      clearVoteDraft(gameId);
      save(next);
    };
    return (
      <ControlPlaque>
        <PlaqueHead kicker={`Jour ${game.round} · Le vote`} />
        {game.boucDesignationPending && (
          <div className="mx-auto mt-4 max-w-3xl rounded-xl border border-[#6d5c2e] bg-black/35 px-5 py-4 tv:mt-2 tv:px-4 tv:py-2.5">
            <div className="flex items-center justify-center gap-3">
              <span className="flicker inline-flex shrink-0 tv:hidden">
                <RolePortrait roleId="bouc_emissaire" camp="village" size="md" />
              </span>
              <p className="font-sc text-[clamp(1rem,2.4vw,1.4rem)] uppercase tracking-[0.24em] text-[#e9d9a8]">
                Bouc Émissaire
              </p>
            </div>
            <NameGrid
              players={alive.filter((p) => !p.idiotRevealed)}
              selectedIds={boucSel ? [boucSel] : []}
              onTap={(p) => setBoucSel(boucSel === p.id ? null : p.id)}
            />
            {boucSel && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <ActionButton
                  guarded
                  onClick={() => {
                    save({
                      ...game,
                      doubleVoteId: boucSel,
                      noVoteIds: [],
                      boucDesignationPending: false,
                      journal: journal(game, `Le Bouc Émissaire désigne ${nameOf(boucSel)} : il votera double à ce vote.`),
                    });
                    setBoucSel(null);
                  }}
                >
                  {nameOf(boucSel)} vote double
                </ActionButton>
                <GhostAction
                  guarded
                  onClick={() => {
                    save({
                      ...game,
                      doubleVoteId: null,
                      noVoteIds: [boucSel],
                      boucDesignationPending: false,
                      journal: journal(game, `Le Bouc Émissaire désigne ${nameOf(boucSel)} : il ne votera pas à ce vote.`),
                    });
                    setBoucSel(null);
                  }}
                >
                  {nameOf(boucSel)} ne vote pas
                </GhostAction>
              </div>
            )}
          </div>
        )}
        {!game.boucDesignationPending && game.noVoteIds.length > 0 && (
          <p className="mt-3 text-[clamp(0.9rem,2vw,1.1rem)] leading-relaxed text-[#eec27a] tv:mt-1.5 tv:text-[0.92rem] tv:leading-snug">
            Ne vote pas :{" "}
            {game.noVoteIds.map((id) => nameOf(id)).filter(Boolean).join(", ")}.
          </p>
        )}
        {!game.boucDesignationPending && doubleVoter && (
          <p className="mt-3 text-[clamp(0.9rem,2vw,1.1rem)] leading-relaxed text-[#eec27a] tv:mt-1.5 tv:text-[0.92rem] tv:leading-snug">
            {doubleVoter.name} vote double
          </p>
        )}
        {crowTarget && (
          <p className={`mt-3 text-[clamp(0.9rem,2vw,1.1rem)] leading-relaxed text-[#d9cdf5] tv:text-[0.92rem] tv:leading-snug ${voteDenseTv ? "tv:mt-0.5" : "tv:mt-1.5"}`}>
            Corbeau : {crowTarget.name} +2 voix
          </p>
        )}
        <div className={`flex flex-col items-center ${game.boucDesignationPending ? "tv:hidden" : "tv:flex-row tv:flex-wrap tv:justify-center tv:gap-x-3"}`}>
        {judge && canJudgeDemandSecondVote(game) && (
          <div className={`mt-4 flex flex-wrap items-center justify-center gap-3 ${voteDenseTv ? "tv:mt-1" : "tv:mt-2"}`}>
            <GhostAction compactTv={voteTwoColTv} onClick={() => save({ ...game, judgeUsed: true, secondVotePending: true })}>
              Le Juge Bègue exige un second vote
            </GhostAction>
          </div>
        )}
        {game.secondVotePending && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3 tv:mt-1.5">
            <p className="text-[clamp(0.9rem,2vw,1.1rem)] text-[#eec27a] tv:text-[0.92rem]">Second vote à suivre</p>
            <GhostAction compactTv={voteTwoColTv} onClick={() => save({ ...game, judgeUsed: false, secondVotePending: false })}>
              Annuler le second vote (erreur de touche)
            </GhostAction>
          </div>
        )}
        {servante && (
          <div className={`mt-4 flex justify-center ${voteDenseTv ? "tv:mt-1" : "tv:mt-2"}`}>
            {/* Jamais son prénom ici : cet écran est public, et tant
                qu'elle n'a pas pris la place du mort, la Servante
                Dévouée reste secrète — comme sur la table, où la
                question est anonyme. Le narrateur sait qui elle est
                sur son téléphone. */}
            <GhostAction compactTv={voteTwoColTv} pressed={servanteSwap} onClick={() => setServanteSwap(!servanteSwap)}>
              <span className="inline-flex items-center gap-2.5">
                <RolePortrait roleId="servante" camp="village" size="thumb" className={voteDenseTv ? "tv:h-5 tv:w-5" : "tv:h-6 tv:w-6"} />
                {servanteSwap
                  ? "Noté : la Servante Dévouée prendra la place du mort"
                  : "La Servante Dévouée prend la place du mort"}
              </span>
            </GhostAction>
          </div>
        )}
        </div>
        <div ref={voteRovingRef} className={`mt-5 space-y-2.5 ${voteThreeColTv ? "tv:mt-1 tv:grid tv:grid-cols-3 tv:gap-x-2 tv:gap-y-[1px] tv:space-y-0" : voteDenseTv ? "tv:mt-1 tv:grid tv:grid-cols-2 tv:gap-x-3 tv:gap-y-[1px] tv:space-y-0" : voteTwoColTv ? "tv:mt-2.5 tv:grid tv:grid-cols-2 tv:gap-x-3 tv:gap-y-1.5 tv:space-y-0" : "tv:mt-3 tv:space-y-1.5"} ${game.boucDesignationPending ? "tv:hidden" : ""}`}>
          {alive.map((p) => {
            const counted = votes[p.id] ?? 0;
            const total = totalFor(p);
            const confirming = pickSel === p.id;
            return (
              <div
                key={p.id}
                className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-2 rounded-xl border border-[#e9d9a8]/20 bg-black/35 px-4 py-2.5 max-[480px]:gap-x-2 max-[480px]:px-2.5 ${voteDenseTv ? "tv:flex-nowrap tv:gap-x-1.5 tv:px-2.5 tv:py-[1px]" : voteTwoColTv ? "tv:flex-nowrap tv:gap-x-1.5 tv:px-2.5 tv:py-1" : "tv:gap-x-2 tv:px-3 tv:py-1.5"}`}
              >
                <span className={`font-display min-w-[7rem] flex-1 text-left max-[480px]:min-w-0 text-[clamp(1.05rem,2.5vw,1.5rem)] text-[#f5edd6] [overflow-wrap:anywhere] ${voteVeryDenseTv ? "tv:min-w-0 tv:truncate tv:text-[0.85rem] tv:leading-tight" : voteThreeColTv ? "tv:min-w-0 tv:truncate tv:text-[0.9rem] tv:leading-tight" : voteDenseTv ? "tv:min-w-0 tv:truncate tv:text-[0.98rem] tv:leading-tight" : voteTwoColTv ? "tv:min-w-0 tv:truncate tv:text-[1.02rem] tv:leading-tight" : "tv:min-w-[5.5rem] tv:text-[1.05rem]"}`}>
                  {/* TV dense : ellipse au milieu plutôt que troncature
                      CSS, pour que deux prénoms longs à préfixe commun
                      restent distinguables par leur fin. Hors TV, le
                      prénom entier passe à la ligne. */}
                  {voteTwoColTv ? (
                    <>
                      <span className="tv:hidden">{p.name}</span>
                      <span className="hidden tv:inline">{middleEllipsis(p.name, 9, 7)}</span>
                    </>
                  ) : (
                    p.name
                  )}
                  {p.isMayor && <Crown size={16} aria-label="Maire" className="ml-2 inline text-[var(--accent-hi)]" />}
                  {idiotGraceLabel(p) && (
                    <span className="ml-2 text-[clamp(0.8rem,1.8vw,1rem)] text-[#cdbcf2] tv:text-[0.78rem]">{voteTwoColTv ? <><span className="tv:hidden">{idiotGraceLabel(p)}</span><span className="hidden tv:inline">{p.roleId === "idiot" ? "Idiot" : "Gracié"}</span></> : idiotGraceLabel(p)}</span>
                  )}
                  {p.id === game.crowTargetId && (
                    <span className="ml-2 text-[clamp(0.8rem,1.8vw,1rem)] text-[#cdbcf2] tv:text-[0.78rem]">{voteTwoColTv ? <><span className="tv:hidden">+2 Corbeau</span><span className="hidden tv:inline">+2</span></> : "+2 Corbeau"}</span>
                  )}
                </span>
                {mayor && (
                  <button
                    type="button"
                    aria-label={`Voix du Maire pour ${p.name}`}
                    aria-pressed={mayorTargetId === p.id}
                    title="Le Maire a voté pour ce joueur : sa voix compte double (+1)"
                    onClick={() => setMayorTargetId(mayorTargetId === p.id ? null : p.id)}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition active:scale-95 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${voteBtnTv} ${
                      mayorTargetId === p.id
                        ? "border-[var(--accent)] bg-[#c9a24b]/90 text-[#221806]"
                        : "border-[#e9d9a8]/35 bg-black/50 text-[#e9d9a8]"
                    }`}
                  >
                    <Crown size={17} aria-hidden />
                  </button>
                )}
                {doubleVoter && (
                  <button
                    type="button"
                    aria-label={`Vote double de ${doubleVoter.name} pour ${p.name}`}
                    aria-pressed={doubleTargetId === p.id}
                    title={`${doubleVoter.name} a voté pour ce joueur : son vote compte double (+1)`}
                    onClick={() => setDoubleTargetId(doubleTargetId === p.id ? null : p.id)}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border text-[14px] font-semibold transition active:scale-95 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${voteBtnTv} ${
                      doubleTargetId === p.id
                        ? "border-[var(--accent)] bg-[#c9a24b]/90 text-[#221806]"
                        : "border-[#e9d9a8]/35 bg-black/50 text-[#e9d9a8]"
                    }`}
                  >
                    ×2
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Retirer une voix à ${p.name}`}
                  disabled={counted <= 0}
                  onClick={() => setVotes({ ...votes, [p.id]: counted - 1 })}
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#e9d9a8]/35 bg-black/50 text-[#f5edd6] transition enabled:active:scale-95 disabled:opacity-30 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${voteBtnTv}`}
                >
                  <Minus size={17} aria-hidden />
                </button>
                <span className={`w-16 shrink-0 text-center max-[480px]:w-10 ${voteTwoColTv ? "tv:w-10" : "tv:w-12"}`}>
                  <span className="font-display text-[clamp(1.15rem,2.6vw,1.6rem)] text-[#f5edd6] tv:text-[1.1rem]">{counted}</span>
                  {total !== counted && (
                    <span className="block whitespace-nowrap text-[clamp(0.75rem,1.7vw,0.95rem)] leading-tight text-[var(--accent-hi)] tv:text-[0.72rem]">= {total}<span className="tv:hidden"> voix</span></span>
                  )}
                </span>
                <button
                  type="button"
                  aria-label={`Ajouter une voix à ${p.name}`}
                  onClick={() => setVotes({ ...votes, [p.id]: counted + 1 })}
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#e9d9a8]/35 bg-black/50 text-[#f5edd6] transition active:scale-95 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${voteBtnTv}`}
                >
                  <Plus size={17} aria-hidden />
                </button>
                {confirming ? (
                  <>
                    <ActionButton
                      compactTv={voteTwoColTv}
                      guarded
                      danger
                      id={`confirm-eliminate-projection-${p.id}`}
                      ariaLabel={`Confirmer l’élimination de ${p.name}`}
                      onClick={() => eliminate(p.id)}
                    >
                      Confirmer
                    </ActionButton>
                    <button
                      type="button"
                      id={`cancel-eliminate-projection-${p.id}`}
                      aria-label={`Annuler l’élimination de ${p.name}`}
                      title="Annuler"
                      onClick={disarmConfirm}
                      className={`flex shrink-0 items-center justify-center rounded-full border border-[#e9d9a8]/35 bg-black/50 px-4 py-2.5 text-[clamp(0.95rem,2.2vw,1.3rem)] text-[#f5edd6] transition active:scale-95 focus:outline-none focus:ring-4 focus:ring-[var(--accent)] ${voteTwoColTv ? "tv:min-h-0 tv:px-2.5 tv:py-[3px] tv:text-[0.92rem]" : ""}`}
                    >
                      <span className={voteTwoColTv ? "tv:hidden" : ""}>Annuler</span>
                      {voteTwoColTv && <X size={15} aria-hidden className="hidden tv:block" />}
                    </button>
                  </>
                ) : (
                  <GhostAction
                    compactTv={voteTwoColTv}
                    id={`eliminate-projection-${p.id}`}
                    ariaLabel={`Éliminer ${p.name}`}
                    onClick={() => {
                      // « Confirmer » apparaît à la place d'« Éliminer » :
                      // un double-toucher ne doit pas confirmer tout seul.
                      armAdvanceGuard();
                      armConfirm(p.id, true);
                    }}
                  >
                    Éliminer
                  </GhostAction>
                )}
              </div>
            );
          })}
        </div>
        {!game.boucDesignationPending && (
          <p
            role="status"
            className={`mt-3 text-[clamp(0.9rem,2vw,1.1rem)] leading-relaxed tv:text-[0.92rem] tv:leading-snug ${voteDenseTv ? "tv:mt-1" : "tv:mt-2"} ${
              check.overBy > 0 || check.mayorWithoutHand || check.doubleWithoutHand || check.mayorCannotVote || check.doubleCannotVote || (pickSel && check.missing > 0)
                ? "text-[#eec27a]"
                : "text-[#b9c2dc]"
            }`}
          >
            Mains comptées : {check.hands} sur {check.eligible} votant{check.eligible > 1 ? "s" : ""} possible{check.eligible > 1 ? "s" : ""}
            {check.overBy > 0 && <> — trop de mains, recomptez avant d’éliminer</>}
            {check.mayorWithoutHand && <> — couronne sans main comptée pour {check.mayorWithoutHand} (la main du Maire se compte aussi)</>}
            {check.doubleWithoutHand && <> — ×2 sans main comptée pour {check.doubleWithoutHand} (sa main se compte aussi)</>}
            {check.mayorCannotVote && <> — couronne posée mais le Maire ne vote pas : elle ne compte pas</>}
            {check.doubleCannotVote && <> — ×2 posé mais le désigné ne vote pas : il ne compte pas</>}
            {pickSel && check.missing > 0 && (
              <> — avant de confirmer : {check.missing} voix non comptée{check.missing > 1 ? "s" : ""} (abstentions ou compte incomplet ?)</>
            )}
          </p>
        )}
        {tied && maxTotal > 0 && (
          <p role="alert" className={`mt-4 text-[clamp(0.9rem,2vw,1.1rem)] leading-relaxed text-[#eec27a] tv:text-[0.92rem] tv:leading-snug ${voteDenseTv ? "tv:mt-1" : "tv:mt-2"} ${game.boucDesignationPending ? "tv:hidden" : ""}`}>
            {/* Sans nommer le Bouc Émissaire vivant : cet écran est
                public et son rôle reste secret jusqu'à sa chute. */}
            <span className={voteTwoColTv ? "tv:hidden" : ""}>
              Égalité entre {leaders.map((p) => p.name).join(", ")} ({maxTotal} voix).{" "}
              {bouc
                ? "C’est le Bouc Émissaire qui tombe à leur place."
                : mayor
                  ? `Le Maire (${mayor.name}) tranche entre les ex æquo.`
                  : "Second tour entre les ex æquo."}
            </span>
            {voteTwoColTv && (
              <span className="hidden tv:inline">
                Égalité entre {leaders.map((p) => p.name).join(", ")} ({maxTotal} voix) :{" "}
                {bouc
                  ? "le Bouc Émissaire tombe à leur place."
                  : mayor
                    ? `le Maire (${mayor.name}) tranche entre les ex æquo.`
                    : "second tour entre les ex æquo."}
              </span>
            )}
          </p>
        )}
        {tied && maxTotal > 0 && bouc && (
          <div className={`mt-4 flex justify-center ${voteDenseTv ? "tv:mt-1" : "tv:mt-2"}`}>
            {/* Sans son prénom : tant que l'égalité n'est pas tranchée,
                le Bouc Émissaire vivant reste secret sur cet écran
                public — le narrateur le connaît sur son téléphone. */}
            {/* Même confirmation en deux touchers que les lignes du
                vote : le premier arme, le second élimine. */}
            <ActionButton
              compactTv={voteTwoColTv}
              guarded
              danger
              onClick={() => {
                if (pickSel !== bouc.id) {
                  armConfirm(bouc.id, false);
                  return;
                }
                eliminate(bouc.id);
              }}
            >
              <span className="inline-flex items-center gap-2.5">
                <RolePortrait roleId="bouc_emissaire" camp="village" size="thumb" className={voteDenseTv ? "tv:h-5 tv:w-5" : "tv:h-6 tv:w-6"} />
                {pickSel === bouc.id
                  ? "Confirmer : éliminer le Bouc Émissaire ?"
                  : "Éliminer le Bouc Émissaire — c’est lui qui tombe en cas d’égalité"}
              </span>
            </ActionButton>
          </div>
        )}
        {tied && maxTotal > 0 && !bouc && !mayor && (
          <div className={`mt-4 flex justify-center ${voteDenseTv ? "tv:mt-1" : "tv:mt-2"}`}>
            <GhostAction
              compactTv={voteTwoColTv}
              onClick={() => {
                setVotes({});
                setMayorTargetId(null);
                setDoubleTargetId(null);
                setVoteResetNonce((n) => n + 1);
                disarmConfirm();
              }}
            >
              Second tour : remettre les mains à zéro
            </GhostAction>
          </div>
        )}
        {/* Le gros bouton du bas suit la même confirmation en deux
            touchers que les lignes : premier toucher, il arme (la
            ligne du condamné montre « Confirmer / Annuler ») ; second
            toucher, il élimine. Avant, il éliminait en un seul
            toucher, contournant la confirmation des lignes. */}
        <div className={`mt-6 ${voteDenseTv ? "tv:mt-1.5" : "tv:mt-2.5"} ${tied && maxTotal > 0 ? "hidden" : ""} ${game.boucDesignationPending || voteVeryDenseTv ? "tv:hidden" : ""}`}>
          <ActionButton
            compactTv={voteTwoColTv}
            guarded
            danger
            disabled={maxTotal === 0 || tied || !leader}
            onClick={() => {
              if (!leader) return;
              if (pickSel !== leader.id) {
                armConfirm(leader.id, false);
                return;
              }
              eliminate(leader.id);
            }}
          >
            {maxTotal === 0
              ? "Compte d’abord les voix"
              : tied
                ? "Égalité : départage les candidats"
                : pickSel === leader?.id
                  ? `Confirmer : éliminer ${leader?.name} (${maxTotal} voix) ?`
                  : `Éliminer ${leader?.name} (${maxTotal} voix)`}
          </ActionButton>
        </div>
      </ControlPlaque>
    );
  }

  return null;
}
