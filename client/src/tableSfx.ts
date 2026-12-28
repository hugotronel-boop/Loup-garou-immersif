// Sons de la projection sur table : chaque événement de la partie a son
// son, pour qu'on suive le village les yeux fermés comme les yeux ouverts.
//
// Deux sources, mélangées à dessein :
// - de vrais enregistrements d'une banque de sons libre (BigSoundBank /
//   LaSonotheque, CC0, un hurlement de meute du domaine public via
//   Wikimedia Commons et un loup solitaire CC0 via Freesound) pour ce que
//   la synthèse rend mal : oiseaux, grillons,
//   hibou, coq, cloche d'église, porte qui grince, pas sur le gravier,
//   corbeau, applaudissements, coup de fusil, tambour… Les fichiers vivent
//   dans assets/sounds/, découpés et normalisés ; provenance et licences
//   dans assets/sounds/LICENSE-sounds.txt et DATA-PLAN.md.
// - de la synthèse WebAudio pour la magie et la musique (cristal de la
//   Voyante, harpe de Cupidon, flûte envoûtante, fanfare du Maire, cœur qui
//   se brise, cartes qu'on mélange, clics bois/papier) : aucune banque ne
//   les donne dans le style du jeu, et ils restent légers.
//
// Règle de secret, non négociable : un son ne doit jamais révéler un choix
// secret au village qui écoute les yeux fermés. Les réveils de rôles ont
// leur son (le narrateur les annonce de toute façon), mais les issues
// secrètes n'en ont pas de distinct : potion de vie ou de mort, verdict du
// Renard, camp du Chien-Loup, infection ou non, échange du Voleur — silence
// ou son neutre identique dans les deux cas. Voir le branchement des
// événements dans TableVillage.tsx.
//
// Une seule exception, demandée par Hugo (2026-12-18) : « un loup a le
// bruit d'un loup, et quand il y en a plusieurs qui sortent, plusieurs ».
// Les événements de loups reçoivent donc le nombre de loups effectivement
// sortis sous forme de loup-garou : un seul = une seule voix (hurlement
// solitaire, grognement unique), plusieurs = la meute comme avant
// (chœur de hurlements, grognements superposés). Le village les yeux
// fermés peut donc entendre s'il ne reste qu'un loup — c'est le choix
// assumé de Hugo, signalé dans l'onglet Sons.
//
// Les pas, eux, ne sont plus un effet d'événement : ils suivent la
// marche réelle des personnages (voir footsteps.ts). Villageois en
// balade le jour, rôle qui sort de sa maison, retour pressé entre
// deux rôles, loups plus lourds — chacun pose le pied quand il
// marche, se tait quand il s'arrête ou discute, et le fantôme, qui
// flotte, ne fait aucun pas. Les anciens pas génériques des
// événements (tombée de la nuit, retour, réveil) ont été retirés
// pour ne pas doubler les vrais.
//
// Les portes, elles, ne grincent plus qu'à deux moments, à la demande
// de Hugo (2026-12-18) : à la tombée de la nuit, quand tout le village
// rentre, et à l'aube, quand il ressort. Un rôle qui se réveille ou
// rentre entre deux tours ne fait plus entendre de porte — seuls ses
// pas réels et sa signature sonore le disent.
//
// Rien ne démarre sans un geste : le contexte audio naît au premier toucher
// sur la table (règle des navigateurs), l'ambiance du moment démarre alors,
// et le bouton haut-parleur de la table coupe ou relance tout. Le volume
// suit le curseur de l'onglet Sons (mémorisé sur l'appareil, comme le
// choix sons oui/non). Ce sont les seuls sons du jeu : les anciennes
// ambiances synthétisées et leurs sons ponctuels manuels ont été retirés
// à la demande de Hugo (2026-12-18).

import { negativeCacheExpired } from "./saveQueue";
import { AUDIO_CACHE_CAP_BYTES, decodedBufferBytes, planAudioEvictions } from "./audioCache";
import birdsLoopUrl from "./assets/sounds/birds-loop.mp3";
import nightLoopUrl from "./assets/sounds/night-loop.mp3";
import owlUrl from "./assets/sounds/owl.mp3";
import roosterUrl from "./assets/sounds/rooster.mp3";
import churchBellUrl from "./assets/sounds/church-bell.mp3";
import bronzeBellUrl from "./assets/sounds/bronze-bell.mp3";
import doorCreakUrl from "./assets/sounds/door-creak.mp3";
import footstepsUrl from "./assets/sounds/footsteps.mp3";
import applauseUrl from "./assets/sounds/applause.mp3";
import murmurUrl from "./assets/sounds/murmur.mp3";
import rifleUrl from "./assets/sounds/rifle.mp3";
import crowUrl from "./assets/sounds/crow.mp3";
import crowsUrl from "./assets/sounds/crows.mp3";
import sheepUrl from "./assets/sounds/sheep.mp3";
import goatUrl from "./assets/sounds/goat.mp3";
import drumRollUrl from "./assets/sounds/drum-roll.mp3";
import potionPotUrl from "./assets/sounds/potion-pot.mp3";
import chimesUrl from "./assets/sounds/chimes.mp3";
import ghostFluteUrl from "./assets/sounds/ghost-flute.mp3";
import dogGrowlUrl from "./assets/sounds/dog-growl.mp3";
import dogBarkUrl from "./assets/sounds/dog-bark.mp3";
import arrowWhooshUrl from "./assets/sounds/arrow-whoosh.mp3";
import gavelUrl from "./assets/sounds/gavel.mp3";
import glassClinkUrl from "./assets/sounds/glass-clink.mp3";
import chainUrl from "./assets/sounds/chain.mp3";
import wolfHowlUrl from "./assets/sounds/wolf-howl.mp3";
import wolfPackUrl from "./assets/sounds/wolf-pack.mp3";
import wolfSingleUrl from "./assets/sounds/wolf-single.mp3";
import {
  FootstepScheduler,
  type Footfall,
  type MovementSoundSource,
} from "./footsteps";

export type { MovementSoundSource };

const SAMPLE_URLS = {
  birds: birdsLoopUrl,
  night: nightLoopUrl,
  owl: owlUrl,
  rooster: roosterUrl,
  churchBell: churchBellUrl,
  bronzeBell: bronzeBellUrl,
  door: doorCreakUrl,
  footsteps: footstepsUrl,
  applause: applauseUrl,
  murmur: murmurUrl,
  rifle: rifleUrl,
  crow: crowUrl,
  crows: crowsUrl,
  sheep: sheepUrl,
  goat: goatUrl,
  drum: drumRollUrl,
  potion: potionPotUrl,
  chimes: chimesUrl,
  ghost: ghostFluteUrl,
  growl: dogGrowlUrl,
  bark: dogBarkUrl,
  whoosh: arrowWhooshUrl,
  gavel: gavelUrl,
  glass: glassClinkUrl,
  chain: chainUrl,
  wolfHowl: wolfHowlUrl,
  wolfPack: wolfPackUrl,
  wolfSingle: wolfSingleUrl,
} as const;

type SampleName = keyof typeof SAMPLE_URLS;

export type TableScene = "day" | "dawn" | "night" | "off";

