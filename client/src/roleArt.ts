// Original painted portraits for the 32 Pacte characters — created for this
// app in its storybook watercolor style. Each portrait carries the iconic
// attributes by which players recognise the character on the real game's
// cards (the wolf howling at the full moon, the Seer's crystal ball, the
// Witch's two potions, Cupid's bow, the Knight's rusty sword…), without
// reproducing the official copyrighted card art. Bytes are owned: the
// portraits were generated as four 4×2 sheets and cut into individual
// 512×512 files under assets/roles/.

import loupGarou from "./assets/roles/loup_garou.jpg";
import grandMechantLoup from "./assets/roles/grand_mechant_loup.jpg";
import infectPereDesLoups from "./assets/roles/infect_pere_des_loups.jpg";
import loupBlanc from "./assets/roles/loup_blanc.jpg";
import villageois from "./assets/roles/villageois.jpg";
import villageoisVillageois from "./assets/roles/villageois_villageois.jpg";
import voyante from "./assets/roles/voyante.jpg";
import sorciere from "./assets/roles/sorciere.jpg";
import chasseur from "./assets/roles/chasseur.jpg";
import cupidon from "./assets/roles/cupidon.jpg";
import petiteFille from "./assets/roles/petite_fille.jpg";
import voleur from "./assets/roles/voleur.jpg";
import salvateur from "./assets/roles/salvateur.jpg";
import ancien from "./assets/roles/ancien.jpg";
import renard from "./assets/roles/renard.jpg";
import enfantSauvage from "./assets/roles/enfant_sauvage.jpg";
import chienLoup from "./assets/roles/chien_loup.jpg";
import ange from "./assets/roles/ange.jpg";
import joueurDeFlute from "./assets/roles/joueur_de_flute.jpg";
import chevalier from "./assets/roles/chevalier.jpg";
import boucEmissaire from "./assets/roles/bouc_emissaire.jpg";
import comedien from "./assets/roles/comedien.jpg";
import corbeau from "./assets/roles/corbeau.jpg";
import pyromane from "./assets/roles/pyromane.jpg";
import idiot from "./assets/roles/idiot.jpg";
import montreurDOurs from "./assets/roles/montreur_d_ours.jpg";
import jugeBegue from "./assets/roles/juge_begue.jpg";
import deuxSoeurs from "./assets/roles/deux_soeurs.jpg";
import troisFreres from "./assets/roles/trois_freres.jpg";
import servante from "./assets/roles/servante.jpg";
import sectaire from "./assets/roles/sectaire.jpg";
import gitane from "./assets/roles/gitane.jpg";
// Le Garde Champêtre n'est pas un personnage jouable (système des
// bâtiments, pas encore géré) : son portrait ne sert qu'à la saisie du
// rôle à l'attribution, pour que taper son nom se comporte exactement
// comme taper n'importe quel rôle absent du paquet — carte reconnue,
// affichée, puis refusée au moment de confirmer, sans révéler qu'il
// est hors jeu. Il rejoindra le catalogue le jour des bâtiments.
import gardeChampetre from "./assets/roles/garde_champetre.jpg";

// Vignettes 192 px des mêmes portraits (assets/thumbs/roles/) : la
// galerie du narrateur les affiche en 80 à 120 px, le fond flouté
// d'un portrait épinglé n'a pas besoin du net, et toutes les petites
// surfaces (médaillons de listes en 40–56 px, plaques de la table en
// 64–96 px, carte du Corbeau) s'en contentent largement — 192 px,
// c'est encore plus de deux fois leur taille d'affichage. Les tailles
// moyennes variables (112–168 px) proposent les deux variantes en
// srcSet (roleArtSrcSet) et le navigateur choisit selon la densité
// de l'écran. La pleine taille 512 px seule ne sert qu'aux grandes
// surfaces : carte Personnages, planche épinglée, révélations xl,
// carte de la Voyante sur la table. Simples redimensionnements
// locaux des originaux, qualité JPEG 80 ; si un portrait change,
// régénérer sa vignette depuis client/src/assets/ :
//   gm convert roles/voyante.jpg -resize 192x192 -quality 80 thumbs/roles/voyante.jpg
import loupGarouThumb from "./assets/thumbs/roles/loup_garou.jpg";
import grandMechantLoupThumb from "./assets/thumbs/roles/grand_mechant_loup.jpg";
import infectPereDesLoupsThumb from "./assets/thumbs/roles/infect_pere_des_loups.jpg";
import loupBlancThumb from "./assets/thumbs/roles/loup_blanc.jpg";
import villageoisThumb from "./assets/thumbs/roles/villageois.jpg";
import villageoisVillageoisThumb from "./assets/thumbs/roles/villageois_villageois.jpg";
import voyanteThumb from "./assets/thumbs/roles/voyante.jpg";
import sorciereThumb from "./assets/thumbs/roles/sorciere.jpg";
import chasseurThumb from "./assets/thumbs/roles/chasseur.jpg";
import cupidonThumb from "./assets/thumbs/roles/cupidon.jpg";
import petiteFilleThumb from "./assets/thumbs/roles/petite_fille.jpg";
import voleurThumb from "./assets/thumbs/roles/voleur.jpg";
import salvateurThumb from "./assets/thumbs/roles/salvateur.jpg";
import ancienThumb from "./assets/thumbs/roles/ancien.jpg";
import renardThumb from "./assets/thumbs/roles/renard.jpg";
import enfantSauvageThumb from "./assets/thumbs/roles/enfant_sauvage.jpg";
import chienLoupThumb from "./assets/thumbs/roles/chien_loup.jpg";
import angeThumb from "./assets/thumbs/roles/ange.jpg";
import joueurDeFluteThumb from "./assets/thumbs/roles/joueur_de_flute.jpg";
import chevalierThumb from "./assets/thumbs/roles/chevalier.jpg";
import boucEmissaireThumb from "./assets/thumbs/roles/bouc_emissaire.jpg";
import comedienThumb from "./assets/thumbs/roles/comedien.jpg";
import corbeauThumb from "./assets/thumbs/roles/corbeau.jpg";
import pyromaneThumb from "./assets/thumbs/roles/pyromane.jpg";
import idiotThumb from "./assets/thumbs/roles/idiot.jpg";
import montreurDOursThumb from "./assets/thumbs/roles/montreur_d_ours.jpg";
import jugeBegueThumb from "./assets/thumbs/roles/juge_begue.jpg";
import deuxSoeursThumb from "./assets/thumbs/roles/deux_soeurs.jpg";
import troisFreresThumb from "./assets/thumbs/roles/trois_freres.jpg";
import servanteThumb from "./assets/thumbs/roles/servante.jpg";
import sectaireThumb from "./assets/thumbs/roles/sectaire.jpg";
import gitaneThumb from "./assets/thumbs/roles/gitane.jpg";
import gardeChampetreThumb from "./assets/thumbs/roles/garde_champetre.jpg";

