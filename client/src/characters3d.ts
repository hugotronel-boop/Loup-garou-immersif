// Personnages du village 3D : des modèles déjà riggés et animés par
// des professionnels, intégrés le 2026-12-18 à la demande de Hugo
// (« Oui, intègre des personnages animés prêts », après autorisation
// explicite des modèles téléchargés). La marche procédurale maison
// ne paraissait pas naturelle ; on prend donc l'ensemble personnage
// + squelette + animations, et on l'habille aux couleurs de
// Thiercelieux.
//
// Source (CC0, domaine public, aucune attribution requise —
// licence conservée dans assets/models/) : KayKit « Character
// Pack: Adventurers » 1.0, par Kay Lousberg. Cinq personnages
// (Barbare, Chevalier, Mage, Rogue, Rogue encapuchonné), armes et
// boucliers retirés, teinte par villageois. Seuls les clips
// Unarmed_Idle et Walking_A sont conservés dans les .glb livrés
// (le pack en compte 76 ; les fichiers passent de 3,6 Mo à
// ~0,33 Mo).
//
// Les loups ne sont plus des loups quadrupèdes : Hugo a demandé
// le 2026-12-18 de vrais loups-garous, différents selon le rôle
// (« le loup blanc en blanc, le père des loups en gris et
// l'infect plus grand »). Le loup-garou est donc bipède, bâti sur
// le Barbare KayKit — le plus massif des cinq, même squelette et
// même marche professionnelle, donc les pieds suivent toujours —
// tête humaine et cape retirées, tête de loup (museau, crocs,
// oreilles), crinière, griffes aux mains et aux pieds et queue
// accrochées aux os. Chaque rôle a son pelage et sa carrure :
// Loup-Garou brun, Grand Méchant Loup noir aux yeux rouges,
// Infect Père des Loups gris et nettement plus grand, Loup-Garou
// Blanc blanc aux yeux bleus.
//
// Le contrôleur (déplacement, présence, métamorphose, lanterne) est
// celui d'avant : il déplace la racine le long de son cap, à vitesse
// lissée et freinage progressif. La nouveauté : la cadence du clip
// de marche est calée sur la vitesse réelle et la foulée mesurée du
// modèle (distance parcourue par cycle, mesurée sur les os des
// pieds du clip), donc les pieds ne patinent pas, et l'attente et
// la marche se fondent l'une dans l'autre selon la vitesse.
//
// Depuis le 2026-12-18, le cap ne vise plus la destination en ligne
// droite : le village transmet l'emprise au sol de ses objets
// (maisons, puits, étals, réverbères, arbres, mare, rochers) et le
// personnage suit un itinéraire qui les contourne (villagePath.ts),
// avec en plus une poussée hors des objets à chaque pas — il ne
// marche ni ne se tient jamais dans un objet des lieux.
//
// Même jour, suite logique : les morts ne se baladent plus le jour
// sous leur forme de vivant (demande de Hugo : « quand un personnage
// est mort faut plus voir son personnage se balader la journée. À
// moins que... si imaginons on fait un fantôme à la place qui se
// déplace »). À la place, un fantôme translucide dérive lentement
// dans le village le jour — forme générique, jamais le rôle ni le
// loup du mort — flotte au-dessus du sol, traverse objets et vivants
// sans les gêner ni discuter, et s'efface à la tombée de la nuit.
// Le Chasseur mort qui tire reste l'exception : il sort en humain
// pour son dernier tir, puis redevient fantôme.
//
// Même jour, suite logique : les personnages ne se traversent plus
// entre eux non plus. Le directeur social (villageSocial.ts) leur
// transmet la photographie de leurs voisins ; chacun dévie et
// ralentit pour laisser passer, et le directeur sépare en douceur
// les corps qui se recouvriraient encore. Le jour, deux villageois
// qui se croisent s'arrêtent face à face et discutent 2 secondes,
// bulle au-dessus de la tête, avant de repartir.
//
// Repères : le personnage regarde vers +Z, Y le haut, au sol à y=0,
// en « unités personnage » (villageois haut d'environ 1,24) ; le
// groupe est mis à l'échelle par le village. Pendant le chargement
// des modèles (ou s'il échoue), une figurine simple tient la place :
// la partie ne dépend jamais du réseau ni des fichiers 3D.

import * as THREE from "three";
import { negativeCacheExpired } from "./saveQueue";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import {
findVillagePath,
projectOutOfObstacles,
segmentClear,
type VillageObstacle,
} from "./villagePath";
import type { ChatContext, PeerSnapshot } from "./villageSocial";
import { disposeOwnedObject } from "./dispose3d";
import { mergeStaticMeshes } from "./mergeStatic";
import barbarianUrl from "./assets/models/barbarian.glb";
import knightUrl from "./assets/models/knight.glb";
import mageUrl from "./assets/models/mage.glb";
import rogueUrl from "./assets/models/rogue.glb";
import rogueHoodedUrl from "./assets/models/rogue_hooded.glb";

export interface CharacterTextures {
  cloth?: THREE.Texture;
  wood?: THREE.Texture;
  foliage?: THREE.Texture;
  glow?: THREE.Texture;
}

export interface CharacterGoal {
  /** Destination, en coordonnées monde du village (au sol). */
  target: THREE.Vector3;
  /** Sa porte : d'où il sort, où il rentre. */
  home: THREE.Vector3;
  visible: boolean;
  wolf: boolean;
  /** Quel loup-garou il est, quand il sort sous cette forme. */
  wolfKind: WolfKind | null;
  awake: boolean;
  /** Mort le jour : il dérive en fantôme, jamais sous sa forme de vivant. */
  ghost: boolean;
}

export interface CharacterContext {
  /** Échelle monde d'une unité personnage au centre du village. */
  baseScale: number;
  center: THREE.Vector3;
  reducedMotion: boolean;
  /** Emprises au sol des objets du village, à ne jamais traverser. */
  obstacles: VillageObstacle[];
  /** Change quand les objets bougent (placement, redimensionnement). */
  obstaclesVersion: number;
}

export interface CharacterFrame extends CharacterContext {
  dt: number;
  time: number;
  cameraPosition: THREE.Vector3;
  refDistance: number;
  /** 0 le jour, 1 la nuit : allume la lanterne du personnage éveillé. */
  lampGlow: number;
}

/* ------------------------------------------------------ les modèles */

// Foulée mesurée sur le clip (distance au sol par cycle complet,
// en unités du modèle, lue sur la trajectoire des pieds pendant
// l'appui) : KayKit Walking_A ≈ 0,80 en 1,067 s. C'est ce calage
// qui empêche les pieds de patiner quand le contrôleur avance la
// racine. Le loup-garou marche sur le même clip que les
// villageois : sa foulée suit son échelle (voir pose).
const HUMAN = {
  cruise: 0.62, // vitesse de promenade, unités personnage / seconde
  modelScale: 0.56, // modèle KayKit (haut de ~2,2) → ~1,24 unité
  stride: 0.8 * 0.56, // distance par cycle de marche, unités personnage
  walkDuration: 1.067,
  height: 1.24,
};
const GHOST = {
  cruise: 0.42, // dérive lente, plus lente que la balade des vivants
  height: 1.24,
};
const WOLF = {
  cruise: 0.74, // il rôde plus vite qu'un villageois ne se promène
  modelScale: HUMAN.modelScale,
  stride: HUMAN.stride,
  walkDuration: HUMAN.walkDuration,
  height: 1.34, // jusqu'au bout des oreilles, avant l'échelle du rôle
};

/** Les quatre loups de Thiercelieux, chacun sous sa forme de
    loup-garou : pelage, yeux, taille et carrure propres. L'Infect
    Père des Loups est gris ET le plus grand de la meute, comme
    demandé ; le Loup Blanc est blanc ; le Grand Méchant Loup,
    noir et plus massif qu'un simple Loup-Garou brun. */
export type WolfKind =
  | "loup_garou"
  | "grand_mechant_loup"
  | "infect_pere_des_loups"
  | "loup_blanc";

interface WolfKindSpec {
  fur: string;
  furLight: string;
  furDark: string;
  eye: string;
  /** Échelle générale, par rapport au villageois. */
  scale: number;
  /** Largeur d'épaules, en plus de l'échelle. */
  width: number;
  /** Épaisseur du corps (elle allonge aussi la foulée). */
  depth: number;
  /** Lueur du pelage dans la nuit : le blanc doit rester blanc
      sous la lumière bleue de la table, pas gris comme l'Infect. */
  glow: number;
  /** Crinière, oreilles, griffes et queue, en multiplicateurs. */
  mane: number;
  ear: number;
  claw: number;
  tail: number;
}

const WOLF_KINDS: Record<WolfKind, WolfKindSpec> = {
  loup_garou: {
    fur: "#8a6a48",
    furLight: "#c2a37c",
    furDark: "#4d3826",
    eye: "#ffb84d",
    glow: 0.07,
    scale: 1.08,
    width: 1.06,
    depth: 1.03,
    mane: 1,
    ear: 1,
    claw: 1,
    tail: 1,
  },
  grand_mechant_loup: {
    fur: "#3a3d47",
    furLight: "#666c7a",
    furDark: "#1e1f26",
    eye: "#ff5040",
    glow: 0.05,
    scale: 1.16,
    width: 1.18,
    depth: 1.1,
    mane: 1.25,
    ear: 1.08,
    claw: 1.3,
    tail: 1.05,
  },
  infect_pere_des_loups: {
    fur: "#a7aeb8",
    furLight: "#dde2e8",
    furDark: "#666e79",
    eye: "#ffd34d",
    glow: 0.1,
    scale: 1.28,
    width: 1.3,
    depth: 1.16,
    mane: 1.4,
    ear: 1.12,
    claw: 1.45,
    tail: 1.15,
  },
  loup_blanc: {
    fur: "#f7f8f3",
    furLight: "#ffffff",
    furDark: "#d4d9e0",
    eye: "#8fd4ff",
    glow: 0.32,
    scale: 1.11,
    width: 0.97,
    depth: 0.98,
    mane: 1.1,
    ear: 1.22,
    claw: 1.1,
    tail: 1.2,
  },
};

const wolfSpec = (kind: WolfKind | null): WolfKindSpec =>
  WOLF_KINDS[kind ?? "loup_garou"];

// Rentrer chez soi entre deux rôles de la nuit n'est pas une
// promenade : à la vitesse de balade, traverser le village prenait
// couramment une dizaine de secondes — le rôle éveillé se tient
// près de la maison désignée, souvent à l'autre bout du village —
// et la nuit s'enlisait entre chaque rôle (Hugo, 2026-12-18 :
// « quand on passe en phase où ils doivent rentrer chez eux entre
// chaque rôle, ça aille plus vite parce que là c'est long »). Le
// retour se fait donc au pas pressé, et d'autant plus pressé que
// la porte est loin : la vitesse de retour est calculée sur la
// distance à parcourir pour que le temps vide entre deux rôles
// dure à peu près toujours le même temps court, demi-tour,
// accélération, freinage et effacement à la porte compris. La
// cadence du clip suit la vitesse réelle (voir pose), donc les
// pieds ne patinent pas : il presse simplement le pas. La sortie
// des rôles et la balade du jour gardent leur allure calme.
const RETURN_HOME_HURRY = 2.4; // plancher, même pour une porte proche
const RETURN_HOME_HURRY_MAX = 5.0; // plafond, même à l'autre bout du village
const RETURN_HOME_SECONDS = 2.2; // durée de traversée visée, en secondes