export type TableSoundEvent =
  | "nightfall"
  | "voyante-wake"
  | "voyante-reveal"
  | "loups-wake"
  | "loups-designate"
  | "loup-blanc-wake"
  | "loup-blanc-designate"
  | "infect-wake"
  | "gml-wake"
  | "gml-designate"
  | "sorciere-wake"
  | "cupidon-wake"
  | "cupidon-designate"
  | "amoureux-wake"
  | "renard-wake"
  | "renard-designate"
  | "salvateur-wake"
  | "salvateur-designate"
  | "corbeau-wake"
  | "corbeau-designate"
  | "flute-wake"
  | "flute-designate"
  | "charmes-wake"
  | "voleur-wake"
  | "comedien-wake"
  | "gitane-wake"
  | "gitane-designate"
  | "chien-loup-wake"
  | "enfant-wake"
  | "enfant-designate"
  | "soeurs-freres-wake"
  | "juge-wake"
  | "pyromane-wake"
  | "dawn-peaceful"
  | "dawn-deaths"
  | "bear-growl"
  | "crow-card"
  | "hunter-wake"
  | "hunter-shot"
  | "mayor-election"
  | "mayor-elected"
  | "mayor-succession"
  | "debate"
  | "vote-start"
  | "vote-reveal"
  | "idiot-pardon"
  | "servante-swap"
  | "bouc"
  | "bouc-designate"
  | "juge-second-vote"
  | "lover-death"
  | "ghost"
  | "discussion"
  | "victory-village"
  | "victory-loups"
  | "victory-loup-blanc"
  | "victory-amoureux"
  | "victory-ange"
  | "victory-flute"
  | "victory-sectaire"
  | "victory-aucun"
  | "ui-click"
  | "ui-select"
  | "ui-next"
  | "place-house";

const ENABLED_KEY = "lg-table-sounds";
let memoryEnabled: boolean | null = null;

/** Volume des sons de la table (0–100), mémorisé sur l'appareil. La clé
 *  est celle de l'ancien curseur d'ambiances : le réglage déjà choisi
 *  par le narrateur survit au retrait des anciens sons. */
const VOLUME_KEY = "lg-ambience-volume";
let memoryVolume: number | null = null;

function readStoredVolume(): number {
  if (memoryVolume !== null) return memoryVolume;
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) return Math.min(100, Math.max(0, parsed));
  } catch {
    // Mode privé : la copie en mémoire ci-dessous couvre la session.
  }
  return 100;
}

function writeStoredVolume(percent: number): void {
  memoryVolume = percent;
  try {
    window.localStorage.setItem(VOLUME_KEY, String(percent));
  } catch {
    // Mode privé : la copie en mémoire ci-dessus couvre la session.
  }
}

function readEnabled(): boolean {
  if (memoryEnabled !== null) return memoryEnabled;
  try {
    const raw = window.localStorage.getItem(ENABLED_KEY);
    if (raw !== null) return raw !== "0";
  } catch {
    // Mode privé : la copie en mémoire ci-dessous couvre la session.
  }
  return true;
}

function writeEnabled(on: boolean): void {
  memoryEnabled = on;
  try {
    window.localStorage.setItem(ENABLED_KEY, on ? "1" : "0");
  } catch {
    // Mode privé : la copie en mémoire ci-dessus couvre la session.
  }
}

interface SampleOpts {
  gain?: number;
  rate?: number;
  delay?: number;
  /** Durée max en secondes, avec fondu de sortie — pour les murmures. */
  dur?: number;
  lowpass?: number;
  /** Début de lecture dans le fichier, en secondes — pour découper
   *  un pas individuel dans l'enregistrement de gravier. */
  offset?: number;
  /** Position stéréo, -1 (gauche) à 1 (droite). */
  pan?: number;
  /** Fondu d'attaque en secondes — un pas découpé ne claque pas. */
  fadeIn?: number;
}

interface LoopNodes {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** Arrêt différé d'une boucle en fondu de sortie : tant qu'il n'a
   *  pas sonné, la boucle peut être ranimée telle quelle si la scène
   *  la redemande, au lieu d'en démarrer une seconde par-dessus. */
  stopTimer?: number;
}

/** Pas individuels découpés dans l'enregistrement de gravier
 *  (`footsteps.mp3`, 3,4 s) : chaque fragment est un appui complet,
 *  choisi à tour de rôle pour qu'aucun pied ne sonne deux fois pareil.
 *  Offsets lus sur l'enveloppe du fichier, durées courtes pour que
 *  le pas suivant ne chevauche pas le précédent. */
const FOOTSTEP_SLICES: readonly { offset: number; dur: number }[] = [
  { offset: 0.075, dur: 0.24 },
  { offset: 0.675, dur: 0.25 },
  { offset: 1.2, dur: 0.28 },
  { offset: 1.8, dur: 0.16 },
  { offset: 2.2, dur: 0.13 },
  { offset: 2.4, dur: 0.3 },
  { offset: 2.72, dur: 0.19 },
  { offset: 2.86, dur: 0.13 },
];

class TableSfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buffers = new Map<SampleName, Promise<AudioBuffer | null>>();
  /** Échecs de chargement (fetch/décodage) et leur date : un échec
   *  transitoire ne rend pas le son définitivement muet — passé
   *  ~30 s, le prochain usage retente ; avant, le résultat négatif
   *  est réutilisé pour ne pas marteler le réseau (ambiances). */
  private bufferFailedAt = new Map<SampleName, number>();
  /** Cache décodé borné (voir audioCache.ts) : poids et dernier
   *  usage de chaque tampon, lectures ponctuelles en cours. Au-delà
   *  du plafond, les sons les moins récemment utilisés sont évincés
   *  et re-décodés au prochain usage ; boucle active ou en fondu et
   *  son en cours de lecture ne sont jamais évincés. */
  private bufferBytes = new Map<SampleName, number>();
  private bufferLastUsedAt = new Map<SampleName, number>();
  private bufferUseClock = 0;
  private activePlays = new Map<SampleName, number>();
  private globalListenersInstalled = false;
  private loops = new Map<"birds" | "night", LoopNodes>();
  /** Boucles en fondu de sortie, pas encore arrêtées : un redémarrage
   *  immédiat les ranime au lieu de les doubler. */
  private fadingLoops = new Map<"birds" | "night", LoopNodes>();
  /** Dernier événement demandé pendant que le contexte audio était
   *  gelé (suspendu/interrompu) : un seul, jamais une file — au dégel
   *  il joue s'il est encore frais, sinon il est abandonné. Sans cela,
   *  chaque événement programmé à l'horloge figée partait en rafale
   *  empilée dès la reprise. */
  private pendingEvent: { event: TableSoundEvent; wolves?: number; at: number; preview?: boolean } | null = null;
  /** Écoute ponctuelle de l'onglet Sons en cours de programmation :
   *  contourne l'interrupteur coupé pour ce seul son, sans le
   *  réactiver ni le persister, et sans relancer les boucles
   *  d'ambiance (applyScene/scheduleSparse restent gardés par
   *  `enabled`). Compteur, pas booléen : les échantillons capturent
   *  l'écoute à l'appel, leur chargement asynchrone la conserve. */
  private previewDepth = 0;

  private audible(): boolean {
    return this.enabled || this.previewDepth > 0;
  }
  private scene: TableScene = "off";
  private hushed = false;
  private ghostsPresent = false;
  private enabled = readEnabled();
  private volumePercent = readStoredVolume();
  private sparseTimer: number | null = null;
  private lastEventAt = new Map<string, number>();
  /** Pas ambiants : décide, depuis la marche réelle des personnages,
   *  quels pieds s'entendent (voir footsteps.ts). */
  private footsteps = new FootstepScheduler();

  isEnabled(): boolean {
    return this.enabled;
  }

  isUnlocked(): boolean {
    return this.ctx !== null && (this.ctx.state as string) === "running";
  }

  /** Coupe ou relance tous les sons de la table ; le choix reste sur
   *  l'appareil. Relancer compte comme le geste qui débloque l'audio. */
  setEnabled(on: boolean): boolean {
    this.enabled = on;
    writeEnabled(on);
    if (!on) {
      this.pendingEvent = null;
      this.stopLoops(0.4);
      this.clearSparse();
      this.footsteps.reset();
    } else {
      this.hushed = false;
      this.unlock();
      this.applyScene();
      this.scheduleSparse();
    }
    return this.enabled;
  }

  /** Premier geste sur la table : crée/reprend le contexte et démarre
   *  l'ambiance du moment. Sans geste, le navigateur refuse l'audio —
   *  on ne force rien, le prochain toucher réessaiera. */
  unlock(preview = false): void {
    if ((!this.enabled && !preview) || typeof window === "undefined") return;
    // Contexte fermé par le système (changement de sortie audio,
    // interruption définitive) : il ne repartira jamais, on en
    // reconstruit un au prochain geste au lieu de rester muet
    // jusqu'au rechargement. Boucles et tampons de l'ancien contexte
    // sont abandonnés ; l'ambiance repart sur la scène courante.
    if (this.ctx && (this.ctx.state as string) === "closed") {
      this.ctx = null;
      this.master = null;
      this.loops.clear();
      this.fadingLoops.clear();
      this.buffers.clear();
      this.bufferFailedAt.clear();
      this.bufferBytes.clear();
      this.bufferLastUsedAt.clear();
      this.activePlays.clear();
      this.clearSparse();
      this.footsteps.reset();
    }
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.masterLevel();
      // Un limiteur doux : hurlement + cloche + applaudissements le même
      // soir ne doivent jamais saturer l'enceinte de la pièce.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 18;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.24;
      this.master.connect(limiter);
      limiter.connect(this.ctx.destination);
      // Retour au premier plan, restauration du cache arrière-avant,
      // reprise de focus, fin d'interruption système (appel, Siri,
      // changement de sortie) : le contexte peut être resté suspendu
      // ou interrompu sans que `visibilitychange` soit livré.
      // On retente la reprise, on relance l'ambiance si une boucle
      // s'est éteinte entre-temps, et l'événement gardé en attente
      // joue s'il est encore frais.
      // Écouteurs globaux du singleton : une seule fois, pas à
      // chaque reconstruction de contexte (ils lisent l'état courant
      // via `this`, ils survivent au contexte fermé).
      if (!this.globalListenersInstalled) {
        this.globalListenersInstalled = true;
        const wake = () => {
          if (!this.enabled) return;
          void this.resume().then(() => {
            this.applyScene();
            this.scheduleSparse();
            this.flushPendingEvent();
          });
        };
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") wake();
        });
        window.addEventListener("pageshow", (e) => {
          if (e.persisted) wake();
        });
        window.addEventListener("focus", wake);
      }
      this.ctx.addEventListener("statechange", () => {
        if (this.isRunning()) {
          this.applyScene();
          this.scheduleSparse();
          this.flushPendingEvent();
        }
      });
    }
    void this.resume().then(() => this.flushPendingEvent());
    this.applyScene();
    this.scheduleSparse();
    // Les pas doivent partir dès le premier pied posé, sans attendre
    // le chargement du fichier au milieu d'une sortie de rôle.
    void this.loadBuffer("footsteps");
  }

  private resume(): Promise<void> {
    if (!this.ctx) return Promise.resolve();
    const state = this.ctx.state as string;
    if (state === "suspended" || state === "interrupted") {
      return this.ctx.resume().catch(() => {
        // Le prochain geste réessaiera.
      });
    }
    return Promise.resolve();
  }

  private isRunning(): boolean {
    return this.ctx !== null && (this.ctx.state as string) === "running";
  }

  /** Au dégel du contexte : l'événement gardé en attente joue s'il
   *  date de moins de 2,5 s ; plus vieux, il est abandonné en silence
   *  plutôt que proclamé hors de son moment. */
  private flushPendingEvent(): void {
    const pending = this.pendingEvent;
    if (!pending || (!this.enabled && !pending.preview)) {
      this.pendingEvent = null;
      return;
    }
    if (performance.now() - pending.at > 2500) {
      this.pendingEvent = null;
      return;
    }
    // Reprise refusée (geste encore requis) : garder l'événement,
    // le prochain toucher qui débloque le contexte le jouera s'il
    // est toujours frais, au lieu de le perdre en silence.
    if (!this.isRunning()) return;
    this.pendingEvent = null;
    this.play(pending.event, { wolves: pending.wolves, preview: pending.preview });
  }

  /** Volume actuel des sons de la table, en pourcentage. */
  getVolume(): number {
    return this.volumePercent;
  }

  /** Règle le volume en direct (curseur de l'onglet Sons) et le
   *  mémorise sur l'appareil. Ne crée jamais le contexte audio :
   *  bouger le curseur ne démarre aucun son. */
  setVolume(percent: number): number {
    const clamped = Math.min(100, Math.max(0, Math.round(percent)));
    this.volumePercent = clamped;
    writeStoredVolume(clamped);
    this.syncMaster();
    return clamped;
  }

  private masterLevel(): number {
    return (0.9 * this.volumePercent) / 100;
  }

  private syncMaster(): void {
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.masterLevel(), this.ctx.currentTime, 0.03);
    }
  }

  /** L'ambiance suit la lumière du village : oiseaux le jour, grillons la
   *  nuit, fondu enchaîné de quelques secondes — jamais de coupure sèche.
   *  `ghosts` dit si des fantômes dérivent le jour (souffle rare). */
  setScene(scene: TableScene, ghosts = false): void {
    const changed = scene !== this.scene || ghosts !== this.ghostsPresent;
    if (scene !== this.scene) this.hushed = false;
    this.scene = scene;
    this.ghostsPresent = ghosts;
    if (scene === "off") {
      this.footsteps.reset();
      this.clearSparse();
    }
    if (!this.enabled) return;
    this.syncMaster();
    if (changed) {
      this.applyScene();
      this.scheduleSparse();
    }
  }

  /** La table se referme : les boucles s'éteignent en fondu, les sons
   *  ponctuels en cours finissent leur phrase. */
  suspend(): void {
    this.pendingEvent = null;
    this.scene = "off";
    this.hushed = false;
    this.stopLoops(0.8);
    this.clearSparse();
    this.footsteps.reset();
  }

  /** « Tout arrêter » de l'onglet Sons : l'ambiance de la table se tait
   *  jusqu'au prochain changement de lumière (tombée de la nuit, aube).
   *  Les sons d'événements, eux, continuent : ils font partie du jeu. */
  hush(): void {
    this.hushed = true;
    this.stopLoops(0.4);
    this.clearSparse();
    this.footsteps.reset();
  }

  /**
   * Marche réelle du village, transmise à chaque image par la scène
   * 3D (ou à cadence régulière par le village vectoriel de secours) :
   * les pas partent quand les personnages marchent, s'arrêtent quand
   * ils s'arrêtent. Coupés avec le reste de l'ambiance — interrupteur
   * de la table, « Tout arrêter », table refermée — et jamais avant
   * le premier toucher qui débloque l'audio.
   */
  updateMovement(sources: readonly MovementSoundSource[]): void {
    if (!this.enabled || this.hushed || this.scene === "off" || !this.isRunning()) {
      // Contexte gelé compris : le planificateur repart de zéro, les
      // pas marché pendant le gel ne partent pas en rafale au dégel.
      this.footsteps.reset();
      return;
    }
    const due = this.footsteps.update(sources, performance.now());
    for (const step of due) this.playFootfall(step);
  }

  /** Écoute de l'onglet Sons : quelques pas de villageois qui
   *  traversent, puis un loup-garou plus lourd — pour régler le
   *  volume sans attendre une partie. */
  previewFootsteps(preview = false): void {
    if ((!this.enabled && !preview) || !this.ctx) return;
    if (!this.isRunning()) {
      // Écoute demandée au geste même qui débloque l'audio : on attend
      // la reprise plutôt que programmer la séquence à l'horloge figée.
      void this.resume().then(() => {
        if (this.isRunning()) this.previewFootsteps(preview);
      });
      return;
    }
    if (preview) this.previewDepth += 1;
    try {
      this.previewFootstepsNow();
    } finally {
      if (preview) this.previewDepth -= 1;
    }
  }

  private previewFootstepsNow(): void {
    this.syncMaster();
    void this.loadBuffer("footsteps");
    for (let i = 0; i < 6; i++) {
      this.playFootfall(
        {
          id: "apercu-villageois",
          wolf: false,
          pan: -0.55 + i * 0.22,
          gain: 0.15,
          speed: 0.62,
          presence: 1,
          weight: 1,
          stepIndex: i + 1,
        },
        i * 0.37,
        true,
      );
    }
    for (let i = 0; i < 4; i++) {
      this.playFootfall(
        {
          id: "apercu-loup",
          wolf: true,
          pan: 0.45 - i * 0.3,
          gain: 0.23,
          speed: 0.74,
          presence: 1,
          weight: 1.16,
          stepIndex: i + 3,
        },
        2.45 + i * 0.34,
        true,
      );
    }
  }

  /** Rend un pas décidé par le planificateur : fragment de gravier
   *  varié, placé en stéréo là où marche le personnage. Le
   *  loup-garou est plus grave, plus sourd, avec un appui sourd
   *  sous le gravier ; au retour pressé, le fragment raccourcit
   *  pour ne pas baver sur le pas suivant. */
  private playFootfall(step: Footfall, delay = 0, force = false): void {
    if (!this.audible() || !this.ctx) return;
    if (!force && (this.hushed || this.scene === "off")) return;
    const slice =
      FOOTSTEP_SLICES[(step.stepIndex * 3 + step.id.length) % FOOTSTEP_SLICES.length] ??
      FOOTSTEP_SLICES[0];
    if (!slice) return;
    const variation = ((step.stepIndex * 37 + step.id.length * 11) % 100) / 100;
    const hurried = step.speed > 1.15;
    this.sample("footsteps", {
      offset: slice.offset,
      dur: hurried ? Math.min(slice.dur, 0.15) : slice.dur,
      gain: step.gain,
      rate: step.wolf ? 0.72 + variation * 0.08 : 0.94 + variation * 0.12,
      delay,
      pan: step.pan,
      lowpass: step.wolf ? 1050 : 3400,
      fadeIn: 0.012,
    });
    if (step.wolf) {
      // L'appui de la bête : un grondement très bas, à peine un son,
      // juste le poids dans le sol.
      this.tone(52 + variation * 8, {
        delay,
        dur: 0.22,
        gain: 0.02 * step.weight,
        type: "sine",
        glideTo: 42,
      });
      this.noise({
        delay,
        dur: 0.16,
        gain: 0.035 * step.weight,
        filterType: "lowpass",
        freq: 320,
      });
    }
  }

  private applyScene(): void {
    if (!this.ctx || !this.enabled || this.hushed) return;
    const want: "birds" | "night" | null =
      this.scene === "night" ? "night" : this.scene === "day" || this.scene === "dawn" ? "birds" : null;
    for (const name of ["birds", "night"] as const) {
      if (name === want) this.startLoop(name);
      else this.stopLoop(name, 2.6);
    }
  }

  private startLoop(name: "birds" | "night"): void {
    if (!this.ctx || !this.master || this.loops.has(name)) return;
    // Redémarrage immédiat pendant le fondu de sortie : la même boucle
    // est ranimée (arrêt différé annulé, gain remonté) au lieu d'une
    // seconde boucle superposée à la première encore audible.
    const fading = this.fadingLoops.get(name);
    if (fading) {
      this.fadingLoops.delete(name);
      if (fading.stopTimer !== undefined) window.clearTimeout(fading.stopTimer);
      fading.stopTimer = undefined;
      const t = this.ctx.currentTime;
      fading.gain.gain.cancelScheduledValues(t);
      fading.gain.gain.setValueAtTime(fading.gain.gain.value, t);
      fading.gain.gain.linearRampToValueAtTime(name === "birds" ? 0.34 : 0.42, t + 1.2);
      this.loops.set(name, fading);
      return;
    }
    const ctx = this.ctx;
    void this.loadBuffer(name).then((buffer) => {
      if (!buffer || !this.master || this.loops.has(name) || this.fadingLoops.has(name)) return;
      // La scène a pu changer pendant le chargement du fichier — ou
      // « Tout arrêter » a pu couper l'ambiance, ou le contexte a pu
      // être fermé puis reconstruit (brancher les nœuds de l'ancien
      // sur le master du nouveau lèverait une erreur) : dans ces
      // cas la boucle ne naît pas, elle attendra le prochain
      // changement de lumière sur le contexte courant.
      const want = this.scene === "night" ? "night" : this.scene === "off" ? null : "birds";
      if (want !== name || !this.enabled || this.hushed || ctx !== this.ctx) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain);
      gain.connect(this.master);
      source.start();
      // Assez bas pour rester sous la voix du narrateur : c'est un fond,
      // pas une bande-son de film.
      gain.gain.linearRampToValueAtTime(name === "birds" ? 0.34 : 0.42, ctx.currentTime + 2.8);
      this.loops.set(name, { source, gain });
    });
  }

  private stopLoop(name: "birds" | "night", fadeSecs: number): void {
    const nodes = this.loops.get(name);
    if (!nodes || !this.ctx) return;
    this.loops.delete(name);
    this.fadingLoops.set(name, nodes);
    const t = this.ctx.currentTime;
    nodes.gain.gain.cancelScheduledValues(t);
    nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, t);
    nodes.gain.gain.linearRampToValueAtTime(0, t + fadeSecs);
    // Arrêt par minuteur, pas par source.stop() programmé : un stop
    // programmé ne s'annule pas, et un redémarrage immédiat devait
    // pouvoir ranimer cette boucle même plutôt qu'en doubler une
    // seconde par-dessus le fondu.
    if (nodes.stopTimer !== undefined) window.clearTimeout(nodes.stopTimer);
    nodes.stopTimer = window.setTimeout(() => {
      if (this.fadingLoops.get(name) !== nodes) return;
      this.fadingLoops.delete(name);
      try {
        nodes.source.stop();
      } catch {
        // déjà arrêtée
      }
      try {
        nodes.source.disconnect();
        nodes.gain.disconnect();
      } catch {
        // déjà débranché
      }
    }, (fadeSecs + 0.15) * 1000);
  }

  private stopLoops(fadeSecs: number): void {
    for (const name of [...this.loops.keys()]) this.stopLoop(name, fadeSecs);
  }

  /** Petits sons de fond, rares et discrets : un hibou de temps en temps
   *  la nuit, le souffle d'un fantôme le jour quand les morts dérivent.
   *  Jamais pendant un événement : l'intervalle est long et le volume bas. */
  private scheduleSparse(): void {
    // Déjà programmé : ne pas le repousser. `unlock` est appelé à
    // chaque toucher sur la table ; sans cette garde, le hibou ne
    // sonnait jamais tant qu'on touchait l'écran plus souvent que
    // l'intervalle. Le rappel lit la scène du moment, donc un
    // changement de lumière n'a pas besoin d'un nouveau minuteur.
    if (this.sparseTimer !== null) return;
    if (!this.enabled || !this.ctx || this.scene === "off" || this.hushed) return;
    const delay = 45_000 + Math.random() * 45_000;
    this.sparseTimer = window.setTimeout(() => {
      this.sparseTimer = null;
      if (this.enabled && !document.hidden) {
        if (this.scene === "night") this.sample("owl", { gain: 0.22 });
        else if (this.ghostsPresent) this.sample("ghost", { gain: 0.14, dur: 4 });
      }
      this.scheduleSparse();
    }, delay);
  }

  private clearSparse(): void {
    if (this.sparseTimer !== null) {
      window.clearTimeout(this.sparseTimer);
      this.sparseTimer = null;
    }
  }

  private touchBuffer(name: SampleName): void {
    this.bufferUseClock += 1;
    this.bufferLastUsedAt.set(name, this.bufferUseClock);
  }

  /** Repasse sous le plafond du cache décodé en évincant les sons
   *  les moins récemment utilisés. Jamais une boucle active ou en
   *  fondu, jamais un son en cours de lecture : l'ambiance et le
   *  son qui joue ne peuvent pas être coupés par le ménage. Un son
   *  évincé se re-décode proprement au prochain usage. */
  private evictBuffersOverCap(): void {
    const protectedNames = new Set<string>([
      ...this.loops.keys(),
      ...this.fadingLoops.keys(),
    ]);
    for (const [name, count] of this.activePlays) {
      if (count > 0) protectedNames.add(name);
    }
    const entries = [...this.bufferBytes.entries()].map(([name, bytes]) => ({
      name,
      bytes,
      lastUsedAt: this.bufferLastUsedAt.get(name) ?? 0,
    }));
    for (const name of planAudioEvictions(entries, AUDIO_CACHE_CAP_BYTES, protectedNames)) {
      const sampleName = name as SampleName;
      this.buffers.delete(sampleName);
      this.bufferBytes.delete(sampleName);
      this.bufferLastUsedAt.delete(sampleName);
    }
  }

  private loadBuffer(name: SampleName): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(name);
    if (cached) {
      const failedAt = this.bufferFailedAt.get(name);
      // Échec encore frais : on réutilise le négatif (pas de tempête
      // de refetch). Échec expiré (~30 s) : nouvel essai ci-dessous.
      if (!negativeCacheExpired(failedAt, Date.now())) {
        this.touchBuffer(name);
        return cached;
      }
      this.buffers.delete(name);
      this.bufferFailedAt.delete(name);
      this.bufferBytes.delete(name);
      this.bufferLastUsedAt.delete(name);
    }
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    this.touchBuffer(name);
    const promise = fetch(SAMPLE_URLS[name])
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        // Comptabilisé seulement si ce chargement est toujours
        // celui du cache (contexte reconstruit entre-temps : les
        // tampons de l'ancien contexte ne reviennent pas).
        if (this.buffers.get(name) === promise) {
          this.bufferBytes.set(name, decodedBufferBytes(buffer));
          this.touchBuffer(name);
          this.evictBuffersOverCap();
        }
        return buffer;
      })
      .catch(() => {
        // Échec d'un chargement déjà remplacé (contexte reconstruit) :
        // ne pas marquer le tampon du nouveau contexte comme raté.
        if (this.buffers.get(name) === promise) {
          this.bufferFailedAt.set(name, Date.now());
        }
        return null;
      });
    this.buffers.set(name, promise);
    return promise;
  }

  /** Joue un enregistrement de la banque. Le premier appel charge et
   *  décode le fichier ; les suivants partent de la mémoire. */
  private sample(name: SampleName, opts: SampleOpts = {}): void {
    if (!this.audible() || !this.ctx || !this.master) return;
    const preview = this.previewDepth > 0;
    // Contexte gelé : ne rien programmer à l'horloge figée, sinon
    // tout part en rafale empilée au dégel. L'événement entier est
    // gardé (un seul) par play() et rejoué s'il est encore frais.
    if (!this.isRunning()) return;
    this.syncMaster();
    const ctx = this.ctx;
    const master = this.master;
    const sceneAtCall = this.scene;
    void this.loadBuffer(name).then((buffer) => {
      if (!buffer || (!this.enabled && !preview) || !this.isRunning()) return;
      // Table refermée (ou contexte reconstruit) pendant le
      // chargement : ce son, pas encore commencé, ne doit pas
      // sonner après coup sur l'écran suivant. L'écoute de l'onglet
      // Sons, demandée scène éteinte, reste possible comme avant.
      if (ctx !== this.ctx || (sceneAtCall !== "off" && this.scene === "off")) return;
      const t0 = ctx.currentTime + (opts.delay ?? 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = opts.rate ?? 1;
      const gain = ctx.createGain();
      const level = opts.gain ?? 0.8;
      if (opts.fadeIn) {
        gain.gain.setValueAtTime(0, t0);
        gain.gain.linearRampToValueAtTime(level, t0 + opts.fadeIn);
      } else {
        gain.gain.setValueAtTime(level, t0);
      }
      let head: AudioNode = source;
      if (opts.lowpass) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = opts.lowpass;
        source.connect(filter);
        head = filter;
      }
      if (opts.pan !== undefined && typeof ctx.createStereoPanner === "function") {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.min(1, Math.max(-1, opts.pan));
        head.connect(panner);
        head = panner;
      }
      head.connect(gain);
      gain.connect(master);
      // Lecture en cours : le cache borné ne doit pas évincer ce
      // son avant sa fin (voir evictBuffersOverCap).
      this.activePlays.set(name, (this.activePlays.get(name) ?? 0) + 1);
      const offset = Math.min(Math.max(0, opts.offset ?? 0), Math.max(0, buffer.duration - 0.05));
      if (opts.dur) {
        const fade = Math.min(0.7, opts.dur / 3);
        gain.gain.setValueAtTime(level, t0 + Math.max(opts.fadeIn ?? 0, opts.dur - fade));
        gain.gain.linearRampToValueAtTime(0, t0 + opts.dur);
        source.start(t0, offset);
        source.stop(t0 + opts.dur + 0.05);
      } else {
        source.start(t0, offset);
      }
      source.onended = () => {
        const remaining = (this.activePlays.get(name) ?? 1) - 1;
        if (remaining <= 0) this.activePlays.delete(name);
        else this.activePlays.set(name, remaining);
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // déjà débranché
        }
      };
    });
  }

  /* ------------------------------------------------------ synthèse
   * Petites phrases d'oscillateurs et de bruit filtré, dans le style
   * livre de contes : cristal, harpe, flûte, fanfare, cartes, bois. */

  private tone(
    freq: number,
    opts: {
      delay?: number;
      dur?: number;
      gain?: number;
      type?: OscillatorType;
      glideTo?: number;
      vibrato?: number;
    } = {},
  ): void {
    if (!this.ctx || !this.master || !this.audible() || !this.isRunning()) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const dur = opts.dur ?? 0.8;
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.glideTo) osc.frequency.exponentialRampToValueAtTime(opts.glideTo, t0 + dur);
    if (opts.vibrato) {
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.2;
      const vibGain = ctx.createGain();
      vibGain.gain.setValueAtTime(0, t0);
      vibGain.gain.linearRampToValueAtTime(opts.vibrato, t0 + Math.min(0.4, dur / 2));
      vib.connect(vibGain);
      vibGain.connect(osc.frequency);
      vib.start(t0);
      vib.stop(t0 + dur + 0.1);
    }
    const gain = ctx.createGain();
    const level = opts.gain ?? 0.08;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(level, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.1);
  }

  private noise(
    opts: {
      delay?: number;
      dur?: number;
      gain?: number;
      filterType?: BiquadFilterType;
      freq?: number;
      freqTo?: number;
      q?: number;
    } = {},
  ): void {
    if (!this.ctx || !this.master || !this.audible() || !this.isRunning()) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const dur = opts.dur ?? 0.3;
    const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28;
      data[i] = last * 2.2;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? "bandpass";
    filter.frequency.setValueAtTime(opts.freq ?? 1200, t0);
    if (opts.freqTo) filter.frequency.exponentialRampToValueAtTime(opts.freqTo, t0 + dur);
    filter.Q.value = opts.q ?? 0.9;
    const gain = ctx.createGain();
    const level = opts.gain ?? 0.1;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(level, t0 + Math.min(0.05, dur / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(t0);
    source.stop(t0 + dur + 0.05);
  }

  /** Cristal de la Voyante : arpège clair qui monte, comme une carte
   *  retournée sous la lune. */
  private crystal(delay = 0, gain = 1): void {
    [880, 1174.66, 1567.98, 2093].forEach((freq, i) => {
      this.tone(freq, { delay: delay + i * 0.14, dur: 1.5, gain: 0.055 * gain });
      this.tone(freq * 2, { delay: delay + i * 0.14, dur: 0.7, gain: 0.014 * gain });
    });
  }

  /** Harpe de Cupidon / des amoureux : glissando doux. */
  private harp(delay = 0, gain = 1, rising = true): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    const seq = rising ? notes : [...notes].reverse();
    seq.forEach((freq, i) => {
      this.tone(freq, { delay: delay + i * 0.09, dur: 1.1, gain: 0.05 * gain, type: "triangle" });
    });
  }

  /** La flûte du Joueur de Flûte : phrase sinueuse, souffle léger. */
  private flutePhrase(delay = 0, gain = 1, long = false): void {
    const notes: [number, number][] = long
      ? [
          [659.25, 0.42],
          [783.99, 0.42],
          [880, 0.62],
          [783.99, 0.42],
          [659.25, 0.42],
          [587.33, 0.62],
          [659.25, 1.1],
        ]
      : [
          [659.25, 0.36],
          [783.99, 0.36],
          [880, 0.55],
          [783.99, 0.8],
        ];
    let at = delay;
    for (const [freq, dur] of notes) {
      this.tone(freq, { delay: at, dur: dur + 0.25, gain: 0.075 * gain, vibrato: 4 });
      this.tone(freq * 2, { delay: at, dur: dur + 0.15, gain: 0.012 * gain });
      this.noise({ delay: at, dur: Math.min(0.3, dur), gain: 0.012 * gain, freq: 2600, q: 0.6 });
      at += dur;
    }
  }

  /** Fanfare du Maire : cuivres de place de village, courte et fière. */
  private fanfare(delay = 0, gain = 1): void {
    const notes: [number, number, number][] = [
      [392, 0, 0.22],
      [523.25, 0.22, 0.22],
      [659.25, 0.44, 0.22],
      [783.99, 0.66, 0.85],
    ];
    for (const [freq, at, dur] of notes) {
      this.tone(freq, { delay: delay + at, dur, gain: 0.055 * gain, type: "sawtooth" });
      this.tone(freq / 2, { delay: delay + at, dur, gain: 0.03 * gain, type: "triangle" });
    }
    this.tone(1046.5, { delay: delay + 0.66, dur: 0.85, gain: 0.028 * gain, type: "sawtooth" });
  }

  /** Cartes qu'on mélange / qu'on retourne : frottements de papier secs. */
  private cards(delay = 0, gain = 1, flips = 5): void {
    for (let i = 0; i < flips; i++) {
      this.noise({
        delay: delay + i * 0.11 + Math.random() * 0.03,
        dur: 0.09,
        gain: 0.11 * gain,
        filterType: "highpass",
        freq: 1800,
        q: 0.5,
      });
    }
    this.noise({ delay: delay + flips * 0.11 + 0.05, dur: 0.16, gain: 0.07 * gain, freq: 700, q: 1.4 });
  }

  /** Reniflement du Renard : deux aspirations brèves dans les feuilles. */
  private sniff(delay = 0, gain = 1): void {
    for (const at of [0, 0.32]) {
      this.noise({ delay: delay + at, dur: 0.16, gain: 0.13 * gain, freq: 900, freqTo: 1600, q: 1.6 });
    }
    this.noise({ delay: delay + 0.55, dur: 0.35, gain: 0.045 * gain, filterType: "highpass", freq: 2400 });
  }

  /** Bouclier du Salvateur : métal clair, puis la cloche protectrice. */
  private shield(delay = 0, gain = 1): void {
    [1244, 1864, 2489].forEach((freq, i) => {
      this.tone(freq, { delay: delay + i * 0.03, dur: 0.9 - i * 0.2, gain: (0.05 - i * 0.013) * gain, type: "triangle" });
    });
    this.noise({ delay, dur: 0.12, gain: 0.05 * gain, filterType: "highpass", freq: 3200 });
  }

  /** Cœur qui se brise : deux notes qui tombent, un éclat de verre. */
  private heartbreak(delay = 0, gain = 1): void {
    this.tone(659.25, { delay, dur: 0.7, gain: 0.07 * gain, type: "triangle" });
    this.tone(493.88, { delay: delay + 0.38, dur: 1.3, gain: 0.07 * gain, type: "triangle", glideTo: 440 });
    this.sample("glass", { delay: delay + 0.34, gain: 0.32 * gain, rate: 1.25 });
  }

  /** Petit coup de bois / papier des touches de la table. */
  private knock(delay = 0, gain = 1, freq = 420): void {
    this.tone(freq, { delay, dur: 0.14, gain: 0.09 * gain, type: "triangle", glideTo: freq * 0.72 });
    this.noise({ delay, dur: 0.05, gain: 0.05 * gain, freq: 1600, q: 1.2 });
  }

  /** Feu du Pyromane : crépitement bref. */
  private fire(delay = 0, gain = 1): void {
    this.noise({ delay, dur: 1.6, gain: 0.07 * gain, filterType: "lowpass", freq: 900 });
    for (let i = 0; i < 9; i++) {
      this.noise({
        delay: delay + Math.random() * 1.3,
        dur: 0.05,
        gain: 0.06 * gain,
        filterType: "highpass",
        freq: 2600,
      });
    }
  }

  /** Grognement grave synthétisé sous l'enregistrement, pour l'ours et
   *  les loups les plus gros : le fichier seul sonne trop « chien ». */
  private rumble(delay = 0, gain = 1, dur = 1.4): void {
    this.tone(58, { delay, dur, gain: 0.11 * gain, type: "sawtooth", glideTo: 46 });
    this.noise({ delay, dur, gain: 0.05 * gain, filterType: "lowpass", freq: 240 });
  }

  /* ------------------------------------------------------ événements */

  /** Joue un événement. `wolves` = nombre de loups effectivement sortis
   *  sous forme de loup-garou pour les événements de loups (réveil et
   *  désignation de la meute, Loup Blanc, Infect, Grand Méchant Loup,
   *  victoires de loups) : un seul loup sonne comme un seul loup,
   *  plusieurs comme la meute. Sans précision, la meute garde son son
   *  d'origine et les rôles de loup solitaires le leur. */
  play(event: TableSoundEvent, opts: { wolves?: number; preview?: boolean } = {}): void {
    if ((!this.enabled && !opts.preview) || !this.ctx) return;
    if (!this.isRunning()) {
      // Contexte gelé (onglet masqué, interruption iOS…) : garder ce
      // seul événement — le dernier remplace les précédents — et
      // tenter la reprise ; au dégel il joue s'il est encore frais,
      // sinon il est abandonné. Jamais de rafale empilée.
      this.pendingEvent = { event, wolves: opts.wolves, at: performance.now(), preview: opts.preview };
      void this.resume().then(() => this.flushPendingEvent());
      return;
    }
    // Un même événement ne repart pas en rafale (double toucher, état
    // republié par un autre écran) : les clics restent libres. La
    // variante un loup / plusieurs compte comme un événement distinct,
    // pour pouvoir écouter les deux à la suite dans l'onglet Sons.
    if (!event.startsWith("ui-") && event !== "place-house") {
      const key = opts.wolves === undefined ? event : `${event}:${opts.wolves <= 1 ? 1 : 2}`;
      const now = performance.now();
      const last = this.lastEventAt.get(key) ?? -Infinity;
      if (now - last < 900) return;
      this.lastEventAt.set(key, now);
    }
    this.resume();
    this.syncMaster();
    const soloWolf = opts.wolves !== undefined && opts.wolves <= 1;
    const severalWolves = opts.wolves !== undefined && opts.wolves > 1;

    if (opts.preview) this.previewDepth += 1;
    try {
      this.playEvent(event, soloWolf, severalWolves);
    } finally {
      if (opts.preview) this.previewDepth -= 1;
    }
  }

  private playEvent(event: TableSoundEvent, soloWolf: boolean, severalWolves: boolean): void {
    switch (event) {
      case "nightfall":
        // Les pas sont ceux, réels, des villageois qui rentrent
        // (voir updateMovement) ; la porte sonne quand ils y sont.
        // Avec l'aube, c'est le seul moment où une porte grince.
        this.sample("door", { gain: 0.5, delay: 2.3, rate: 0.92, dur: 2.8 });
        this.sample("owl", { gain: 0.5, delay: 1.9 });
        break;
      case "voyante-wake":
        // Pas de porte au réveil d'un rôle : ses pas réels et le
        // tintement de sa boule de cristal suffisent.
        this.sample("chimes", { gain: 0.4, delay: 0.5 });
        break;
      case "voyante-reveal":
        this.crystal(0, 1);
        this.sample("chimes", { gain: 0.35, delay: 0.55 });
        break;
      case "loups-wake":
        if (soloWolf) {
          // Un seul loup sort : un seul grognement, sans la couche grave
          // qui épaississait la meute.
          this.sample("growl", { gain: 0.7, rate: 0.82 });
        } else {
          this.sample("growl", { gain: 0.75, rate: 0.78 });
          this.rumble(0.1, 0.7, 1.6);
        }
        // Leurs pas lourds suivent leur marche réelle, un loup
        // comme plusieurs (voir updateMovement).
        break;
      case "loups-designate":
        this.sample("growl", { gain: 0.65, rate: 0.72 });
        // Un loup : le hurlement solitaire. Plusieurs : le chœur, comme avant.
        if (soloWolf) this.sample("wolfSingle", { gain: 0.8, delay: 0.55 });
        else this.sample("wolfHowl", { gain: 0.85, delay: 0.55 });
        break;
      case "loup-blanc-wake":
        // Seul (son cas normal) : une voix, un peu plus claire que la
        // meute. Si le Comédien l'a emprunté et sort avec lui, ils sont
        // deux : le chœur reprend.
        if (severalWolves) this.sample("wolfHowl", { gain: 0.5, rate: 1.16, dur: 4.2 });
        else this.sample("wolfSingle", { gain: 0.55, rate: 1.1, dur: 4.6 });
        break;
      case "loup-blanc-designate":
        if (severalWolves) this.sample("wolfHowl", { gain: 0.55, rate: 1.24, dur: 3.4 });
        else this.sample("wolfSingle", { gain: 0.6, rate: 1.16, dur: 3.8 });
        break;
      case "infect-wake":
        this.sample("growl", { gain: 0.85, rate: 0.6 });
        // Le Comédien-Infect sorti avec lui : un deuxième grognement,
        // décalé, pour les deux loups dehors.
        if (severalWolves) this.sample("growl", { gain: 0.55, rate: 0.68, delay: 0.35 });
        this.rumble(0, 1, 2);
        this.sample("chain", { gain: 0.22, delay: 0.7, dur: 2 });
        break;
      case "gml-wake":
        this.sample("growl", { gain: 0.9, rate: 0.55 });
        if (severalWolves) this.sample("growl", { gain: 0.6, rate: 0.62, delay: 0.3 });
        this.rumble(0, 1.1, 2.2);
        break;
      case "gml-designate":
        this.sample("growl", { gain: 0.8, rate: 0.52 });
        if (severalWolves) this.sample("growl", { gain: 0.55, rate: 0.6, delay: 0.3 });
        this.noise({ delay: 0.5, dur: 0.4, gain: 0.09, freq: 2400, freqTo: 700, q: 2 });
        break;
      case "sorciere-wake":
        this.sample("potion", { gain: 0.75, dur: 3.6 });
        this.sample("glass", { gain: 0.4, delay: 0.9 });
        break;
      case "cupidon-wake":
        this.harp(0, 0.9);
        break;
      case "cupidon-designate":
        this.sample("whoosh", { gain: 0.7 });
        this.harp(0.25, 1);
        this.tone(1318.5, { delay: 0.8, dur: 1.2, gain: 0.05 });
        break;
      case "amoureux-wake":
        this.harp(0, 0.65);
        this.sample("murmur", { gain: 0.16, delay: 0.4, dur: 2.4, lowpass: 700 });
        break;
      case "renard-wake":
        this.sniff(0.2, 0.9);
        break;
      case "renard-designate":
        this.sniff(0, 1.05);
        break;
      case "salvateur-wake":
        this.shield(0.2, 0.8);
        this.sample("bronzeBell", { gain: 0.3, delay: 0.55, dur: 2.4 });
        break;
      case "salvateur-designate":
        this.shield(0, 1);
        break;
      case "corbeau-wake":
        this.sample("crow", { gain: 0.8 });
        this.sample("crow", { gain: 0.6, delay: 0.65, rate: 0.94 });
        break;
      case "corbeau-designate":
        this.sample("crow", { gain: 0.85, rate: 1.05 });
        break;
      case "flute-wake":
        this.flutePhrase(0.15, 0.95);
        break;
      case "flute-designate":
        this.flutePhrase(0, 0.7);
        this.sample("chimes", { gain: 0.3, delay: 1.4 });
        break;
      case "charmes-wake":
        this.flutePhrase(0, 0.55);
        this.sample("murmur", { gain: 0.14, delay: 0.5, dur: 2.2, lowpass: 700 });
        break;
      case "voleur-wake":
        this.cards(0.15, 1, 7);
        break;
      case "comedien-wake":
        this.sample("gavel", { gain: 0.8 });
        this.sample("applause", { gain: 0.3, delay: 1.5, dur: 2.6 });
        break;
      case "gitane-wake":
        this.sample("chimes", { gain: 0.5 });
        this.cards(0.45, 0.8, 4);
        break;
      case "gitane-designate":
        this.sample("chimes", { gain: 0.45, rate: 1.12 });
        break;
      case "chien-loup-wake":
        // Un seul aboiement, avant le choix : le camp choisi ne s'entend pas.
        this.sample("bark", { gain: 0.55 });
        break;
      case "enfant-wake":
        this.tone(987.77, { delay: 0.15, dur: 0.9, gain: 0.05, vibrato: 3 });
        this.tone(1318.5, { delay: 0.55, dur: 1.1, gain: 0.045, vibrato: 3 });
        this.noise({ delay: 0.1, dur: 0.8, gain: 0.03, filterType: "highpass", freq: 2800 });
        break;
      case "enfant-designate":
        this.sample("chimes", { gain: 0.38, rate: 1.2 });
        break;
      case "soeurs-freres-wake":
        this.sample("murmur", { gain: 0.2, dur: 2.6, lowpass: 650 });
        break;
      case "juge-wake":
        this.knock(0.15, 1.1, 300);
        this.knock(0.5, 1.1, 300);
        break;
      case "pyromane-wake":
        this.fire(0.1, 1);
        break;
      case "dawn-peaceful":
        this.sample("rooster", { gain: 0.75 });
        // Les portes du village s'ouvrent : avec la tombée de la
        // nuit, le seul moment où une porte grince.
        this.sample("door", { gain: 0.42, delay: 0.6, dur: 2.6 });
        this.sample("churchBell", { gain: 0.6, delay: 1.1 });
        this.sample("chimes", { gain: 0.3, delay: 2 });
        break;
      case "dawn-deaths":
        this.sample("churchBell", { gain: 0.8, rate: 0.87 });
        // Les portes s'ouvrent aussi les matins de deuil, un peu
        // plus discrètement, sous la cloche grave.
        this.sample("door", { gain: 0.38, delay: 0.9, rate: 0.95, dur: 2.4 });
        this.sample("crows", { gain: 0.4, delay: 1.6, dur: 2.6 });
        this.sample("rooster", { gain: 0.4, delay: 2.6 });
        break;
      case "bear-growl":
        this.sample("growl", { gain: 0.95, rate: 0.52 });
        this.rumble(0, 1.2, 2.4);
        break;
      case "crow-card":
        this.sample("crows", { gain: 0.35, dur: 2.4 });
        break;
      case "hunter-wake":
        // Ses pas sont réels ; il ne reste que le fusil qu'on arme.
        this.knock(0.7, 1.2, 240);
        this.knock(0.92, 1.2, 330);
        break;
      case "hunter-shot":
        this.sample("rifle", { gain: 1 });
        this.sample("crows", { gain: 0.3, delay: 0.8, dur: 2 });
        break;
      case "mayor-election":
        this.sample("murmur", { gain: 0.3, dur: 3.4, lowpass: 900 });
        this.sample("drum", { gain: 0.4, delay: 0.3, dur: 3 });
        break;
      case "mayor-elected":
        this.fanfare(0, 1);
        this.sample("applause", { gain: 0.55, delay: 0.7, dur: 3.6 });
        break;
      case "mayor-succession":
        this.sample("bronzeBell", { gain: 0.55, rate: 0.9 });
        this.sample("murmur", { gain: 0.22, delay: 0.6, dur: 2.6, lowpass: 800 });
        break;
      case "debate":
        this.sample("murmur", { gain: 0.26, dur: 4.5, lowpass: 900 });
        break;
      case "vote-start":
        this.sample("drum", { gain: 0.75 });
        this.sample("murmur", { gain: 0.18, delay: 0.4, dur: 3, lowpass: 800 });
        break;
      case "vote-reveal":
        this.cards(0, 0.9, 3);
        this.sample("churchBell", { gain: 0.75, rate: 0.82, delay: 0.45 });
        break;
      case "idiot-pardon":
        this.cards(0, 1, 4);
        this.sample("chimes", { gain: 0.5, delay: 0.5 });
        this.sample("applause", { gain: 0.35, delay: 0.9, dur: 2.8 });
        break;
      case "servante-swap":
        this.cards(0, 1, 6);
        this.sample("murmur", { gain: 0.24, delay: 0.5, dur: 2.6, lowpass: 850 });
        this.sample("chimes", { gain: 0.35, delay: 1.1 });
        break;
      case "bouc":
        this.sample("goat", { gain: 0.8 });
        this.sample("sheep", { gain: 0.55, delay: 0.55 });
        break;
      case "bouc-designate":
        this.sample("goat", { gain: 0.65, rate: 1.12 });
        break;
      case "juge-second-vote":
        this.sample("gavel", { gain: 0.9 });
        this.sample("drum", { gain: 0.55, delay: 1.2, dur: 3.2 });
        break;
      case "lover-death":
        this.heartbreak(0, 1);
        break;
      case "ghost":
        this.sample("ghost", { gain: 0.3, dur: 4.2 });
        break;
      case "discussion":
        this.sample("murmur", { gain: 0.13, dur: 2, lowpass: 750 });
        break;
      case "victory-village":
        this.sample("churchBell", { gain: 0.8 });
        this.fanfare(0.7, 1.05);
        this.sample("applause", { gain: 0.7, delay: 1.2, dur: 4.6 });
        break;
      case "victory-loups":
        // Un seul loup encore en vie pour la victoire : il hurle seul.
        // Plusieurs : la meute entière, comme avant.
        if (soloWolf) {
          this.sample("wolfSingle", { gain: 0.9 });
        } else {
          this.sample("wolfPack", { gain: 0.95 });
          this.sample("growl", { gain: 0.6, rate: 0.66, delay: 1.2 });
        }
        break;
      case "victory-loup-blanc":
        if (severalWolves) this.sample("wolfHowl", { gain: 0.8, rate: 1.14 });
        else this.sample("wolfSingle", { gain: 0.85, rate: 1.08 });
        this.crystal(2.2, 0.6);
        break;
      case "victory-amoureux":
        this.harp(0, 1.1);
        this.sample("applause", { gain: 0.45, delay: 0.9, dur: 3.4 });
        break;
      case "victory-ange":
        this.harp(0, 1.1);
        this.sample("chimes", { gain: 0.55, delay: 0.7 });
        this.sample("applause", { gain: 0.4, delay: 1.3, dur: 3.2 });
        break;
      case "victory-flute":
        this.flutePhrase(0.1, 1.05, true);
        this.sample("chimes", { gain: 0.4, delay: 2.4 });
        break;
      case "victory-sectaire":
        this.rumble(0, 0.9, 3);
        this.sample("bronzeBell", { gain: 0.6, rate: 0.78, delay: 0.4 });
        this.sample("chain", { gain: 0.25, delay: 1.2, dur: 2.4 });
        break;
      case "victory-aucun":
        this.noise({ dur: 3.4, gain: 0.06, filterType: "lowpass", freq: 620, freqTo: 300 });
        this.sample("churchBell", { gain: 0.6, rate: 0.85, delay: 0.8 });
        break;
      case "ui-click":
        this.knock(0, 0.8, 460);
        break;
      case "ui-select":
        this.cards(0, 0.55, 2);
        break;
      case "ui-next":
        this.knock(0, 0.9, 340);
        break;
      case "place-house":
        this.knock(0, 1, 260);
        break;
    }
  }
}

export const tableSfx = new TableSfx();
