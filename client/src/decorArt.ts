// Les six décors peints du village, en pleine taille et en variantes
// redimensionnées — mêmes peintures, seuls les octets changent. La
// pleine taille (2048 px, 1920 pour la Sorcière) ne sert qu'à l'écran
// projeté ; la galerie du narrateur n'affiche que des vignettes de
// 80 à 120 px et ne doit pas télécharger ~4,25 Mo de décors pour
// ouvrir l'onglet Projection. Chaque décor expose donc :
//   - src      : la pleine taille (repli et projecteur/TV) ;
//   - thumbSrc : la variante 480 px, pour les vignettes de la galerie ;
//   - srcSet   : 480 / 1024 / pleine taille, à proposer avec
//                sizes="100vw" sur les décors plein cadre, pour qu'un
//                téléphone charge la variante adaptée à son écran.
// Les variantes vivent dans assets/thumbs/ et sont de simples
// redimensionnements locaux des originaux (qualité JPEG 80, aucun
// service externe). Si une peinture change, régénérer ses variantes
// depuis client/src/assets/ :
//   gm convert village-night.jpg -resize 480x  -quality 80 thumbs/village-night-480.jpg
//   gm convert village-night.jpg -resize 1024x -quality 80 thumbs/village-night-1024.jpg
// (idem pour les autres décors ; les vignettes des portraits, 192 px
// dans thumbs/roles/, sont décrites dans roleArt.ts). Penser aussi à
// mettre à jour la largeur pleine taille ci-dessous si l'original
// change de dimensions — le descripteur du srcSet doit rester exact.

import villageDay from "./assets/village-day.jpg";
import villageDay480 from "./assets/thumbs/village-day-480.jpg";
import villageDay1024 from "./assets/thumbs/village-day-1024.jpg";
import villageNight from "./assets/village-night.jpg";
import villageNight480 from "./assets/thumbs/village-night-480.jpg";
import villageNight1024 from "./assets/thumbs/village-night-1024.jpg";
import wolvesForest from "./assets/wolves-forest.jpg";
import wolvesForest480 from "./assets/thumbs/wolves-forest-480.jpg";
import wolvesForest1024 from "./assets/thumbs/wolves-forest-1024.jpg";
import seerImg from "./assets/seer.jpg";
import seer480 from "./assets/thumbs/seer-480.jpg";
import seer1024 from "./assets/thumbs/seer-1024.jpg";
import witchImg from "./assets/witch.jpg";
import witch480 from "./assets/thumbs/witch-480.jpg";
import witch1024 from "./assets/thumbs/witch-1024.jpg";
import dawnImg from "./assets/dawn.jpg";
import dawn480 from "./assets/thumbs/dawn-480.jpg";
import dawn1024 from "./assets/thumbs/dawn-1024.jpg";

export interface DecorPainting {
  /** Pleine taille : l'écran projeté, et le repli sans srcSet. */
  src: string;
  /** Variante 480 px : les vignettes de la galerie du narrateur. */
  thumbSrc: string;
  /** 480 / 1024 / pleine taille, pour les décors plein cadre. */
  srcSet: string;
}

function painting(src: string, w480: string, w1024: string, fullWidth: number): DecorPainting {
  return {
    src,
    thumbSrc: w480,
    srcSet: `${w480} 480w, ${w1024} 1024w, ${src} ${fullWidth}w`,
  };
}

export const VILLAGE_DAY = painting(villageDay, villageDay480, villageDay1024, 2048);
export const VILLAGE_NIGHT = painting(villageNight, villageNight480, villageNight1024, 2048);
export const WOLVES_FOREST = painting(wolvesForest, wolvesForest480, wolvesForest1024, 2048);
export const SEER_PAINTING = painting(seerImg, seer480, seer1024, 2048);
/** La chaumière de la Sorcière est peinte en 1920 px, pas 2048. */
export const WITCH_PAINTING = painting(witchImg, witch480, witch1024, 1920);
export const DAWN_PAINTING = painting(dawnImg, dawn480, dawn1024, 2048);
