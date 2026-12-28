// Fusion du décor statique du village 3D : une maison détaillée
// comptait 86 à 88 maillages (colombages, croisillons, fleurs,
// volets…), soit ~1 600 maillages de maisons à 47 joueurs et
// autant de draw calls, plus la passe d'ombre. Ces pièces ne
// bougent jamais les unes par rapport aux autres : on les fusionne
// par matériau et par rôle d'ombre (projette / reçoit), géométries
// transformées dans le repère du groupe. Le rendu est strictement
// le même — mêmes triangles, mêmes matériaux, mêmes ombres —
// seul le nombre d'appels de dessin chute. Ce qui doit rester
// vivant (fumées, halos, croix de deuil, vitre de lanterne dont
// l'émission pulse, eau du puits, couronne d'arbre qui balance)
// est exclu par l'appelant ou vit dans un sous-groupe séparé.
//
// Les géométries fusionnées appartiennent au groupe fusionné :
// disposeOwnedObject les libère quand la maison sort, sans toucher
// aux géométries/matériaux partagés des caches (les originaux
// clonés ici ne sont jamais disposés par la fusion).

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export interface MergeResult {
  /** Maillages statiques avant fusion. */
  before: number;
  /** Maillages après fusion (un par matériau × rôle d'ombre). */
  after: number;
}

/**
 * Fusionne les maillages statiques descendants de `root` (hors
 * ceux que `exclude` écarte, sous-arbre compris) en un maillage
 * par (matériau, castShadow, receiveShadow), posés directement
 * sous `root`. Les sprites, points, maillages instanciés et
 * maillages à matériau multiple ne sont jamais fusionnés.
 * Renvoie les comptes avant/après, pour les mesures de fluidité.
 */
export function mergeStaticMeshes(
  root: THREE.Object3D,
  exclude?: (obj: THREE.Object3D) => boolean,
): MergeResult {
  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  interface Bucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    geometries: THREE.BufferGeometry[];
  }
  const buckets = new Map<string, Bucket>();
  const originals: THREE.Mesh[] = [];
  const visit = (obj: THREE.Object3D) => {
    if (obj !== root && exclude?.(obj)) return;
    if (
      obj instanceof THREE.Mesh &&
      !(obj instanceof THREE.InstancedMesh) &&
      !(obj instanceof THREE.SkinnedMesh) &&
      !Array.isArray(obj.material)
    ) {
      const material = obj.material as THREE.Material;
      const key = `${material.uuid}|${obj.castShadow ? 1 : 0}|${obj.receiveShadow ? 1 : 0}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          material,
          castShadow: obj.castShadow,
          receiveShadow: obj.receiveShadow,
          geometries: [],
        };
        buckets.set(key, bucket);
      }
      // Clone transformé dans le repère de root : l'original
      // (souvent partagé par le cache de la fabrique) n'est ni
      // modifié ni disposé. toNonIndexed uniformise les formats
      // (boîtes indexées, icosaèdres non indexés) pour la fusion.
      const geometry = obj.geometry.clone();
      const flat = geometry.index ? geometry.toNonIndexed() : geometry;
      if (flat !== geometry) geometry.dispose();
      const relative = new THREE.Matrix4().multiplyMatrices(rootInverse, obj.matrixWorld);
      flat.applyMatrix4(relative);
      bucket.geometries.push(flat);
      originals.push(obj);
    }
    for (const child of [...obj.children]) visit(child);
  };
  visit(root);
  if (originals.length === 0) return { before: 0, after: 0 };
  for (const mesh of originals) mesh.removeFromParent();
  let after = 0;
  for (const bucket of buckets.values()) {
    const merged =
      bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false);
    if (!merged) {
      // Fusion refusée (attributs incompatibles) : on repose les
      // géométries telles quelles plutôt que de perdre du décor.
      for (const geometry of bucket.geometries) {
        const mesh = new THREE.Mesh(geometry, bucket.material);
        mesh.castShadow = bucket.castShadow;
        mesh.receiveShadow = bucket.receiveShadow;
        root.add(mesh);
        after += 1;
      }
      continue;
    }
    if (bucket.geometries.length > 1) {
      for (const geometry of bucket.geometries) geometry.dispose();
    }
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    root.add(mesh);
    after += 1;
  }
  return { before: originals.length, after };
}
