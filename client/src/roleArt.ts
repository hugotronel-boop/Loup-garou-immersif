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

/** Portrait URL for a role id (the pre-rename « garde » alias resolves to the Salvateur), or null. */
export function roleArt(roleId: string | null | undefined): string | null {
  if (!roleId) return null;
  if (roleId === "garde") return ROLE_ART["salvateur"] ?? null;
  return ROLE_ART[roleId] ?? null;
}
