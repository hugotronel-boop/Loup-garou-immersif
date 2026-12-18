// La galerie des images de la projection : TOUTES les images du jeu que le
// narrateur peut afficher manuellement en plein écran sur l'écran collectif
// — les six décors peints et les 31 portraits des personnages en jeu
// (le Pyromane, retiré en attendant les bâtiments, n'y figure plus). L'identifiant
// choisi est conservé dans l'état de la partie (`manualImage`) : tant qu'il
// est présent, la projection montre cette image au lieu de la scène du jeu ;
// le narrateur la retire quand il veut revenir à l'affichage automatique.

import type { Camp } from "./game";
import { ROLES } from "./game";
import { ROLE_ART } from "./roleArt";
import villageDay from "./assets/village-day.jpg";
import villageNight from "./assets/village-night.jpg";
import wolvesForest from "./assets/wolves-forest.jpg";
import seerImg from "./assets/seer.jpg";
import witchImg from "./assets/witch.jpg";
import dawnImg from "./assets/dawn.jpg";

export interface GalleryImage {
  /** Identifiant conservé dans l'état : « decor:<clé> » ou « role:<id> ». */
  id: string;
  kind: "decor" | "role";
  label: string;
  alt: string;
  src: string;
  /** Personnages uniquement : le rôle et son camp, pour le cadre du portrait. */
  roleId?: string;
  camp?: Camp;
}

export const GALLERY_DECORS: GalleryImage[] = [
  { id: "decor:day", kind: "decor", label: "Le village, le jour", alt: "La place du village de Thiercelieux au grand jour", src: villageDay },
  { id: "decor:night", kind: "decor", label: "Le village, la nuit", alt: "Le village de Thiercelieux sous la pleine lune", src: villageNight },
  { id: "decor:wolves", kind: "decor", label: "La forêt des loups", alt: "La forêt sombre où rôdent les loups", src: wolvesForest },
  { id: "decor:seer", kind: "decor", label: "La boule de cristal", alt: "La boule de cristal de la Voyante", src: seerImg },
  { id: "decor:witch", kind: "decor", label: "La chaumière de la Sorcière", alt: "Les potions de la Sorcière dans sa chaumière", src: witchImg },
  { id: "decor:dawn", kind: "decor", label: "L’aube", alt: "L’aube se lève sur les toits du village", src: dawnImg },
];

const ALL_ROLE_IMAGES: GalleryImage[] = ROLES.flatMap((r) => {
  const src = ROLE_ART[r.id];
  return src
    ? [{ id: `role:${r.id}`, kind: "role" as const, label: r.name, alt: `Portrait de ${r.name}`, src, roleId: r.id, camp: r.camp }]
    : [];
});

/** Les portraits épinglables depuis la galerie : les rôles retirés des
 *  nouvelles parties (hidden — le Pyromane) n'y sont plus proposés. */
export const GALLERY_ROLES: GalleryImage[] = ALL_ROLE_IMAGES.filter(
  (g) => !ROLES.find((r) => r.id === g.roleId)?.hidden,
);

/** Toutes les images projetables depuis la galerie : décors d'abord, portraits ensuite. */
export const GALLERY: GalleryImage[] = [...GALLERY_DECORS, ...GALLERY_ROLES];

// La résolution d'un manualImage déjà épinglé, elle, couvre aussi les
// rôles retirés : une vieille partie où le portrait du Pyromane est
// épinglé doit continuer de l'afficher — et de pouvoir le retirer.
const BY_ID = new Map([...GALLERY_DECORS, ...ALL_ROLE_IMAGES].map((g) => [g.id, g]));

/** L'image de galerie désignée par un identifiant d'état, ou null. */
export function galleryImage(id: string | null | undefined): GalleryImage | null {
  if (!id) return null;
  return BY_ID.get(id) ?? null;
}