const HUMAN_MODEL_URLS = [mageUrl, rogueHoodedUrl, knightUrl, rogueUrl, barbarianUrl];
/** Teintes de cape par villageois, appliquées en voile sur la texture. */
const TINT_COLORS = ["#7a4a8c", "#3f6d8e", "#8c4a4a", "#4a7a52", "#b07a35", "#54608c", "#8c6a3f", "#6d8c3f", "#9c5468", "#3f8c84"];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
/** Lissage exponentiel exact : le même résultat quelle que soit la cadence d'images. */
const damp = (current: number, target: number, lambda: number, dt: number) =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));
function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
function hash01(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}
const pick = (palette: string[], index: number, fallback: string) =>
  palette[((index % palette.length) + palette.length) % palette.length] ?? fallback;

/* ------------------------------------------- chargement des modèles */

interface LoadedModel {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const modelCache = new Map<string, Promise<LoadedModel | null>>();
/** Échecs de chargement et leur date : un échec transitoire ne rend
 *  pas le modèle définitivement absent — passé ~30 s, le prochain
 *  usage retente ; avant, le négatif est réutilisé (pas de tempête
 *  de refetch, pas de boucle de reprise autonome). */
const modelFailedAt = new Map<string, number>();
const gltfLoader = new GLTFLoader();

function loadModel(url: string): Promise<LoadedModel | null> {
  let pending = modelCache.get(url);
  if (pending) {
    const failedAt = modelFailedAt.get(url);
    if (negativeCacheExpired(failedAt, Date.now())) {
      modelCache.delete(url);
      modelFailedAt.delete(url);
      pending = undefined;
    }
  }
  if (!pending) {
    pending = gltfLoader
      .loadAsync(url)
      .then((gltf) => ({ scene: gltf.scene, animations: gltf.animations }))
      .catch(() => {
        modelFailedAt.set(url, Date.now());
        return null;
      });
    modelCache.set(url, pending);
  }
  return pending;
}

/** Charge tous les modèles dès l'ouverture de la table. */
export function preloadVillageCharacters() {
  for (const url of HUMAN_MODEL_URLS) void loadModel(url);
}

/* ---------------------------------------------------------- un rig */

interface Rig {
  group: THREE.Group;
  placeholder: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  idle: THREE.AnimationAction | null;
  walk: THREE.AnimationAction | null;
  feet: THREE.Object3D[];
  ready: boolean;
  /** Géométries du modèle GLTF cloné, partagées avec le cache et les
   *  autres clones : jamais disposées avec le rig. */
  sharedGeometries: Set<THREE.BufferGeometry>;
  /** Rig retiré avant la fin du chargement : le modèle tardif ne doit
   *  pas s'ajouter à un groupe détaché. */
  disposed: boolean;
}

/** Libère ce qu'un rig possède en propre (figurine, matériaux clonés,
 *  pièces du loup accrochées aux os) sans toucher aux géométries du
 *  modèle partagé. */
function disposeRig(rig: Rig): void {
  rig.disposed = true;
  rig.mixer?.stopAllAction();
  disposeOwnedObject(rig.group, rig.sharedGeometries, new Set());
}

function placeholderMaterial(
  color: THREE.ColorRepresentation,
  tex?: THREE.Texture,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.92 });
  if (tex) mat.map = tex;
  return mat;
}

/** Pelage du rôle, à peine varié d'un simple Loup-Garou à l'autre
    pour que la meute ne soit pas faite de clones — sans jamais
    approcher le blanc, le gris ou le noir des loups spéciaux. */
function wolfFurColor(kind: WolfKind | null, index: number): THREE.Color {
  const color = new THREE.Color(wolfSpec(kind).fur);
  if ((kind ?? "loup_garou") === "loup_garou") {
    color.offsetHSL(0, 0, (hash01(index * 19 + 5) - 0.5) * 0.055);
  }
  return color;
}

/** Figurine d'attente, le temps que le modèle arrive. Le
    loup-garou y est déjà bipède, au pelage et à la taille de son
    rôle : on reconnaît qui sort avant même le chargement. */
// Exporté pour les mesures de fluidité (comptage des maillages).
export function buildPlaceholder(
  wolf: boolean,
  index: number,
  tex: CharacterTextures,
  wolfKind: WolfKind | null = null,
): THREE.Group {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    return mesh;
  };
  if (wolf) {
    const spec = wolfSpec(wolfKind);
    const fur = placeholderMaterial(wolfFurColor(wolfKind, index), tex.foliage);
    const light = placeholderMaterial(spec.furLight);
    const dark = placeholderMaterial(spec.furDark);
    group.scale.set(spec.scale * spec.width, spec.scale, spec.scale * spec.depth);
    for (const sx of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.085, 0.07, 0.52, 8), fur, sx * 0.12, 0.27, 0);
      const foot = add(new THREE.SphereGeometry(0.1, 10, 8), dark, sx * 0.12, 0.05, 0.07);
      foot.scale.set(0.9, 0.5, 1.5);
      const arm = add(new THREE.CylinderGeometry(0.075, 0.06, 0.58, 8), fur, sx * 0.36, 0.76, 0);
      arm.rotation.z = sx * 0.32;
      add(new THREE.SphereGeometry(0.09, 10, 8), dark, sx * 0.45, 0.48, 0.02);
      const ear = add(
        new THREE.ConeGeometry(0.07, 0.24 * spec.ear, 7),
        fur,
        sx * 0.13,
        1.3,
        -0.01,
      );
      ear.rotation.z = -sx * 0.25;
      ear.scale.z = 0.55;
    }
    const torso = add(new THREE.SphereGeometry(1, 12, 10), fur, 0, 0.78, 0);
    torso.scale.set(0.31, 0.4, 0.24);
    const chest = add(new THREE.SphereGeometry(1, 12, 10), light, 0, 0.8, 0.15);
    chest.scale.set(0.2, 0.3, 0.13);
    const cloth = add(new THREE.CylinderGeometry(0.27, 0.34, 0.24, 10), dark, 0, 0.5, 0);
    cloth.scale.z = 0.8;
    const head = add(new THREE.SphereGeometry(0.22, 12, 10), fur, 0, 1.14, 0.01);
    head.scale.set(0.95, 0.92, 1);
    const muzzle = add(new THREE.SphereGeometry(1, 12, 9), light, 0, 1.06, 0.2);
    muzzle.scale.set(0.13, 0.1, 0.2);
    add(new THREE.SphereGeometry(0.045, 8, 7), dark, 0, 1.11, 0.38);
    const tail = add(new THREE.ConeGeometry(0.1, 0.52 * spec.tail, 8), fur, 0, 0.42, -0.34);
    tail.rotation.x = 2.25;
  } else {
    const cloak = placeholderMaterial(pick(TINT_COLORS, index, "#7a4a8c"), tex.cloth);
    const skin = placeholderMaterial("#e8c39a");
    add(new THREE.ConeGeometry(0.34, 1.02, 12), cloak, 0, 0.51, 0);
    add(new THREE.SphereGeometry(0.19, 14, 11), skin, 0, 1.08, 0);
    add(new THREE.ConeGeometry(0.21, 0.34, 12), cloak, 0, 1.3, -0.02);
  }
  mergeCharacterParts(group);
  return group;
}

// Noms tels que GLTFLoader les livre (les points des noms d'os
// d'origine, « foot.l », sont retirés au chargement). Le
// loup-garou marche sur le même squelette que les villageois.
const FOOT_NAMES_HUMAN = ["footl", "footr"];

/* ---------------------------------------------- le loup-garou
   Bâti sur le Barbare KayKit : tête humaine, chapeau et cape
   retirés, le reste du corps repeint en pelage, et les traits du
   loup accrochés aux os — tête, crinière, griffes, queue. Tout
   suit donc l'animation professionnelle, pieds compris. */

let furTexture: THREE.CanvasTexture | null = null;

/** Pelage peint au pinceau : fond clair neutre strié de mèches,
    teinté ensuite par la couleur du rôle (blanc, gris, brun…). */
function makeFurTexture(): THREE.CanvasTexture {
  if (furTexture) return furTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const g = canvas.getContext("2d");
  if (g) {
    g.fillStyle = "#d8d8d8";
    g.fillRect(0, 0, 256, 256);
    g.lineCap = "round";
    for (let i = 0; i < 900; i++) {
      const x = hash01(i * 3 + 1) * 256;
      const y = hash01(i * 3 + 2) * 256;
      const len = 14 + hash01(i * 7 + 3) * 30;
      const drift = (hash01(i * 11 + 4) - 0.5) * 7;
      g.strokeStyle =
        hash01(i * 13 + 5) > 0.45 ? "rgba(70,70,70,0.35)" : "rgba(255,255,255,0.4)";
      g.lineWidth = 1 + hash01(i * 17 + 6) * 2.2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + drift, y + len);
      g.stroke();
    }
  }
  furTexture = new THREE.CanvasTexture(canvas);
  furTexture.colorSpace = THREE.SRGBColorSpace;
  furTexture.wrapS = THREE.RepeatWrapping;
  furTexture.wrapT = THREE.RepeatWrapping;
  furTexture.repeat.set(2, 2);
  return furTexture;
}

interface WerewolfMaterials {
  fur: THREE.MeshStandardMaterial;
  light: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  eye: THREE.MeshStandardMaterial;
  fang: THREE.MeshStandardMaterial;
  nose: THREE.MeshStandardMaterial;
  innerEar: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
}

// Exporté pour les mesures de fluidité (comptage des maillages).
export function werewolfMaterials(kind: WolfKind | null, index: number): WerewolfMaterials {
  const spec = wolfSpec(kind);
  const tex = makeFurTexture();
  const furMat = (color: THREE.ColorRepresentation) =>
    new THREE.MeshStandardMaterial({
      color,
      map: tex,
      roughness: 0.96,
      metalness: 0,
      flatShading: true,
      emissive: new THREE.Color(color),
      emissiveIntensity: spec.glow,
    });
  return {
    fur: furMat(wolfFurColor(kind, index)),
    light: furMat(spec.furLight),
    dark: furMat(spec.furDark),
    eye: new THREE.MeshStandardMaterial({
      color: spec.eye,
      emissive: new THREE.Color(spec.eye),
      emissiveIntensity: 1.7,
      roughness: 0.35,
    }),
    fang: new THREE.MeshStandardMaterial({ color: "#f6efdc", roughness: 0.45 }),
    nose: new THREE.MeshStandardMaterial({ color: "#1d2029", roughness: 0.55 }),
    innerEar: furMat(new THREE.Color(spec.furLight).lerp(new THREE.Color("#b57a72"), 0.45)),
    cloth: new THREE.MeshStandardMaterial({
      color: "#4a3423",
      roughness: 0.95,
      flatShading: true,
      side: THREE.DoubleSide,
    }),
  };
}

/** Accroche un groupe à un os, en le plaçant d'abord dans le
    repère du modèle au repos (position et orientation telles
    qu'on les voit sur le personnage debout, bras en croix) :
    l'animation emporte ensuite la pièce avec l'os, sans qu'on
    ait à deviner l'orientation locale de chaque os. */
function attachToBone(
  root: THREE.Group,
  boneName: string,
  object: THREE.Group,
  position: [number, number, number],
  rotation: [number, number, number] = [0, 0, 0],
) {
  const bone = root.getObjectByName(boneName);
  if (!bone) return;
  root.updateMatrixWorld(true);
  const boneInModel = new THREE.Matrix4()
    .copy(root.matrixWorld)
    .invert()
    .multiply(bone.matrixWorld);
  const desired = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(1, 1, 1),
  );
  const local = boneInModel.invert().multiply(desired);
  local.decompose(object.position, object.quaternion, object.scale);
  bone.add(object);
}

