// Libération GPU « propriétaire seulement » pour le village 3D.
//
// Beaucoup de géométries et matériaux sont partagés : caches de la
// fabrique des maisons, géométrie/matériau des chemins, géométries des
// modèles GLTF clonés depuis le cache. Disposer un objet retiré en
// cours de session (maison au franchissement du seuil de détail,
// joueur disparu, loup rebâti) ne doit libérer que ce qu'il possède
// en propre — jamais le partagé, sous peine de village noir pour les
// autres. Les textures ne sont jamais disposées ici : elles sont
// partagées (peintures du village, textures des modèles) et libérées
// au démontage complet de la scène.

import * as THREE from "three";

export function disposeOwnedObject(
  root: THREE.Object3D,
  sharedGeometries: ReadonlySet<THREE.BufferGeometry>,
  sharedMaterials: ReadonlySet<THREE.Material>,
): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) {
      // Buffers d'instances propres à ce maillage.
      obj.dispose();
    }
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
      if (!sharedGeometries.has(obj.geometry)) geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!sharedMaterials.has(mat)) materials.add(mat);
      }
    } else if (obj instanceof THREE.Sprite) {
      if (!sharedMaterials.has(obj.material)) materials.add(obj.material);
    }
  });
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
}
