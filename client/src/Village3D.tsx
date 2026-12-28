// Le village de Thiercelieux en 3D stylisée façon peint, projeté sur la
// table. La caméra est fixe, inclinée comme un diorama de livre de
// contes : chaque maison et chaque villageois est posé sur le sol à
// l'endroit exact où l'interface 2D l'attend (les boutons-maisons, les
// étiquettes de prénoms, les marqueurs et les cartes restent en DOM
// par-dessus le canevas, donc tout se touche comme avant). Les textures
// sont peintes au pinceau sur des canevas (herbe, pavés, tuiles,
// colombages), les formes sont en volume à facettes douces, et la
// lumière glisse du jour à la nuit : fenêtres et lanternes s'allument,
// les lucioles sortent, la lune se lève. Les personnages vivent dans
// characters3d.ts, leurs interactions (évitement mutuel, discussions
// du jour avec bulles) dans villageSocial.ts : des modèles déjà
// riggés et animés (KayKit CC0 pour les villageois comme pour les
// loups-garous, bâtis sur le Barbare au pelage de leur rôle), dont
// la cadence de marche est calée sur la vitesse réelle — c'est là
// que se joue leur marche.
//
// Si WebGL n'est pas disponible (vieux PC du projecteur), onFail rend la
// main à l'ancien village vectoriel : la partie ne dépend jamais du 3D.

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { VillageCharacter, preloadVillageCharacters, type WolfKind } from "./characters3d";
import type { MovementSoundSource } from "./footsteps";
import type { VillageObstacle } from "./villagePath";
import { VillageSocialDirector, type ChatPair } from "./villageSocial";
import { disposeOwnedObject } from "./dispose3d";
import { mergeStaticMeshes } from "./mergeStatic";
import {
  decideQualityStep,
  pixelRatioCapForHouses,
  shadowMapSizeForHouses,
  smokePuffPhase,
  smokePuffsForHouses,
} from "./villageQuality";

export type VillageLighting = "day" | "dawn" | "night";

export interface Village3DHouse {
  id: string;
  index: number;
  /** Centre de la maison, en fraction de l'écran projeté (0..1). */
  pt: { x: number; y: number };
  alive: boolean;
  selected: boolean;
  picked: boolean;
}

export interface Village3DToken {
  id: string;
  index: number;
  /** Destination du villageois, en fraction de l'écran projeté. */
  pt: { x: number; y: number };
  /** Sa porte : d'où il sort, où il rentre. */
  homePt: { x: number; y: number };
  visible: boolean;
  wolf: boolean;
  /** Quel loup-garou il est, quand il sort sous cette forme. */
  wolfKind: WolfKind | null;
  awake: boolean;
  /** Mort le jour : fantôme translucide qui dérive, pas son personnage. */
  ghost: boolean;
}

const ROOF_COLORS = ["#8a4a32", "#7c3f2e", "#96603a", "#6e4a3a", "#855038", "#75452f", "#8f5a3d", "#7a4636"];
const WALL_TINTS = ["#f2e3c2", "#eed9b8", "#e8dcc0", "#f0dfc8", "#e6d3ae", "#eee0c4", "#e9d8ba", "#f4e7cc"];
const ACCENT_COLORS = ["#7a4a8c", "#3f6d8e", "#8c4a4a", "#4a7a52", "#b07a35", "#54608c", "#8c6a3f", "#6d8c3f"];

