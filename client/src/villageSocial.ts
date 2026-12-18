// Interactions entre personnages du village sur la table.
//
// Demande de Hugo, 2026-12-18 : « faut pas qu'ils se traverse eux non
// plus et si il peuvent avoir des interaction. Genre si il se croise
// il discute (tu met une bulles) mais genre ils discutent 2sec. »
//
// Ce module est le chef d'orchestre social de la scène 3D :
//   - avant chaque image, il photographie les personnages présents,
//     repère les croisements du jour (deux villageois qui se croisent,
//     ou l'un qui passe près d'un autre arrêté), et lance une courte
//     discussion : ils se font face, s'arrêtent, une bulle paraît
//     au-dessus de chacun pendant exactement 2 secondes, puis ils
//     repartent chacun de leur côté ;
//   - après chaque image, il sépare les corps qui se recouvriraient
//     encore, en douceur et sans téléportation, pour qu'aucun
//     personnage — villageois, loup, rôle éveillé ou rentrant chez
//     lui au pas pressé — ne traverse jamais un autre.
//
// L'évitement en marche (dévier, ralentir, laisser passer) vit dans
// characters3d.ts, qui reçoit ici la photographie des voisins et, le
// cas échéant, le partenaire de discussion. La nuit, aucun bavardage :
// les rôles éveillés et les loups s'évitent, sans s'arrêter, et rien
// dans ces interactions ne révèle un rôle — le jour, les vivants sont
// dehors sous forme humaine et les morts dérivent en fantômes : un
// fantôme ne discute pas, ne bloque personne et traverse les vivants
// sans être séparé d'eux ; la nuit, seuls les personnages déjà
// visibles sont concernés.

export interface SocialPoint {
  x: number;
  z: number;
}

/** Photographie d'un personnage au début d'une image. */
export interface PeerSnapshot {
  id: string;
  index: number;
  position: SocialPoint;
  velocity: SocialPoint;
  /** Rayon du corps, en unités monde. */
  radius: number;
  /** Échelle monde d'une unité personnage à sa profondeur. */
  unitScale: number;
  presence: number;
  visible: boolean;
  wolf: boolean;
  awake: boolean;
  /** Fantôme d'un mort le jour : traverse tout, ne gêne personne. */
  ghost: boolean;
  chatting: boolean;
  /** Plus c'est haut, plus les autres lui laissent le passage. */
  priority: number;
  /** Vitesse en unités personnage / seconde. */
  speed: number;
  heading: number;
}

export type ChatPhase = "approach" | "talking";

/** Ce qu'un personnage doit savoir de sa discussion en cours. */
export interface ChatContext {
  partner: PeerSnapshot;
  phase: ChatPhase;
}

/** Une discussion dont les bulles sont affichées. */
export interface ChatPair {
  aId: string;
  bId: string;
}

/**
 * Le contrat minimal d'un personnage pour le directeur social.
 * VillageCharacter (characters3d.ts) l'implémente ; le module reste
 * ainsi testable seul, sans Three ni DOM.
 */
export interface SocialAgent {
  readonly characterIndex: number;
  readonly position: SocialPoint;
  readonly velocity: SocialPoint;
  readonly presenceValue: number;
  readonly goalVisible: boolean;
  readonly goalAwake: boolean;
  readonly goalWolf: boolean;
  readonly goalGhost: boolean;
  readonly isWolfShown: boolean;
  readonly isGhostShown: boolean;
  readonly speedValue: number;
  readonly headingValue: number;
  readonly unitScaleValue: number;
  readonly peerRadiusWorld: number;
  readonly socialPriority: number;
  setSocialContext(peers: readonly PeerSnapshot[], chat: ChatContext | null): void;
  /** Petit déplacement imposé (séparation des corps), borné par l'appelant. */
  nudge(dx: number, dz: number, dt: number): void;
}

interface ActiveChat {
  aId: string;
  bId: string;
  phase: ChatPhase;
  phaseStartedAt: number;
  talkingEndsAt: number | null;
}

const CHAT_TALK_SECONDS = 2;
const CHAT_APPROACH_TIMEOUT = 1.8;
const CHAT_TRIGGER_DISTANCE = 1.35; // unités personnage, centres à centres
const CHAT_MIN_TRIGGER_DISTANCE = 0.5;
const CHAT_PAIR_COOLDOWN = 30;
const CHAT_PERSON_COOLDOWN = 6;
const CHAT_CANCEL_PAIR_COOLDOWN = 6;
const CHAT_CANCEL_PERSON_COOLDOWN = 1.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const pairKeyOf = (aId: string, bId: string) => (aId < bId ? `${aId}\u0000${bId}` : `${bId}\u0000${aId}`);