export const ROLE_ART: Record<string, string> = {
  loup_garou: loupGarou,
  grand_mechant_loup: grandMechantLoup,
  infect_pere_des_loups: infectPereDesLoups,
  loup_blanc: loupBlanc,
  villageois,
  villageois_villageois: villageoisVillageois,
  voyante,
  sorciere,
  chasseur,
  cupidon,
  petite_fille: petiteFille,
  voleur,
  salvateur,
  ancien,
  renard,
  enfant_sauvage: enfantSauvage,
  chien_loup: chienLoup,
  ange,
  joueur_de_flute: joueurDeFlute,
  chevalier,
  bouc_emissaire: boucEmissaire,
  comedien,
  corbeau,
  pyromane,
  idiot,
  montreur_d_ours: montreurDOurs,
  juge_begue: jugeBegue,
  deux_soeurs: deuxSoeurs,
  trois_freres: troisFreres,
  servante,
  sectaire,
  gitane,
  garde_champetre: gardeChampetre,
};

/** Vignettes 192 px des portraits, mêmes clés que ROLE_ART. */
export const ROLE_ART_THUMB: Record<string, string> = {
  loup_garou: loupGarouThumb,
  grand_mechant_loup: grandMechantLoupThumb,
  infect_pere_des_loups: infectPereDesLoupsThumb,
  loup_blanc: loupBlancThumb,
  villageois: villageoisThumb,
  villageois_villageois: villageoisVillageoisThumb,
  voyante: voyanteThumb,
  sorciere: sorciereThumb,
  chasseur: chasseurThumb,
  cupidon: cupidonThumb,
  petite_fille: petiteFilleThumb,
  voleur: voleurThumb,
  salvateur: salvateurThumb,
  ancien: ancienThumb,
  renard: renardThumb,
  enfant_sauvage: enfantSauvageThumb,
  chien_loup: chienLoupThumb,
  ange: angeThumb,
  joueur_de_flute: joueurDeFluteThumb,
  chevalier: chevalierThumb,
  bouc_emissaire: boucEmissaireThumb,
  comedien: comedienThumb,
  corbeau: corbeauThumb,
  pyromane: pyromaneThumb,
  idiot: idiotThumb,
  montreur_d_ours: montreurDOursThumb,
  juge_begue: jugeBegueThumb,
  deux_soeurs: deuxSoeursThumb,
  trois_freres: troisFreresThumb,
  servante: servanteThumb,
  sectaire: sectaireThumb,
  gitane: gitaneThumb,
  garde_champetre: gardeChampetreThumb,
};


/** Portrait URL for a role id (the pre-rename « garde » alias resolves to the Salvateur), or null. */
export function roleArt(roleId: string | null | undefined): string | null {
  if (!roleId) return null;
  if (roleId === "garde") return ROLE_ART["salvateur"] ?? null;
  return ROLE_ART[roleId] ?? null;
}

/** Vignette 192 px d'un portrait (même alias « garde » que roleArt), ou null. */
export function roleArtThumb(roleId: string | null | undefined): string | null {
  if (!roleId) return null;
  if (roleId === "garde") return ROLE_ART_THUMB["salvateur"] ?? null;
  return ROLE_ART_THUMB[roleId] ?? null;
}

/**
 * Les deux variantes d'un portrait pour un srcSet « 192w / 512w » :
 * pour les surfaces moyennes dont la taille d'affichage varie
 * (112–168 px), l'appelant donne un `sizes` honnête et le navigateur
 * charge la vignette sur écran ordinaire, la pleine taille sur écran
 * dense — même image, même cadrage, seuls les octets changent.
 * Undefined si le rôle n'a pas de portrait (ou pas de vignette).
 */
export function roleArtSrcSet(roleId: string | null | undefined): string | undefined {
  const full = roleArt(roleId);
  const thumb = roleArtThumb(roleId);
  if (!full || !thumb) return undefined;
  return `${thumb} 192w, ${full} 512w`;
}
