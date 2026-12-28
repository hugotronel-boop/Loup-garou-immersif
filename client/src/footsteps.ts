// Pas ambiants du village : les personnages ne font du bruit qu'en
// marchant vraiment. Ce module ne produit aucun son lui-même ; il
// reçoit, image après image, la vitesse réelle de chaque personnage
// de la table (village 3D comme village vectoriel de secours) et
// décide quels pas doivent s'entendre, à quel moment, de quel côté
// et à quel volume. tableSfx.ts rend ensuite ces pas avec
// l'enregistrement de gravier déjà intégré.
//
// Le pas est calé sur la distance parcourue, pas sur une boucle :
// chaque personnage accumule sa marche et pose un pied tous les
// `stepLength` (une demi-foulée du clip de marche). Il s'arrête pour
// discuter, il se tait ; il presse le pas pour rentrer chez lui, ses
// pas s'accélèrent ; un fantôme flotte, il ne pose jamais le pied.
//
// Quand tout le village se balade, entendre les pas de chacun serait
// une bouillie de gravier : un budget global borne le nombre de pas
// audibles par seconde et le volume de chacun baisse avec le nombre
// de marcheurs. Un rôle seul la nuit, en revanche, s'entend pas à
// pas, comme il se doit les yeux fermés.

export interface MovementSoundSource {
  id: string;
  /** Vitesse réelle, en unités personnage par seconde (0 = arrêté). */
  speed: number;
  /** Présence à l'écran, 0 (dans sa maison) à 1 (dehors). */
  presence: number;
  /** Forme actuellement montrée : loup-garou = pas plus lourds. */
  wolf: boolean;
  /** Fantôme : il dérive au-dessus du sol, sans pas. */
  ghost: boolean;
  /** Position stéréo, -1 (gauche) à 1 (droite). */
  pan: number;
  /** Demi-foulée en unités personnage ; défaut villageois. */
  stepLength?: number;
  /** Carrure : l'Infect, plus grand, pose un pied plus lourd. */
  weight?: number;
  /** Proximité de la caméra / du bas de l'écran, autour de 1. */
  audibility?: number;
  /** Priorité quand le budget global doit choisir (rôle éveillé…). */
  priority?: number;
}

export interface Footfall {
  id: string;
  wolf: boolean;
  pan: number;
  /** Volume relatif du pas, avant le volume général de la table. */
  gain: number;
  speed: number;
  presence: number;
  weight: number;
  /** Compteur de pas du personnage : varie l'enregistrement rendu. */
  stepIndex: number;
}

