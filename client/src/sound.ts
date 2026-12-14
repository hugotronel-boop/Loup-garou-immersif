// Ambience engine: everything is synthesized with WebAudio, no audio files.
// Loops (vent, nuit, forêt, village) are filtered-noise beds with slow LFOs;
// one-shots (cloche, hurlement, tintement) are small oscillator phrases.
// Every control is explicit: nothing ever starts without the narrator.

export type AmbienceId = "vent" | "nuit" | "foret" | "village" | "mystere";

/** Gain maître historique : 100 % du curseur de volume = ce niveau, pour
 *  que qui ne touche à rien n'entende aucun changement. */
const MASTER_GAIN_AT_FULL = 0.9;

/** Le volume choisi vit sur l'appareil (comme le code d'écran collectif),
 *  jamais dans l'état de partie : il suit le narrateur d'une partie à
 *  l'autre et survit au rechargement. */
const VOLUME_KEY = "lg-ambience-volume";
let memoryVolume: number | null = null;

function readStoredVolume(): number {
  if (memoryVolume !== null) return memoryVolume;
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) return Math.min(100, Math.max(0, parsed));
  } catch {
    // Private mode: the in-memory copy below still covers this session.
  }
  return 100;
}

function writeStoredVolume(percent: number): void {
  memoryVolume = percent;
  try {
    window.localStorage.setItem(VOLUME_KEY, String(percent));
  } catch {
    // Private mode: the in-memory copy above still covers this session.
  }
}

interface LoopNodes {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  extra: OscillatorNode[];
}

class AmbienceEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Bus des sons ponctuels (cloche, hurlement, tintement) : « Tout
   *  arrêter » le coupe d'un coup, y compris les coups déjà programmés
   *  (le second coup de cloche), puis un bus neuf prend le relais pour
   *  les sons suivants. */
  private oneShotBus: GainNode | null = null;
  private loops = new Map<AmbienceId, LoopNodes>();
  private visibilityHooked = false;
  /** Volume des ambiances en pourcentage (0–100), lu une fois sur
   *  l'appareil puis tenu à jour par setVolume. */
  private volumePercent = readStoredVolume();

  private resumeCtx() {
    if (!this.ctx) return;
    // « interrupted » est l'état iOS après un verrouillage d'écran ou
    // un appel : sans reprise explicite, les boucles restent muettes
    // alors que l'écran les dit en cours. Un échec de déblocage ne
    // doit jamais remonter en erreur ni bloquer la partie.
    const state = this.ctx.state as string;
    if (state === "suspended" || state === "interrupted") {
      void this.ctx.resume().catch(() => {
        // Le prochain geste du narrateur réessaiera.
      });
    }
  }

  private ensureCtx(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = (MASTER_GAIN_AT_FULL * this.volumePercent) / 100;
      this.master.connect(this.ctx.destination);
      this.oneShotBus = this.ctx.createGain();
      this.oneShotBus.connect(this.master);
      if (!this.visibilityHooked) {
        this.visibilityHooked = true;
        // Retour de verrouillage / d'arrière-plan : si des boucles
        // tournaient, on relance le contexte pour qu'elles reprennent
        // au lieu de rester muettes sous un bouton « En cours ».
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible" && this.loops.size > 0) {
            this.resumeCtx();
          }
        });
      }
    }
    this.resumeCtx();
    return this.ctx;
  }

  /** Le bus où brancher un son ponctuel, ou null sans contexte. */
  private bus(): GainNode | null {
    if (!this.ensureCtx() || !this.oneShotBus) return null;
    return this.oneShotBus;
  }

  private noiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // Pinkish noise: white noise smoothed by a one-pole low-pass.
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  isPlaying(id: AmbienceId): boolean {
    return this.loops.has(id);
  }

  /** Les boucles réellement en cours, pour resynchroniser l'écran des
   *  sons quand il se remonte (changement de partie, retour à
   *  l'accueil puis réouverture) : le moteur, lui, ne s'arrête pas. */
  playingIds(): AmbienceId[] {
    return [...this.loops.keys()];
  }

  /** Volume actuel des ambiances, en pourcentage (100 = niveau d'origine). */
  getVolume(): number {
    return this.volumePercent;
  }

  /**
   * Règle le gain maître en direct : les boucles en cours et les sons
   * ponctuels (cloche, hurlement, tintement — tout passe par le maître)
   * suivent sans redémarrer ni s'arrêter. À 0 les boucles tournent en
   * silence, toujours « En cours » ; remonter le volume les rend audibles
   * telles quelles. Ne crée jamais le contexte audio : bouger le curseur
   * ne démarre aucun son. Le choix est mémorisé sur l'appareil.
   */
  setVolume(percent: number): number {
    const clamped = Math.min(100, Math.max(0, Math.round(percent)));
    this.volumePercent = clamped;
    writeStoredVolume(clamped);
    if (this.ctx && this.master) {
      // Petite rampe plutôt qu'un saut : pas de clic dans les boucles.
      this.master.gain.setTargetAtTime(
        (MASTER_GAIN_AT_FULL * clamped) / 100,
        this.ctx.currentTime,
        0.03,
      );
    }
    return clamped;
  }

  toggle(id: AmbienceId): boolean {
    if (this.loops.has(id)) {
      this.stopLoop(id);
      return false;
    }
    this.startLoop(id);
    return this.loops.has(id);
  }

  startLoop(id: AmbienceId) {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master || this.loops.has(id)) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(ctx);
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const extra: OscillatorNode[] = [];

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);

    const config: Record<AmbienceId, { freq: number; level: number; lfoRate: number; lfoDepth: number }> = {
      vent: { freq: 480, level: 0.16, lfoRate: 0.09, lfoDepth: 260 },
      nuit: { freq: 300, level: 0.07, lfoRate: 0.05, lfoDepth: 90 },
      foret: { freq: 620, level: 0.11, lfoRate: 0.13, lfoDepth: 300 },
      village: { freq: 900, level: 0.05, lfoRate: 0.07, lfoDepth: 200 },
      mystere: { freq: 220, level: 0.09, lfoRate: 0.04, lfoDepth: 60 },
    };
    const cfg = config[id];
    filter.frequency.value = cfg.freq;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = cfg.lfoRate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = cfg.lfoDepth;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
    extra.push(lfo);

    if (id === "mystere") {
      // A slow, quiet drone under the noise for the Voyante / night mood.
      const drone = ctx.createOscillator();
      drone.type = "sine";
      drone.frequency.value = 110;
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.25;
      drone.connect(droneGain);
      droneGain.connect(gain);
      drone.start();
      extra.push(drone);
    }

    gain.gain.linearRampToValueAtTime(cfg.level, ctx.currentTime + 1.6);
    source.start();
    this.loops.set(id, { source, filter, gain, extra });
  }

  stopLoop(id: AmbienceId) {
    const ctx = this.ctx;
    const nodes = this.loops.get(id);
    if (!ctx || !nodes) return;
    this.loops.delete(id);
    nodes.gain.gain.cancelScheduledValues(ctx.currentTime);
    nodes.gain.gain.setValueAtTime(nodes.gain.gain.value, ctx.currentTime);
    nodes.gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8);
    const stopAt = ctx.currentTime + 0.9;
    try {
      nodes.source.stop(stopAt);
      nodes.extra.forEach((o) => o.stop(stopAt));
    } catch {
      // already stopped
    }
    // Débrancher la chaîne une fois la source terminée : sans cela,
    // chaque démarrage/arrêt laisse filtre et gain accrochés au graphe.
    nodes.source.onended = () => {
      try {
        nodes.source.disconnect();
        nodes.filter.disconnect();
        nodes.gain.disconnect();
        nodes.extra.forEach((o) => o.disconnect());
      } catch {
        // déjà débranché
      }
    };
  }

  stopAll() {
    [...this.loops.keys()].forEach((id) => this.stopLoop(id));
    // Couper aussi les sons ponctuels en cours ou déjà programmés
    // (second coup de cloche…) : l'ancien bus est mis à zéro puis
    // débranché, un bus neuf sert aux prochains sons.
    const ctx = this.ctx;
    if (ctx && this.master && this.oneShotBus) {
      const old = this.oneShotBus;
      old.gain.cancelScheduledValues(ctx.currentTime);
      old.gain.setValueAtTime(old.gain.value, ctx.currentTime);
      old.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.15);
      window.setTimeout(() => {
        try {
          old.disconnect();
        } catch {
          // déjà débranché
        }
      }, 400);
      this.oneShotBus = ctx.createGain();
      this.oneShotBus.connect(this.master);
    }
  }

  /** Church bell: two detuned partials with a long decay. */
  bell(times = 2) {
    const ctx = this.ensureCtx();
    const bus = this.bus();
    if (!ctx || !bus) return;
    for (let i = 0; i < times; i++) {
      const t0 = ctx.currentTime + i * 1.4;
      [196, 294, 392].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = freq;
        const g = ctx.createGain();
        const peak = idx === 0 ? 0.22 : 0.08;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(peak, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
        osc.connect(g);
        g.connect(bus);
        osc.start(t0);
        osc.stop(t0 + 2.8);
      });
    }
  }

  /** Wolf howl: a sine glissando with vibrato, distant and quiet. */
  howl() {
    const ctx = this.ensureCtx();
    const bus = this.bus();
    if (!ctx || !bus) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(520, t0);
    osc.frequency.linearRampToValueAtTime(760, t0 + 0.7);
    osc.frequency.setValueAtTime(760, t0 + 1.1);
    osc.frequency.linearRampToValueAtTime(430, t0 + 2.1);
    const vib = ctx.createOscillator();
    vib.frequency.value = 6;
    const vibGain = ctx.createGain();
    vibGain.gain.value = 9;
    vib.connect(vibGain);
    vibGain.connect(osc.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.07, t0 + 0.5);
    g.gain.setValueAtTime(0.07, t0 + 1.4);
    g.gain.linearRampToValueAtTime(0, t0 + 2.2);
    osc.connect(g);
    g.connect(bus);
    osc.start(t0);
    vib.start(t0);
    osc.stop(t0 + 2.3);
    vib.stop(t0 + 2.3);
  }

  /** Small chime for the Voyante's vision. */
  chime() {
    const ctx = this.ensureCtx();
    const bus = this.bus();
    if (!ctx || !bus) return;
    const t0 = ctx.currentTime;
    [880, 1174, 1568].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const g = ctx.createGain();
      const start = t0 + i * 0.16;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.06, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 1.6);
      osc.connect(g);
      g.connect(bus);
      osc.start(start);
      osc.stop(start + 1.8);
    });
  }
}

export const ambience = new AmbienceEngine();

export const AMBIENCES: { id: AmbienceId; label: string }[] = [
  { id: "vent", label: "Vent nocturne" },
  { id: "nuit", label: "Nuit profonde" },
  { id: "foret", label: "Forêt" },
  { id: "village", label: "Village le jour" },
  { id: "mystere", label: "Mystère" },
];