/** Distance centres à centres, en unités personnage (échelle moyenne). */
function normalizedDistance(a: PeerSnapshot, b: PeerSnapshot): number {
  const scale = Math.max(0.001, (a.unitScale + b.unitScale) / 2);
  return Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z) / scale;
}

function headingErrorToward(from: PeerSnapshot, to: PeerSnapshot): number {
  const desired = Math.atan2(to.position.x - from.position.x, to.position.z - from.position.z);
  return Math.abs(angleDelta(from.heading, desired));
}

/** Peut-il bavarder ? Le jour seulement, dehors, sous forme humaine. */
function canChat(s: PeerSnapshot): boolean {
  return s.presence > 0.75 && s.visible && !s.awake && !s.wolf && !s.ghost;
}

export class VillageSocialDirector {
  /** Horloge sociale : avance comme le mouvement (dt plafonné), pour
      que les 2 secondes de discussion durent 2 secondes de scène,
      même sur un projecteur à cadence irrégulière. */
  private time = 0;
  private readonly active = new Map<string, ActiveChat>();
  private readonly pairCooldownUntil = new Map<string, number>();
  private readonly personCooldownUntil = new Map<string, number>();

  /**
   * Avant l'image : transitions des discussions, repérage des
   * croisements, et distribution du contexte social à chacun.
   * Renvoie les discussions en phase « bulles affichées ».
   */
  prepare(
    entries: ReadonlyMap<string, SocialAgent>,
    rawDt: number,
    reducedMotion: boolean,
  ): ChatPair[] {
    const dt = clamp(rawDt, 0, 0.05);
    this.time += dt;

    const snapshots = new Map<string, PeerSnapshot>();
    for (const [id, agent] of entries) {
      snapshots.set(id, {
        id,
        index: agent.characterIndex,
        position: { x: agent.position.x, z: agent.position.z },
        velocity: { x: agent.velocity.x, z: agent.velocity.z },
        radius: agent.peerRadiusWorld,
        unitScale: Math.max(0.001, agent.unitScaleValue),
        presence: agent.presenceValue,
        visible: agent.goalVisible,
        wolf: agent.isWolfShown || agent.goalWolf,
        awake: agent.goalAwake,
        ghost: agent.isGhostShown || agent.goalGhost,
        chatting: false,
        priority: agent.socialPriority,
        speed: agent.speedValue,
        heading: agent.headingValue,
      });
    }

    this.advanceActiveChats(snapshots);
    if (!reducedMotion) this.detectCrossings(snapshots);

    const activeById = new Map<string, ActiveChat>();
    for (const chat of this.active.values()) {
      activeById.set(chat.aId, chat);
      activeById.set(chat.bId, chat);
    }
    for (const snapshot of snapshots.values()) {
      if (activeById.has(snapshot.id)) {
        snapshot.chatting = true;
        snapshot.priority = Math.max(snapshot.priority, 4);
      }
    }

    const peers = [...snapshots.values()];
    for (const [id, agent] of entries) {
      const chat = activeById.get(id);
      const partner = chat ? snapshots.get(chat.aId === id ? chat.bId : chat.aId) : undefined;
      agent.setSocialContext(
        peers,
        chat && partner ? { partner, phase: chat.phase } : null,
      );
    }

    return [...this.active.values()]
      .filter((chat) => chat.phase === "talking")
      .map((chat) => ({ aId: chat.aId, bId: chat.bId }));
  }

