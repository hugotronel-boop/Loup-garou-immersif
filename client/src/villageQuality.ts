// Paliers de qualité du village 3D « Projecteur sur la table » :
// la charge croît avec le nombre de maisons (chaque maison ajoute
// ses maillages fusionnés, sa fumée, son personnage), donc la
// taille de la carte d'ombre et le plafond de résolution de rendu
// descendent par paliers quand le village grandit, et la boucle
// d'images ajuste ensuite selon la cadence réelle de l'appareil —
// résolution d'abord, carte d'ombre ensuite, avec une remontée
// lente quand l'appareil suit largement (un chargement de modèles
// ne doit pas laisser le village flou toute la soirée).
// Prédicats purs, partagés entre l'application et leurs tests ;
// le branchement vit dans Village3D.tsx.

/** Taille de la carte d'ombre du soleil selon le nombre de maisons.
 *  2048² = 4,2 M de texels à redessiner chaque image ; à 47
 *  maisons, 1024² divise ce coût par quatre, l'ombre reste douce
 *  (PCF) et les maisons y sont déjà en détail réduit. */
export function shadowMapSizeForHouses(houses: number): number {
  if (houses <= 26) return 2048;
  if (houses <= 38) return 1536;
  return 1024;
}

/** Bouffées de fumée par cheminée selon le nombre de maisons,
 *  mêmes paliers que l'ombre et la résolution : chaque bouffée est
 *  un sprite, donc un draw call animé à chaque image — à 47
 *  maisons, 3 bouffées faisaient 141 sprites rien que pour la
 *  fumée. Jusqu'à 26 maisons, le rendu est strictement celui
 *  d'origine (3 bouffées) ; au-delà, la fumée s'éclaircit sans
 *  disparaître (2, puis 1 : 47 sprites à 47 maisons). */
export function smokePuffsForHouses(houses: number): number {
  if (houses <= 26) return 3;
  if (houses <= 38) return 2;
  return 1;
}

/** Phase d'une bouffée dans son cycle de montée, entre 0 (à la
 *  cheminée) et 1 (dissipée) : les bouffées d'une même maison se
 *  répartissent également sur le cycle (index/count), décalées par
 *  la phase propre de la maison pour que les cheminées ne fument
 *  pas en chœur. À 3 bouffées, c'est la formule d'origine. */
export function smokePuffPhase(
  time: number,
  index: number,
  count: number,
  housePhase: number,
): number {
  return (time * 0.13 + index / count + housePhase) % 1;
}

/** Plafond de résolution de rendu (× la taille CSS) selon le
 *  nombre de maisons et le devicePixelRatio de l'écran. */
export function pixelRatioCapForHouses(houses: number, devicePixelRatio: number): number {
  const tierCap = houses <= 26 ? 2 : houses <= 38 ? 1.75 : 1.5;
  return Math.min(Math.max(devicePixelRatio || 1, 1), tierCap);
}

export interface QualityState {
  /** Moyenne glissante du temps d'image, en millisecondes. */
  frameEmaMs: number;
  pixelRatio: number;
  pixelRatioCap: number;
  shadowMapSize: number;
  /** Contrôles consécutifs où l'appareil suivait largement. */
  goodChecks: number;
}

export type QualityStep =
  | { kind: "none"; goodChecks: number }
  | { kind: "pixelRatio"; pixelRatio: number; goodChecks: number }
  | { kind: "shadowMap"; shadowMapSize: number; goodChecks: number };

/** Cadence durablement insuffisante : sous ~37 images/s de moyenne. */
export const QUALITY_SLOW_MS = 27;
/** Cadence largement tenue : au-dessus de ~74 images/s de moyenne,
 *  on peut tenter de remonter la résolution. */
export const QUALITY_FAST_MS = 13.5;
/** Remontées seulement après plusieurs contrôles rapides d'affilée,
 *  pour ne pas osciller autour d'un seuil. */
export const QUALITY_GOOD_CHECKS_TO_RAISE = 3;

/**
 * Décision d'ajustement à un contrôle périodique : si l'appareil
 * ne suit pas, on descend la résolution par pas de 0,25 (plancher
 * 1, jamais sous la taille CSS), puis on divise la carte d'ombre
 * par deux (plancher 512). Si l'appareil suit largement plusieurs
 * contrôles de suite et que la résolution est sous son plafond,
 * on la remonte d'un pas. Sinon, rien ne bouge.
 */
export function decideQualityStep(state: QualityState): QualityStep {
  if (state.frameEmaMs > QUALITY_SLOW_MS) {
    if (state.pixelRatio > 1) {
      return {
        kind: "pixelRatio",
        pixelRatio: Math.max(1, state.pixelRatio - 0.25),
        goodChecks: 0,
      };
    }
    if (state.shadowMapSize > 512) {
      return { kind: "shadowMap", shadowMapSize: state.shadowMapSize / 2, goodChecks: 0 };
    }
    return { kind: "none", goodChecks: 0 };
  }
  if (state.frameEmaMs < QUALITY_FAST_MS && state.pixelRatio < state.pixelRatioCap) {
    const goodChecks = state.goodChecks + 1;
    if (goodChecks >= QUALITY_GOOD_CHECKS_TO_RAISE) {
      return {
        kind: "pixelRatio",
        pixelRatio: Math.min(state.pixelRatioCap, state.pixelRatio + 0.25),
        goodChecks: 0,
      };
    }
    return { kind: "none", goodChecks };
  }
  return { kind: "none", goodChecks: 0 };
}