// Vitres des maisons : allumées le soir, verre pâle le jour (et
// maison endeuillée). Constantes parsées une fois — la boucle
// d'images les copie, elle ne re-parse plus « #ffd98a » pour
// chaque maison à chaque image.
const PANE_LIT = new THREE.Color("#ffd98a");
const PANE_DAY = new THREE.Color("#9fb8c4");

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function hash01(seed: number): number {
  const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/* ------------------------------------------------- textures peintes */

function paintedTexture(
  size: number,
  draw: (g: CanvasRenderingContext2D, s: number) => void,
  repeat = 1,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  if (g) draw(g, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  if (repeat !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
  }
  return tex;
}

/** Coups de pinceau courts et orientés, comme une gouache. */
function brushStrokes(
  g: CanvasRenderingContext2D,
  s: number,
  colors: string[],
  count: number,
  len: [number, number],
  width: [number, number],
  seed = 1,
) {
  for (let i = 0; i < count; i++) {
    const x = hash01(seed + i * 3 + 1) * s;
    const y = hash01(seed + i * 3 + 2) * s;
    const a = hash01(seed + i * 3 + 3) * Math.PI;
    const l = len[0] + hash01(seed + i * 7) * (len[1] - len[0]);
    g.strokeStyle = colors[i % colors.length] ?? colors[0] ?? "#000";
    g.globalAlpha = 0.16 + hash01(seed + i * 11) * 0.3;
    g.lineWidth = width[0] + hash01(seed + i * 13) * (width[1] - width[0]);
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.45);
    g.stroke();
  }
  g.globalAlpha = 1;
}

// Exportés pour les mesures et tests de fluidité (comptage des
// maillages par maison/décor, avant/après fusion) : l'application
// elle-même ne s'en sert que dans ce fichier.
export function makeTextures() {
  const grass = paintedTexture(
    512,
    (g, s) => {
      g.fillStyle = "#577f40";
      g.fillRect(0, 0, s, s);
      // grandes nappes de prairie, puis l'herbe au pinceau
      for (let i = 0; i < 26; i++) {
        g.globalAlpha = 0.16;
        g.fillStyle = ["#67934a", "#4c743a", "#719c4e", "#527f42"][i % 4] ?? "#577f40";
        g.beginPath();
        g.ellipse(hash01(i * 3 + 1) * s, hash01(i * 3 + 2) * s, 50 + hash01(i) * 110, 30 + hash01(i * 5) * 60, hash01(i * 7) * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      brushStrokes(g, s, ["#63904a", "#4c743a", "#6d9c50", "#527f42", "#759f54"], 2400, [7, 18], [2, 4], 10);
      brushStrokes(g, s, ["#93b464", "#b9c984"], 170, [4, 8], [1.3, 2.2], 4000);
    },
    16,
  );
  const dirt = paintedTexture(
    256,
    (g, s) => {
      g.fillStyle = "#b99c6e";
      g.fillRect(0, 0, s, s);
      brushStrokes(g, s, ["#c9ab7c", "#a8895c", "#d4ba8a", "#9a7c52"], 900, [8, 26], [3, 7], 20);
      for (let i = 0; i < 130; i++) {
        g.globalAlpha = 0.5;
        g.fillStyle = ["#8a7350", "#d9c49a", "#77644a"][i % 3] ?? "#8a7350";
        g.beginPath();
        g.ellipse(hash01(i * 3 + 1) * s, hash01(i * 3 + 2) * s, 2 + hash01(i) * 5, 1.6 + hash01(i * 5) * 3.4, hash01(i * 7) * 3, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    },
    3,
  );
  const cobble = paintedTexture(512, (g, s) => {
    g.fillStyle = "#8a7350";
    g.fillRect(0, 0, s, s);
    const rows = 11;
    for (let r = 0; r < rows; r++) {
      const y = ((r + 0.5) / rows) * s;
      const cols = 11;
      for (let c = 0; c < cols; c++) {
        const x = ((c + 0.5 + (r % 2 ? 0.5 : 0)) / cols) * s;
        const w = (s / cols) * (0.8 + hash01(r * 31 + c * 7) * 0.16);
        const h = (s / rows) * (0.76 + hash01(r * 17 + c * 3) * 0.18);
        g.fillStyle = ["#c2a878", "#b39a6e", "#cdb184", "#a98f62", "#bfae8a"][(r * 3 + c) % 5] ?? "#b39a6e";
        g.beginPath();
        g.ellipse(x % s, y, w / 2, h / 2, hash01(r + c) * 0.5 - 0.25, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 0.35;
        g.fillStyle = "#e8d8ae";
        g.beginPath();
        g.ellipse((x % s) - w * 0.14, y - h * 0.16, w * 0.26, h * 0.2, -0.4, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
      }
    }
    brushStrokes(g, s, ["#77644a", "#d9c49a"], 500, [6, 18], [2, 4], 30);
  });
  const plaster = paintedTexture(256, (g, s) => {
    g.fillStyle = "#f4ead2";
    g.fillRect(0, 0, s, s);
    brushStrokes(g, s, ["#e9dcbc", "#faf2dc", "#dfd0aa", "#efe2c4"], 700, [14, 44], [5, 12], 40);
    // salissures douces au pied du mur
    const grad = g.createLinearGradient(0, s * 0.72, 0, s);
    grad.addColorStop(0, "rgba(120,96,64,0)");
    grad.addColorStop(1, "rgba(120,96,64,0.28)");
    g.fillStyle = grad;
    g.fillRect(0, s * 0.72, s, s * 0.28);
  });
  const shingles = paintedTexture(256, (g, s) => {
    g.fillStyle = "#c8b8a8";
    g.fillRect(0, 0, s, s);
    const rows = 7;
    for (let r = 0; r < rows; r++) {
      const y = (r / rows) * s;
      const h = s / rows;
      const cols = 6;
      for (let c = -1; c < cols; c++) {
        const x = ((c + (r % 2 ? 0.5 : 0)) / cols) * s;
        const w = s / cols;
        const tone = 0.78 + hash01(r * 41 + c * 13) * 0.4;
        g.fillStyle = `rgb(${Math.round(196 * tone)},${Math.round(172 * tone)},${Math.round(154 * tone)})`;
        g.beginPath();
        g.moveTo(x + 1.5, y);
        g.lineTo(x + w - 1.5, y);
        g.lineTo(x + w - 1.5, y + h * 0.78);
        g.quadraticCurveTo(x + w / 2, y + h * 1.06, x + 1.5, y + h * 0.78);
        g.closePath();
        g.fill();
        g.globalAlpha = 0.3;
        g.fillStyle = "#5c4a3c";
        g.fillRect(x + 1.5, y + h * 0.8, w - 3, 2.6);
        g.globalAlpha = 1;
      }
    }
    brushStrokes(g, s, ["#8a7460", "#e2d2bc"], 320, [6, 18], [2, 4], 50);
  });
  const wood = paintedTexture(256, (g, s) => {
    g.fillStyle = "#8a6a48";
    g.fillRect(0, 0, s, s);
    for (let p = 0; p < 5; p++) {
      g.fillStyle = ["#96754f", "#7e5f3f", "#8f6d47"][p % 3] ?? "#8a6a48";
      g.fillRect((p / 5) * s, 0, s / 5 - 2, s);
    }
    brushStrokes(g, s, ["#6e5236", "#a8845c", "#5d4630"], 650, [18, 52], [1.6, 3.4], 60);
  });
  const stone = paintedTexture(256, (g, s) => {
    g.fillStyle = "#7c7468";
    g.fillRect(0, 0, s, s);
    for (let r = 0; r < 5; r++) {
      for (let c = -1; c < 4; c++) {
        const x = ((c + (r % 2 ? 0.5 : 0)) / 4) * s;
        const y = (r / 5) * s;
        g.fillStyle = ["#98907f", "#8a8272", "#a39a88", "#7e7668"][(r * 2 + c + 4) % 4] ?? "#8a8272";
        g.beginPath();
        g.roundRect(x + 2.5, y + 2.5, s / 4 - 5, s / 5 - 5, 9);
        g.fill();
      }
    }
    brushStrokes(g, s, ["#6b6357", "#b3aa97"], 380, [6, 20], [2, 4.5], 70);
  });
  const cloth = paintedTexture(128, (g, s) => {
    g.fillStyle = "#f2ece2";
    g.fillRect(0, 0, s, s);
    brushStrokes(g, s, ["#ddd4c4", "#faf6ec", "#cfc4ae"], 420, [10, 30], [3, 7], 80);
  });
  const foliage = paintedTexture(128, (g, s) => {
    g.fillStyle = "#e6ecd8";
    g.fillRect(0, 0, s, s);
    brushStrokes(g, s, ["#c4d4a8", "#f2f6e2", "#aebf92", "#d8e4bc"], 800, [5, 14], [2.4, 5], 90);
  });
  const crop = paintedTexture(
    256,
    (g, s) => {
      g.fillStyle = "#c9b8a2";
      g.fillRect(0, 0, s, s);
      for (let r = 0; r < 9; r++) {
        g.fillStyle = r % 2 ? "#b7a58c" : "#d8c8ae";
        g.fillRect(0, (r / 9) * s, s, s / 9 - 3);
      }
      brushStrokes(g, s, ["#9a8870", "#e6dcc2"], 700, [8, 24], [2, 4.5], 100);
    },
    4,
  );
  const glow = paintedTexture(128, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
    grad.addColorStop(0, "rgba(255,232,170,1)");
    grad.addColorStop(0.35, "rgba(255,205,110,0.55)");
    grad.addColorStop(1, "rgba(255,205,110,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });
  const smoke = paintedTexture(128, (g, s) => {
    for (let i = 0; i < 9; i++) {
      const x = s / 2 + (hash01(i * 3 + 1) - 0.5) * s * 0.42;
      const y = s / 2 + (hash01(i * 3 + 2) - 0.5) * s * 0.42;
      const r = s * (0.16 + hash01(i * 7) * 0.2);
      const grad = g.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, "rgba(245,242,238,0.55)");
      grad.addColorStop(1, "rgba(245,242,238,0)");
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  });
  return { grass, dirt, cobble, plaster, shingles, wood, stone, cloth, foliage, crop, glow, smoke };
}

type Textures = ReturnType<typeof makeTextures>;

/* ------------------------------------------------------- fabrique */

export interface Factory {
  tex: Textures;
  /** Géométries/matériaux des caches, partagés entre maisons et décor :
   *  jamais disposés quand une maison sort en cours de session. */
  sharedGeometries: ReadonlySet<THREE.BufferGeometry>;
  sharedMaterials: ReadonlySet<THREE.Material>;
  mat: (color: string, opts?: Partial<THREE.MeshStandardMaterialParameters>) => THREE.MeshStandardMaterial;
  box: (w: number, h: number, d: number, m: THREE.Material) => THREE.Mesh;
  cyl: (rt: number, rb: number, h: number, m: THREE.Material, seg?: number) => THREE.Mesh;
  sphere: (r: number, m: THREE.Material, w?: number, h?: number) => THREE.Mesh;
  cone: (r: number, h: number, m: THREE.Material, seg?: number) => THREE.Mesh;
}

export function makeFactory(tex: Textures): Factory {
  const geoCache = new Map<string, THREE.BufferGeometry>();
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  const sharedGeometries = new Set<THREE.BufferGeometry>();
  const sharedMaterials = new Set<THREE.Material>();
  const geo = (key: string, make: () => THREE.BufferGeometry) => {
    let g = geoCache.get(key);
    if (!g) {
      g = make();
      geoCache.set(key, g);
      sharedGeometries.add(g);
    }
    return g;
  };
  const mat: Factory["mat"] = (color, opts) => {
    // Clé sans sérialiser la texture (JSON.stringify d'une Texture
    // avertit en console à chaque appel) : son uuid suffit.
    const key =
      `${color}|${opts?.map?.uuid ?? ""}|${opts?.roughness ?? ""}|${opts?.metalness ?? ""}` +
      `|${opts?.flatShading ? 1 : 0}|${opts?.side ?? ""}|${opts?.transparent ? 1 : 0}` +
      `|${opts?.opacity ?? ""}|${opts?.emissive instanceof THREE.Color ? opts.emissive.getHexString() : String(opts?.emissive ?? "")}`;
    let m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0, ...opts });
      matCache.set(key, m);
      sharedMaterials.add(m);
    }
    return m;
  };
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = true;
    // Recevoir les ombres est réservé au sol, à la place, aux champs
    // et aux murs/toits des maisons (posé explicitement là-bas) :
    // l'auto-ombrage sur de si petites surfaces scintille et coûte un
    // échantillonnage d'ombre par fragment sur toute la scène. Les
    // personnages (characters3d.ts) ne projettent ni ne reçoivent
    // d'ombre de cette carte : un disque doux au sol les ancre.
    o.receiveShadow = false;
    return o;
  };
  return {
    tex,
    sharedGeometries,
    sharedMaterials,
    mat,
    box: (w, h, d, m) => mesh(geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), m),
    cyl: (rt, rb, h, m, seg = 10) =>
      mesh(geo(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), m),
    sphere: (r, m, w = 14, h = 11) => mesh(geo(`s${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h)), m),
    cone: (r, h, m, seg = 10) => mesh(geo(`k${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg)), m),
  };
}

function place<T extends THREE.Object3D>(obj: T, x: number, y: number, z: number): T {
  obj.position.set(x, y, z);
  return obj;
}

/* ---------------------------------------------------------- maisons */

export interface HouseObj {
  group: THREE.Group;
  wallMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  paneMat: THREE.MeshStandardMaterial;
  lanternPaneMat: THREE.MeshStandardMaterial;
  lanternGlow: THREE.Sprite;
  smoke: THREE.Sprite[];
  cross: THREE.Group;
  wallColor: string;
  roofColor: string;
  accentColor: string;
  alive: boolean;
  scaleTarget: number;
  scaleCurrent: number;
  phase: number;
}

/** Une chaumière à colombages, largeur 1, porte vers +Z (la place).
 *  smokePuffs : bouffées de fumée de la cheminée, par palier de
 *  taille du village (voir smokePuffsForHouses). */
export function buildHouse(
  f: Factory,
  index: number,
  detail: boolean,
  smokePuffs: number,
): HouseObj {
  const { tex } = f;
  const wallColor = WALL_TINTS[index % WALL_TINTS.length] ?? "#f2e3c2";
  const roofColor = ROOF_COLORS[index % ROOF_COLORS.length] ?? "#8a4a32";
  const accentColor = ACCENT_COLORS[index % ACCENT_COLORS.length] ?? "#7a4a8c";
  const wallMat = new THREE.MeshStandardMaterial({ map: tex.plaster, color: wallColor, roughness: 0.92 });
  const roofMat = new THREE.MeshStandardMaterial({ map: tex.shingles, color: roofColor, roughness: 0.95 });
  const accentMat = new THREE.MeshStandardMaterial({ map: tex.cloth, color: accentColor, roughness: 0.9 });
  const paneMat = new THREE.MeshStandardMaterial({
    color: "#9fb8c4",
    roughness: 0.35,
    emissive: new THREE.Color("#ffb84d"),
    emissiveIntensity: 0,
  });
  const lanternPaneMat = paneMat.clone();
  const timber = f.mat("#5d4630", { map: tex.wood });
  const darkWood = f.mat("#4a3423", { map: tex.wood });
  const stoneMat = f.mat("#a39a88", { map: tex.stone });

  const g = new THREE.Group();
  // soubassement de pierre et murs
  g.add(place(f.box(1.02, 0.12, 0.86, stoneMat), 0, 0.06, 0));
  const walls = place(f.box(0.92, 0.52, 0.74, wallMat), 0, 0.37, 0);
  walls.receiveShadow = true;
  g.add(walls);
  // colombages sur la façade
  for (const x of [-0.43, -0.15, 0.15, 0.43]) {
    const beam = place(f.box(0.05, 0.52, 0.025, timber), x, 0.37, 0.378);
    beam.castShadow = false;
    g.add(beam);
  }
  for (const y of [0.14, 0.6]) {
    const beam = place(f.box(0.94, 0.05, 0.025, timber), 0, y, 0.378);
    beam.castShadow = false;
    g.add(beam);
  }
  if (detail) {
    for (const sx of [-1, 1]) {
      const diag = place(f.box(0.045, 0.34, 0.02, timber), sx * 0.29, 0.47, 0.38);
      diag.rotation.z = sx * 0.62;
      diag.castShadow = false;
      g.add(diag);
      // colombages latéraux
      for (const z of [-0.3, 0, 0.3]) {
        const beam = place(f.box(0.025, 0.52, 0.05, timber), sx * 0.468, 0.37, z);
        beam.castShadow = false;
        g.add(beam);
      }
    }
  }
  // pignons triangulaires
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.37, 0.62);
  gableShape.lineTo(0.37, 0.62);
  gableShape.lineTo(0, 1.0);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.04, bevelEnabled: false });
  for (const sx of [-1, 1]) {
    const gable = new THREE.Mesh(gableGeo, wallMat);
    gable.rotation.y = Math.PI / 2;
    gable.position.set(sx * 0.44, 0, 0);
    gable.castShadow = true;
    gable.receiveShadow = true;
    g.add(gable);
  }
  // toit : deux pans de tuiles, faîtière, débord
  for (const sz of [-1, 1]) {
    const slab = place(f.box(1.12, 0.055, 0.68, roofMat), 0, 0.815, sz * 0.225);
    slab.rotation.x = sz * 0.735;
    slab.receiveShadow = true;
    g.add(slab);
  }
  const ridge = place(f.cyl(0.038, 0.038, 1.14, darkWood, 8), 0, 1.045, 0);
  ridge.rotation.z = Math.PI / 2;
  g.add(ridge);
  // cheminée et sa fumée
  g.add(place(f.box(0.14, 0.38, 0.14, stoneMat), 0.29, 1.02, -0.13));
  g.add(place(f.box(0.19, 0.055, 0.19, stoneMat), 0.29, 1.22, -0.13));
  const smoke: THREE.Sprite[] = [];
  for (let i = 0; i < smokePuffs; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex.smoke, transparent: true, opacity: 0, depthWrite: false }),
    );
    sp.position.set(0.29, 1.3, -0.13);
    g.add(sp);
    smoke.push(sp);
  }
  // porte cintrée, seuil, poignée dorée
  const doorShape = new THREE.Shape();
  doorShape.moveTo(-0.105, 0);
  doorShape.lineTo(-0.105, 0.24);
  doorShape.quadraticCurveTo(-0.105, 0.36, 0, 0.36);
  doorShape.quadraticCurveTo(0.105, 0.36, 0.105, 0.24);
  doorShape.lineTo(0.105, 0);
  doorShape.closePath();
  const door = new THREE.Mesh(
    new THREE.ExtrudeGeometry(doorShape, { depth: 0.04, bevelEnabled: false }),
    f.mat("#6b4a30", { map: tex.wood }),
  );
  door.position.set(0, 0.1, 0.36);
  door.castShadow = true;
  g.add(door);
  g.add(place(f.box(0.3, 0.05, 0.16, stoneMat), 0, 0.045, 0.47));
  const knob = place(f.sphere(0.02, f.mat("#e3c169", { roughness: 0.4, metalness: 0.55 }), 8, 6), 0.065, 0.27, 0.415);
  knob.castShadow = false;
  g.add(knob);
  // fenêtres de façade : cadre, vitre, croisillons, volets, fleurs
  const windowAt = (x: number, y: number, z: number, ry: number) => {
    const win = new THREE.Group();
    win.position.set(x, y, z);
    win.rotation.y = ry;
    const frame = place(f.box(0.175, 0.205, 0.035, timber), 0, 0, 0);
    frame.castShadow = false;
    win.add(frame);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.135, 0.165), paneMat);
    pane.position.z = 0.021;
    win.add(pane);
    const mullV = place(f.box(0.016, 0.165, 0.012, timber), 0, 0, 0.026);
    const mullH = place(f.box(0.135, 0.016, 0.012, timber), 0, 0, 0.026);
    mullV.castShadow = mullH.castShadow = false;
    win.add(mullV, mullH);
    if (detail) {
      for (const sx of [-1, 1]) {
        const shutter = place(f.box(0.075, 0.2, 0.018, accentMat), sx * 0.128, 0, 0.004);
        shutter.castShadow = false;
        win.add(shutter);
      }
      const box = place(f.box(0.19, 0.045, 0.06, darkWood), 0, -0.13, 0.035);
      box.castShadow = false;
      win.add(box);
      for (let i = 0; i < 5; i++) {
        const flower = place(
          f.sphere(0.021, f.mat(["#c65a6e", "#e3c169", "#ece1c6", "#9c5468"][i % 4] ?? "#c65a6e"), 7, 5),
          -0.07 + i * 0.035,
          -0.095,
          0.045,
        );
        flower.castShadow = false;
        win.add(flower);
      }
    }
    g.add(win);
  };
  windowAt(-0.29, 0.42, 0.378, 0);
  windowAt(0.29, 0.42, 0.378, 0);
  if (detail) {
    windowAt(0.468, 0.42, 0, Math.PI / 2);
    windowAt(-0.468, 0.42, 0, -Math.PI / 2);
    // œil-de-bœuf sous le pignon
    const attic = new THREE.Mesh(new THREE.CircleGeometry(0.055, 14), paneMat);
    attic.position.set(0.472, 0.78, 0);
    attic.rotation.y = Math.PI / 2;
    g.add(attic);
  }
  // lanterne près de la porte
  const lantern = new THREE.Group();
  lantern.position.set(0.19, 0.5, 0.44);
  const bracket = place(f.box(0.02, 0.02, 0.1, darkWood), 0, 0.09, -0.04);
  bracket.castShadow = false;
  lantern.add(bracket);
  const lampFrame = place(f.box(0.075, 0.105, 0.075, darkWood), 0, 0, 0);
  lampFrame.castShadow = false;
  lantern.add(lampFrame);
  const lampPane = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.085, 0.058), lanternPaneMat);
  lantern.add(lampPane);
  const lampCap = place(f.cone(0.065, 0.05, darkWood, 4), 0, 0.075, 0);
  lampCap.rotation.y = Math.PI / 4;
  lampCap.castShadow = false;
  lantern.add(lampCap);
  const lanternGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex.glow,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  lanternGlow.scale.set(0.62, 0.62, 1);
  lantern.add(lanternGlow);
  g.add(lantern);
  // jardin : buissons aux coins, et un petit trésor selon la maison
  const bushMat = f.mat("#3d6b38", { map: tex.foliage, flatShading: true });
  for (const sx of [-1, 1]) {
    const bush = place(f.sphere(0.13, bushMat, 9, 7), sx * 0.48, 0.1, 0.34);
    bush.scale.set(1, 0.72, 1);
    g.add(bush);
  }
  if (detail) {
    const variant = index % 3;
    if (variant === 0) {
      // tonneau
      const barrel = place(f.cyl(0.085, 0.095, 0.2, f.mat("#7e5f3f", { map: tex.wood }), 11), -0.56, 0.1, 0.18);
      g.add(barrel);
      for (const y of [0.045, 0.155]) {
        const hoop = place(f.cyl(0.098, 0.098, 0.018, darkWood, 11), -0.56, y, 0.18);
        hoop.castShadow = false;
        g.add(hoop);
      }
    } else if (variant === 1) {
      // caisses de pommes
      g.add(place(f.box(0.2, 0.13, 0.16, f.mat("#96754f", { map: tex.wood })), 0.57, 0.065, 0.16));
      for (let i = 0; i < 4; i++) {
        const apple = place(
          f.sphere(0.032, f.mat(i % 2 ? "#b03a2e" : "#7fae58"), 8, 6),
          0.51 + (i % 2) * 0.09,
          0.15,
          0.12 + Math.floor(i / 2) * 0.08,
        );
        apple.castShadow = false;
        g.add(apple);
      }
    } else {
      // tas de bois
      for (let i = 0; i < 5; i++) {
        const log = place(
          f.cyl(0.038, 0.038, 0.3, f.mat("#6e5236", { map: tex.wood }), 8),
          -0.58,
          0.045 + Math.floor(i / 3) * 0.07,
          0.06 + (i % 3) * 0.085,
        );
        log.rotation.z = Math.PI / 2;
        g.add(log);
      }
    }
  }
  // croix de la maison endeuillée, cachée tant que le joueur vit
  const cross = new THREE.Group();
  const crossMat = f.mat("#cfc8b8", { map: tex.stone });
  cross.add(place(f.box(0.045, 0.3, 0.045, crossMat), 0, 0.15, 0));
  cross.add(place(f.box(0.19, 0.045, 0.045, crossMat), 0, 0.21, 0));
  cross.position.set(-0.34, 0, 0.52);
  cross.visible = false;
  g.add(cross);

  // Fusion du statique par matériau (voir mergeStatic.ts) : la
  // croix de deuil reste à part (elle apparaît à la mort), les
  // fumées et le halo de lanterne sont des sprites, intacts. Les
  // matériaux murs/toit/volets/vitres restent ceux de la maison :
  // deuil et fenêtres allumées continuent de les piloter.
  mergeStaticMeshes(g, (obj) => obj === cross);

  return {
    group: g,
    wallMat,
    roofMat,
    accentMat,
    paneMat,
    lanternPaneMat,
    lanternGlow,
    smoke,
    cross,
    wallColor,
    roofColor,
    accentColor,
    alive: true,
    scaleTarget: 1,
    scaleCurrent: 1,
    phase: hash01(index * 13 + 5) * Math.PI * 2,
  };
}

