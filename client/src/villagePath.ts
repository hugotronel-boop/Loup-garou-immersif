// Itinéraires des personnages du village sur la table : ils ne
// traversent plus les objets des lieux (maisons, puits, étals,
// réverbères, arbres, mare, rochers) — demande de Hugo,
// 2026-12-18 : « Fait de sorte que les personnages puissent pas
// marcher ou traverser les objet sur les lieux. »
//
// Chaque objet est un ou plusieurs cercles au sol (coordonnées monde
// du village, plan XZ). Pour aller d'un point à un autre, on cherche
// un chemin sur une grille fine (A*) où les cases touchées par un
// objet gonflé du rayon du personnage sont interdites, puis on tend
// le chemin au cordeau (chaque segment gardé est vérifié libre de
// tout objet) : le personnage suit quelques points de passage en
// courbes douces, sans zigzag de grille et sans jamais entrer dans
// un objet. Un chemin direct libre reste direct.
//
// Module pur, sans Three ni DOM : il se teste seul.

export interface GroundPoint {
  x: number;
  z: number;
}

/** Un objet au sol : centre et rayon de son emprise réelle. */
export interface VillageObstacle {
  x: number;
  z: number;
  r: number;
}

const dist2 = (ax: number, az: number, bx: number, bz: number) => {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
};

/**
 * Le segment a→b reste-t-il à au moins `clearance` du bord de chaque
 * objet ? Si le point de départ est déjà dans la marge d'un objet
 * (personnage collé à un étal, maison glissée sur lui pendant le
 * placement), sortir en s'éloignant du centre reste permis : on ne
 * l'enferme pas.
 */
export function segmentClear(
  a: GroundPoint,
  b: GroundPoint,
  obstacles: VillageObstacle[],
  clearance: number,
): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  for (const o of obstacles) {
    const r = o.r + clearance;
    // Rejet rapide par boîte englobante.
    if (
      o.x < Math.min(a.x, b.x) - r ||
      o.x > Math.max(a.x, b.x) + r ||
      o.z < Math.min(a.z, b.z) - r ||
      o.z > Math.max(a.z, b.z) + r
    ) {
      continue;
    }
    const t =
      len2 > 0 ? Math.min(1, Math.max(0, ((o.x - a.x) * dx + (o.z - a.z) * dz) / len2)) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    if (dist2(px, pz, o.x, o.z) >= r * r) continue;
    // Le segment frôle ou traverse la marge. Toléré seulement si le
    // départ est déjà dedans et que le segment s'en éloigne d'emblée
    // (le point le plus proche du centre est le départ lui-même).
    const startInside = dist2(a.x, a.z, o.x, o.z) < r * r;
    if (startInside && t <= 0.0001 && dist2(b.x, b.z, o.x, o.z) >= dist2(a.x, a.z, o.x, o.z)) {
      continue;
    }
    return false;
  }
  return true;
}

/**
 * Repousse un point hors des objets : une destination tombée dans un
 * étal, le puits ou un réverbère (balade du jour, maison désignée
 * derrière un étal) devient le point libre le plus proche, du côté
 * d'où vient le personnage (`fallbackDir` quand le point est pile au
 * centre d'un objet, ex. le puits). Le personnage se tient alors à
 * côté de l'objet, jamais dedans.
 */