/** Fusionne les pièces statiques d'un groupe de personnage
    (habillage du loup accroché à un os, fantôme, figurine
    d'attente) par matériau, comme le décor des maisons
    (mergeStatic.ts) : mêmes triangles, mêmes matériaux, mêmes
    positions — seul le nombre d'appels de dessin chute (l'habillage
    d'un loup-garou comptait 76 maillages, le fantôme 16). Le
    frustum culling reste coupé comme sur les pièces d'origine (le
    groupe suit un os ou flotte, la caméra voit tout le village) et
    l'ordre de rendu est reposé sur les maillages fusionnés
    (fantôme translucide). */
function mergeCharacterParts(group: THREE.Group, renderOrder = 0): void {
  mergeStaticMeshes(group);
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.frustumCulled = false;
      obj.renderOrder = renderOrder;
    }
  });
}

type PartAdder = (
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts?: {
    rx?: number;
    ry?: number;
    rz?: number;
    sx?: number;
    sy?: number;
    sz?: number;
  },
) => THREE.Mesh;

function partAdder(parent: THREE.Group): PartAdder {
  return (geo, mat, x, y, z, opts = {}) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0);
    mesh.scale.set(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
}

/** Tête de loup, crinière, griffes et queue du loup-garou, aux
    mesures du modèle KayKit (tête d'origine retirée : l'os
    « head » est à y ≈ 1,24, le devant du personnage vers +Z). */
// Exporté pour les mesures de fluidité (comptage des maillages).
export function dressWerewolf(
  root: THREE.Group,
  kind: WolfKind | null,
  _index: number,
  mats: WerewolfMaterials,
) {
  const spec = wolfSpec(kind);

  /* ---- la tête, accrochée à l'os head ---- */
  const head = new THREE.Group();
  const addHead = partAdder(head);
  // Crinière derrière le crâne et joues en pointe.
  addHead(new THREE.SphereGeometry(0.34, 12, 10), mats.dark, 0, 0.38, -0.18, {
    sx: 1.02 * spec.mane,
    sy: 1.05 * spec.mane,
    sz: 0.68,
  });
  for (const sx of [-1, 1]) {
    addHead(new THREE.ConeGeometry(0.17, 0.52, 8), mats.fur, sx * 0.32, 0.24, -0.04, {
      rz: sx * 0.75,
      sz: 0.55,
    });
    addHead(new THREE.ConeGeometry(0.12, 0.4, 8), mats.dark, sx * 0.3, 0.44, -0.2, {
      rz: sx * 0.55,
      rx: -0.35,
      sz: 0.55,
    });
  }
  // Crâne et museau.
  addHead(new THREE.SphereGeometry(0.34, 14, 11), mats.fur, 0, 0.42, 0.02, {
    sx: 0.92,
    sy: 0.88,
    sz: 1,
  });
  addHead(new THREE.SphereGeometry(0.3, 12, 10), mats.light, 0, 0.31, 0.38, {
    sx: 0.6,
    sy: 0.48,
    sz: 1.38,
  });
  // Mâchoire et bouche sombre entre les deux.
  addHead(new THREE.SphereGeometry(0.28, 12, 9), mats.light, 0, 0.15, 0.3, {
    sx: 0.52,
    sy: 0.34,
    sz: 1.02,
  });
  addHead(new THREE.BoxGeometry(0.24, 0.045, 0.4), mats.nose, 0, 0.225, 0.42);
  // Truffe.
  addHead(new THREE.SphereGeometry(0.1, 10, 8), mats.nose, 0, 0.4, 0.74, {
    sx: 1.05,
    sy: 0.78,
    sz: 0.8,
  });
  // Crocs du haut et du bas, dents entre eux.
  for (const sx of [-1, 1]) {
    addHead(new THREE.ConeGeometry(0.036, 0.18, 7), mats.fang, sx * 0.125, 0.18, 0.56, {
      rx: Math.PI,
    });
    addHead(new THREE.ConeGeometry(0.03, 0.12, 7), mats.fang, sx * 0.155, 0.2, 0.46);
    addHead(new THREE.ConeGeometry(0.022, 0.09, 6), mats.fang, sx * 0.06, 0.2, 0.6, {
      rx: Math.PI,
    });
  }
  // Yeux luisants sous des arcades froncées.
  for (const sx of [-1, 1]) {
    addHead(new THREE.SphereGeometry(0.056, 10, 8), mats.eye, sx * 0.16, 0.52, 0.3, {
      sz: 0.7,
    });
    addHead(new THREE.BoxGeometry(0.17, 0.055, 0.07), mats.dark, sx * 0.17, 0.615, 0.3, {
      rz: -sx * 0.42,
      ry: sx * 0.25,
    });
  }
  // Oreilles dressées, intérieur plus clair.
  for (const sx of [-1, 1]) {
    addHead(
      new THREE.ConeGeometry(0.16, 0.56 * spec.ear, 8),
      mats.fur,
      sx * 0.25,
      0.84,
      -0.02,
      { rz: -sx * 0.27, sz: 0.55 },
    );
    addHead(
      new THREE.ConeGeometry(0.095, 0.38 * spec.ear, 7),
      mats.innerEar,
      sx * 0.245,
      0.82,
      0.045,
      { rz: -sx * 0.27, sz: 0.4 },
    );
  }
  // Touffe entre les oreilles.
  addHead(new THREE.ConeGeometry(0.11, 0.3, 7), mats.dark, 0, 0.74, -0.1, {
    rx: -0.45,
    sz: 0.6,
  });
  mergeCharacterParts(head);
  attachToBone(root, "head", head, [0, 1.241, 0]);

  /* ---- crinière, poitrail et dos, accrochés au torse ---- */
  const chest = new THREE.Group();
  const addChest = partAdder(chest);
  const ruff = addChest(
    new THREE.TorusGeometry(0.33, 0.17 * spec.mane, 9, 16),
    mats.dark,
    0,
    0.3,
    -0.02,
    { rx: Math.PI / 2.15 },
  );
  ruff.scale.set(1.22, 0.95, 1);
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    addChest(
      new THREE.ConeGeometry(0.09, 0.34 * spec.mane, 7),
      mats.fur,
      Math.sin(angle) * 0.4,
      0.16,
      Math.cos(angle) * 0.32 - 0.02,
      { rx: Math.PI + Math.cos(angle) * 0.55, rz: -Math.sin(angle) * 0.55, sz: 0.6 },
    );
  }
  // Poitrail clair.
  addChest(new THREE.SphereGeometry(1, 12, 10), mats.light, 0, -0.02, 0.26, {
    sx: 0.27,
    sy: 0.36,
    sz: 0.14,
  });
  // Échine hérissée le long du dos.
  for (let i = 0; i < 4; i++) {
    addChest(
      new THREE.ConeGeometry(0.1, 0.3 * spec.mane, 7),
      mats.dark,
      0,
      0.34 - i * 0.2,
      -0.34,
      { rx: -0.85, sz: 0.55 },
    );
  }
  mergeCharacterParts(chest);
  attachToBone(root, "chest", chest, [0, 0.972, 0]);

  /* ---- pagne déchiré et queue, accrochés au bassin ---- */
  const hips = new THREE.Group();
  const addHips = partAdder(hips);
  addHips(new THREE.CylinderGeometry(0.37, 0.47, 0.36, 12, 1, true), mats.cloth, 0, 0.1, 0, {
    sz: 0.82,
  });
  const belt = addHips(new THREE.TorusGeometry(0.38, 0.05, 8, 16), mats.nose, 0, 0.28, 0, {
    rx: Math.PI / 2,
  });
  belt.scale.set(1.05, 0.85, 1);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + 0.2;
    addHips(
      new THREE.ConeGeometry(0.09, 0.2, 6),
      mats.cloth,
      Math.sin(angle) * 0.44,
      -0.13,
      Math.cos(angle) * 0.37,
      { rx: Math.PI + Math.cos(angle) * 0.3, rz: -Math.sin(angle) * 0.3, sz: 0.5 },
    );
  }
  // Queue touffue qui descend derrière lui, bout clair.
  const tail = new THREE.Group();
  const addTail = partAdder(tail);
  addTail(new THREE.SphereGeometry(0.16, 10, 8), mats.fur, 0, 0.06, -0.36, { sz: 1.5 });
  addTail(new THREE.SphereGeometry(0.19, 10, 8), mats.fur, 0, -0.04, -0.56, { sz: 1.45 });
  addTail(new THREE.SphereGeometry(0.16, 10, 8), mats.dark, 0, -0.18, -0.72, { sz: 1.4 });
  addTail(new THREE.ConeGeometry(0.13, 0.34, 8), mats.light, 0, -0.3, -0.86, {
    rx: 2.4,
    sz: 0.8,
  });
  tail.scale.set(1, spec.tail, spec.tail);
  hips.add(tail);
  mergeCharacterParts(hips);
  attachToBone(root, "hips", hips, [0, 0.406, 0]);

  /* ---- pattes avant : touffes aux épaules et griffes aux mains ---- */
  for (const sx of [-1, 1]) {
    const side = sx > 0 ? "l" : "r";
    const shoulder = new THREE.Group();
    const addShoulder = partAdder(shoulder);
    addShoulder(new THREE.SphereGeometry(0.2, 10, 8), mats.dark, 0, 0.02, -0.04, {
      sx: 1.1 * spec.mane,
      sy: 1.15 * spec.mane,
      sz: 1.05,
    });
    addShoulder(new THREE.ConeGeometry(0.1, 0.3, 7), mats.fur, sx * 0.08, -0.16, -0.1, {
      rx: Math.PI - 0.4,
      rz: sx * 0.35,
      sz: 0.6,
    });
    mergeCharacterParts(shoulder);
    attachToBone(root, `upperarm${side}`, shoulder, [sx * 0.42, 1.16, 0]);

    const paw = new THREE.Group();
    const addPaw = partAdder(paw);
    addPaw(new THREE.SphereGeometry(0.135, 10, 8), mats.fur, 0, 0, 0, {
      sx: 1.3,
      sy: 0.88,
      sz: 1.08,
    });
    for (const dz of [-0.095, -0.032, 0.032, 0.095]) {
      addPaw(
        new THREE.ConeGeometry(0.033, 0.21 * spec.claw, 7),
        mats.fang,
        sx * 0.19,
        -0.045,
        dz,
        { rz: sx * 1.85 },
      );
    }
    mergeCharacterParts(paw);
    attachToBone(root, `hand${side}`, paw, [sx * 0.9, 1.106, 0]);

    /* ---- griffes aux pieds, touffe au mollet ---- */
    const foot = new THREE.Group();
    const addFoot = partAdder(foot);
    for (const dx of [-0.075, 0, 0.075]) {
      addFoot(
        new THREE.ConeGeometry(0.032, 0.17 * spec.claw, 7),
        mats.fang,
        dx,
        -0.015,
        0.09,
        { rx: 1.85 },
      );
    }
    mergeCharacterParts(foot);
    attachToBone(root, `foot${side}`, foot, [sx * 0.17, 0.07, 0.22]);

    const calf = new THREE.Group();
    const addCalf = partAdder(calf);
    addCalf(new THREE.ConeGeometry(0.11, 0.34, 7), mats.dark, 0, -0.05, -0.05, {
      rx: Math.PI - 0.5,
      sz: 0.6,
    });
    mergeCharacterParts(calf);
    attachToBone(root, `lowerleg${side}`, calf, [sx * 0.17, 0.3, -0.1]);
  }
}

/**
 * Prépare un personnage : figurine d'attente tout de suite, modèle
 * animé dès qu'il est chargé. Chaque villageois prend un modèle
 * KayKit selon son rang et une teinte propre ; le loup-garou est
 * bâti sur le Barbare, repeint au pelage de son rôle et à sa
 * carrure, tête de loup, crinière, griffes et queue accrochées
 * aux os (voir dressWerewolf).
 */