function setHouseAlive(h: HouseObj, alive: boolean) {
  if (h.alive === alive) return;
  h.alive = alive;
  h.cross.visible = !alive;
  if (alive) {
    h.wallMat.color.set(h.wallColor);
    h.roofMat.color.set(h.roofColor);
    h.accentMat.color.set(h.accentColor);
  } else {
    // maison grise et sombre, volets fermés sur le deuil
    h.wallMat.color.set(h.wallColor).lerp(new THREE.Color("#4a4652"), 0.72);
    h.roofMat.color.set(h.roofColor).lerp(new THREE.Color("#38343f"), 0.75);
    h.accentMat.color.set("#4c4854");
  }
}

/* ------------------------------------------------------- personnages */

// Les villageois et les loups-garous vivent dans characters3d.ts —
// des modèles prêts, riggés et animés par des pros (KayKit CC0),
// intégrés le 2026-12-18 à la demande de Hugo : la marche maison
// ne paraissait pas naturelle.

/* ------------------------------------------------------------- décor */

const TREE_SPOTS: [number, number, number][] = [
  [4, 8, 30], [11, 4, 24], [20, 7, 27], [82, 5, 26], [91, 9, 32], [96, 20, 25],
  [3, 26, 24], [97, 38, 28], [2, 52, 27], [97, 62, 24], [5, 78, 30], [14, 92, 25],
  [30, 95, 28], [70, 95, 26], [87, 90, 31], [95, 80, 24], [38, 4, 22], [63, 3.5, 24],
  [7, 40, 20], [93, 50, 20], [24, 90, 20], [78, 88, 21],
];
const LAMP_SPOTS = [
  { x: 0.345, y: 0.33 },
  { x: 0.655, y: 0.33 },
  { x: 0.325, y: 0.45 },
  { x: 0.675, y: 0.45 },
  { x: 0.355, y: 0.57 },
  { x: 0.645, y: 0.57 },
];
const STALL_SPOTS: [number, number, number, string][] = [
  [0.33, 0.33, -0.31, "#a83226"],
  [0.672, 0.318, 0.28, "#3f6d8e"],
  [0.318, 0.548, 0.24, "#b07a35"],
  [0.684, 0.556, -0.24, "#4a7a52"],
];

/** Arbre du village, hauteur ~1 : feuillu en boules peintes ou sapin. */
export function buildTree(f: Factory, index: number): { group: THREE.Group; crown: THREE.Group } {
  const { tex } = f;
  const g = new THREE.Group();
  const crown = new THREE.Group();
  const trunkMat = f.mat("#5d4630", { map: tex.wood });
  const pine = index % 3 === 2;
  const autumn = index % 7 === 3;
  if (pine) {
    g.add(place(f.cyl(0.035, 0.055, 0.34, trunkMat, 8), 0, 0.17, 0));
    const greens = ["#2e5c3a", "#386b42", "#2a5234"];
    for (let i = 0; i < 3; i++) {
      const tier = place(
        f.cone(0.34 - i * 0.085, 0.42, f.mat(greens[i % 3] ?? "#2e5c3a", { map: tex.foliage, flatShading: true }), 9),
        0,
        0.42 + i * 0.24,
        0,
      );
      crown.add(tier);
    }
  } else {
    const trunk = place(f.cyl(0.04, 0.07, 0.46, trunkMat, 8), 0, 0.23, 0);
    trunk.rotation.z = (hash01(index * 7) - 0.5) * 0.14;
    g.add(trunk);
    for (const sx of [-1, 1]) {
      const branch = place(f.cyl(0.018, 0.03, 0.3, trunkMat, 6), sx * 0.11, 0.5, 0);
      branch.rotation.z = sx * -0.85;
      g.add(branch);
    }
    const greens = autumn
      ? ["#c47a35", "#b0652e", "#d19a4a", "#a85a34"]
      : ["#3d7745", "#47824c", "#33663a", "#54904f"];
    const blobs: [number, number, number, number][] = [
      [0, 0.78, 0, 0.34],
      [-0.24, 0.64, 0.05, 0.24],
      [0.25, 0.66, -0.04, 0.25],
      [0.05, 0.62, 0.2, 0.22],
      [-0.06, 0.94, -0.08, 0.24],
    ];
    blobs.forEach(([x, y, z, r], i) => {
      const blob = place(
        new THREE.Mesh(
          new THREE.IcosahedronGeometry(r, 1),
          f.mat(greens[i % greens.length] ?? "#3d7745", { map: tex.foliage, flatShading: true }),
        ),
        x,
        y,
        z,
      );
      blob.castShadow = true;
      blob.receiveShadow = false;
      blob.scale.y = 0.88;
      crown.add(blob);
    });
    if (index % 4 === 0) {
      // pommes dans le feuillage
      for (let i = 0; i < 6; i++) {
        const apple = place(
          f.sphere(0.028, f.mat("#b03a2e", { roughness: 0.5 }), 7, 6),
          (hash01(index * 31 + i * 3) - 0.5) * 0.62,
          0.58 + hash01(index * 17 + i * 5) * 0.42,
          0.24 + hash01(index * 13 + i) * 0.12,
        );
        apple.castShadow = false;
        crown.add(apple);
      }
    }
  }
  g.add(crown);
  // Fusion statique : la couronne balance d'un bloc (ses boules
  // fusionnées par teinte), le tronc et ses branches aussi.
  mergeStaticMeshes(crown);
  mergeStaticMeshes(g, (obj) => obj === crown);
  return { group: g, crown };
}