interface WalkerState {
  /** Avancement dans le pas en cours, 0 à 1. */
  phase: number;
  wasMoving: boolean;
  lastStepAt: number;
  stepIndex: number;
  /** Pas dû refusé par le budget, en réessai : compté une seule
   *  fois dans les statistiques, pas à chaque image. */
  retryingDue: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Pseudo-aléatoire stable dans [0,1), pour désynchroniser les pas
 *  sans que deux images identiques donnent deux villages différents. */
function hash01(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

/** En dessous, le personnage pivote ou se stabilise : pas de pas. */
const MIN_SPEED = 0.075;
/** En dessous, il est dans sa maison : pas de pas. */
const MIN_PRESENCE = 0.06;
/** Demi-foulée du villageois (foulée mesurée du clip / 2). */
const DEFAULT_STEP_LENGTH = 0.224;
/** Même au retour pressé, un même personnage ne mitraille pas. */
const MIN_STEP_INTERVAL_MS = 165;
/** Budget global : le village entier reste une rumeur de gravier. */
const MAX_FOOTFALLS_PER_SECOND = 8.5;
const MAX_BURST = 3;
const MIN_GLOBAL_INTERVAL_MS = 48;
/** Une image perdue (onglet caché, projecteur qui hoquette) ne doit
 *  jamais se rattraper en rafale de pas. */
const MAX_DT_SECONDS = 0.12;

export class FootstepScheduler {
  private walkers = new Map<string, WalkerState>();
  private lastUpdateAt: number | null = null;
  private budget = MAX_BURST;
  private lastEmittedAt = -Infinity;
  private emittedCount = 0;
  private droppedCount = 0;

  /** Oublie tout : table refermée, sons coupés, ambiance arrêtée. */
  reset(): void {
    this.walkers.clear();
    this.lastUpdateAt = null;
    this.budget = MAX_BURST;
    this.lastEmittedAt = -Infinity;
  }

  stats(): { emitted: number; dropped: number; walkers: number } {
    return {
      emitted: this.emittedCount,
      dropped: this.droppedCount,
      walkers: this.walkers.size,
    };
  }

  /**
   * Avance tous les marcheurs jusqu'à `nowMs` et rend les pas à
   * jouer maintenant. À appeler à chaque image (3D) ou à cadence
   * régulière (village vectoriel) avec l'état complet du village.
   */
  update(sources: readonly MovementSoundSource[], nowMs: number): Footfall[] {
    const dt =
      this.lastUpdateAt === null
        ? 0
        : clamp((nowMs - this.lastUpdateAt) / 1000, 0, MAX_DT_SECONDS);
    this.lastUpdateAt = nowMs;
    this.budget = Math.min(
      MAX_BURST,
      this.budget + dt * MAX_FOOTFALLS_PER_SECOND,
    );

    const seen = new Set<string>();
    const moving = sources.filter(
      (s) =>
        !s.ghost &&
        Number.isFinite(s.speed) &&
        s.speed > MIN_SPEED &&
        s.presence > MIN_PRESENCE,
    );
    // Plus il y a de marcheurs, plus chaque pas se fait discret :
    // la rumeur du village monte, jamais le volume d'un seul pied.
    const densityGain = 1 / Math.sqrt(1 + Math.max(0, moving.length - 1) * 0.5);

    interface Due {
      source: MovementSoundSource;
      state: WalkerState;
    }
    const due: Due[] = [];

    for (const source of sources) {
      seen.add(source.id);
      let state = this.walkers.get(source.id);
      if (!state) {
        state = {
          phase: hash01(source.id),
          wasMoving: false,
          lastStepAt: -Infinity,
          stepIndex: 0,
          retryingDue: false,
        };
        this.walkers.set(source.id, state);
      }
      const isMoving =
        !source.ghost && source.speed > MIN_SPEED && source.presence > MIN_PRESENCE;
      if (!isMoving) {
        // Arrêté, en discussion ou rentré : le prochain départ
        // reposera un pied presque tout de suite, pas après une
        // demi-foulée de silence.
        state.wasMoving = false;
        state.retryingDue = false;
        continue;
      }
      if (!state.wasMoving) {
        state.wasMoving = true;
        state.phase = Math.max(state.phase, 0.58 + hash01(`${source.id}:depart`) * 0.22);
      }
      const stepLength = Math.max(0.08, source.stepLength ?? DEFAULT_STEP_LENGTH);
      state.phase += (source.speed * dt) / stepLength;
      if (state.phase >= 1) {
        if (nowMs - state.lastStepAt >= MIN_STEP_INTERVAL_MS) {
          due.push({ source, state });
          // Au retour pressé, plusieurs pas peuvent tenir dans une
          // image : on en joue un, le reste est absorbé par le
          // plafond de cadence plutôt que rattrapé en rafale.
          state.phase %= 1;
        } else {
          state.phase = 1;
        }
      }
    }

    // Personnage disparu de la table (nouvelle partie, surface
    // refermée) : son pas ne doit pas ressurgir plus tard.
    for (const id of [...this.walkers.keys()]) {
      if (!seen.has(id)) this.walkers.delete(id);
    }

    // Quand le budget doit choisir : d'abord les personnages qui
    // comptent (rôle éveillé, retour de nuit), puis ceux qu'on n'a
    // pas entendus depuis le plus longtemps, pour que la rumeur
    // tourne dans tout le village au lieu de coller à un seul pied.
    due.sort((a, b) => {
      const priority = (b.source.priority ?? 1) - (a.source.priority ?? 1);
      if (priority !== 0) return priority;
      const recency = a.state.lastStepAt - b.state.lastStepAt;
      if (recency !== 0) return recency;
      return (b.source.audibility ?? 1) - (a.source.audibility ?? 1);
    });

    const footfalls: Footfall[] = [];
    for (const { source, state } of due) {
      if (this.budget < 1 || nowMs - this.lastEmittedAt < MIN_GLOBAL_INTERVAL_MS) {
        if (!state.retryingDue) this.droppedCount += 1;
        state.retryingDue = true;
        // Pas dû mais refusé par le budget / l'intervalle global :
        // sa phase n'est pas consommée, il réessaiera à l'image
        // suivante — comme le plafond de cadence par personnage
        // (MIN_STEP_INTERVAL_MS) ci-dessus. Le tri par priorité et
        // ancienneté, le budget (MAX_BURST) et l'intervalle global
        // continuent de borner la sortie : les réessais ne partent
        // ni en rafale synchronisée ni au-delà du budget.
        state.phase = 1;
        continue;
      }
      this.budget -= 1;
      this.lastEmittedAt = nowMs;
      state.retryingDue = false;
      state.lastStepAt = nowMs;
      state.stepIndex += 1;
      this.emittedCount += 1;

      const weight = clamp(source.weight ?? 1, 0.7, 1.45);
      const speedGain = clamp(0.62 + source.speed * 0.25, 0.62, 0.95);
      const presenceGain = Math.sqrt(clamp(source.presence, 0, 1));
      const audibility = clamp(source.audibility ?? 1, 0.55, 1.3);
      const base = source.wolf ? 0.25 : 0.19;
      footfalls.push({
        id: source.id,
        wolf: source.wolf,
        pan: clamp(source.pan, -0.85, 0.85),
        gain: base * speedGain * presenceGain * densityGain * audibility * weight,
        speed: source.speed,
        presence: source.presence,
        weight,
        stepIndex: state.stepIndex,
      });
    }
    return footfalls;
  }
}