function buildRig(
  wolf: boolean,
  index: number,
  tex: CharacterTextures,
  seed: number,
  wolfKind: WolfKind | null = null,
): Rig {
  const group = new THREE.Group();
  const placeholder = buildPlaceholder(wolf, index, tex, wolfKind);
  group.add(placeholder);
  const rig: Rig = {
    group,
    placeholder,
    mixer: null,
    idle: null,
    walk: null,
    feet: [],
    ready: false,
    sharedGeometries: new Set(),
    disposed: false,
  };

  const url = wolf
    ? barbarianUrl
    : (HUMAN_MODEL_URLS[index % HUMAN_MODEL_URLS.length] ?? mageUrl);
  void loadModel(url).then((model) => {
    if (!model || rig.disposed) return; // la figurine reste, la partie continue
    const root = cloneSkinned(model.scene) as THREE.Group;
    // Géométries du clone = celles du cache, partagées : relevées
    // avant l'ajout des pièces propres du loup (dressWerewolf).
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) rig.sharedGeometries.add(obj.geometry);
    });
    const spec = wolfSpec(wolfKind);
    if (wolf) {
      root.scale.set(
        WOLF.modelScale * spec.scale * spec.width,
        WOLF.modelScale * spec.scale,
        WOLF.modelScale * spec.scale * spec.depth,
      );
    } else {
      root.scale.setScalar(HUMAN.modelScale);
    }

    const tint = new THREE.Color(pick(TINT_COLORS, index, "#7a4a8c"));
    const mats = wolf ? werewolfMaterials(wolfKind, index) : null;
    // Un seul clone teinté par matériau d'origine et par rig : les
    // 7-8 maillages du modèle partagent le même matériau KayKit, le
    // cloner par maillage ne changeait rien au rendu.
    const tintedBySource = new Map<string, THREE.MeshStandardMaterial>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        // Pas d'ombre de la carte d'ombre sur les personnages : ses
        // bords scintillaient sur les silhouettes en mouvement. Un
        // disque d'ombre douce au sol les ancre (voir VillageCharacter).
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
        if (wolf && mats) {
          // La tête humaine, le chapeau et la cape du Barbare
          // disparaissent : la tête de loup prend leur place, et
          // tout le corps devient pelage.
          if (
            obj.name === "Barbarian_Head" ||
            obj.name === "Barbarian_Hat" ||
            obj.name === "Barbarian_Cape"
          ) {
            obj.visible = false;
          }
          obj.material = mats.fur;
          return;
        }
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        const cloned = materials.map((mat) => {
          let copy = tintedBySource.get(mat.uuid);
          if (!copy) {
            copy = mat.clone() as THREE.MeshStandardMaterial;
            copy.roughness = 0.92;
            copy.metalness = 0;
            // Voile de couleur sur la texture peinte du modèle :
            // assez pour distinguer les villageois, sans teinter la
            // peau jusqu'à l'absurde.
            copy.color.copy(new THREE.Color("#ffffff").lerp(tint, 0.34));
            tintedBySource.set(mat.uuid, copy);
          }
          return copy;
        });
        obj.material = Array.isArray(obj.material) ? cloned : (cloned[0] ?? obj.material);
      }
    });
    if (wolf && mats) dressWerewolf(root, wolfKind, index, mats);

    const mixer = new THREE.AnimationMixer(root);
    const clip = (name: string) => model.animations.find((a) => a.name === name) ?? null;
    const idleClip = clip("Unarmed_Idle");
    const walkClip = clip("Walking_A");
    if (idleClip) {
      rig.idle = mixer.clipAction(idleClip);
      rig.idle.time = hash01(seed * 7 + index) * idleClip.duration;
      rig.idle.play();
    }
    if (walkClip) {
      rig.walk = mixer.clipAction(walkClip);
      rig.walk.time = hash01(seed * 13 + index) * walkClip.duration;
      rig.walk.setEffectiveWeight(0);
      rig.walk.play();
    }
    rig.mixer = mixer;
    rig.feet = FOOT_NAMES_HUMAN.map((name) => root.getObjectByName(name)).filter(
      (obj): obj is THREE.Object3D => obj !== undefined,
    );
    mixer.update(0);
    group.add(root);
    placeholder.visible = false;
    rig.ready = true;
  });

  return rig;
}

/** Lanterne du personnage éveillé, pendue à son côté. */
function buildLantern(tex: CharacterTextures): {
  group: THREE.Group;
  paneMat: THREE.MeshStandardMaterial;
  glowMat: THREE.SpriteMaterial;
} {
  const group = new THREE.Group();
  const frame = placeholderMaterial("#3a2c18", tex.wood);
  const paneMat = new THREE.MeshStandardMaterial({
    color: "#ffd98a",
    emissive: new THREE.Color("#ffb84d"),
    emissiveIntensity: 0,
    roughness: 0.4,
  });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
    return mesh;
  };
  add(new THREE.BoxGeometry(0.15, 0.025, 0.15), frame, -0.02);
  add(new THREE.BoxGeometry(0.15, 0.025, 0.15), frame, -0.22);
  const pane = add(new THREE.BoxGeometry(0.12, 0.18, 0.12), paneMat, -0.12);
  const cap = add(new THREE.ConeGeometry(0.13, 0.09, 4), frame, 0.03);
  cap.rotation.y = Math.PI / 4;
  const handle = add(new THREE.TorusGeometry(0.05, 0.011, 8, 18), frame, 0.1);
  handle.rotation.x = 0.2;
  const glowMat = new THREE.SpriteMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  if (tex.glow) glowMat.map = tex.glow;
  const glow = new THREE.Sprite(glowMat);
  glow.scale.set(1.15, 1.15, 1);
  glow.position.y = -0.12;
  group.add(glow);
  // Monture fusionnée en un maillage (vitre exclue, son émission
  // suit l'éveil) : une lanterne par personnage, le compte compte.
  mergeStaticMeshes(group, (obj) => obj === pane);
  group.visible = false;
  return { group, paneMat, glowMat };
}

/** Le fantôme d'un mort, le jour : drap translucide bleu pâle à
    l'ourlet ondulé, yeux et bouche sombres, petits bras, lueur
    douce derrière lui. Aucun trait du personnage ni du rôle —
    tous les fantômes se ressemblent, seuls le flottement et la
    dérive les distinguent des vivants. */
interface GhostRig {
  group: THREE.Group;
  floatGroup: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  eyeMat: THREE.MeshStandardMaterial;
  glowMat: THREE.SpriteMaterial;
}