/** Étal du marché, auvent rayé, largeur ~1. */
export function buildStall(f: Factory, color: string, index: number): THREE.Group {
  const { tex } = f;
  const g = new THREE.Group();
  const woodMat = f.mat("#8a6a48", { map: tex.wood });
  const darkWood = f.mat("#5d4630", { map: tex.wood });
  g.add(place(f.box(0.92, 0.1, 0.5, woodMat), 0, 0.42, 0));
  g.add(place(f.box(0.84, 0.34, 0.42, darkWood), 0, 0.2, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(f.cyl(0.025, 0.025, 0.95, darkWood, 7), sx * 0.44, 0.48, sz * 0.24));
    }
  }
  // auvent rayé peint
  const canopyTex = paintedTexture(256, (ctx, s) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? "#ece1c6" : color;
      ctx.fillRect((i / 8) * s, 0, s / 8, s);
    }
    brushStrokes(ctx, s, ["rgba(90,64,32,0.55)", "rgba(255,250,235,0.6)"], 240, [10, 30], [3, 7], 200 + index);
  });
  const canopyMat = new THREE.MeshStandardMaterial({ map: canopyTex, roughness: 0.95, side: THREE.DoubleSide });
  const canopy = place(f.box(1.06, 0.035, 0.68, canopyMat), 0, 0.98, 0);
  canopy.rotation.x = 0.16;
  g.add(canopy);
  const fringe = place(f.box(1.06, 0.09, 0.02, canopyMat), 0, 0.9, 0.345);
  fringe.castShadow = false;
  g.add(fringe);
  // marchandises : fruits, pains, fromages selon l'étal
  const goods: [string, number][] =
    index % 3 === 0
      ? [["#b03a2e", 0.055], ["#e08a3a", 0.055], ["#7fae58", 0.05]]
      : index % 3 === 1
        ? [["#d9a860", 0.07], ["#c98f45", 0.065], ["#e8c078", 0.06]]
        : [["#e8c860", 0.075], ["#d9b84a", 0.07], ["#f0d888", 0.065]];
  goods.forEach(([c, r], pile) => {
    const px = -0.28 + pile * 0.28;
    for (let i = 0; i < 5; i++) {
      const item = place(
        f.sphere(r, f.mat(c, { roughness: 0.6 }), 9, 7),
        px + (hash01(index * 41 + pile * 7 + i * 3) - 0.5) * 0.13,
        0.52 + (i === 4 ? r * 1.1 : 0),
        (hash01(index * 29 + pile * 5 + i) - 0.5) * 0.24,
      );
      item.scale.y = 0.82;
      g.add(item);
    }
    const crate = place(f.box(0.24, 0.07, 0.34, woodMat), px, 0.485, 0);
    crate.castShadow = false;
    g.add(crate);
  });
  // tonneau à côté
  g.add(place(f.cyl(0.11, 0.125, 0.27, f.mat("#7e5f3f", { map: tex.wood }), 11), 0.62, 0.135, 0.12));
  mergeStaticMeshes(g);
  return g;
}

/** Réverbère de la place, hauteur ~1,6. */
export function buildLamp(f: Factory): {
  group: THREE.Group;
  paneMat: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
} {
  const { tex } = f;
  const g = new THREE.Group();
  const iron = f.mat("#2e2a33", { roughness: 0.6, metalness: 0.35 });
  g.add(place(f.cyl(0.09, 0.13, 0.16, iron, 9), 0, 0.08, 0));
  g.add(place(f.cyl(0.028, 0.04, 1.34, iron, 8), 0, 0.8, 0));
  const collar = place(f.cyl(0.055, 0.055, 0.06, iron, 8), 0, 1.18, 0);
  collar.castShadow = false;
  g.add(collar);
  const paneMat = new THREE.MeshStandardMaterial({
    color: "#e8dcc0",
    emissive: new THREE.Color("#ffb84d"),
    emissiveIntensity: 0,
    roughness: 0.4,
  });
  const cage = place(f.box(0.19, 0.26, 0.19, iron), 0, 1.52, 0);
  g.add(cage);
  const pane = new THREE.Mesh(new THREE.BoxGeometry(0.155, 0.22, 0.155), paneMat);
  pane.position.y = 1.52;
  g.add(pane);
  const cap = place(f.cone(0.19, 0.15, iron, 4), 0, 1.72, 0);
  cap.rotation.y = Math.PI / 4;
  g.add(cap);
  g.add(place(f.sphere(0.035, f.mat("#c9a24b", { metalness: 0.5, roughness: 0.4 }), 8, 6), 0, 1.83, 0));
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex.glow,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.scale.set(1.7, 1.7, 1);
  glow.position.y = 1.52;
  g.add(glow);
  // Fusion statique, vitre exclue : son émission pulse la nuit.
  mergeStaticMeshes(g, (obj) => obj === pane);
  return { group: g, paneMat, glow };
}