  /**
   * Après l'image : aucun corps n'en traverse un autre. Les
   * recouvrements restants (destination partagée, sortie de maison
   * sur un voisin, groupe serré devant une maison désignée) se
   * résorbent en quelques images, le personnage le moins prioritaire
   * cédant le plus de terrain — un loup ou un rôle éveillé en pleine
   * nuit n'est presque pas dévié par un villageois de balade, et deux
   * personnages en discussion restent plantés face à face.
   */
  resolve(entries: ReadonlyMap<string, SocialAgent>, rawDt: number, reducedMotion = false) {
    const dt = clamp(rawDt, 0, 0.05);
    // Les fantômes sont exclus de la séparation : ils traversent les
    // vivants, et les vivants les traversent, sans correction.
    const agents = [...entries.values()].filter(
      (a) => a.presenceValue > 0.06 && !a.isGhostShown && !a.goalGhost,
    );
    for (let iteration = 0; iteration < 3; iteration++) {
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i];
        if (!a) continue;
        for (let j = i + 1; j < agents.length; j++) {
          const b = agents[j];
          if (!b) continue;
          const pairScale = Math.max(0.001, (a.unitScaleValue + b.unitScaleValue) / 2);
          const minDist = a.peerRadiusWorld + b.peerRadiusWorld + 0.035 * pairScale;
          let dx = b.position.x - a.position.x;
          let dz = b.position.z - a.position.z;
          let dist = Math.hypot(dx, dz);
          if (dist >= minDist) continue;
          if (dist < 0.16 * pairScale) {
            // Centres presque confondus : pousser de côté, jamais dans
            // le sens de la marche — sinon la correction suivante
            // pousserait dans l'autre sens et ils se traverseraient.
            const avgHeading = (a.headingValue + b.headingValue) / 2;
            let nx = Math.cos(avgHeading);
            let nz = -Math.sin(avgHeading);
            if (nx * dx + nz * dz < 0) {
              nx = -nx;
              nz = -nz;
            }
            dx = nx * Math.max(dist, 0.001);
            dz = nz * Math.max(dist, 0.001);
            dist = Math.max(dist, 0.001);
          }
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z);
          if (overlap <= 0) continue;
          const weightA = 1 / Math.pow(Math.max(0.25, a.socialPriority), 1.5);
          const weightB = 1 / Math.pow(Math.max(0.25, b.socialPriority), 1.5);
          const totalWeight = weightA + weightB;
          // Correction douce et bornée : un recouvrement profond
          // (apparition sur un voisin) se résorbe en glissant, sans
          // saut visible ; un frôlement ordinaire est corrigé tout de
          // suite. Le plafond suit la vitesse pour tenir tête au pas
          // pressé du retour à la maison.
          // En mouvement réduit, chacun est reposé à destination à
          // chaque image : la séparation doit être entière tout de
          // suite, sinon elle repart de zéro à l'image suivante.
          const cap = reducedMotion
            ? overlap
            : ((0.85 + Math.max(a.speedValue, b.speedValue) * 0.55) * dt + 0.008) * pairScale;
          const factor = reducedMotion ? 1 : 0.72;
          const moveA = Math.min(overlap * (weightA / totalWeight) * factor, cap);
          const moveB = Math.min(overlap * (weightB / totalWeight) * factor, cap);
          a.nudge(-nx * moveA, -nz * moveA, dt);
          b.nudge(nx * moveB, nz * moveB, dt);
        }
      }
    }
  }

  /* ---------------------------------------------------- discussions */

  private endChat(
    key: string,
    chat: ActiveChat,
    pairCooldown: number,
    personCooldown: number,
  ) {
    this.active.delete(key);
    this.pairCooldownUntil.set(key, this.time + pairCooldown);
    this.personCooldownUntil.set(chat.aId, this.time + personCooldown);
    this.personCooldownUntil.set(chat.bId, this.time + personCooldown);
  }

  private advanceActiveChats(snapshots: Map<string, PeerSnapshot>) {
    for (const [key, chat] of [...this.active]) {
      const a = snapshots.get(chat.aId);
      const b = snapshots.get(chat.bId);
      if (!a || !b || !canChat(a) || !canChat(b)) {
        // La nuit tombe, un rôle se réveille, quelqu'un rentre : la
        // discussion s'interrompt, sans bulle orpheline.
        this.endChat(key, chat, CHAT_CANCEL_PAIR_COOLDOWN, CHAT_CANCEL_PERSON_COOLDOWN);
        continue;
      }
      const dist = normalizedDistance(a, b);
      if (chat.phase === "talking") {
        if (dist > 1.65 || (chat.talkingEndsAt !== null && this.time >= chat.talkingEndsAt)) {
          this.endChat(key, chat, CHAT_PAIR_COOLDOWN, CHAT_PERSON_COOLDOWN);
        }
        continue;
      }
      // Phase d'approche : ils ralentissent et se font face ; les
      // bulles et les 2 secondes ne commencent qu'une fois plantés
      // l'un devant l'autre.
      const settled =
        dist >= 0.6 &&
        dist <= 1.08 &&
        a.speed < 0.17 &&
        b.speed < 0.17 &&
        headingErrorToward(a, b) < 0.7 &&
        headingErrorToward(b, a) < 0.7;
      const timedOut = this.time - chat.phaseStartedAt >= CHAT_APPROACH_TIMEOUT;
      if (settled || (timedOut && dist < 1.3 && a.speed < 0.3 && b.speed < 0.3)) {
        chat.phase = "talking";
        chat.phaseStartedAt = this.time;
        chat.talkingEndsAt = this.time + CHAT_TALK_SECONDS;
      } else if (timedOut || dist > 1.8) {
        this.endChat(key, chat, CHAT_CANCEL_PAIR_COOLDOWN, CHAT_CANCEL_PERSON_COOLDOWN);
      }
    }
  }

  private detectCrossings(snapshots: Map<string, PeerSnapshot>) {
    const eligible = [...snapshots.values()].filter(canChat);
    if (eligible.length < 2) return;
    // Pas toute la place en discussion à la fois : une paire pour
    // cinq villageois dehors, quatre au maximum — le reste continue
    // sa balade en s'évitant.
    const cap = clamp(Math.floor(eligible.length / 5), 1, 4);
    if (this.active.size >= cap) return;

    const busy = new Set<string>();
    for (const chat of this.active.values()) {
      busy.add(chat.aId);
      busy.add(chat.bId);
    }

    interface Candidate {
      a: PeerSnapshot;
      b: PeerSnapshot;
      score: number;
    }
    const candidates: Candidate[] = [];
    for (let i = 0; i < eligible.length; i++) {
      const a = eligible[i];
      if (!a || busy.has(a.id)) continue;
      if ((this.personCooldownUntil.get(a.id) ?? 0) > this.time) continue;
      for (let j = i + 1; j < eligible.length; j++) {
        const b = eligible[j];
        if (!b || busy.has(b.id)) continue;
        if ((this.personCooldownUntil.get(b.id) ?? 0) > this.time) continue;
        if ((this.pairCooldownUntil.get(pairKeyOf(a.id, b.id)) ?? 0) > this.time) continue;

        const pairScale = Math.max(0.001, (a.unitScale + b.unitScale) / 2);
        const relX = (b.position.x - a.position.x) / pairScale;
        const relZ = (b.position.z - a.position.z) / pairScale;
        const dist = Math.hypot(relX, relZ);
        if (dist < CHAT_MIN_TRIGGER_DISTANCE || dist > CHAT_TRIGGER_DISTANCE) continue;

        const relVelX = (b.velocity.x - a.velocity.x) / pairScale;
        const relVelZ = (b.velocity.z - a.velocity.z) / pairScale;
        const closing = -(relX * relVelX + relZ * relVelZ) / dist;
        if (closing < 0.16) continue;

        // Point de rapprochement maximal si chacun continue tout
        // droit : ils se « croisent » vraiment, ils ne font pas que
        // passer au loin l'un de l'autre.
        const relVel2 = relVelX * relVelX + relVelZ * relVelZ;
        const tClosest =
          relVel2 > 0.0001
            ? clamp(-(relX * relVelX + relZ * relVelZ) / relVel2, 0, 1)
            : 0;
        const closest = Math.hypot(relX + relVelX * tClosest, relZ + relVelZ * tClosest);
        // Seuil assez large pour que l'évitement, qui a déjà commencé
        // à dévier, ne masque pas la rencontre : passer à moins d'un
        // corps l'un de l'autre, c'est se croiser.
        if (closest > 0.8) continue;

        const minSpeed = Math.min(a.speed, b.speed);
        const maxSpeed = Math.max(a.speed, b.speed);
        let crossing = false;
        if (minSpeed > 0.16) {
          const dot =
            (a.velocity.x * b.velocity.x + a.velocity.z * b.velocity.z) /
            Math.max(0.0001, Math.hypot(a.velocity.x, a.velocity.z) * Math.hypot(b.velocity.x, b.velocity.z));
          crossing = dot < 0.45; // pas un dépassement dans le même sens
        }
        const passingStationary = maxSpeed > 0.3 && minSpeed <= 0.16;
        if (!crossing && !passingStationary) continue;

        candidates.push({ a, b, score: dist - closing * 0.12 + closest * 0.25 });
      }
    }

    candidates.sort((x, y) => x.score - y.score);
    for (const candidate of candidates) {
      if (this.active.size >= cap) break;
      if (busy.has(candidate.a.id) || busy.has(candidate.b.id)) continue;
      const key = pairKeyOf(candidate.a.id, candidate.b.id);
      this.active.set(key, {
        aId: candidate.a.id,
        bId: candidate.b.id,
        phase: "approach",
        phaseStartedAt: this.time,
        talkingEndsAt: null,
      });
      busy.add(candidate.a.id);
      busy.add(candidate.b.id);
    }

    // Ménage occasionnel des délais expirés, pour les longues parties.
    if (this.pairCooldownUntil.size > 400) {
      for (const [key, until] of this.pairCooldownUntil) {
        if (until <= this.time) this.pairCooldownUntil.delete(key);
      }
    }
    if (this.personCooldownUntil.size > 400) {
      for (const [id, until] of this.personCooldownUntil) {
        if (until <= this.time) this.personCooldownUntil.delete(id);
      }
    }
  }
}