// Exporté pour les mesures de fluidité (comptage des maillages).
export function buildGhost(tex: CharacterTextures): GhostRig {
  const group = new THREE.Group();
  const floatGroup = new THREE.Group();
  group.add(floatGroup);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: "#dfeaff",
    emissive: new THREE.Color("#8fb0e8"),
    emissiveIntensity: 0.38,
    roughness: 0.35,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: "#26304d",
    roughness: 0.6,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const cheekMat = new THREE.MeshStandardMaterial({
    color: "#a9c2f2",
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    roughness: 0.8,
  });
  const add = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    floatGroup.add(mesh);
    return mesh;
  };
  // Drap : profil tourné, dôme de tête et jupe évasée.
  const profile: [number, number][] = [
    [0.3, 0.2],
    [0.34, 0.38],
    [0.33, 0.62],
    [0.28, 0.86],
    [0.2, 1.04],
    [0.08, 1.16],
    [0.001, 1.2],
  ];
  add(
    new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      28,
    ),
    bodyMat,
    0,
    0,
    0,
  );
  // Ourlet ondulé : petites pointes tout autour du bas du drap,
  // à des hauteurs alternées — il flotte, rien ne touche le sol.
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const tip = add(
      new THREE.ConeGeometry(0.085, 0.24, 8),
      bodyMat,
      Math.sin(angle) * 0.27,
      i % 2 === 0 ? 0.16 : 0.24,
      Math.cos(angle) * 0.27,
    );
    tip.rotation.x = Math.PI;
    tip.scale.z = 0.7;
  }
  // Petits bras relevés sur les côtés.
  for (const side of [-1, 1]) {
    const arm = add(
      new THREE.CapsuleGeometry(0.07, 0.2, 4, 10),
      bodyMat,
      side * 0.36,
      0.72,
      0.02,
    );
    arm.rotation.z = side * 1.05;
    arm.scale.z = 0.72;
  }
  // Yeux et bouche sombres, posés sur le devant du drap (+Z).
  for (const side of [-1, 1]) {
    const eye = add(new THREE.SphereGeometry(1, 12, 10), eyeMat, side * 0.11, 0.93, 0.245);
    eye.scale.set(0.045, 0.078, 0.03);
    const cheek = add(new THREE.SphereGeometry(1, 10, 8), cheekMat, side * 0.19, 0.8, 0.235);
    cheek.scale.set(0.055, 0.035, 0.02);
  }
  const mouth = add(new THREE.SphereGeometry(1, 12, 10), eyeMat, 0, 0.76, 0.305);
  mouth.scale.set(0.04, 0.058, 0.028);
  // Lueur douce derrière le drap, comme un reflet de lune en plein jour.
  const glowMat = new THREE.SpriteMaterial({
    color: "#b9d2ff",
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  if (tex.glow) glowMat.map = tex.glow;
  const glow = new THREE.Sprite(glowMat);
  glow.scale.set(1.75, 1.75, 1);
  glow.position.set(0, 0.68, -0.06);
  glow.renderOrder = 3;
  floatGroup.add(glow);
  // Drap, ourlet, bras, yeux, joues et bouche fusionnés par
  // matériau (16 maillages → 3) ; la lueur (sprite) reste à part,
  // et l'ordre de rendu des pièces translucides est conservé.
  mergeCharacterParts(floatGroup, 4);
  return { group, floatGroup, bodyMat, eyeMat, glowMat };
}

/* ------------------------------------------------------- le personnage
   Le contrôleur déplace la racine le long de son cap, à vitesse
   lissée et freinage progressif ; le clip de marche avance à la
   cadence exacte de cette vitesse, fondu avec l'attente. */

export class VillageCharacter {
  readonly group = new THREE.Group();
  private readonly index: number;
  private readonly tex: CharacterTextures;
  private readonly seed: number;
  private human: Rig | null = null;
  private wolf: Rig | null = null;
  /** Rôle pour lequel le loup-garou actuel a été bâti. */
  private wolfKindBuilt: WolfKind | null = null;
  private ghost: GhostRig | null = null;
  private readonly shadow: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly lantern: ReturnType<typeof buildLantern>;

  private goal: CharacterGoal | null = null;
  /** Pas pressé du retour en cours, calculé sur la distance à la porte. */
  private returnHurry = RETURN_HOME_HURRY;
  /** Objets du village à contourner, et leur version. */
  private obstacles: VillageObstacle[] = [];
  private obstaclesVersion = -1;
  private obstaclesDirty = false;
  private lastObstacleRepathTime = -Infinity;
  private readonly centerPoint = new THREE.Vector3();
  /** Itinéraire en cours : points de passage, destination comprise. */
  private path: THREE.Vector3[] = [];
  private pathIndex = 0;
  /** Longueur restante depuis chaque point de passage. */
  private pathSuffix: number[] = [];
  /** Destination brute que l'itinéraire vise, et son sens de visibilité. */
  private pathRawGoal: THREE.Vector3 | null = null;
  private pathVisible = false;
  /** L'itinéraire en cours est-il celui d'un fantôme (ligne droite) ? */
  private pathGhost = false;
  /** Destination réelle, repoussée hors des objets si besoin. */
  private sanitizedGoal: THREE.Vector3 | null = null;
  /** Distance restante le long de l'itinéraire, en unités monde. */
  private lastRemainingWorld = 0;
  /** Détection d'un personnage coincé contre un objet, pour le débloquer. */
  private stuckTimer = 0;
  private readonly stuckAnchor = new THREE.Vector3();
  private initialized = false;
  private readonly root = new THREE.Vector3();
  /** Vitesse scalaire le long du cap, unités personnage / seconde. */
  private speed = 0;
  private heading = 0;
  private presence = 0;
  private formWolf = false;
  private formGhost = false;
  private transformT = 0;
  private baseScale = 1;
  private depthScale = 1;
  private effectiveScale = 1;
  private lanternAmt = 0;
  /** Voisins photographiés par le directeur social pour cette image. */
  private peerSnapshots: readonly PeerSnapshot[] = [];
  /** Discussion en cours (approche ou bulles affichées), s'il y en a une. */
  private chatContext: ChatContext | null = null;

  constructor(index: number, tex: CharacterTextures) {
    this.index = index;
    this.tex = tex;
    this.seed = hash01(index * 37 + 3) * Math.PI * 2;
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: "#0e1a10",
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    if (tex.glow) this.shadowMat.alphaMap = tex.glow;
    const disc = new THREE.CircleGeometry(1, 26);
    disc.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(disc, this.shadowMat);
    this.shadow.position.y = 0.02;
    this.shadow.renderOrder = 1;
    this.group.add(this.shadow);
    this.lantern = buildLantern(tex);
    this.group.add(this.lantern.group);
    this.group.visible = false;
  }

  /** Joueur disparu de la table : libère rigs, fantôme, lanterne et
   *  ombre en propre, géométries GLTF partagées préservées. */
  dispose(): void {
    const shared = new Set<THREE.BufferGeometry>();
    for (const rig of [this.human, this.wolf]) {
      if (!rig) continue;
      rig.disposed = true;
      rig.mixer?.stopAllAction();
      rig.sharedGeometries.forEach((g) => shared.add(g));
    }
    disposeOwnedObject(this.group, shared, new Set());
    this.human = null;
    this.wolf = null;
    this.ghost = null;
  }

  get position(): THREE.Vector3 {
    return this.root;
  }
  get velocity(): THREE.Vector3 {
    const bodyScale = this.baseScale * this.depthScale;
    return new THREE.Vector3(
      Math.sin(this.heading) * this.speed * bodyScale,
      0,
      Math.cos(this.heading) * this.speed * bodyScale,
    );
  }
  get presenceValue(): number {
    return this.presence;
  }
  get isWolfShown(): boolean {
    return this.formWolf;
  }
  get isGhostShown(): boolean {
    return this.formGhost;
  }
  get characterIndex(): number {
    return this.index;
  }
  get goalVisible(): boolean {
    return this.goal?.visible ?? false;
  }
  get goalAwake(): boolean {
    return this.goal?.awake ?? false;
  }
  get goalWolf(): boolean {
    return this.goal?.wolf ?? false;
  }
  get goalGhost(): boolean {
    return this.goal?.ghost ?? false;
  }
  get speedValue(): number {
    return this.speed;
  }
  /** Demi-foulée de la forme montrée, pour poser les pas sonores
   *  exactement quand les pieds touchent le sol (voir footsteps.ts). */
  get stepLengthValue(): number {
    if (this.formGhost) return HUMAN.stride / 2;
    if (this.formWolf) {
      const kind = this.wolfKindSpec;
      return (WOLF.stride * kind.scale * kind.depth) / 2;
    }
    return HUMAN.stride / 2;
  }
  /** Carrure audible : le loup-garou pose un pied plus lourd que le
   *  villageois, l'Infect plus lourd encore ; le fantôme ne pose rien. */
  get footstepWeight(): number {
    if (this.formGhost) return 0;
    return this.formWolf ? 0.92 + this.wolfKindSpec.scale * 0.22 : 1;
  }
  get headingValue(): number {
    return this.heading;
  }
  get unitScaleValue(): number {
    return Math.max(0.001, this.baseScale * this.depthScale);
  }
  /** Carrure du loup-garou qu'il est en ce moment. */
  private get wolfKindSpec(): WolfKindSpec {
    return wolfSpec(this.goal?.wolfKind ?? this.wolfKindBuilt);
  }
  /** Rayon du corps face aux autres personnages, en unités monde.
      Un peu plus large que face aux objets : les bras balancent,
      et le loup-garou est large d'épaules — deux corps qui se
      frôlent ne doivent pas s'interpénétrer visuellement. */
  get peerRadiusWorld(): number {
    const spec = this.wolfKindSpec;
    const radius = this.formWolf ? 0.34 * spec.scale * Math.sqrt(spec.width) : 0.3;
    return radius * this.unitScaleValue; // fantôme : jamais séparé, voir villageSocial
  }
  /** Priorité de passage : en discussion on ne bouge pas, la nuit
      (rôle éveillé, retour pressé) on ne se laisse guère dévier,
      le jour en balade on laisse passer. */
  get socialPriority(): number {
    if (this.goal?.ghost) return 0.5; // un fantôme ne gêne personne
    if (this.chatContext) return 4;
    if (this.goal && (this.goal.awake || !this.goal.visible)) return 2.5;
    return 1;
  }
  /** Contexte social de l'image, posé par le directeur social. */
  setSocialContext(peers: readonly PeerSnapshot[], chat: ChatContext | null) {
    this.peerSnapshots = peers;
    this.chatContext = chat;
  }
  /**
   * Petit déplacement imposé par la séparation des corps : le
   * directeur social borne l'amplitude, ici on garantit seulement
   * qu'il ne pousse jamais dans un objet des lieux, et on resynchronise
   * le groupe pour l'image en cours.
   */
  nudge(dx: number, dz: number, dt: number) {
    if (this.presence <= 0.02 || this.formGhost || this.goal?.ghost) return;
    this.root.x += dx;
    this.root.z += dz;
    this.root.y = 0;
    this.pushOutOfObstacles(dt);
    this.group.position.copy(this.root);
  }
  /** Point au-dessus de la tête, pour l'étiquette de prénom. */
  anchorWorld(): THREE.Vector3 {
    return new THREE.Vector3(
      this.root.x,
      this.root.y +
        this.effectiveScale *
          (this.formGhost
            ? GHOST.height + 0.12
            : this.formWolf
              ? WOLF.height * this.wolfKindSpec.scale + 0.1
              : HUMAN.height + 0.12),
      this.root.z,
    );
  }
  /** Positions monde des pieds, lues sur les os du modèle animé. */
  footPositions(): THREE.Vector3[] {
    this.ensureRig();
    this.group.updateMatrixWorld(true);
    const rig = this.formGhost ? null : this.formWolf ? this.wolf : this.human;
    return (rig?.feet ?? []).map((foot) => foot.getWorldPosition(new THREE.Vector3()));
  }

  setGoal(goal: CharacterGoal, ctx: CharacterContext) {
    const wasVisible = this.goal?.visible ?? false;
    this.goal = {
      target: goal.target.clone(),
      home: goal.home.clone(),
      visible: goal.visible,
      wolf: goal.wolf,
      wolfKind: goal.wolfKind,
      awake: goal.awake,
      ghost: goal.ghost,
    };
    this.baseScale = ctx.baseScale;
    this.centerPoint.copy(ctx.center);
    if (ctx.obstaclesVersion !== this.obstaclesVersion) {
      this.obstacles = ctx.obstacles;
      this.obstaclesVersion = ctx.obstaclesVersion;
      // Les objets ont bougé : l'itinéraire en cours sera revérifié
      // (et recalculé s'il traverse maintenant un objet) dans update.
      this.obstaclesDirty = true;
    }
    const goalPoint = goal.visible ? goal.target : goal.home;
    let snapped = false;
    if (!this.initialized) {
      this.initialized = true;
      this.snapTo(this.sanitizeGoal(goalPoint, goal.visible), ctx, goal.visible ? 1 : 0);
      snapped = true;
    } else if (goal.visible && !wasVisible && this.presence < 0.06) {
      // Il ressort de sa maison : on le repose à sa porte.
      this.snapTo(this.sanitizeGoal(goal.home, false), ctx, this.presence);
      snapped = true;
    } else if (this.root.distanceTo(goalPoint) > ctx.baseScale * 16) {
      // Saut de mise en page (redimensionnement, nouvelle partie) :
      // on le repose directement à destination plutôt que de le faire
      // traverser tout le village.
      this.snapTo(this.sanitizeGoal(goalPoint, goal.visible), ctx, goal.visible ? 1 : 0);
      snapped = true;
    }
    if (snapped) {
      this.path = [];
      this.pathIndex = 0;
      this.pathSuffix = [];
      this.pathRawGoal = goalPoint.clone();
      this.pathVisible = goal.visible;
      this.pathGhost = goal.ghost;
      this.sanitizedGoal = this.root.clone();
      this.lastRemainingWorld = 0;
      // Reposé à sa porte en ressortant : l'itinéraire vers sa
      // destination part de là, tout de suite.
      if (this.root.distanceTo(goalPoint) > ctx.baseScale * 0.35) {
        this.computePath(goalPoint, goal.visible);
      }
    } else {
      // Nouvel itinéraire seulement si la destination a vraiment
      // changé (balade, rôle qui sort, maison désignée…) : les
      // synchronisations fréquentes de la scène ne le recalculent pas.
      const goalMoved =
        !this.pathRawGoal ||
        this.pathVisible !== goal.visible ||
        this.pathGhost !== goal.ghost ||
        this.pathRawGoal.distanceTo(goalPoint) > ctx.baseScale * 0.35;
      if (goalMoved || this.path.length === 0) this.computePath(goalPoint, goal.visible);
    }
    if (this.initialized && wasVisible && !goal.visible && !snapped) {
      // Le rôle vient de finir de jouer (ou la nuit tombe) : il
      // rentre chez lui. Le pas pressé est calculé maintenant, sur
      // la longueur réelle de l'itinéraire jusqu'à sa porte —
      // contournements compris — pour que le retour dure à peu près
      // toujours le même temps court, que la maison désignée soit
      // voisine ou à l'autre bout du village.
      const bodyScale = Math.max(0.001, ctx.baseScale * this.depthScale);
      this.returnHurry = this.hurryForDistance(this.remainingWorld() / bodyScale);
    }
    if (ctx.reducedMotion) this.snapToGoal(ctx);
  }

  update(frame: CharacterFrame) {
    if (!this.goal || !this.initialized) return;
    this.baseScale = frame.baseScale;
    this.centerPoint.copy(frame.center);
    if (frame.obstaclesVersion !== this.obstaclesVersion) {
      this.obstacles = frame.obstacles;
      this.obstaclesVersion = frame.obstaclesVersion;
      this.obstaclesDirty = true;
    }
    this.depthScale =
      frame.cameraPosition.distanceTo(this.root) / Math.max(1, frame.refDistance);
    if (frame.reducedMotion) {
      this.snapToGoal(frame);
      this.computeScales();
      this.pose(frame, 0);
      return;
    }
    // Les objets ont bougé (maison glissée pendant le placement,
    // redimensionnement) : si l'itinéraire traverse maintenant un
    // objet, on le recalcule — au plus quelques fois par seconde
    // pendant un glisser, la poussée hors des objets protège entre
    // deux recalculs.
    if (this.obstaclesDirty && frame.time - this.lastObstacleRepathTime > 0.3) {
      this.obstaclesDirty = false;
      this.lastObstacleRepathTime = frame.time;
      if (!this.goal.ghost && (this.goal.visible || this.presence > 0.02) && this.pathBlocked()) {
        this.computePath(
          this.goal.visible ? this.goal.target : this.goal.home,
          this.goal.visible,
        );
      }
    }
    const dt = clamp(frame.dt, 0, 0.05);
    if (dt > 0) {
      // Sous-pas fins : l'intégration reste stable et identique sur
      // écran 60 Hz, 120 Hz ou projecteur irrégulier.
      const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
      const sub = dt / steps;
      for (let i = 0; i < steps; i++) this.step(sub, frame);
      this.watchStuck(dt);
    }
    this.computeScales();
    this.pose(frame, dt);
  }

  /* ---------------------------------------------------- déplacement */

  private snapTo(point: THREE.Vector3, ctx: CharacterContext, presence: number) {
    if (!this.goal) return;
    this.root.copy(point);
    this.root.y = 0;
    this.speed = 0;
    this.heading = Math.atan2(ctx.center.x - this.root.x, ctx.center.z - this.root.z);
    this.presence = presence;
    this.formGhost = this.goal.ghost;
    this.formWolf = this.goal.wolf && !this.goal.ghost;
    this.transformT = 0;
    this.ensureRig();
  }

  private snapToGoal(ctx: CharacterContext) {
    if (!this.goal) return;
    const goalPoint = this.goal.visible ? this.goal.target : this.goal.home;
    this.snapTo(
      this.sanitizeGoal(goalPoint, this.goal.visible),
      ctx,
      this.goal.visible ? 1 : 0,
    );
    this.path = [];
    this.pathIndex = 0;
    this.pathSuffix = [];
    this.pathRawGoal = goalPoint.clone();
    this.pathVisible = this.goal.visible;
    this.pathGhost = this.goal.ghost;
    this.sanitizedGoal = this.root.clone();
    this.lastRemainingWorld = 0;
  }

  /* ------------------------------------------------- objets des lieux
     Le personnage contourne les objets du village : itinéraire
     calculé par villagePath.ts, destination repoussée hors des
     objets si elle y tombait, et poussée de sécurité à chaque pas
     pour ne jamais entrer dans une maison, un étal, le puits… */

  /** Rayon du corps, en unités monde, à sa profondeur actuelle.
      L'Infect, plus grand, contourne les objets de plus loin. */
  private bodyRadius(): number {
    const radius = this.formWolf ? 0.28 * this.wolfKindSpec.scale : 0.26;
    return radius * this.baseScale * this.depthScale;
  }

  /** Marge de confort autour du corps quand il frôle un objet. */
  private obstacleMargin(): number {
    return 0.12 * this.baseScale * this.depthScale;
  }

  /**
   * Destination réelle : si le point visé tombe dans un objet
   * (balade qui vise le puits, maison désignée derrière un étal,
   * rocher devant une porte), on se tient au bord le plus proche,
   * du côté d'où l'on vient — ou du côté de la place pour rentrer
   * chez soi.
   */
  private sanitizeGoal(goalPoint: THREE.Vector3, visible: boolean): THREE.Vector3 {
    let dirX = visible ? this.root.x - goalPoint.x : this.centerPoint.x - goalPoint.x;
    let dirZ = visible ? this.root.z - goalPoint.z : this.centerPoint.z - goalPoint.z;
    if (Math.hypot(dirX, dirZ) < this.baseScale * 0.05) {
      dirX = this.centerPoint.x - goalPoint.x;
      dirZ = this.centerPoint.z - goalPoint.z;
    }
    if (Math.hypot(dirX, dirZ) < this.baseScale * 0.05) {
      dirX = this.root.x - this.centerPoint.x;
      dirZ = this.root.z - this.centerPoint.z;
    }
    const clean = projectOutOfObstacles(
      { x: goalPoint.x, z: goalPoint.z },
      this.obstacles,
      this.bodyRadius() + this.obstacleMargin() * 0.6,
      { x: dirX, z: dirZ },
    );
    return new THREE.Vector3(clean.x, 0, clean.z);
  }

  /** Calcule l'itinéraire de la position actuelle à la destination. */
  private computePath(goalPoint: THREE.Vector3, visible: boolean) {
    if (this.goal?.ghost) {
      // Un fantôme dérive en ligne droite : il traverse maisons,
      // étals et puits sans les contourner — c'est un fantôme.
      const goal = new THREE.Vector3(goalPoint.x, 0, goalPoint.z);
      this.setPath([goal]);
      this.pathRawGoal = goalPoint.clone();
      this.pathVisible = visible;
      this.pathGhost = true;
      this.sanitizedGoal = goal;
      return;
    }
    const goal = this.sanitizeGoal(goalPoint, visible);
    const points = findVillagePath(
      { x: this.root.x, z: this.root.z },
      { x: goal.x, z: goal.z },
      this.obstacles,
      {
        bodyRadius: this.bodyRadius(),
        margin: this.obstacleMargin(),
        cellSize: Math.max(0.05, 0.34 * this.baseScale),
      },
    );
    this.setPath(points.map((p) => new THREE.Vector3(p.x, 0, p.z)));
    this.pathRawGoal = goalPoint.clone();
    this.pathVisible = visible;
    this.pathGhost = false;
    this.sanitizedGoal = goal;
  }

  private setPath(points: THREE.Vector3[]) {
    this.path = points;
    this.pathIndex = 0;
    this.pathSuffix = points.map((_, i) => {
      let length = 0;
      for (let j = i; j < points.length - 1; j++) {
        const a = points[j];
        const b = points[j + 1];
        if (a && b) length += a.distanceTo(b);
      }
      return length;
    });
    this.stuckTimer = 0;
    this.stuckAnchor.copy(this.root);
  }

  /** Longueur restant à parcourir le long de l'itinéraire. */
  private remainingWorld(): number {
    const waypoint = this.path[this.pathIndex];
    if (!waypoint) return 0;
    return this.root.distanceTo(waypoint) + (this.pathSuffix[this.pathIndex] ?? 0);
  }

  /** L'itinéraire en cours traverse-t-il un objet, depuis ici ? */
  private pathBlocked(): boolean {
    const clearance = this.bodyRadius() * 1.02;
    let from = { x: this.root.x, z: this.root.z };
    if (this.path.length === 0) {
      const goal = this.sanitizedGoal;
      if (!goal) return false;
      return this.obstacles.some(
        (o) => Math.hypot(goal.x - o.x, goal.z - o.z) < o.r + this.bodyRadius(),
      );
    }
    for (let i = this.pathIndex; i < this.path.length; i++) {
      const waypoint = this.path[i];
      if (!waypoint) continue;
      const to = { x: waypoint.x, z: waypoint.z };
      if (!segmentClear(from, to, this.obstacles, clearance)) return true;
      from = to;
    }
    return false;
  }

  /**
   * Poussée de sécurité après chaque pas : le corps ne pénètre
   * jamais l'emprise d'un objet. La pénétration d'un pas ordinaire
   * est corrigée entièrement (invisible) ; un recouvrement profond
   * — maison glissée sur le personnage pendant le placement — se
   * résorbe en glissant dehors, sans téléportation.
   */
  private pushOutOfObstacles(dt: number) {
    if (this.formGhost || this.goal?.ghost) return; // il traverse tout
    if (!this.goal || (this.presence <= 0.02 && !this.goal.visible)) return;
    const bodyR = this.bodyRadius();
    const bodyScale = Math.max(0.001, this.baseScale * this.depthScale);
    for (const o of this.obstacles) {
      const dx = this.root.x - o.x;
      const dz = this.root.z - o.z;
      const minDist = o.r + bodyR;
      const d2 = dx * dx + dz * dz;
      if (d2 >= minDist * minDist) continue;
      const d = Math.sqrt(d2);
      let ux: number;
      let uz: number;
      if (d > 0.0001) {
        ux = dx / d;
        uz = dz / d;
      } else {
        const cx = this.centerPoint.x - o.x;
        const cz = this.centerPoint.z - o.z;
        const cl = Math.hypot(cx, cz);
        ux = cl > 0.0001 ? cx / cl : 1;
        uz = cl > 0.0001 ? cz / cl : 0;
      }
      const depth = minDist - d;
      const correction =
        depth < 0.1 * bodyScale
          ? depth
          : Math.min(depth, 1.8 * bodyScale * dt + 0.02 * bodyScale);
      this.root.x += ux * correction;
      this.root.z += uz * correction;
    }
    this.root.y = 0;
  }

  /**
   * Filet de sécurité : si le personnage marche sans avancer
   * (coincé dans un angle entre deux objets, destination enfermée),
   * il fait un pas de côté puis recalcule son itinéraire, au lieu
   * de piétiner contre un mur.
   */
  private watchStuck(dt: number) {
    const bodyScale = Math.max(0.001, this.baseScale * this.depthScale);
    // Un voisin proche explique une progression lente : croisement,
    // attente devant une destination occupée, groupe serré. Le pas
    // de côté anti-objet ne doit pas s'en mêler, sinon le cap
    // oscille entre l'évitement du voisin et le contournement.
    const peerNear = this.peerSnapshots.some((peer) => {
      if (peer.index === this.index || peer.presence <= 0.08 || peer.ghost) return false;
      const pairScale = Math.max(0.001, (this.unitScaleValue + peer.unitScale) / 2);
      const dist =
        Math.hypot(peer.position.x - this.root.x, peer.position.z - this.root.z) / pairScale;
      const minDist = (this.peerRadiusWorld + peer.radius) / pairScale;
      return dist < minDist + 0.65;
    });
    const trying =
      this.goal !== null &&
      !this.goal.ghost &&
      this.chatContext === null &&
      !peerNear &&
      this.presence > 0.05 &&
      this.speed > 0.12 &&
      this.lastRemainingWorld > 0.5 * bodyScale;
    if (!trying) {
      this.stuckTimer = 0;
      this.stuckAnchor.copy(this.root);
      return;
    }
    if (this.root.distanceTo(this.stuckAnchor) > 0.35 * bodyScale) {
      this.stuckTimer = 0;
      this.stuckAnchor.copy(this.root);
      return;
    }
    this.stuckTimer += dt;
    if (this.stuckTimer < 0.9 || !this.sanitizedGoal) return;
    this.stuckTimer = 0;
    this.stuckAnchor.copy(this.root);
    const goal = this.sanitizedGoal;
    const perpX = Math.cos(this.heading);
    const perpZ = -Math.sin(this.heading);
    const candidates = [1, -1].map((side) => {
      const raw = {
        x: this.root.x + perpX * side * 1.4 * bodyScale,
        z: this.root.z + perpZ * side * 1.4 * bodyScale,
      };
      const clean = projectOutOfObstacles(raw, this.obstacles, this.bodyRadius(), {
        x: raw.x - this.root.x,
        z: raw.z - this.root.z,
      });
      return new THREE.Vector3(clean.x, 0, clean.z);
    });
    candidates.sort((a, b) => {
      const clearA = segmentClear(
        { x: this.root.x, z: this.root.z },
        { x: a.x, z: a.z },
        this.obstacles,
        this.bodyRadius() * 1.02,
      )
        ? 0
        : 1;
      const clearB = segmentClear(
        { x: this.root.x, z: this.root.z },
        { x: b.x, z: b.z },
        this.obstacles,
        this.bodyRadius() * 1.02,
      )
        ? 0
        : 1;
      return clearA - clearB || a.distanceTo(goal) - b.distanceTo(goal);
    });
    const sidestep = candidates[0];
    if (!sidestep) return;
    const rest = findVillagePath(
      { x: sidestep.x, z: sidestep.z },
      { x: goal.x, z: goal.z },
      this.obstacles,
      {
        bodyRadius: this.bodyRadius(),
        margin: this.obstacleMargin(),
        cellSize: Math.max(0.05, 0.34 * this.baseScale),
      },
    );
    this.setPath([sidestep, ...rest.map((p) => new THREE.Vector3(p.x, 0, p.z))]);
  }

  /** Pas pressé pour rentrer d'une distance donnée (unités personnage). */
  private hurryForDistance(dist: number): number {
    const baseCruise = this.formGhost ? GHOST.cruise : this.formWolf ? WOLF.cruise : HUMAN.cruise;
    return clamp(
      dist / (RETURN_HOME_SECONDS * baseCruise),
      RETURN_HOME_HURRY,
      RETURN_HOME_HURRY_MAX,
    );
  }

  /**
   * Évitement des autres personnages : dévier tôt et en courbe,
   * ralentir quand quelqu'un barre le passage, laisser la priorité
   * à la nuit et au retour pressé. Le sens de déviation est toujours
   * le même en face-à-face parfait — les deux tournent du même côté
   * de leur propre cap, donc ils se séparent au lieu de se rabattre
   * l'un sur l'autre. La séparation des corps (villageSocial.ts)
   * n'est que le filet de sécurité derrière cette conduite.
   */
  private peerAvoidance(
    desiredHeading: number,
    hurry: number,
    movingIntent: boolean,
    goalPoint: THREE.Vector3,
    remainingDist: number,
  ): { headingOffset: number; speedFactor: number } {
    let headingOffset = 0;
    let speedFactor = 1;
    let goalBlocked = false;
    // Un fantôme traverse les vivants, et les vivants ne dévient
    // pas pour lui : aucune gêne, dans aucun sens.
    if (this.presence <= 0.06 || this.goal?.ghost || this.formGhost)
      return { headingOffset, speedFactor };
    // Le voisin est jugé par rapport au couloir visé (cap souhaité),
    // pas par rapport au cap instantané : une fois le voisin à côté,
    // la déviation s'éteint et le personnage reprend son chemin, au
    // lieu de tourner autour de lui en continuant à s'en écarter.
    const forwardX = Math.sin(desiredHeading);
    const forwardZ = Math.cos(desiredHeading);
    // Côté gauche du couloir (repère du personnage, qui regarde vers +Z).
    const leftX = Math.cos(desiredHeading);
    const leftZ = -Math.sin(desiredHeading);
    const myPriority = this.socialPriority;
    for (const peer of this.peerSnapshots) {
      if (peer.index === this.index || peer.presence <= 0.08 || peer.ghost) continue;
      const pairScale = Math.max(0.001, (this.unitScaleValue + peer.unitScale) / 2);
      const relX = (peer.position.x - this.root.x) / pairScale;
      const relZ = (peer.position.z - this.root.z) / pairScale;
      const dist = Math.hypot(relX, relZ);
      const minDist = (this.peerRadiusWorld + peer.radius) / pairScale;
      const aheadDist = relX * forwardX + relZ * forwardZ;
      const lateralDist = relX * leftX + relZ * leftZ;
      const influenceAhead =
        minDist + 1.05 + clamp(this.speed, 0, 1.2) * 0.45 + (hurry > 1 ? 0.25 : 0);
      if (aheadDist > influenceAhead) continue;
      // Derrière le couloir visé : on ne dévie pas, sauf recouvrement.
      if (aheadDist < -0.2 && dist > minDist + 0.1) continue;
      const laneClearance = minDist + 0.22;
      // Déjà hors du couloir : le passage est libre, on ne dévie plus.
      if (Math.abs(lateralDist) > laneClearance && dist > minDist + 0.05) continue;

      // Destination déjà occupée : on s'arrête à distance de
      // conversation en attendant qu'elle se libère, plutôt que de
      // tourner autour du voisin en essayant d'entrer dans sa place.
      const peerGoalDist =
        Math.hypot(peer.position.x - goalPoint.x, peer.position.z - goalPoint.z) / pairScale;
      if (remainingDist < 1.1 && peerGoalDist < minDist + 0.18 && aheadDist > 0) {
        goalBlocked = true;
        speedFactor = Math.min(speedFactor, clamp((dist - minDist) / 0.45, 0.02, 1));
        continue;
      }

      if (movingIntent && aheadDist > 0) {
        const proximity = clamp(
          (influenceAhead - aheadDist) / Math.max(0.001, influenceAhead - minDist),
          0,
          1,
        );
        const aheadFactor = clamp(aheadDist / 0.8, 0, 1);
        const lateralUrgency = clamp(1 - Math.abs(lateralDist) / laneClearance, 0, 1);
        const urgencyRaw = clamp(
          proximity * aheadFactor * (0.35 + 0.65 * lateralUrgency),
          0,
          1,
        );
        const urgency = urgencyRaw * urgencyRaw * (3 - 2 * urgencyRaw);
        // S'écarter du voisin ; en face-à-face parfait, toujours du
        // même côté de son cap (voir ci-dessus).
        const sideSign = lateralDist > 0.08 ? -1 : 1;
        let offset = sideSign * urgency * 0.78;
        if (peer.priority > myPriority) offset *= 1.15;
        else if (myPriority > peer.priority) offset *= 0.65;
        offset = clamp(offset, -0.9, 0.9);
        if (Math.abs(offset) > Math.abs(headingOffset)) headingOffset = offset;
      }

      if (aheadDist > 0.05 && Math.abs(lateralDist) < minDist * 0.95) {
        const gap = dist - minDist;
        let floor = hurry > 1 ? 0.42 : peer.chatting || peer.speed < 0.08 ? 0.08 : 0.34;
        if (myPriority > peer.priority) floor = Math.max(floor, 0.38);
        if (peer.priority > myPriority) floor = Math.min(floor, 0.1);
        const baseFactor = clamp(gap / 0.58, floor, 1);
        speedFactor = Math.min(
          speedFactor,
          lerp(1, baseFactor, clamp(aheadDist / 0.75, 0, 1)),
        );
      }
      if (
        aheadDist > 0 &&
        dist < minDist + 0.12 &&
        Math.abs(lateralDist) < minDist * 0.8 &&
        hurry <= 1
      ) {
        speedFactor = Math.min(speedFactor, 0.45);
      }
    }
    if (goalBlocked) headingOffset = 0;
    return { headingOffset, speedFactor };
  }

  private step(dt: number, frame: CharacterFrame) {
    const goal = this.goal;
    if (!goal) return;
    const bodyScale = Math.max(0.001, this.baseScale * this.depthScale);

    // Point de passage courant de l'itinéraire qui contourne les
    // objets : on passe au suivant dès qu'on l'a atteint ou dépassé,
    // le virage se fait en courbe grâce au cap à vitesse limitée.
    while (this.pathIndex < this.path.length - 1) {
      const waypoint = this.path[this.pathIndex];
      const next = this.path[this.pathIndex + 1];
      if (!waypoint || !next) break;
      const dWaypoint = this.root.distanceTo(waypoint);
      const passed =
        (this.root.x - waypoint.x) * (next.x - waypoint.x) +
          (this.root.z - waypoint.z) * (next.z - waypoint.z) >
        0;
      if (dWaypoint < 0.14 * bodyScale || (passed && dWaypoint < 0.45 * bodyScale)) {
        this.pathIndex++;
      } else {
        break;
      }
    }
    const goalPoint =
      this.path[this.path.length - 1] ??
      this.sanitizedGoal ??
      (goal.visible ? goal.target : goal.home);
    const waypoint = this.path[this.pathIndex] ?? goalPoint;
    // Distance restante le long de l'itinéraire, contournements
    // compris : freinage, pas pressé et effacement à la porte se
    // règlent dessus, pas sur la ligne droite.
    const remaining =
      this.path.length > 0 ? this.remainingWorld() : this.root.distanceTo(goalPoint);
    this.lastRemainingWorld = remaining;
    const dist = remaining / bodyScale;
    const toWaypoint = new THREE.Vector3().copy(waypoint).sub(this.root);
    toWaypoint.y = 0;

    // Cap souhaité : vers le point de passage, puis vers la place
    // une fois arrêté au but. Le cap tourne à vitesse limitée, le
    // corps avance le long de son cap — jamais de travers.
    const atFinalWaypoint = this.pathIndex >= this.path.length - 1;
    const stoppedAtGoal = atFinalWaypoint && dist <= 0.03 && this.speed < 0.02;
    let desiredHeading =
      stoppedAtGoal || toWaypoint.lengthSq() <= 1e-8
        ? Math.atan2(frame.center.x - this.root.x, frame.center.z - this.root.z)
        : Math.atan2(toWaypoint.x, toWaypoint.z);
    // Pas pressé quand il rentre chez lui (destination invisible :
    // entre deux rôles, ou à la tombée de la nuit) ; allure de
    // promenade le reste du temps. Le facteur a été calculé au
    // départ du retour, sur la distance à la porte ; si le retour
    // a commencé sans transition visible (mort à l'aube, surface
    // basculée en pleine nuit…), on le recalcule tant qu'il n'a pas
    // encore pris son élan.
    if (!goal.visible && this.speed < 0.05 && dist > 1.2) {
      this.returnHurry = Math.max(this.returnHurry, this.hurryForDistance(dist));
    }
    // Un fantôme ne rentre pas au pas pressé : à la tombée de la
    // nuit il s'efface sur place en dérivant lentement (voir la
    // présence ci-dessous), il ne traverse pas le village en hâte.
    const hurry = goal.visible || goal.ghost ? 1 : this.returnHurry;

    // Vie sociale : en discussion, le cap et la vitesse ne visent
    // plus la destination mais le partenaire — s'approcher à
    // distance de conversation, puis rester planté face à lui le
    // temps des bulles. Hors discussion, on évite les voisins en
    // déviant et en ralentissant (voir peerAvoidance).
    let socialDesiredSpeed: number | null = null;
    let avoidanceSpeedFactor = 1;
    if (this.chatContext) {
      const partner = this.chatContext.partner;
      const pairScale = Math.max(0.001, (this.unitScaleValue + partner.unitScale) / 2);
      const chatDist =
        Math.hypot(partner.position.x - this.root.x, partner.position.z - this.root.z) /
        pairScale;
      desiredHeading = Math.atan2(
        partner.position.x - this.root.x,
        partner.position.z - this.root.z,
      );
      socialDesiredSpeed =
        this.chatContext.phase === "talking" || chatDist <= 0.98
          ? 0
          : clamp((chatDist - 0.84) * 0.9, 0.12, 0.42);
    } else {
      const avoidance = this.peerAvoidance(
        desiredHeading,
        hurry,
        dist > 0.08 || this.speed > 0.08,
        goalPoint,
        dist,
      );
      desiredHeading += avoidance.headingOffset;
      avoidanceSpeedFactor = avoidance.speedFactor;
    }
    const headingError = angleDelta(this.heading, desiredHeading);
    const cruise =
      (this.formGhost ? GHOST.cruise : this.formWolf ? WOLF.cruise : HUMAN.cruise) * hurry;
    const speedNorm = clamp(this.speed / cruise, 0, 1);
    // Le demi-tour du retour est lui aussi pressé : il fait face à
    // la maison désignée, sa porte est souvent dans son dos, et
    // pivoter au rythme de la promenade mangeait la première
    // seconde du retour.
    const maxTurn = lerp(3.4, 2.1, speedNorm) * (hurry > 1 ? 1.6 : 1) * dt;
    this.heading += clamp(
      headingError * (1 - Math.exp(-(hurry > 1 ? 11 : 7) * dt)),
      -maxTurn,
      maxTurn,
    );

    // Vitesse souhaitée : promenade calme, freinage en racine carrée
    // (décélération constante) qui arrive à zéro pile au but, et
    // ralentissement quand le cap n'est pas encore aligné — il
    // pivote presque sur place plutôt que de partir de travers.
    // Au retour, la vitesse est en outre plafonnée en proportion de
    // la distance restante : l'approche de la porte décélère en
    // continu au lieu de garder un plancher de vitesse jusqu'au
    // seuil, ce qui faisait dépasser la porte puis traîner autour.
    const cruiseByDist = clamp((dist / 0.9) * hurry, 0.3 * hurry, cruise);
    const brake = Math.sqrt(2 * 1.5 * hurry * Math.max(0, dist - 0.004));
    let desiredSpeed =
      dist > 0.004 ? Math.min(cruiseByDist, Math.max(brake, dist * 2.2 * hurry)) : 0;
    if (hurry > 1) desiredSpeed = Math.min(desiredSpeed, dist * 4.2);
    if (socialDesiredSpeed !== null) {
      // Discussion : la vitesse sociale remplace celle de la
      // destination (on peut s'écarter de son but pour rejoindre le
      // partenaire, ou rester arrêté loin de lui).
      desiredSpeed = socialDesiredSpeed;
    } else {
      desiredSpeed *= avoidanceSpeedFactor;
    }
    const alignment =
      stoppedAtGoal && socialDesiredSpeed === null
        ? 0
        : clamp(Math.cos(headingError), 0.1, 1);
    desiredSpeed *= alignment;
    if (this.transformT > 0) desiredSpeed *= hurry > 1 ? 0.55 : 0.3;

    // La vitesse réelle rejoint la souhaitée, accélération plafonnée
    // (plafond relevé au retour, sinon il mettrait une seconde rien
    // qu'à atteindre son pas pressé, mais borné pour que le départ
    // reste un élan, pas un saut de vitesse).
    const accelCap = 1.7 * Math.min(hurry, 3.4);
    // Freinage plus franc que l'accélération au retour : sans lui,
    // lancé au pas pressé, il dépassait sa porte puis revenait en
    // arrière, et le temps vide durait une seconde de plus.
    const brakeCap = hurry > 1 ? accelCap * 2.4 : accelCap;
    const dv = clamp(
      (desiredSpeed - this.speed) * (1 - Math.exp(-(hurry > 1 ? 10 : 6) * dt)),
      -brakeCap * dt,
      accelCap * dt,
    );
    this.speed = Math.max(0, this.speed + dv);

    // Avance le long du cap ; le clip de marche suivra exactement
    // cette vitesse (voir pose), les pieds restent au sol. Puis la
    // poussée hors des objets garantit qu'il n'entre jamais dans
    // une maison, un étal, le puits, un arbre…
    const distance = this.speed * dt;
    this.root.x += Math.sin(this.heading) * distance * bodyScale;
    this.root.z += Math.cos(this.heading) * distance * bodyScale;
    this.root.y = 0;
    this.pushOutOfObstacles(dt);

    if (
      this.chatContext === null &&
      dist < 0.03 &&
      this.speed < (hurry > 1 ? 0.16 : 0.08)
    ) {
      this.root.copy(goalPoint);
      this.root.y = 0;
      this.speed = 0;
    }

    // Présence : il s'efface en franchissant sa porte, une fois
    // rentré. Au retour pressé, l'effacement commence dès les
    // derniers pas devant la porte et va plus vite : la scène est
    // vide dès qu'il y est, sans seconde d'attente supplémentaire.
    const moving = dist > 0.045 || this.speed > 0.045;
    const presenceTarget = goal.visible
      ? 1
      : goal.ghost
        ? 0 // la nuit tombe : le fantôme s'efface là où il dérive
        : hurry > 1
          ? clamp(dist / 0.18, 0, 1)
          : moving
            ? 1
            : 0;
    this.presence = clamp(
      this.presence +
        clamp(
          presenceTarget - this.presence,
          -dt * (goal.ghost && !goal.visible ? 1.15 : hurry > 1 ? 7 : 3.4),
          dt * 3.0,
        ),
      0,
      1,
    );

    // Métamorphose : il se recroqueville, l'autre forme prend sa
    // place. Le loup qui rentre redevient villageois en chemin,
    // sans ralentir le retour.
    const transformDuration = hurry > 1 ? 0.34 : 0.58;
    const desiredWolf = goal.wolf && !goal.ghost;
    if (this.formWolf !== desiredWolf || this.formGhost !== goal.ghost) {
      if (this.presence < 0.08) {
        this.formWolf = desiredWolf;
        this.formGhost = goal.ghost;
        this.transformT = 0;
        this.ensureRig();
      } else {
        this.transformT = Math.min(1, this.transformT + dt / transformDuration);
        if (
          this.transformT >= 0.5 &&
          (this.formWolf !== desiredWolf || this.formGhost !== goal.ghost)
        ) {
          this.formWolf = desiredWolf;
          this.formGhost = goal.ghost;
          this.ensureRig();
        }
        if (this.transformT >= 1) this.transformT = 0;
      }
    } else if (this.transformT > 0) {
      this.transformT =
        this.transformT < 0.5
          ? Math.max(0, this.transformT - dt / transformDuration)
          : Math.min(1, this.transformT + dt / transformDuration);
      if (this.transformT >= 1) this.transformT = 0;
    }

    const lanternTarget =
      goal.awake && !this.formWolf && !this.formGhost && frame.lampGlow > 0.16 ? 1 : 0;
    this.lanternAmt = damp(this.lanternAmt, lanternTarget, 5, dt);
  }

  private computeScales() {
    const presenceScale = smoothstep(this.presence);
    const dip =
      this.transformT > 0
        ? 1 - Math.sin(Math.min(this.transformT, 1) * Math.PI) * 0.74
        : 1;
    this.effectiveScale = this.baseScale * this.depthScale * presenceScale * dip;
  }

  private ensureRig() {
    if (this.formGhost && !this.ghost) {
      this.ghost = buildGhost(this.tex);
      this.group.add(this.ghost.group);
    }
    if (this.formWolf) {
      const kind = this.goal?.wolfKind ?? this.wolfKindBuilt ?? "loup_garou";
      // Le rôle a changé depuis la dernière sortie en loup-garou
      // (infection, Comédien qui emprunte un autre loup, correction
      // du narrateur) : on rebâtit au bon pelage et à la bonne
      // carrure, figurine d'attente comprise.
      if (this.wolf && this.wolfKindBuilt !== kind) {
        this.group.remove(this.wolf.group);
        disposeRig(this.wolf);
        this.wolf = null;
      }
      if (!this.wolf) {
        this.wolfKindBuilt = kind;
        this.wolf = buildRig(true, this.index, this.tex, this.seed, kind);
        this.group.add(this.wolf.group);
      }
    }
    if (!this.formWolf && !this.formGhost && !this.human) {
      this.human = buildRig(false, this.index, this.tex, this.seed);
      this.group.add(this.human.group);
    }
  }

  /* ------------------------------------------------------------ pose */

  private pose(frame: CharacterFrame, dt: number) {
    this.ensureRig();
    const presenceScale = smoothstep(this.presence);
    this.group.position.copy(this.root);
    this.group.rotation.y = this.heading;
    this.group.scale.setScalar(Math.max(0.0001, this.effectiveScale));
    this.group.visible = this.presence > 0.015;
    if (this.human) this.human.group.visible = !this.formWolf && !this.formGhost;
    if (this.wolf) this.wolf.group.visible = this.formWolf;
    if (this.ghost) this.ghost.group.visible = this.formGhost;
    if (this.formGhost && this.ghost) {
      // Flottement lent au-dessus du sol, balancement à peine
      // perceptible, penché dans le sens de la dérive : il ne
      // marche pas, il glisse. En mouvement réduit, il tient en
      // l'air sans bouger.
      const ghost = this.ghost;
      ghost.floatGroup.position.y = frame.reducedMotion
        ? 0.09
        : 0.09 + Math.sin(frame.time * 1.7 + this.seed) * 0.04;
      ghost.floatGroup.rotation.z = frame.reducedMotion
        ? 0
        : Math.sin(frame.time * 1.1 + this.seed) * 0.045;
      ghost.floatGroup.rotation.x = clamp(this.speed, 0, 1) * 0.1;
      ghost.bodyMat.opacity = 0.58 * presenceScale;
      ghost.eyeMat.opacity = 0.88 * presenceScale;
      ghost.glowMat.opacity =
        0.3 *
        presenceScale *
        (frame.reducedMotion ? 1 : 0.82 + 0.18 * Math.sin(frame.time * 1.7 + this.seed));
    }

    // Ombre au sol : elle ne se recroqueville pas avec le corps.
    const dip =
      this.transformT > 0
        ? 1 - Math.sin(Math.min(this.transformT, 1) * Math.PI) * 0.74
        : 1;
    const shadowComp = clamp(1 / Math.max(presenceScale * dip, 0.35), 1, 1.9);
    if (this.formWolf) {
      const spec = this.wolfKindSpec;
      this.shadow.scale.set(
        0.42 * spec.scale * spec.width * shadowComp,
        1,
        0.38 * spec.scale * spec.depth * shadowComp,
      );
    } else this.shadow.scale.set(0.36 * shadowComp, 1, 0.32 * shadowComp);
    // Le fantôme flotte : à peine une ombre bleutée sous lui.
    this.shadowMat.color.set(this.formGhost ? "#2a3a5e" : "#0e1a10");
    this.shadowMat.opacity =
      0.3 * presenceScale * (1 - frame.lampGlow * 0.35) * (this.formGhost ? 0.35 : 1);

    // Lanterne pendue au côté du personnage éveillé, balancement doux.
    const lantern = this.lantern;
    lantern.group.visible = this.lanternAmt > 0.02 && !this.formWolf && !this.formGhost;
    if (lantern.group.visible) {
      const sway = frame.reducedMotion
        ? 0
        : Math.sin(frame.time * 2.1 + this.seed) * 0.045 +
          clamp(this.speed, 0, 1) * Math.sin(frame.time * 5.2 + this.seed) * 0.05;
      lantern.group.position.set(0.36, 0.72, 0.14);
      lantern.group.rotation.set(sway, 0, sway * 0.7);
      const pop = smoothstep(this.lanternAmt);
      lantern.group.scale.setScalar(Math.max(0.001, pop));
      lantern.paneMat.emissiveIntensity = frame.lampGlow * 2.1;
      lantern.glowMat.opacity = frame.lampGlow * 0.85 * pop;
    }

    if (!this.group.visible) return;

    // Animation du modèle : fondu attente ↔ marche selon la vitesse,
    // cadence du clip calée sur la foulée mesurée pour que les pieds
    // posés au sol ne glissent pas.
    const rig = this.formGhost ? null : this.formWolf ? this.wolf : this.human;
    if (rig?.mixer) {
      const spec = this.formWolf ? WOLF : HUMAN;
      // Le loup-garou est plus grand que le villageois : sa foulée
      // s'allonge d'autant, la cadence du clip suit pour que les
      // pieds posés ne patinent pas, l'Infect compris.
      const kind = this.wolfKindSpec;
      const stride = this.formWolf ? spec.stride * kind.scale * kind.depth : spec.stride;
      const walkWeight = frame.reducedMotion
        ? 0
        : smoothstep(this.speed / (spec.cruise * 0.45));
      rig.walk?.setEffectiveWeight(walkWeight);
      rig.idle?.setEffectiveWeight(1 - walkWeight);
      if (rig.walk) {
        rig.walk.timeScale =
          walkWeight > 0.001 ? (this.speed * spec.walkDuration) / stride : 0;
      }
      if (rig.idle) rig.idle.timeScale = frame.reducedMotion ? 0 : 1;
      rig.mixer.update(dt);
    }
  }
}