/** Le puits de la place, rayon ~0,55. */
export function buildWell(f: Factory): { group: THREE.Group; water: THREE.Mesh } {
  const { tex } = f;
  const g = new THREE.Group();
  const stoneMat = f.mat("#a39a88", { map: tex.stone });
  const darkWood = f.mat("#5d4630", { map: tex.wood });
  const ring = place(f.cyl(0.55, 0.6, 0.42, stoneMat, 14), 0, 0.21, 0);
  g.add(ring);
  const rim = place(f.cyl(0.6, 0.58, 0.09, stoneMat, 14), 0, 0.45, 0);
  g.add(rim);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(0.47, 20),
    new THREE.MeshStandardMaterial({
      color: "#3f6d8e",
      roughness: 0.18,
      metalness: 0.1,
      emissive: new THREE.Color("#1d3a52"),
      emissiveIntensity: 0.35,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.4;
  water.receiveShadow = true;
  g.add(water);
  for (const sx of [-1, 1]) {
    g.add(place(f.box(0.09, 1.05, 0.09, darkWood), sx * 0.52, 0.62, 0));
  }
  const crank = place(f.cyl(0.045, 0.045, 1.1, darkWood, 9), 0, 1.02, 0);
  crank.rotation.z = Math.PI / 2;
  g.add(crank);
  const rope = place(f.cyl(0.012, 0.012, 0.42, f.mat("#d9c49a"), 5), 0, 0.82, 0);
  rope.castShadow = false;
  g.add(rope);
  const bucket = place(f.cyl(0.11, 0.085, 0.16, f.mat("#7e5f3f", { map: tex.wood }), 10), 0, 0.56, 0);
  g.add(bucket);
  // petit toit de tuiles
  const roofMat = new THREE.MeshStandardMaterial({ map: tex.shingles, color: "#7c3f2e", roughness: 0.95 });
  for (const sz of [-1, 1]) {
    const slab = place(f.box(1.3, 0.045, 0.52, roofMat), 0, 1.32, sz * 0.19);
    slab.rotation.x = sz * 0.62;
    g.add(slab);
  }
  const ridge = place(f.cyl(0.032, 0.032, 1.32, darkWood, 8), 0, 1.47, 0);
  ridge.rotation.z = Math.PI / 2;
  g.add(ridge);
  // Fusion statique, eau exclue : son émission scintille.
  mergeStaticMeshes(g, (obj) => obj === water);
  return { group: g, water };
}

/* ------------------------------------------------------------ scène */

interface LightPreset {
  bg: THREE.Color;
  fog: THREE.Color;
  fogNear: number;
  fogFar: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiInt: number;
  sun: THREE.Color;
  sunInt: number;
  sunPos: THREE.Vector3;
  exposure: number;
  windowGlow: number;
  lampGlow: number;
  firefly: number;
  star: number;
  mist: number;
  cloud: THREE.Color;
  cloudOpacity: number;
}

const LIGHT_PRESETS: Record<VillageLighting, LightPreset> = {
  day: {
    bg: new THREE.Color("#a9cbb8"),
    fog: new THREE.Color("#a9cbb8"),
    fogNear: 58,
    fogFar: 135,
    hemiSky: new THREE.Color("#fff3d4"),
    hemiGround: new THREE.Color("#4a6b3a"),
    hemiInt: 1.05,
    sun: new THREE.Color("#ffe3ae"),
    sunInt: 2.7,
    sunPos: new THREE.Vector3(17, 27, 11),
    exposure: 1.06,
    windowGlow: 0.04,
    lampGlow: 0,
    firefly: 0,
    star: 0,
    mist: 0.02,
    cloud: new THREE.Color("#fdf6e8"),
    cloudOpacity: 0.82,
  },
  dawn: {
    bg: new THREE.Color("#e3ac84"),
    fog: new THREE.Color("#dca37e"),
    fogNear: 48,
    fogFar: 118,
    hemiSky: new THREE.Color("#ffd9b0"),
    hemiGround: new THREE.Color("#4c5c38"),
    hemiInt: 0.78,
    sun: new THREE.Color("#ffb37a"),
    sunInt: 2.15,
    sunPos: new THREE.Vector3(24, 11, 7),
    exposure: 1.02,
    windowGlow: 0.75,
    lampGlow: 0.65,
    firefly: 0.25,
    star: 0.12,
    mist: 0.13,
    cloud: new THREE.Color("#f6cfae"),
    cloudOpacity: 0.7,
  },
  night: {
    bg: new THREE.Color("#111838"),
    fog: new THREE.Color("#141c3d"),
    fogNear: 42,
    fogFar: 112,
    hemiSky: new THREE.Color("#7286c9"),
    hemiGround: new THREE.Color("#1c2b22"),
    hemiInt: 0.44,
    sun: new THREE.Color("#aebfff"),
    sunInt: 0.92,
    sunPos: new THREE.Vector3(-16, 25, -7),
    exposure: 0.9,
    windowGlow: 1.65,
    lampGlow: 1,
    firefly: 1,
    star: 1,
    mist: 0.1,
    cloud: new THREE.Color("#2c3560"),
    cloudOpacity: 0.42,
  },
};

export interface Village3DProps {
  houses: Village3DHouse[];
  tokens: Village3DToken[];
  lighting: VillageLighting;
  center: { x: number; y: number };
  houseVmin: number;
  tokenVmin: number;
  /** WebGL indisponible ou perdu : l'ancien village vectoriel reprend. */
  onFail: () => void;
  /** Position écran (%) d'un villageois éveillé ou en discussion,
      pour son étiquette et sa bulle. */
  onTokenScreen?: (id: string, xPct: number, yPct: number) => void;
  /** Discussions dont les bulles sont affichées (changements seuls). */
  onChatChange?: (pairs: ChatPair[]) => void;
  /** Marche réelle de chaque personnage, à chaque image, pour les
   *  pas ambiants de la table (voir footsteps.ts). Absent sur
   *  l'écran du narrateur : le placement reste muet. */
  onMovement?: (sources: MovementSoundSource[]) => void;
}

export function Village3D(props: Village3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const syncRef = useRef<(() => void) | null>(null);
  const signature = JSON.stringify({
    h: props.houses,
    t: props.tokens,
    l: props.lighting,
    hv: props.houseVmin,
    tv: props.tokenVmin,
  });

  useEffect(() => {
    syncRef.current?.();
  }, [signature]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      if (!renderer.getContext()) throw new Error("no webgl");
    } catch {
      propsRef.current.onFail();
      return;
    }
    // Mouvement réduit suivi en direct : basculer le réglage du
    // système en pleine partie (projecteur, accessibilité) doit
    // calmer le village aussitôt, comme le CSS le fait déjà pour
    // l'interface — pas seulement au prochain montage de l'écran.
    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = reducedMotionQuery.matches;
    const onReducedMotionChange = () => {
      reducedMotion = reducedMotionQuery.matches;
    };
    reducedMotionQuery.addEventListener("change", onReducedMotionChange);
    // Les modèles des personnages partent en chargement dès
    // l'ouverture de la table, avant même le premier villageois.
    preloadVillageCharacters();
    // Résolution de rendu : jusqu'à 2× la taille CSS. À 1,5× sur un
    // téléphone à écran 3×, chaque pixel du canevas couvrait 2×2
    // pixels d'écran et les silhouettes des personnages — quelques
    // dizaines de pixels de haut — rampaient de pixel en pixel en
    // avançant : un tremblement de haut en bas. Le plafond descend
    // par palier quand le village grandit (voir villageQuality.ts),
    // et si l'appareil ne suit pas, la boucle d'images redescend
    // encore par paliers (voir plus bas) plutôt que de laisser la
    // cadence s'effondrer ; elle remonte lentement quand l'appareil
    // suit largement.
    let pixelRatioCap = pixelRatioCapForHouses(
      propsRef.current.houses.length,
      window.devicePixelRatio || 1,
    );
    let pixelRatio = pixelRatioCap;
    renderer.setPixelRatio(pixelRatio);
    renderer.shadowMap.enabled = true;
    // PCF douce : les bords d'ombre des personnages ne scintillent plus
    // en marchant (le PCF sec faisait « trembler » leurs silhouettes).
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.appendChild(renderer.domElement);
    const onContextLost = (e: Event) => {
      e.preventDefault();
      propsRef.current.onFail();
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.5, 260);
    camera.position.set(0, 23, 24);
    camera.lookAt(0, 0, -2);
    camera.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster();

    const hemi = new THREE.HemisphereLight("#fff3d4", "#4a6b3a", 1.05);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight("#ffe3ae", 2.7);
    sun.position.set(17, 27, 11);
    sun.castShadow = true;
    // Carte d'ombre par palier de taille de village (2048 jusqu'à
    // 26 maisons, 1536 puis 1024 au-delà) : sa passe redessine
    // tous les projeteurs chaque image, son coût suit le carré de
    // sa taille.
    let shadowTierSize = shadowMapSizeForHouses(propsRef.current.houses.length);
    sun.shadow.mapSize.set(shadowTierSize, shadowTierSize);
    sun.shadow.camera.left = -21;
    sun.shadow.camera.right = 21;
    sun.shadow.camera.top = 21;
    sun.shadow.camera.bottom = -21;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);
    scene.add(sun.target);
    // Changer la taille de la carte d'ombre : l'ancienne texture
    // est libérée, three en alloue une neuve à la prochaine image.
    const applyShadowSize = (size: number) => {
      if (sun.shadow.mapSize.x === size) return;
      sun.shadow.mapSize.set(size, size);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    };
    // halo chaud de la place, la nuit
    const plazaLight = new THREE.PointLight("#ffb84d", 0, 30, 1.6);
    plazaLight.position.set(0, 4.5, 0);
    scene.add(plazaLight);

    const tex = makeTextures();
    const f = makeFactory(tex);

    /* ---- sol, place, champs, mare ---- */
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ map: tex.grass, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    scene.add(ground);

    const plaza = new THREE.Mesh(
      new THREE.CircleGeometry(1, 44),
      new THREE.MeshStandardMaterial({ map: tex.cobble, roughness: 0.95 }),
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.015;
    plaza.receiveShadow = true;
    scene.add(plaza);
    const plazaRim = new THREE.Mesh(
      new THREE.RingGeometry(0.965, 1.005, 44),
      new THREE.MeshStandardMaterial({ map: tex.stone, color: "#9a8a72", roughness: 0.95 }),
    );
    plazaRim.rotation.x = -Math.PI / 2;
    plazaRim.position.y = 0.022;
    plazaRim.receiveShadow = true;
    scene.add(plazaRim);

    interface DecorItem {
      group: THREE.Group;
      pt: { x: number; y: number };
      /** Largeur visée, en fraction de la largeur d'écran. */
      widthFrac: number;
      rotY: number;
      y: number;
    }
    const decor: DecorItem[] = [];
    const addDecor = (group: THREE.Group, pt: { x: number; y: number }, widthFrac: number, rotY = 0, y = 0) => {
      scene.add(group);
      decor.push({ group, pt, widthFrac, rotY, y });
      return group;
    };

    // champs cultivés aux coins
    const fieldDefs: [number, number, number, number, number, string][] = [
      [0.11, 0.735, 0.3, 0.19, -0.24, "#c9a24b"],
      [0.905, 0.18, 0.29, 0.18, 0.21, "#a8b45c"],
      [0.18, 0.135, 0.24, 0.15, 0.16, "#7fae58"],
      [0.87, 0.815, 0.3, 0.19, -0.16, "#8aa854"],
    ];
    const fields = fieldDefs.map(([x, y, w, h, rot, tint]) => {
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ map: tex.crop, color: tint, roughness: 1 }),
      );
      mesh.receiveShadow = true;
      const grp = new THREE.Group();
      grp.add(mesh);
      addDecor(grp, { x, y }, w, rot, 0.006);
      return { grp, mesh, hFrac: h };
    });

    // mare et roseaux
    const pond = new THREE.Group();
    const pondRim = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1.09, 30),
      new THREE.MeshStandardMaterial({ map: tex.dirt, color: "#b7a37e", roughness: 1 }),
    );
    pondRim.rotation.x = -Math.PI / 2;
    pondRim.position.y = 0.008;
    pondRim.receiveShadow = true;
    pond.add(pondRim);
    const pondWater = new THREE.Mesh(
      new THREE.CircleGeometry(1, 30),
      new THREE.MeshStandardMaterial({
        color: "#4d84a8",
        roughness: 0.16,
        metalness: 0.08,
        emissive: new THREE.Color("#1d3a52"),
        emissiveIntensity: 0.3,
      }),
    );
    pondWater.rotation.x = -Math.PI / 2;
    pondWater.position.y = 0.012;
    pondWater.receiveShadow = true;
    pond.add(pondWater);
    const pondShine = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 22),
      new THREE.MeshBasicMaterial({ color: "#cfe6f2", transparent: true, opacity: 0.35, depthWrite: false }),
    );
    pondShine.rotation.x = -Math.PI / 2;
    pondShine.position.set(-0.25, 0.02, -0.18);
    pondShine.scale.set(1, 0.55, 1);
    pond.add(pondShine);
    const reedMat = f.mat("#4a7a52", { map: tex.foliage, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + hash01(i * 7) * 0.3;
      const reed = place(f.cone(0.035, 0.34, reedMat, 6), Math.cos(a) * 0.98, 0.15, Math.sin(a) * 0.98);
      reed.rotation.z = (hash01(i * 3) - 0.5) * 0.35;
      pond.add(reed);
    }
    // Fusion statique (roseaux compris), reflet exclu : il glisse.
    mergeStaticMeshes(pond, (obj) => obj === pondShine);
    addDecor(pond, { x: 0.118, y: 0.862 }, 0.172, 0, 0.004);

    // puits, étals, réverbères, arbres
    const well = buildWell(f);
    scene.add(well.group);
    const stalls: THREE.Group[] = [];
    STALL_SPOTS.forEach(([x, y, rot, color], i) => {
      const stall = buildStall(f, color, i);
      stalls.push(stall);
      addDecor(stall, { x, y }, 0.064, -rot);
    });
    const lamps = LAMP_SPOTS.map((pt) => {
      const lamp = buildLamp(f);
      addDecor(lamp.group, pt, 0.016);
      return lamp;
    });
    const trees = TREE_SPOTS.map(([x, y, s], i) => {
      const tree = buildTree(f, i);
      addDecor(tree.group, { x: x / 100, y: y / 100 }, (s * 2.1) / 1000, hash01(i * 19) * Math.PI * 2);
      return { ...tree, phase: hash01(i * 23) * Math.PI * 2 };
    });

    // collines et forêt lointaine, au nord du village : posées en
    // coordonnées monde, fusionnées par matériau en trois maillages
    // (deux teintes de collines, les 46 pins) au lieu de 51.
    const backdrop = new THREE.Group();
    const hillMat = f.mat("#4a7050", { map: tex.foliage, flatShading: true });
    const hillMat2 = f.mat("#3d6258", { map: tex.foliage, flatShading: true });
    [
      [-34, -52, 30, 9],
      [-8, -58, 38, 12],
      [22, -54, 32, 10],
      [46, -48, 26, 8],
      [-52, -42, 26, 8],
    ].forEach(([x, z, r, h], i) => {
      const hill = place(f.sphere(r ?? 30, i % 2 ? hillMat2 : hillMat, 18, 12), x ?? 0, -(r ?? 30) + (h ?? 9), z ?? -50);
      hill.castShadow = false;
      hill.receiveShadow = false;
      backdrop.add(hill);
    });
    const farPineMat = f.mat("#2a5234", { map: tex.foliage, flatShading: true });
    for (let i = 0; i < 46; i++) {
      const x = -58 + i * 2.6 + (hash01(i * 7) - 0.5) * 1.6;
      const z = -34 - hash01(i * 11) * 9;
      const h = 4.6 + hash01(i * 13) * 3.4;
      const pine = place(f.cone(h * 0.3, h, farPineMat, 8), x, h / 2 - 0.2, z);
      pine.castShadow = false;
      pine.receiveShadow = false;
      backdrop.add(pine);
    }
    mergeStaticMeshes(backdrop);
    scene.add(backdrop);

    // lune, étoiles, nuages, oiseaux
    const moonMat = new THREE.MeshBasicMaterial({ color: "#f2ead2", transparent: true, opacity: 0, fog: false });
    const moon = new THREE.Mesh(new THREE.CircleGeometry(2.6, 32), moonMat);
    moon.position.set(19, 17.5, -62);
    scene.add(moon);
    const moonGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex.glow,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    moonGlow.scale.set(17, 17, 1);
    moonGlow.position.copy(moon.position);
    scene.add(moonGlow);
    const starGeo = new THREE.BufferGeometry();
    {
      const pts: number[] = [];
      for (let i = 0; i < 340; i++) {
        pts.push((hash01(i * 3 + 1) - 0.5) * 150, 7 + hash01(i * 3 + 2) * 42, -66 - hash01(i * 3 + 3) * 14);
      }
      starGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    }
    const starMat = new THREE.PointsMaterial({
      color: "#e8ecff",
      size: 0.32,
      map: tex.glow,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    scene.add(new THREE.Points(starGeo, starMat));

    const cloudMat = new THREE.MeshStandardMaterial({
      color: "#fdf6e8",
      roughness: 1,
      flatShading: true,
      transparent: true,
      opacity: 0.82,
    });
    const clouds: { group: THREE.Group; speed: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const cloud = new THREE.Group();
      const puffs = 4 + Math.floor(hash01(i * 7) * 3);
      for (let p = 0; p < puffs; p++) {
        const puff = place(
          f.sphere(1.5 + hash01(i * 31 + p * 7) * 1.7, cloudMat, 10, 8),
          p * 2.1 - puffs,
          (hash01(i * 17 + p) - 0.5) * 0.9,
          (hash01(i * 13 + p * 3) - 0.5) * 1.6,
        );
        puff.scale.y = 0.52;
        puff.castShadow = false;
        puff.receiveShadow = false;
        cloud.add(puff);
      }
      cloud.position.set(-52 + hash01(i * 41) * 104, 15 + hash01(i * 43) * 8, -46 - hash01(i * 47) * 14);
      // Les bouffées fusionnées en un maillage : le nuage dérive
      // d'un bloc, comme avant.
      mergeStaticMeshes(cloud);
      scene.add(cloud);
      clouds.push({ group: cloud, speed: 0.35 + hash01(i * 53) * 0.5 });
    }
    const birdMat = new THREE.MeshBasicMaterial({ color: "#2c3040", transparent: true, opacity: 0.75, fog: false });
    const birds: { group: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; phase: number; speed: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const bird = new THREE.Group();
      const wingGeo = new THREE.BoxGeometry(0.85, 0.03, 0.2);
      wingGeo.translate(0.42, 0, 0);
      const wingR = new THREE.Mesh(wingGeo, birdMat);
      const wingL = new THREE.Mesh(wingGeo, birdMat);
      wingL.scale.x = -1;
      bird.add(wingL, wingR);
      bird.position.set(-40 + i * 9, 13.5 + hash01(i * 7) * 4, -42 - i * 2.5);
      scene.add(bird);
      birds.push({ group: bird, wingL, wingR, phase: hash01(i * 11) * 6, speed: 1.5 + hash01(i * 13) * 0.9 });
    }

    // brume basse et lucioles
    const mists: { sprite: THREE.Sprite; baseX: number; speed: number; phase: number }[] = [];
    for (let i = 0; i < 9; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tex.smoke, transparent: true, opacity: 0, depthWrite: false }),
      );
      const sx = 13 + hash01(i * 7) * 12;
      sprite.scale.set(sx, sx * 0.26, 1);
      sprite.position.set((hash01(i * 3 + 1) - 0.5) * 36, 0.85 + hash01(i * 5) * 0.7, (hash01(i * 3 + 2) - 0.5) * 24);
      scene.add(sprite);
      mists.push({ sprite, baseX: sprite.position.x, speed: 0.22 + hash01(i * 11) * 0.4, phase: hash01(i * 13) * 6 });
    }
    const fireflyCount = 80;
    const fireflyGeo = new THREE.BufferGeometry();
    const fireflyBase: { x: number; y: number; z: number; phase: number }[] = [];
    {
      const pts = new Float32Array(fireflyCount * 3);
      for (let i = 0; i < fireflyCount; i++) {
        const b = {
          x: (hash01(i * 3 + 1) - 0.5) * 34,
          y: 0.35 + hash01(i * 3 + 2) * 1.7,
          z: (hash01(i * 3 + 3) - 0.5) * 24,
          phase: hash01(i * 7) * Math.PI * 2,
        };
        fireflyBase.push(b);
        pts.set([b.x, b.y, b.z], i * 3);
      }
      fireflyGeo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
    }
    const fireflyMat = new THREE.PointsMaterial({
      color: "#ffe9a8",
      size: 0.34,
      map: tex.glow,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const fireflies = new THREE.Points(fireflyGeo, fireflyMat);
    scene.add(fireflies);

    /* ---- herbe, fleurs, pierres (instanciés) ---- */
    const scatterPts = (count: number, seed: number) => {
      const pts: { x: number; y: number }[] = [];
      let i = 0;
      while (pts.length < count && i < count * 30) {
        i++;
        const x = 0.015 + hash01(seed + i * 3 + 1) * 0.97;
        const y = 0.02 + hash01(seed + i * 3 + 2) * 0.96;
        const dx = (x - 0.5) / 0.215;
        const dy = (y - 0.45) / 0.175;
        if (dx * dx + dy * dy < 1) continue; // pas sur la place
        pts.push({ x, y });
      }
      return pts;
    };
    const grassGeo = new THREE.ConeGeometry(0.1, 0.34, 6);
    grassGeo.translate(0, 0.16, 0);
    const grassMesh = new THREE.InstancedMesh(
      grassGeo,
      new THREE.MeshStandardMaterial({ map: tex.foliage, roughness: 1, flatShading: true }),
      420,
    );
    const grassPts = scatterPts(420, 5000);
    grassPts.forEach((_, i) => {
      grassMesh.setColorAt(i, new THREE.Color(["#4c7a40", "#5d8a4c", "#6da050", "#3f6834"][i % 4] ?? "#4c7a40"));
    });
    grassMesh.receiveShadow = true;
    scene.add(grassMesh);
    const flowerGeo = new THREE.SphereGeometry(0.055, 8, 6);
    flowerGeo.translate(0, 0.13, 0);
    const flowerMesh = new THREE.InstancedMesh(
      flowerGeo,
      new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true }),
      170,
    );
    const flowerPts = scatterPts(170, 9000);
    flowerPts.forEach((_, i) => {
      flowerMesh.setColorAt(
        i,
        new THREE.Color(["#e8d98a", "#d98aa5", "#ece1c6", "#b8a8e0", "#c65a6e"][i % 5] ?? "#e8d98a"),
      );
    });
    scene.add(flowerMesh);
    const rockGeo = new THREE.DodecahedronGeometry(0.14, 0);
    rockGeo.scale(1, 0.62, 1);
    rockGeo.translate(0, 0.05, 0);
    const rockMesh = new THREE.InstancedMesh(
      rockGeo,
      new THREE.MeshStandardMaterial({ map: tex.stone, color: "#9a9284", roughness: 1, flatShading: true }),
      46,
    );
    const rockPts = scatterPts(46, 13000);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    scene.add(rockMesh);

    /* ---- correspondance écran projeté <-> sol du village ---- */
    let viewW = 1;
    let viewH = 1;
    let centerWorld = new THREE.Vector3();
    let refDist = 34;
    let tokenBaseScale = 1.6;
    const screenToWorld = (pt: { x: number; y: number }): THREE.Vector3 => {
      raycaster.setFromCamera(new THREE.Vector2(pt.x * 2 - 1, -(pt.y * 2 - 1)), camera);
      const { origin, direction } = raycaster.ray;
      if (direction.y >= -0.001) return new THREE.Vector3(origin.x, 0, -70);
      const t = -origin.y / direction.y;
      return new THREE.Vector3(origin.x + direction.x * t, 0, origin.z + direction.z * t);
    };
    const worldWidthAt = (pt: { x: number; y: number }, widthFrac: number): number => {
      const a = screenToWorld(pt);
      const b = screenToWorld({ x: pt.x + widthFrac, y: pt.y });
      return Math.max(0.01, a.distanceTo(b));
    };
    const vminFracX = (vmin: number) => (vmin / 100) * (Math.min(viewW, viewH) / viewW);
    const vminFracY = (vmin: number) => (vmin / 100) * (Math.min(viewW, viewH) / viewH);

    const houses = new Map<string, HouseObj>();
    const tokens = new Map<string, VillageCharacter>();
    // Interactions entre personnages : évitement mutuel et courtes
    // discussions du jour, bulles comprises (voir villageSocial.ts).
    const social = new VillageSocialDirector();
    let chatSignature = "";
    let houseDetail: boolean | null = null;
    let houseSmokePuffs: number | null = null;
    // Index des jetons par id pour les pas ambiants, réutilisé d'une
    // image à l'autre (vidé puis rempli) plutôt que recréé.
    const tokenById = new Map<string, Village3DToken>();
    // Joueurs en discussion (bulles), même réutilisation.
    const chattingIds = new Set<string>();
    let instancedForSize = "";
    // Emprises au sol des objets des lieux (maisons, puits, étals,
    // réverbères, arbres, mare, rochers) : les personnages les
    // contournent au lieu de les traverser (voir villagePath.ts).
    // Recalculées seulement quand la mise en page change.
    let obstacles: VillageObstacle[] = [];
    let obstaclesVersion = 0;
    let obstacleKey = "";
    let rockObs: VillageObstacle[] = [];
    const pathGeo = new THREE.PlaneGeometry(1, 1);
    pathGeo.rotateX(-Math.PI / 2);
    const pathMat = new THREE.MeshStandardMaterial({
      map: tex.dirt,
      color: "#d3bd9c",
      roughness: 1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    // Les chemins de terre, un par maison, même géométrie et même
    // matériau : un seul maillage instancié (47 instances au plus)
    // au lieu d'un draw call par maison. Matrices réécrites à
    // chaque sync, comme les positions d'avant.
    const pathMesh = new THREE.InstancedMesh(pathGeo, pathMat, 47);
    pathMesh.receiveShadow = true;
    pathMesh.count = 0;
    // Étalé sur tout le village, toujours dans le cadre fixe.
    pathMesh.frustumCulled = false;
    scene.add(pathMesh);
    const pathDummy = new THREE.Object3D();

    const sync = () => {
      const p = propsRef.current;
      // Palier de qualité du village : quand le nombre de maisons
      // franchit un seuil, carte d'ombre et plafond de résolution
      // suivent (la résolution ne descend que si elle dépasse le
      // nouveau plafond ; la remontée reste à la boucle d'images).
      const tierSize = shadowMapSizeForHouses(p.houses.length);
      if (tierSize !== shadowTierSize) {
        shadowTierSize = tierSize;
        applyShadowSize(tierSize);
      }
      pixelRatioCap = pixelRatioCapForHouses(p.houses.length, window.devicePixelRatio || 1);
      if (pixelRatio > pixelRatioCap) {
        pixelRatio = pixelRatioCap;
        renderer.setPixelRatio(pixelRatio);
      }
      viewW = Math.max(1, container.clientWidth);
      viewH = Math.max(1, container.clientHeight);
      camera.aspect = viewW / viewH;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      centerWorld = screenToWorld(p.center);
      refDist = camera.position.distanceTo(centerWorld);
      tokenBaseScale = worldWidthAt(p.center, vminFracX(p.tokenVmin)) * 1.3;
      plazaLight.position.set(centerWorld.x, 4.5, centerWorld.z);

      // place pavée et puits
      const plazaRx = worldWidthAt(p.center, 0.188);
      const plazaRz = Math.abs(screenToWorld({ x: p.center.x, y: p.center.y + 0.142 }).z - centerWorld.z);
      plaza.position.set(centerWorld.x, 0.015, centerWorld.z);
      plaza.scale.set(plazaRx, plazaRz, 1);
      plazaRim.position.set(centerWorld.x, 0.022, centerWorld.z);
      plazaRim.scale.set(plazaRx, plazaRz, 1);
      tex.cobble.wrapS = THREE.RepeatWrapping;
      tex.cobble.wrapT = THREE.RepeatWrapping;
      tex.cobble.repeat.set(clamp(plazaRx / Math.max(0.01, plazaRz), 0.7, 2.2), clamp(plazaRz / Math.max(0.01, plazaRx), 0.7, 2.2));
      tex.cobble.offset.set(0.5 - tex.cobble.repeat.x / 2, 0.5 - tex.cobble.repeat.y / 2);
      well.group.position.copy(centerWorld);
      const wellScale = worldWidthAt(p.center, vminFracX(9.5)) / 1.2;
      well.group.scale.setScalar(wellScale);

      // décor posé en coordonnées d'écran
      for (const item of decor) {
        const pos = screenToWorld(item.pt);
        item.group.position.set(pos.x, item.y, pos.z);
        item.group.rotation.y = item.rotY;
        item.group.scale.setScalar(worldWidthAt(item.pt, item.widthFrac));
      }
      // champs et mare : échelle non uniforme pour garder leurs proportions
      for (const field of fields) {
        const item = decor.find((d) => d.group === field.grp);
        if (!item) continue;
        const wz = Math.abs(
          screenToWorld({ x: item.pt.x, y: item.pt.y + field.hFrac / 2 }).z -
            screenToWorld({ x: item.pt.x, y: item.pt.y - field.hFrac / 2 }).z,
        );
        field.mesh.scale.set(1, 1, wz / Math.max(0.01, worldWidthAt(item.pt, item.widthFrac)));
      }
      {
        const pondItem = decor.find((d) => d.group === pond);
        if (pondItem) {
          const rz = Math.abs(
            screenToWorld({ x: pondItem.pt.x, y: pondItem.pt.y + 0.052 }).z -
              screenToWorld({ x: pondItem.pt.x, y: pondItem.pt.y - 0.052 }).z,
          );
          pond.scale.set(worldWidthAt(pondItem.pt, 0.086), worldWidthAt(pondItem.pt, 0.086), rz / 2);
        }
      }

      // herbe / fleurs / pierres : recalculés seulement si la taille change
      const sizeKey = `${viewW}x${viewH}`;
      if (sizeKey !== instancedForSize) {
        instancedForSize = sizeKey;
        const dummy = new THREE.Object3D();
        const fill = (
          mesh: THREE.InstancedMesh,
          pts: { x: number; y: number }[],
          vmin: number,
          unit: number,
          seed: number,
        ) => {
          pts.forEach((pt, i) => {
            const pos = screenToWorld(pt);
            dummy.position.set(pos.x, 0, pos.z);
            dummy.rotation.set(0, hash01(seed + i * 7) * Math.PI * 2, 0);
            const s = (worldWidthAt(pt, vminFracX(vmin)) / unit) * (0.75 + hash01(seed + i * 11) * 0.6);
            dummy.scale.setScalar(s);
            dummy.updateMatrix();
            mesh.setMatrixAt(i, dummy.matrix);
          });
          mesh.count = pts.length;
          mesh.instanceMatrix.needsUpdate = true;
        };
        fill(grassMesh, grassPts, 1.5, 0.34, 5000);
        fill(flowerMesh, flowerPts, 0.85, 0.16, 9000);
        fill(rockMesh, rockPts, 1.7, 0.28, 13000);
        // Les rochers sont des objets : on garde leur emprise pour
        // que les personnages les contournent aussi.
        rockObs = rockPts.map((pt, i) => {
          const pos = screenToWorld(pt);
          const s =
            (worldWidthAt(pt, vminFracX(1.7)) / 0.28) * (0.75 + hash01(13000 + i * 11) * 0.6);
          return { x: pos.x, z: pos.z, r: 0.14 * s * 0.95 };
        });
      }

      /* maisons et chemins */
      const detail = p.houses.length <= 26;
      const smokePuffs = smokePuffsForHouses(p.houses.length);
      if (
        houseDetail !== null &&
        (houseDetail !== detail || houseSmokePuffs !== smokePuffs)
      ) {
        for (const h of houses.values()) {
          scene.remove(h.group);
          disposeOwnedObject(h.group, f.sharedGeometries, f.sharedMaterials);
        }
        houses.clear();
      }
      houseDetail = detail;
      houseSmokePuffs = smokePuffs;
      const seenHouses = new Set<string>();
      const houseFootprints: { pos: THREE.Vector3; rot: number; width: number; alive: boolean }[] =
        [];
      p.houses.forEach((house, i) => {
        seenHouses.add(house.id);
        let obj = houses.get(house.id);
        if (!obj) {
          obj = buildHouse(f, house.index, detail, smokePuffs);
          houses.set(house.id, obj);
          scene.add(obj.group);
          obj.scaleCurrent = 0;
        }
        setHouseAlive(obj, house.alive);
        // le pied de la maison un peu sous le centre du bouton : le toit
        // monte dans l'écran, l'ensemble reste centré sur le bouton
        const footPt = { x: house.pt.x, y: house.pt.y + vminFracY(p.houseVmin) * 0.17 };
        const pos = screenToWorld(footPt);
        obj.group.position.copy(pos);
        obj.group.rotation.y = Math.atan2(centerWorld.x - pos.x, centerWorld.z - pos.z);
        const width = worldWidthAt(house.pt, vminFracX(p.houseVmin));
        houseFootprints.push({ pos: pos.clone(), rot: obj.group.rotation.y, width, alive: house.alive });
        obj.scaleTarget = width * (house.selected ? 1.08 : house.picked ? 1.035 : 1);
        if (obj.scaleCurrent === 0) obj.scaleCurrent = obj.scaleTarget;

        const start = centerWorld.clone().lerp(pos, 0.14);
        const dir = pos.clone().sub(start);
        const length = Math.max(0.01, dir.length());
        const mid = start.clone().add(pos).multiplyScalar(0.5);
        pathDummy.position.set(mid.x, 0.01 + i * 0.00035, mid.z);
        pathDummy.rotation.set(0, -Math.atan2(dir.z, dir.x), 0);
        pathDummy.scale.set(length, 1, width * 0.24);
        pathDummy.updateMatrix();
        pathMesh.setMatrixAt(i, pathDummy.matrix);
      });
      pathMesh.count = Math.min(p.houses.length, 47);
      pathMesh.instanceMatrix.needsUpdate = true;
      for (const [id, obj] of houses) {
        if (!seenHouses.has(id)) {
          scene.remove(obj.group);
          disposeOwnedObject(obj.group, f.sharedGeometries, f.sharedMaterials);
          houses.delete(id);
        }
      }


      /* Emprises des objets des lieux, en cercles au sol : maisons
         (deux cercles, plus la croix des maisons endeuillées), puits,
         étals et leur tonneau, réverbères, arbres, mare et rochers.
         Les champs et les chemins restent marchables. Recalculées
         quand la mise en page change ; les personnages contournent
         ces emprises au lieu de traverser les objets. Le léger
         grossissement d'une maison touchée n'y change rien : la
         marge de contournement le couvre. */
      const nextObstacleKey =
        `${viewW}x${viewH}|${p.houseVmin}|${p.tokenVmin}|` +
        p.houses.map((h) => `${h.pt.x.toFixed(4)},${h.pt.y.toFixed(4)},${h.alive ? 1 : 0}`).join(";");
      if (nextObstacleKey !== obstacleKey) {
        obstacleKey = nextObstacleKey;
        const list: VillageObstacle[] = [];
        const addLocal = (
          origin: THREE.Vector3,
          rotY: number,
          scale: number,
          lx: number,
          lz: number,
          lr: number,
        ) => {
          const cos = Math.cos(rotY);
          const sin = Math.sin(rotY);
          list.push({
            x: origin.x + (lx * cos + lz * sin) * scale,
            z: origin.z + (-lx * sin + lz * cos) * scale,
            r: lr * scale,
          });
        };
        list.push({ x: centerWorld.x, z: centerWorld.z, r: 0.68 * wellScale });
        for (const stall of stalls) {
          addLocal(stall.position, stall.rotation.y, stall.scale.x, -0.3, 0, 0.36);
          addLocal(stall.position, stall.rotation.y, stall.scale.x, 0.3, 0, 0.36);
          addLocal(stall.position, stall.rotation.y, stall.scale.x, 0.62, 0.12, 0.17);
        }
        for (const lamp of lamps) {
          list.push({
            x: lamp.group.position.x,
            z: lamp.group.position.z,
            r: 0.22 * lamp.group.scale.x,
          });
        }
        for (const tree of trees) {
          list.push({
            x: tree.group.position.x,
            z: tree.group.position.z,
            r: 0.42 * tree.group.scale.x,
          });
        }
        {
          const rx = pond.scale.x;
          const rz = pond.scale.z;
          const offset = Math.max(0, rx - rz) * 0.85;
          for (const sx of [-1, 0, 1]) {
            list.push({ x: pond.position.x + sx * offset, z: pond.position.z, r: rz * 1.02 });
          }
        }
        for (const house of houseFootprints) {
          addLocal(house.pos, house.rot, house.width, -0.27, 0, 0.47);
          addLocal(house.pos, house.rot, house.width, 0.27, 0, 0.47);
          if (!house.alive) addLocal(house.pos, house.rot, house.width, -0.34, 0.52, 0.13);
        }
        list.push(...rockObs);
        obstacles = list;
        obstaclesVersion += 1;
      }

      /* villageois et loups : chaque personnage est un VillageCharacter
         autonome (characters3d.ts) ; on ne lui transmet que sa
         destination, sa porte, son état et les objets à contourner,
         il gère sa marche. */
      const seenTokens = new Set<string>();
      for (const token of p.tokens) {
        seenTokens.add(token.id);
        const target = screenToWorld({ x: token.pt.x, y: token.pt.y + vminFracY(p.tokenVmin) * 0.2 });
        const home = screenToWorld({ x: token.homePt.x, y: token.homePt.y + vminFracY(p.tokenVmin) * 0.2 });
        let character = tokens.get(token.id);
        if (!character) {
          character = new VillageCharacter(token.index, tex);
          tokens.set(token.id, character);
          scene.add(character.group);
        }
        character.setGoal(
          {
            target,
            home,
            visible: token.visible,
            wolf: token.wolf,
            wolfKind: token.wolfKind,
            awake: token.awake,
            ghost: token.ghost,
          },
          { baseScale: tokenBaseScale, center: centerWorld, reducedMotion, obstacles, obstaclesVersion },
        );
      }
      for (const [id, character] of tokens) {
        if (!seenTokens.has(id)) {
          scene.remove(character.group);
          character.dispose();
          tokens.delete(id);
        }
      }
    };
    syncRef.current = sync;

    // Qualité adaptative : moyenne glissante du temps d'image,
    // contrôlée toutes les ~60 images après l'échauffement.
    let frameEma = 16;
    let frameCount = 0;
    let qualityGoodChecks = 0;
    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      renderer.setSize(w, h, false);
      sync();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    // Branchement d'un projecteur / déplacement vers un autre écran /
    // zoom navigateur : le devicePixelRatio peut changer sans que la
    // taille CSS du conteneur bouge (ResizeObserver ne voit rien).
    // Sans suivi, le rendu gardait l'ancienne résolution — flou sur
    // l'écran fin, ou sur-échantillonné (donc lent) sur le projecteur.
    // On suit le DPR par media query, on repart de la résolution du
    // nouvel écran et on réarme l'adaptation de cadence.
    let dprQuery: MediaQueryList | null = null;
    const onDprChange = () => {
      pixelRatioCap = pixelRatioCapForHouses(
        propsRef.current.houses.length,
        window.devicePixelRatio || 1,
      );
      pixelRatio = pixelRatioCap;
      renderer.setPixelRatio(pixelRatio);
      // Nouvel écran, nouvelle chance : la carte d'ombre repart à
      // son palier, l'adaptation de cadence se réarme.
      applyShadowSize(shadowTierSize);
      frameEma = 16;
      frameCount = 0;
      qualityGoodChecks = 0;
      resize();
      watchDpr();
    };
    const watchDpr = () => {
      dprQuery?.removeEventListener("change", onDprChange);
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dprQuery.addEventListener("change", onDprChange);
    };
    watchDpr();

    /* ---- lumière qui glisse entre jour, aube et nuit ---- */
    const startPreset = LIGHT_PRESETS[propsRef.current.lighting];
    const current: LightPreset = {
      ...startPreset,
      bg: startPreset.bg.clone(),
      fog: startPreset.fog.clone(),
      hemiSky: startPreset.hemiSky.clone(),
      hemiGround: startPreset.hemiGround.clone(),
      sun: startPreset.sun.clone(),
      sunPos: startPreset.sunPos.clone(),
      cloud: startPreset.cloud.clone(),
    };
    scene.background = current.bg;
    scene.fog = new THREE.Fog(current.fog.getHex(), current.fogNear, current.fogFar);

    let raf = 0;
    let last = performance.now();
    let failed = false;
    // Horloge de scène accumulée image par image (dt plafonné) :
    // en arrière-plan, requestAnimationFrame s'arrête et l'horloge
    // murale sautait au retour — fumées, lucioles, brume et oiseaux
    // téléportés dans leur cycle. Ici le temps de scène gèle avec
    // l'écran, comme la marche des personnages.
    let sceneTime = 0;
    const projectV = new THREE.Vector3();

    const frame = (now: number) => {
      if (failed) return;
      raf = requestAnimationFrame(frame);
      try {
        const rawDt = clamp((now - last) / 1000, 0.001, 0.6);
        // Pas de temps réel, simplement plafonné : moyenner le dt
        // désynchronisait l'avancement de l'affichage et faisait
        // trembler les personnages sur les images irrégulières.
        const dt = clamp(rawDt, 0.001, 0.05);
        last = now;
        // Si la cadence s'effondre durablement (projecteur modeste,
        // très grande partie), on redescend la résolution de rendu
        // par paliers, puis la carte d'ombre : une image un peu plus
        // douce mais régulière vaut mieux qu'une image nette qui
        // avance par saccades. Et si l'appareil suit largement
        // (chargement des modèles terminé, village éclairci), la
        // résolution remonte lentement vers son plafond au lieu de
        // rester dégradée toute la soirée (voir villageQuality.ts).
        frameCount += 1;
        // Un trou d'arrière-plan (ou un gel) n'est pas une image
        // lente : il ne doit pas polluer la moyenne et faire
        // redescendre la résolution au retour.
        if (rawDt <= 0.25) {
          frameEma = frameEma * 0.95 + Math.min(rawDt * 1000, 100) * 0.05;
        }
        if (frameCount > 90 && frameCount % 60 === 0) {
          const step = decideQualityStep({
            frameEmaMs: frameEma,
            pixelRatio,
            pixelRatioCap,
            shadowMapSize: sun.shadow.mapSize.x,
            goodChecks: qualityGoodChecks,
          });
          qualityGoodChecks = step.goodChecks;
          if (step.kind === "pixelRatio") {
            pixelRatio = step.pixelRatio;
            renderer.setPixelRatio(pixelRatio);
            resize();
            frameEma = 16;
          } else if (step.kind === "shadowMap") {
            applyShadowSize(step.shadowMapSize);
            frameEma = 16;
          }
        }
        sceneTime += dt;
        const t = sceneTime;
        const p = propsRef.current;
        const target = LIGHT_PRESETS[p.lighting];
        // Fondu de lumière sur le dt plafonné : un changement de
        // lumière survenu pendant l'arrière-plan se joue en fondu au
        // retour, pas en demi-saut d'un coup.
        const k = reducedMotion ? 1 : 1 - Math.exp(-dt / 0.85);
        current.bg.lerp(target.bg, k);
        current.fog.lerp(target.fog, k);
        current.hemiSky.lerp(target.hemiSky, k);
        current.hemiGround.lerp(target.hemiGround, k);
        current.sun.lerp(target.sun, k);
        current.sunPos.lerp(target.sunPos, k);
        current.cloud.lerp(target.cloud, k);
        for (const key of [
          "fogNear", "fogFar", "hemiInt", "sunInt", "exposure",
          "windowGlow", "lampGlow", "firefly", "star", "mist", "cloudOpacity",
        ] as const) {
          current[key] = lerp(current[key], target[key], k);
        }
        if (scene.fog instanceof THREE.Fog) {
          scene.fog.color.copy(current.fog);
          scene.fog.near = current.fogNear;
          scene.fog.far = current.fogFar;
        }
        hemi.color.copy(current.hemiSky);
        hemi.groundColor.copy(current.hemiGround);
        hemi.intensity = current.hemiInt;
        sun.color.copy(current.sun);
        sun.intensity = current.sunInt;
        sun.position.copy(current.sunPos).add(centerWorld);
        sun.target.position.copy(centerWorld);
        renderer.toneMappingExposure = current.exposure;
        plazaLight.intensity = current.lampGlow * 34;
        cloudMat.color.copy(current.cloud);
        cloudMat.opacity = current.cloudOpacity;
        moonMat.opacity = current.star;
        moon.visible = current.star > 0.02;
        moonGlow.material.opacity = current.star * 0.75;
        moonGlow.visible = current.star > 0.02;
        starMat.opacity = current.star * 0.95;
        fireflyMat.opacity = current.firefly * 0.95;
        fireflies.visible = current.firefly > 0.02;
        well.water.material instanceof THREE.MeshStandardMaterial &&
          (well.water.material.emissiveIntensity =
            0.3 + current.lampGlow * 0.45 + (reducedMotion ? 0 : Math.sin(t * 1.7) * 0.06));
        pondShine.position.x = -0.25 + (reducedMotion ? 0 : Math.sin(t * 0.35) * 0.16);
        (pondShine.material as THREE.MeshBasicMaterial).opacity = 0.22 + current.star * 0.18;

        if (!reducedMotion) {
          for (const cloud of clouds) {
            cloud.group.position.x += cloud.speed * dt;
            if (cloud.group.position.x > 62) cloud.group.position.x = -62;
          }
          const birdsVisible = current.star < 0.55;
          for (const bird of birds) {
            bird.group.visible = birdsVisible;
            if (!birdsVisible) continue;
            bird.group.position.x += bird.speed * dt;
            bird.group.position.y += Math.sin(t * 1.3 + bird.phase) * dt * 0.35;
            if (bird.group.position.x > 55) bird.group.position.x = -55;
            const flap = Math.sin(t * 9 + bird.phase) * 0.55;
            bird.wingR.rotation.z = flap;
            bird.wingL.rotation.z = -flap;
          }
          for (const tree of trees) {
            tree.crown.rotation.z = Math.sin(t * 0.65 + tree.phase) * 0.013;
            tree.crown.rotation.x = Math.cos(t * 0.5 + tree.phase) * 0.009;
          }
          for (const mist of mists) {
            mist.sprite.visible = current.mist > 0.035;
            mist.sprite.position.x = mist.baseX + Math.sin(t * mist.speed + mist.phase) * 3.4;
            mist.sprite.material.opacity =
              current.mist * (0.55 + 0.45 * Math.sin(t * 0.4 + mist.phase));
          }
          const posAttr = fireflyGeo.getAttribute("position") as THREE.BufferAttribute;
          fireflyBase.forEach((b, i) => {
            posAttr.setXYZ(
              i,
              centerWorld.x + b.x + Math.sin(t * 0.7 + b.phase) * 1.15,
              b.y + Math.sin(t * 1.15 + b.phase * 2) * 0.32,
              centerWorld.z + b.z + Math.cos(t * 0.55 + b.phase) * 1.15,
            );
          });
          posAttr.needsUpdate = true;
        } else {
          for (const mist of mists) {
            mist.sprite.visible = current.mist > 0.035;
            mist.sprite.material.opacity = current.mist * 0.6;
          }
          for (const bird of birds) bird.group.visible = current.star < 0.55;
        }

        // réverbères
        lamps.forEach((lamp, i) => {
          const flicker = reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(t * 7.3 + i * 2.1);
          lamp.paneMat.emissiveIntensity = current.lampGlow * 1.9 * flicker;
          lamp.glow.material.opacity = current.lampGlow * 0.8 * flicker;
          lamp.glow.visible = current.lampGlow > 0.02;
        });

        // maisons : échelle douce, fenêtres, fumée
        const paneLit = current.windowGlow > 0.4;
        for (const house of houses.values()) {
          // Maison désignée qui grossit : en mouvement réduit, la
          // taille change d'un coup, sans glissement.
          house.scaleCurrent = reducedMotion
            ? house.scaleTarget
            : lerp(house.scaleCurrent, house.scaleTarget, 1 - Math.exp(-dt * 9));
          house.group.scale.setScalar(house.scaleCurrent);
          house.paneMat.emissiveIntensity = house.alive ? current.windowGlow : 0;
          const paneColor = house.alive && paneLit ? PANE_LIT : PANE_DAY;
          if (!house.paneMat.color.equals(paneColor)) house.paneMat.color.copy(paneColor);
          house.lanternPaneMat.emissiveIntensity = house.alive ? current.lampGlow * 1.7 : 0;
          house.lanternGlow.material.opacity = house.alive ? current.lampGlow * 0.72 : 0;
          house.lanternGlow.visible = house.alive && current.lampGlow > 0.02;
          house.smoke.forEach((puff, i) => {
            puff.visible = house.alive;
            if (!house.alive || reducedMotion) {
              puff.material.opacity = house.alive && reducedMotion ? 0.16 : 0;
              if (house.alive && reducedMotion) {
                puff.position.set(0.33, 1.48, -0.13);
                puff.scale.set(0.34, 0.34, 1);
              }
              return;
            }
            const cycle = smokePuffPhase(t, i, house.smoke.length, house.phase);
            puff.position.set(0.29 + cycle * 0.34, 1.28 + cycle * 0.85, -0.13 - cycle * 0.1);
            const s = 0.16 + cycle * 0.52;
            puff.scale.set(s, s, 1);
            puff.material.opacity = Math.sin(cycle * Math.PI) * 0.34;
          });
        }

        /* Villageois et loups : chaque personnage avance sa propre
           marche (modèle animé, voir characters3d.ts) avec le
           temps réel écoulé depuis l'image précédente, intégré en
           sous-pas fins — le mouvement suit l'horloge, jamais la
           cadence d'images. Le directeur social photographie les
           voisins avant l'image (évitement, discussions du jour),
           puis sépare les corps après : aucun personnage n'en
           traverse un autre. */
        const chatPairs = social.prepare(tokens, rawDt, reducedMotion);
        // Signature des paires en discussion, construite sans tableau
        // intermédiaire (map+join allouaient à chaque image, y compris
        // la nuit où personne ne discute : signature vide, zéro coût).
        let nextChatSignature = "";
        for (const pair of chatPairs) {
          nextChatSignature += `${pair.aId}:${pair.bId}|`;
        }
        if (nextChatSignature !== chatSignature) {
          chatSignature = nextChatSignature;
          p.onChatChange?.(chatPairs);
        }
        chattingIds.clear();
        for (const pair of chatPairs) {
          chattingIds.add(pair.aId);
          chattingIds.add(pair.bId);
        }
        for (const character of tokens.values()) {
          character.update({
            dt: rawDt,
            time: t,
            baseScale: tokenBaseScale,
            center: centerWorld,
            cameraPosition: camera.position,
            refDistance: refDist,
            lampGlow: current.lampGlow,
            reducedMotion,
            obstacles,
            obstaclesVersion,
          });
        }
        social.resolve(tokens, rawDt, reducedMotion);
        if (p.onMovement || p.onTokenScreen) {
          tokenById.clear();
          for (const token of p.tokens) tokenById.set(token.id, token);
        }
        if (p.onMovement) {
          // Pas ambiants : on transmet la marche telle qu'elle vient
          // d'être simulée — vitesse réelle, présence à la porte,
          // forme montrée (le loup qui rentre redevient villageois
          // en chemin, ses pas aussi), position dans l'image pour
          // la stéréo et la proximité. Le fantôme est transmis
          // comme tel : il flotte, le planificateur le taira.
          const sources: MovementSoundSource[] = [];
          for (const [id, character] of tokens) {
            const token = tokenById.get(id);
            projectV.copy(character.position);
            projectV.project(camera);
            const xPct = ((projectV.x + 1) / 2) * 100;
            const yPct = ((1 - projectV.y) / 2) * 100;
            sources.push({
              id,
              speed: reducedMotion ? 0 : character.speedValue,
              presence: character.presenceValue,
              wolf: character.isWolfShown,
              ghost: character.isGhostShown,
              pan: clamp((xPct - 50) / 38, -0.8, 0.8),
              stepLength: character.stepLengthValue,
              weight: character.footstepWeight,
              audibility: clamp(0.72 + (yPct / 100) * 0.48, 0.72, 1.2),
              priority: token?.awake ? 3 : token && !token.visible ? 2 : 1,
            });
          }
          p.onMovement(sources);
        }
        if (p.onTokenScreen) {
          for (const [id, character] of tokens) {
            const token = tokenById.get(id);
            if (token?.visible && (token.awake || chattingIds.has(id))) {
              projectV.copy(character.anchorWorld());
              projectV.project(camera);
              p.onTokenScreen(id, ((projectV.x + 1) / 2) * 100, ((1 - projectV.y) / 2) * 100);
            }
          }
        }

        renderer.render(scene, camera);
        // Compteurs de rendu, invisibles, posés sur le conteneur
        // (aria-hidden) toutes les ~30 images : draw calls et
        // triangles réels de la dernière image (passe d'ombre
        // comprise), taille de la carte d'ombre, résolution de
        // rendu, maisons et personnages présents. C'est la mesure
        // qui sert aux passages de fluidité — jamais une estimation
        // — et elle ne coûte qu'une écriture DOM par demi-seconde.
        if (frameCount % 30 === 0) {
          const info = renderer.info.render;
          container.dataset.village3dStats = JSON.stringify({
            calls: info.calls,
            triangles: info.triangles,
            shadowMap: sun.shadow.mapSize.x,
            pixelRatio: Math.round(pixelRatio * 100) / 100,
            houses: houses.size,
            tokens: tokens.size,
            lighting: p.lighting,
          });
        }
      } catch {
        failed = true;
        cancelAnimationFrame(raf);
        propsRef.current.onFail();
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      dprQuery?.removeEventListener("change", onDprChange);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      syncRef.current = null;
      // Plus de scène, plus de bulles : le village vectoriel de
      // secours ne doit pas garder une discussion orpheline.
      if (chatSignature) propsRef.current.onChatChange?.([]);
      // Plus de scène, plus de pas : le secours repart de zéro.
      propsRef.current.onMovement?.([]);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      scene.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) obj.dispose();
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        } else if (obj instanceof THREE.Sprite) {
          obj.material.dispose();
        }
      });
      Object.values(tex).forEach((t) => t.dispose());
      renderer.dispose();
      // Libère le contexte WebGL lui-même : entrées/sorties répétées
      // table ↔ projection ↔ placement ne doivent pas accumuler de
      // contextes vivants (le navigateur en plafonne le nombre).
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
    // La scène vit toute la durée de l'écran ; les données arrivent par
    // propsRef et sync(), jamais par un remontage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={containerRef} aria-hidden className="absolute inset-0 overflow-hidden" />;
}