export function projectOutOfObstacles(
  point: GroundPoint,
  obstacles: VillageObstacle[],
  clearance: number,
  fallbackDir: GroundPoint,
): GroundPoint {
  let { x, z } = point;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const o of obstacles) {
      const r = o.r + clearance;
      const d2 = dist2(x, z, o.x, o.z);
      if (d2 >= r * r) continue;
      const d = Math.sqrt(d2);
      let ux: number;
      let uz: number;
      if (d > 0.0001) {
        ux = (x - o.x) / d;
        uz = (z - o.z) / d;
      } else {
        const fl = Math.hypot(fallbackDir.x, fallbackDir.z);
        ux = fl > 0.0001 ? fallbackDir.x / fl : 1;
        uz = fl > 0.0001 ? fallbackDir.z / fl : 0;
      }
      x = o.x + ux * r;
      z = o.z + uz * r;
      moved = true;
    }
    if (!moved) break;
  }
  const inflated = obstacles.map((o) => ({ x: o.x, z: o.z, r: o.r + clearance }));
  const isFree = (pt: GroundPoint) =>
    inflated.every((o) => dist2(pt.x, pt.z, o.x, o.z) >= o.r * o.r);
  if (isFree(point)) return { x, z };

  // Emprises qui se recouvrent (centre d'un étal, deux cercles d'une
  // maison, mare) : les passes bornées oscillent d'un cercle à
  // l'autre, peuvent rendre un point encore dedans, ou sortir loin
  // sur le côté (centre de maison repoussé au-delà du pignon). Dès
  // que le point visé est dedans, on cherche donc le point
  // entièrement libre le plus proche du point visé.
  // Le plus proche point libre est sur le bord de l'union des
  // disques gonflés : soit la projection radiale sur un cercle, soit
  // l'intersection de deux cercles — ces candidats suffisent, plus
  // une poussée le long de fallbackDir en filet de sécurité. On ne
  // rend jamais un point dedans.
  const fl = Math.hypot(fallbackDir.x, fallbackDir.z);
  const fx = fl > 0.0001 ? fallbackDir.x / fl : 1;
  const fz = fl > 0.0001 ? fallbackDir.z / fl : 0;
  // Composante connexe des disques gonflés qui recouvrent le point :
  // seuls leurs bords peuvent porter le plus proche point libre.
  const component: typeof inflated = [];
  const seen = new Set<number>();
  const queue: number[] = [];
  inflated.forEach((o, i) => {
    if (dist2(point.x, point.z, o.x, o.z) < o.r * o.r) {
      seen.add(i);
      queue.push(i);
    }
  });
  while (queue.length > 0) {
    const i = queue.pop() ?? -1;
    const o = inflated[i];
    if (!o) continue;
    component.push(o);
    inflated.forEach((other, j) => {
      if (seen.has(j)) return;
      const rr = o.r + other.r;
      if (dist2(o.x, o.z, other.x, other.z) < rr * rr) {
        seen.add(j);
        queue.push(j);
      }
    });
  }
  const candidates: GroundPoint[] = [];
  const pushCandidate = (pt: GroundPoint) => {
    // Un cheveu dehors, pour que l'arrondi flottant ne remette pas
    // le candidat juste dedans.
    const dx = pt.x - point.x;
    const dz = pt.z - point.z;
    const d = Math.hypot(dx, dz);
    const eps = 1e-7 + d * 1e-9;
    candidates.push(
      d > 0.0001
        ? { x: pt.x + (dx / d) * eps, z: pt.z + (dz / d) * eps }
        : { x: pt.x + fx * eps, z: pt.z + fz * eps },
    );
  };
  for (const o of component) {
    const dx = point.x - o.x;
    const dz = point.z - o.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.0001) {
      pushCandidate({ x: o.x + (dx / d) * o.r, z: o.z + (dz / d) * o.r });
    } else {
      pushCandidate({ x: o.x + fx * o.r, z: o.z + fz * o.r });
    }
    // Point du cercle dans la direction de repli : à distance égale,
    // on sort du côté d'où vient le personnage.
    pushCandidate({ x: o.x + fx * o.r, z: o.z + fz * o.r });
  }
  for (let i = 0; i < component.length; i++) {
    for (let j = i + 1; j < component.length; j++) {
      const a = component[i];
      const b = component[j];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.0001 || d > a.r + b.r || d < Math.abs(a.r - b.r)) continue;
      const t = (d * d + a.r * a.r - b.r * b.r) / (2 * d);
      const h = Math.sqrt(Math.max(0, a.r * a.r - t * t));
      const mx = a.x + (dx / d) * t;
      const mz = a.z + (dz / d) * t;
      pushCandidate({ x: mx + (-dz / d) * h, z: mz + (dx / d) * h });
      pushCandidate({ x: mx - (-dz / d) * h, z: mz - (dx / d) * h });
    }
  }
  let best: GroundPoint | null = null;
  let bestD2 = Infinity;
  let bestAlign = -Infinity;
  for (const cand of candidates) {
    if (!isFree(cand)) continue;
    const d2 = dist2(cand.x, cand.z, point.x, point.z);
    const align = (cand.x - point.x) * fx + (cand.z - point.z) * fz;
    if (d2 < bestD2 - 1e-12 || (Math.abs(d2 - bestD2) <= 1e-12 && align > bestAlign)) {
      best = cand;
      bestD2 = d2;
      bestAlign = align;
    }
  }
  if (best) return best;
  if (isFree({ x, z })) return { x, z };
  // Filet : pousser le long de fallbackDir jusqu'à sortir de tout.
  const maxR = inflated.reduce((m, o) => Math.max(m, o.r), 0);
  const step = Math.max(0.01, maxR / 8);
  for (let k = 1; k <= 4096; k++) {
    const cand = { x: point.x + fx * step * k, z: point.z + fz * step * k };
    if (isFree(cand)) return cand;
  }
  return { x, z };
}

export interface PathOptions {
  /** Rayon du corps du personnage, en unités monde. */
  bodyRadius: number;
  /** Marge de confort en plus du corps, pour frôler sans clipper. */
  margin: number;
  /** Pas de la grille de recherche, en unités monde. */
  cellSize: number;
}

/**
 * Chemin de `start` à `goal` (déjà repoussé hors des objets par
 * l'appelant) : liste de points de passage, destination comprise,
 * départ exclu. Renvoie [goal] si la ligne droite est libre — et
 * aussi en dernier recours si aucun chemin n'existe (destination
 * enfermée entre des maisons serrées) : le personnage avancera en
 * ligne droite et la poussée hors des objets le fera glisser le
 * long des murs plutôt que de le laisser figé.
 */
export function findVillagePath(
  start: GroundPoint,
  goal: GroundPoint,
  obstacles: VillageObstacle[],
  opts: PathOptions,
): GroundPoint[] {
  const { bodyRadius, margin, cellSize } = opts;
  // La ligne droite et les segments tendus au cordeau gardent le
  // corps entier hors des objets, avec un cheveu de marge ; la
  // grille, elle, gonfle davantage pour que les points de passage
  // laissent la place de tourner sans clipper un coin.
  const lineClearance = bodyRadius + margin * 0.6;
  if (segmentClear(start, goal, obstacles, lineClearance)) return [goal];

  const gridClearance = bodyRadius + margin;
  const pad = Math.max(cellSize * 8, bodyRadius * 6, margin * 10);
  const minX = Math.min(start.x, goal.x) - pad;
  const maxX = Math.max(start.x, goal.x) + pad;
  const minZ = Math.min(start.z, goal.z) - pad;
  const maxZ = Math.max(start.z, goal.z) + pad;
  const cols = Math.max(2, Math.ceil((maxX - minX) / cellSize) + 1);
  const rows = Math.max(2, Math.ceil((maxZ - minZ) / cellSize) + 1);
  if (cols * rows > 60000) return [goal];

  // Obstacles qui touchent la zone de recherche, gonflés.
  const inflated = obstacles
    .filter(
      (o) =>
        o.x + o.r + gridClearance >= minX &&
        o.x - o.r - gridClearance <= maxX &&
        o.z + o.r + gridClearance >= minZ &&
        o.z - o.r - gridClearance <= maxZ,
    )
    .map((o) => ({ x: o.x, z: o.z, r: o.r + gridClearance }));

  const cellCenter = (cx: number, cz: number): GroundPoint => ({
    x: minX + cx * cellSize,
    z: minZ + cz * cellSize,
  });
  // Case interdite si un objet gonflé touche son carré : deux cases
  // libres voisines sont alors toujours reliées par un segment libre.
  const blocked = new Uint8Array(cols * rows);
  for (const o of inflated) {
    const cx0 = Math.max(0, Math.floor((o.x - o.r - minX) / cellSize));
    const cx1 = Math.min(cols - 1, Math.ceil((o.x + o.r - minX) / cellSize));
    const cz0 = Math.max(0, Math.floor((o.z - o.r - minZ) / cellSize));
    const cz1 = Math.min(rows - 1, Math.ceil((o.z + o.r - minZ) / cellSize));
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cellCenter(cx, cz);
        const nearX = Math.max(Math.abs(c.x - o.x) - cellSize / 2, 0);
        const nearZ = Math.max(Math.abs(c.z - o.z) - cellSize / 2, 0);
        if (nearX * nearX + nearZ * nearZ < o.r * o.r) blocked[cz * cols + cx] = 1;
      }
    }
  }

  const nearestFree = (pt: GroundPoint): number => {
    const cx = Math.min(cols - 1, Math.max(0, Math.round((pt.x - minX) / cellSize)));
    const cz = Math.min(rows - 1, Math.max(0, Math.round((pt.z - minZ) / cellSize)));
    if (!blocked[cz * cols + cx]) return cz * cols + cx;
    // Recherche en anneaux croissants autour de la case visée.
    for (let ring = 1; ring < Math.max(cols, rows); ring++) {
      let best = -1;
      let bestD = Infinity;
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const x = cx + dx;
          const z = cz + dz;
          if (x < 0 || z < 0 || x >= cols || z >= rows) continue;
          if (blocked[z * cols + x]) continue;
          const d = dx * dx + dz * dz;
          if (d < bestD) {
            bestD = d;
            best = z * cols + x;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  };

  const startCell = nearestFree(start);
  const goalCell = nearestFree(goal);
  if (startCell < 0 || goalCell < 0) return [goal];

  // A* 8 directions, sans couper les coins en diagonale.
  const total = cols * rows;
  const gScore = new Float64Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const goalCx = goalCell % cols;
  const goalCz = Math.floor(goalCell / cols);
  const heuristic = (cell: number) => {
    const dx = Math.abs((cell % cols) - goalCx);
    const dz = Math.abs(Math.floor(cell / cols) - goalCz);
    return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * cellSize;
  };
  // Tas binaire sur le f-score.
  const heapCell: number[] = [];
  const heapF: number[] = [];
  const heapPush = (cell: number, f: number) => {
    heapCell.push(cell);
    heapF.push(f);
    let i = heapCell.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((heapF[parent] ?? Infinity) <= (heapF[i] ?? Infinity)) break;
      [heapCell[parent], heapCell[i]] = [heapCell[i] ?? 0, heapCell[parent] ?? 0];
      [heapF[parent], heapF[i]] = [heapF[i] ?? 0, heapF[parent] ?? 0];
      i = parent;
    }
  };
  const heapPop = (): number => {
    const top = heapCell[0] ?? -1;
    const lastCell = heapCell.pop() ?? -1;
    const lastF = heapF.pop() ?? 0;
    if (heapCell.length > 0) {
      heapCell[0] = lastCell;
      heapF[0] = lastF;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heapCell.length && (heapF[left] ?? Infinity) < (heapF[smallest] ?? Infinity)) smallest = left;
        if (right < heapCell.length && (heapF[right] ?? Infinity) < (heapF[smallest] ?? Infinity)) smallest = right;
        if (smallest === i) break;
        [heapCell[smallest], heapCell[i]] = [heapCell[i] ?? 0, heapCell[smallest] ?? 0];
        [heapF[smallest], heapF[i]] = [heapF[i] ?? 0, heapF[smallest] ?? 0];
        i = smallest;
      }
    }
    return top;
  };

  gScore[startCell] = 0;
  heapPush(startCell, heuristic(startCell));
  let found = false;
  let expansions = 0;
  while (heapCell.length > 0) {
    const cell = heapPop();
    if (cell < 0 || closed[cell]) continue;
    closed[cell] = 1;
    if (cell === goalCell) {
      found = true;
      break;
    }
    if (++expansions > 30000) break;
    const cx = cell % cols;
    const cz = Math.floor(cell / cols);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const next = nz * cols + nx;
        if (blocked[next] || closed[next]) continue;
        if (dx !== 0 && dz !== 0) {
          // Pas de diagonale entre deux coins d'objets.
          if (blocked[cz * cols + nx] && blocked[nz * cols + cx]) continue;
        }
        const stepCost = (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1) * cellSize;
        const tentative = (gScore[cell] ?? Infinity) + stepCost;
        if (tentative < (gScore[next] ?? Infinity)) {
          gScore[next] = tentative;
          cameFrom[next] = cell;
          heapPush(next, tentative + heuristic(next));
        }
      }
    }
  }
  if (!found) return [goal];

  // Reconstitution, puis cordeau : de chaque point gardé, on vise le
  // point le plus lointain encore visible en ligne droite libre.
  const cells: number[] = [];
  for (let cell = goalCell; cell >= 0; cell = cameFrom[cell] ?? -1) {
    cells.push(cell);
    if (cell === startCell) break;
  }
  cells.reverse();
  const raw: GroundPoint[] = [start];
  for (const cell of cells) raw.push(cellCenter(cell % cols, Math.floor(cell / cols)));
  raw.push(goal);

  const path: GroundPoint[] = [];
  let anchor = 0;
  while (anchor < raw.length - 1) {
    const from = raw[anchor] ?? start;
    let next = anchor + 1;
    for (let i = raw.length - 1; i > anchor + 1; i--) {
      const to = raw[i];
      if (to && segmentClear(from, to, obstacles, lineClearance)) {
        next = i;
        break;
      }
    }
    const point = raw[next];
    if (point) path.push(point);
    anchor = next;
  }
  return path.length > 0 ? path : [goal];
}
