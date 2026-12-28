// Le texte du narrateur — tout ce qu'il doit dire, du début de la partie
// jusqu'à la fin, et pour chacun des rôles en jeu.
//
// Les phrases entre guillemets se disent à voix haute, telles quelles
// (remplace [prénom] et [rôle] par les noms de ta partie). Les indications
// en italique ne se disent pas : ce sont les gestes et les secrets à garder.
// L'ordre d'appel suit la page « LES TOURS DE JEU » du livret 2024, le même
// que celui du moteur de jeu (nightSteps dans game.ts) : les appels ci-dessous
// reprennent mot pour mot ceux affichés pendant la partie. Les chapitres de
// nuit (IV et V) contiennent le passage de chaque personnage appelé,
// directement à sa place dans cet ordre — appel puis fermeture — pour être
// lus d'une traite ; le chapitre XI reprend les mêmes passages en référence,
// rôle par rôle, avec recherche par nom.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, Eye, Heart, Moon, Music, Search } from "lucide-react";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { ROLES } from "./game";
import { matchesSearch } from "./search";
import { CampTag, OrnamentRule, RolePortrait } from "./icons";
import { useRouletteEdges, useRovingTabIndex } from "./ui";

type Block = { say: string } | { note: string };

/**
 * One step of a night chapter, in official call order: either a called
 * role (its passage from ROLE_SCRIPTS below), one of the two group calls
 * that belong to no single role (les Amoureux, les joueurs charmés), or an
 * unnumbered aside for a role that is never called but acts during another
 * role's turn (la Petite Fille, pendant le tour des Loups-Garous).
 */
type NightPassage =
  | { kind: "role"; roleId: string; aside?: boolean }
  | { kind: "special"; id: "amoureux" | "charmes" };

const P = (roleId: string): NightPassage => ({ kind: "role", roleId });
const ASIDE = (roleId: string): NightPassage => ({ kind: "role", roleId, aside: true });
const SPECIAL = (id: "amoureux" | "charmes"): NightPassage => ({ kind: "special", id });

interface ScriptSection {
  id: string;
  numeral: string;
  title: string;
  intro?: string;
  blocks: Block[];
  /** Night chapters only: each called character's passage, in call order. */
  passages?: NightPassage[];
  /** Blocks read after the last passage (end of the night). */
  outro?: Block[];
}

const say = (text: string): Block => ({ say: text });
const note = (text: string): Block => ({ note: text });

/** The two group calls of the night, which belong to no single role. */
const SPECIAL_PASSAGES: Record<
  "amoureux" | "charmes",
  { title: string; when: string; blocks: Block[] }
> = {
  amoureux: {
    title: "Les Amoureux",
    when: "Première nuit seulement, juste après le Renard — si Cupidon est en jeu",
    blocks: [
      say("Amoureux, réveillez-vous, découvrez qui vous aime, puis rendormez-vous."),
      note("Les deux amoureux ouvrent les yeux, se reconnaissent en silence, puis les referment. Ne dis jamais leurs prénoms à voix haute."),
    ],
  },
  charmes: {
    title: "Les joueurs charmés",
    when: "Juste après le Joueur de Flûte, si des joueurs charmés sont en vie",
    blocks: [
      say("Joueurs charmés, réveillez-vous, reconnaissez-vous, puis rendormez-vous."),
      note("Ils se reconnaissent en silence. Ne dis jamais qui est charmé."),
    ],
  },
};

/** Read after the last passage of a night, before the dawn chapter. */
const NIGHT_END: Block[] = [
  say("La nuit s'achève sur Thiercelieux…"),
  note("Laisse quelques secondes de silence après le dernier tour avant d'annoncer l'aube : le village ne doit pas deviner quel personnage vient de se rendormir."),
];

const SECTIONS: ScriptSection[] = [
  {
    id: "ouverture",
    numeral: "I",
    title: "Avant de commencer — l'ouverture",
    intro: "Le village est assis, les cartes sont prêtes. Tu prends la parole pour la première fois :",
    blocks: [
      say("Approchez, approchez… Bienvenue à Thiercelieux, un petit village bien tranquille — en apparence. Car parmi vous se cachent des Loups-Garous, qui chaque nuit dévorent un villageois."),
      say("Le but du Village : découvrir et éliminer tous les Loups-Garous. Le but des Loups-Garous : dévorer le village, nuit après nuit, jusqu'à être aussi nombreux que les villageois."),
      say("Je serai votre narrateur : je raconte l'histoire, j'appelle les personnages pendant la nuit et je veille au respect des règles. Certains personnages ont des pouvoirs secrets, et quelques-uns jouent pour leur propre victoire…"),
      say("Trois règles d'or : la nuit, on ferme les yeux et on se tait ; on ne montre jamais sa carte, sauf si je vous le demande ; et quand on est éliminé, on révèle sa carte, puis on garde le silence jusqu'à la fin de la partie."),
      say("Voici les personnages qui vivent dans notre village ce soir : [lis la composition choisie, sans dire qui est qui]."),
      say("Bluffez, accusez, défendez-vous… mais souvenez-vous : à Thiercelieux, même l'innocent a l'air coupable."),
    ],
  },
  {
    id: "distribution",
    numeral: "II",
    title: "La distribution des cartes",
    blocks: [
      say("Je distribue une carte à chacun, face cachée. Ne la retournez pas tout de suite."),
      say("À mon signal, regardez discrètement votre carte, mémorisez bien votre personnage, puis reposez-la face cachée devant vous. Personne ne parle, personne ne réagit : un soupir peut vous trahir."),
      note("Si le Voleur est en jeu, pose les deux cartes non distribuées au centre, face cachée. Si le Comédien est en jeu, pose ses trois cartes de pouvoir au centre. Si l'Abominable Sectaire est en jeu, désigne les deux groupes du village à voix haute (par exemple : « ce côté de la table » et « ce côté-là ») — le Sectaire sait secrètement quel groupe il déteste, note-le dans l'application et ne le dis jamais."),
      say("Chacun va maintenant passer sur le téléphone pour enregistrer secrètement son personnage. Les autres, on regarde ailleurs !"),
      say("Tout le monde connaît son destin ? Alors l'histoire peut commencer…"),
    ],
  },
  {
    id: "maire",
    numeral: "III",
    title: "L'élection du Maire",
    intro: "Avant la première nuit, le village élit son Maire :",
    blocks: [
      say("Avant la première nuit, le village doit élire son Maire. Qui veut se présenter ? Défendez votre candidature, villageois : pourquoi devrait-on vous faire confiance ?"),
      say("Passons au vote, à main levée. Qui vote pour [prénom] ?"),
      note("Compte les mains pour chaque candidat. En cas d'égalité, fais revoter entre les ex æquo, ou demande aux candidats de se départager par un dernier discours."),
      say("[Prénom] est élu Maire de Thiercelieux ! Sa voix comptera double lors des votes du village, et c'est lui qui tranchera en cas d'égalité."),
      say("Maire, le village compte sur vous. Puissiez-vous ne pas être un loup…"),
    ],
  },
  {
    id: "premiere-nuit",
    numeral: "IV",
    title: "La première nuit",
    intro: "C'est le moment que tout le monde attend. Baisse la voix, laisse le silence s'installer, puis lis les passages dans l'ordre, d'une traite, du premier appel jusqu'au dernier :",
    blocks: [
      say("La nuit tombe sur Thiercelieux. Le village s'endort : tout le monde ferme les yeux, baisse la tête, et se tait."),
      note("Attends le silence complet avant le premier appel. Ensuite, suis les passages ci-dessous dans l'ordre d'appel officiel : pour chaque personnage, son texte d'appel, puis son texte de fermeture. Saute simplement les passages des personnages absents de ta partie ou déjà éliminés — l'application te donne les mêmes étapes, dans le même ordre, pendant la partie."),
      note("Certains tours se sautent même personnage en vie : le Renard qui a perdu son flair, l'Infect Père des Loups qui a déjà infecté, le Grand Méchant Loup dès qu'un Loup-Garou, l'Enfant Sauvage ou le Chien-Loup est éliminé, le Comédien qui n'a plus de carte, les joueurs charmés si le Joueur de Flûte ne se réveille pas ou si aucun charmé n'est en vie, et le Loup-Garou Blanc les nuits impaires. D'autres peuvent réapparaître plus tard, à leur place dans l'ordre : la Servante renouvelée appelée au tour du rôle de première nuit qu'elle a endossé, le Comédien empruntant un rôle de première nuit, et les Amoureux après le Renard si Cupidon a été emprunté ou renouvelé."),
    ],
    passages: [
      P("voleur"),
      P("comedien"),
      P("cupidon"),
      P("voyante"),
      P("renard"),
      SPECIAL("amoureux"),
      P("juge_begue"),
      P("deux_soeurs"),
      P("trois_freres"),
      P("enfant_sauvage"),
      P("corbeau"),
      P("salvateur"),
      P("chien_loup"),
      P("loup_garou"),
      ASIDE("petite_fille"),
      P("infect_pere_des_loups"),
      P("grand_mechant_loup"),
      P("sorciere"),
      P("gitane"),
      P("joueur_de_flute"),
      SPECIAL("charmes"),
    ],
    outro: NIGHT_END,
  },
  {
    id: "nuits-suivantes",
    numeral: "V",
    title: "Chaque nuit suivante",
    intro: "Même lecture d'une traite que la première nuit, avec les seuls personnages qui se réveillent encore, toujours dans l'ordre d'appel officiel :",
    blocks: [
      say("La nuit tombe de nouveau sur Thiercelieux. Le village s'endort… tout le monde ferme les yeux."),
      note("Les tours de la première nuit (Voleur, Cupidon, Amoureux, Juge Bègue, Enfant Sauvage, Chien-Loup) ne se rejouent en principe pas : ils ne sont pas dans les passages ci-dessous. Trois exceptions, à leur place dans l'ordre d'appel : la Servante Dévouée qui a endossé un rôle de première nuit au vote est appelée à ce tour la nuit suivante ; le Comédien qui emprunte un rôle de première nuit est rappelé à son appel ; et les Amoureux se reconnaissent après le Renard si Cupidon vient d'être emprunté ou renouvelé. Les Deux Sœurs et les Trois Frères, eux, se réveillent chaque nuit. Le Montreur d'Ours ne se réveille jamais la nuit : son ours grogne au matin. Le Loup-Garou Blanc ne se réveille seul qu'une nuit sur deux : les nuits paires (2, 4, 6…). Saute aussi les tours épuisés : Renard sans flair, Infect déjà utilisé, Grand Méchant Loup après la mort d'un loup, de l'Enfant Sauvage ou du Chien-Loup, Comédien sans carte, charmés seulement si la Flûte se réveille. Saute les passages des personnages absents ou éliminés."),
      note("Si vous jouez sans révéler les cartes des morts, appelle quand même les personnages disparus et laisse un silence, pour ne rien révéler au village. L'application, elle, ne propose que les personnages en vie."),
    ],
    passages: [
      P("comedien"),
      P("voyante"),
      P("renard"),
      P("deux_soeurs"),
      P("trois_freres"),
      P("corbeau"),
      P("salvateur"),
      P("loup_garou"),
      ASIDE("petite_fille"),
      P("loup_blanc"),
      P("infect_pere_des_loups"),
      P("grand_mechant_loup"),
      P("sorciere"),
      P("gitane"),
      P("joueur_de_flute"),
      SPECIAL("charmes"),
    ],
    outro: NIGHT_END,
  },
];

SECTIONS.push(
  {
    id: "aube",
    numeral: "VI",
    title: "L'aube — l'annonce des victimes",
    intro: "Dans cet ordre : les victimes, puis le grognement de l'ours, puis le Spirite. L'application a déjà tout résolu, tu n'as qu'à raconter :",
    blocks: [
      say("Le soleil se lève sur Thiercelieux. Tout le monde se réveille… sauf…"),
      say("Cette nuit, on a retrouvé [prénom] sans vie. [Prénom], révèle ta carte : c'était [rôle]."),
      note("S'il y a plusieurs morts, nomme-les un par un, chacun révèle sa carte. Si vous jouez sans révéler les rôles à la mort, dis simplement : « On a retrouvé [prénom] sans vie. » Les éliminés gardent ensuite le silence."),
      say("Miracle… personne n'a disparu cette nuit. Le village respire — pour l'instant."),
      note("Cette phrase remplace l'annonce des victimes quand la nuit n'a tué personne."),
      say("Les loups ont attaqué cette nuit, mais l'Ancien a survécu à leur première morsure."),
      note("À dire quand l'Ancien survit à sa première attaque, sans jamais le nommer."),
      say("On a retrouvé [prénom] sans vie, victime de la rouille du Chevalier. C'était [rôle]."),
      note("À dire le matin où le loup contaminé par l'épée rouillée est révélé."),
      say("Vous entendez ? L'ours du Montreur d'Ours grogne : un Loup-Garou se trouve parmi ses voisins !"),
      note("Fais le grognement toi-même, juste après l'annonce des victimes, si un loup vivant est voisin du Montreur d'Ours. Sinon, ne dis rien : le silence aussi est une information."),
      say("[Prénom], tu es le Spirite désigné par la Gitane : pose ta question au premier éliminé, qui ne répondra que par oui ou par non."),
      note("Le Spirite ne s'annonce que s'il est encore en vie au matin : s'il fait partie des victimes de la nuit, ne dis rien."),
      say("[Prénom], mort de chagrin, rejoint son amoureux dans la tombe. Révèle ta carte."),
      note("Si le Chasseur est parmi les morts, enchaîne aussitôt avec son tir (chapitre IX). Si le Maire est mort, enchaîne avec sa succession (chapitre IX). Si le Bouc Émissaire est mort cette nuit, sa désignation sera demandée au prochain vote (chapitre IX), pas à l'aube."),
    ],
  },
  {
    id: "debats",
    numeral: "VII",
    title: "Le jour — les débats",
    blocks: [
      say("Le village est en deuil, mais il doit trouver les coupables. Les débats sont ouverts : qui soupçonnez-vous, et pourquoi ?"),
      say("[Prénom], tu es accusé : qu'as-tu à dire pour ta défense ?"),
      note("Laisse débattre, relance les silencieux, protège la parole de chacun. La Voyante doit rester discrète : ne la regarde jamais plus que les autres. Les éliminés ne parlent plus."),
      say("Encore quelques instants de débat… puis nous voterons. Réfléchissez bien : un innocent éliminé, c'est un loup qui sourit."),
    ],
  },
  {
    id: "vote",
    numeral: "VIII",
    title: "Le vote du village",
    blocks: [
      say("Le Corbeau a désigné [prénom] cette nuit : il part avec deux voix de plus contre lui."),
      note("Cette phrase se dit au moment du vote, si le Corbeau a désigné un joueur encore en vie."),
      say("Le moment du vote est arrivé. Qui vote contre [prénom] ? Levez la main…"),
      note("Fais voter suspect par suspect et compte les mains dans l'application. La voix du Maire compte double : demande-lui discrètement pour qui il vote, ou laisse sa main levée et ajoute sa voix supplémentaire dans l'application. Garde un œil sur le Juge Bègue : c'est pendant ce premier vote qu'il peut faire son signe secret pour exiger un second vote (chapitre IX)."),
      say("Égalité ! Maire, c'est à vous de trancher : qui le village élimine-t-il ?"),
      note("Sauf si le Bouc Émissaire est en jeu : en cas d'égalité, c'est lui qui est éliminé à la place des ex æquo (chapitre IX)."),
      say("Avant de révéler cette carte… la Servante Dévouée veut-elle prendre la place du condamné ?"),
      note("Laisse un silence. La Servante n'est appelée que si elle peut prendre la place : en vie, pas amoureuse, et pas la condamnée elle-même. Si elle se manifeste, annonce l'échange sans révéler la carte du mort (voir sa fiche, chapitre XI). Sinon, continue comme si de rien n'était."),
      say("Le village a tranché : [prénom], tu es éliminé. Révèle ta carte : c'était [rôle]."),
      note("Si c'est l'Idiot du Village, il est gracié (chapitre IX). Si c'est le Chasseur, il tire aussitôt. Si c'est le Maire, il désigne son successeur. Si c'est l'Ange au premier tour, la partie s'arrête : il a gagné (chapitre X)."),
      say("La nuit va retomber sur Thiercelieux…"),
    ],
  },
  {
    id: "annonces-speciales",
    numeral: "IX",
    title: "Les annonces spéciales",
    intro: "Les moments qui interrompent le cours normal de la partie — à dire dès qu'ils arrivent :",
    blocks: [
      say("[Prénom] était le Chasseur ! Dans un dernier souffle, il lève son fusil… Chasseur, qui emportes-tu avec toi ?"),
      say("Le coup de feu retentit : [prénom] s'effondre. Révèle ta carte : c'était [rôle]."),
      note("Le tir du Chasseur a lieu immédiatement, que le Chasseur soit mort à l'aube ou au vote."),
      say("Le Maire est mort. Avant de quitter le village, il désigne son successeur : [prénom], tu deviens le nouveau Maire de Thiercelieux."),
      say("[Prénom] retourne sa carte : c'était l'Idiot du Village ! Le village le gracie : il reste parmi nous, mais il ne votera plus."),
      note("Si l'Idiot gracié était Maire, il perd aussi sa fonction, définitivement et sans succession : le village reste sans Maire."),
      say("Égalité au vote… et le Bouc Émissaire paie pour tout le monde : [prénom], c'est toi qui es éliminé."),
      say("Bouc Émissaire, en mourant, désigne un joueur : au prochain vote, il votera double — ou il ne votera pas du tout. À toi de choisir."),
      note("Il désigne un seul joueur, et choisit : vote double ou pas de vote au prochain vote seulement — qu'il soit mort au vote ou pendant la nuit, l'application te demandera sa désignation à l'écran de ce prochain vote."),
      say("Le Juge Bègue se manifeste : il exige un second vote, sans débattre !"),
      note("Une seule fois dans la partie, au signe secret convenu la première nuit, fait pendant le premier vote. Le second vote vient après le tir du Chasseur et la succession du Maire s'il y en a, sans repasser par les débats."),
      note("Phrase suivante à dire seulement si vous révélez les rôles à la mort : sans révélation, elle dévoilerait le rôle de l'éliminé — ne dis rien, le téléphone te prévient en secret que les pouvoirs sont perdus."),
      say("L'Ancien est tombé sous les coups du village… Tous les villageois perdent leurs pouvoirs."),
      note("À dire, quand les rôles sont révélés à la mort, quand l'Ancien est éliminé par le vote, le poison ou le tir du Chasseur. Les nuits suivantes, les villageois ne se réveillent plus pour leurs pouvoirs."),
    ],
  },
  {
    id: "victoires",
    numeral: "X",
    title: "La fin de la partie — les annonces de victoire",
    intro: "Dès qu'une condition de victoire est remplie, arrête la partie et proclame le vainqueur. L'application te dit lequel :",
    blocks: [
      say("C'est fini : le dernier Loup-Garou est éliminé. Le Village triomphe ! Le soleil se lève sur un village enfin apaisé."),
      say("Il est trop tard, villageois : les Loups-Garous sont désormais aussi nombreux que vous. La lune règne sans partage sur Thiercelieux… Les Loups-Garous dévorent le village !"),
      say("Contre tout le village, leur amour a triomphé : [prénom] et [prénom], les Amoureux, remportent la partie !"),
      say("Éliminé dès le premier tour, comme il l'espérait : l'Ange remporte la partie, seul !"),
      say("Tous les villageois dansent désormais au son de la flûte… Le Joueur de Flûte a charmé tout le village : il gagne seul !"),
      say("Seul sous la lune, le Loup-Garou Blanc contemple un village vide : il reste le seul maître de Thiercelieux !"),
      say("Le groupe détesté a disparu : l'Abominable Sectaire savoure sa victoire en silence. Il gagne seul !"),
      say("Plus une âme ne respire à Thiercelieux. La nuit a tout emporté : aucun vainqueur."),
      say("Tout le monde révèle sa carte : voici qui étaient les loups… Merci d'avoir joué, et à bientôt à Thiercelieux !"),
    ],
  },
);

/* ------------------------------------------------------- les rôles */

interface RoleScript {
  /** Quand tu prononces ce texte. */
  when: string;
  blocks: Block[];
}

const ROLE_SCRIPTS: Record<string, RoleScript> = {
  voleur: {
    when: "Première nuit, tout premier appelé",
    blocks: [
      say("Voleur, réveillez-vous. Voulez-vous échanger votre carte contre l'une des deux cartes restantes ?"),
      note("Montre-lui les deux cartes du centre. S'il échange, il prend la nouvelle carte et laisse la sienne au centre. Si les deux cartes du centre sont des Loups-Garous, il est obligé d'échanger contre l'un des deux."),
      say("Votre destin est scellé. Voleur, rendormez-vous."),
      note("Ne dis jamais quelle carte il a prise : le village doit continuer à l'appeler « le Voleur » dans sa tête, même s'il est devenu autre chose."),
    ],
  },
  comedien: {
    when: "Chaque nuit, parmi les premiers appelés",
    blocks: [
      say("Comédien, réveillez-vous. Quelle carte du centre jouez-vous cette nuit ?"),
      note("Montre-lui les trois cartes de pouvoir posées au centre. Il peut en désigner une : il emprunte ce pouvoir jusqu'à la nuit suivante, et la carte jouée est retirée du centre pour les nuits suivantes. Rappelle-le à l'appel du rôle emprunté même si le vrai rôle est absent ou mort — seul, il exerce alors le pouvoir, la carte n'est pas perdue. Si le vrai rôle est en vie, réveille-les ensemble : ils partagent un seul pouvoir, une seule carte sondée pour la Voyante et le Comédien-Voyante, des potions communes pour la Sorcière. Un rôle sans appel de nuit (Chasseur, Ancien, Idiot…) lui donne son pouvoir passif jusqu'à la nuit suivante : dis-le-lui quand il joue la carte, puis applique l'effet au moment venu. Ne nomme jamais la carte jouée à voix haute : ses tours personnels (Voleur, Chien-Loup ou pouvoir passif empruntés) s'appellent simplement « Comédien, réveillez-vous… », le détail reste dans ta note privée sur le téléphone."),
      say("Comédien, rendormez-vous."),
    ],
  },
  cupidon: {
    when: "Première nuit seulement",
    blocks: [
      say("Cupidon, réveillez-vous, et désignez les deux amoureux."),
      note("Il désigne deux joueurs du doigt, en silence — il peut se désigner lui-même. Note le couple dans l'application. Plus tard dans la nuit, après le Renard, appelle les Amoureux pour qu'ils se reconnaissent : leur passage suit celui du Renard."),
      say("Cupidon, rendormez-vous. L'amour est en marche…"),
      note("Si l'un des amoureux meurt, l'autre meurt de chagrin aussitôt : annonce-le à l'aube ou après le vote (chapitre VI)."),
    ],
  },
  voyante: {
    when: "Chaque nuit",
    blocks: [
      say("Voyante, réveillez-vous. De qui voulez-vous sonder l'âme ?"),
      note("Elle désigne un joueur. Montre-lui son rôle en silence : sur la projection, le rôle s'affiche en grand pour qu'elle le lise ; sans écran, montre-lui la carte du joueur désigné, sans un mot."),
      say("Voyante, rendormez-vous."),
      note("Ne nomme jamais à voix haute le joueur sondé ni son rôle : le village écoute, même les yeux fermés."),
    ],
  },
  renard: {
    when: "Chaque nuit",
    blocks: [
      say("Renard, réveillez-vous. Désignez trois voisins à flairer."),
      note("Il désigne trois joueurs voisins les uns des autres autour de la table. S'il y a un Loup-Garou parmi eux, lève le pouce ; sinon, baisse le pouce — et le Renard perd son pouvoir pour le reste de la partie."),
      say("Renard, rendormez-vous."),
      note("Ne dis jamais le résultat à voix haute : seul le Renard doit savoir ce qu'il a flairé."),
    ],
  },
  juge_begue: {
    when: "Première nuit pour le signe, puis au vote de son choix",
    blocks: [
      say("Juge Bègue, réveillez-vous, et montrez-moi votre signe secret."),
      note("Il te montre le geste qu'il fera, un jour de vote, pour exiger un second vote. Retiens-le bien, puis rendors-le sans un mot de plus."),
      say("Juge Bègue, rendormez-vous."),
      note("Le jour où il fait son signe pendant un vote, annonce aussitôt le second vote (chapitre IX). Une seule fois dans la partie."),
    ],
  },
  deux_soeurs: {
    when: "Chaque nuit",
    blocks: [
      say("Deux Sœurs, réveillez-vous : reconnaissez-vous l'une l'autre."),
      note("Elles ouvrent les yeux, se reconnaissent en silence. Laisse-leur quelques secondes, puis referme le tour."),
      say("Deux Sœurs, rendormez-vous."),
    ],
  },
  trois_freres: {
    when: "Chaque nuit",
    blocks: [
      say("Trois Frères, réveillez-vous : reconnaissez-vous les uns les autres."),
      note("Ils ouvrent les yeux, se reconnaissent en silence. Laisse-leur quelques secondes, puis referme le tour."),
      say("Trois Frères, rendormez-vous."),
    ],
  },
  enfant_sauvage: {
    when: "Première nuit seulement",
    blocks: [
      say("Enfant Sauvage, réveillez-vous, et désignez votre modèle."),
      note("Il désigne un joueur du doigt. Note son modèle dans l'application, sans jamais le nommer à voix haute."),
      say("Enfant Sauvage, rendormez-vous."),
      note("Si son modèle meurt, l'Enfant Sauvage devient secrètement un Loup-Garou et se réveillera avec la meute dès la nuit suivante. N'annonce rien : c'est un secret entre lui et toi."),
    ],
  },
  montreur_d_ours: {
    when: "Ne se réveille pas la nuit — chaque matin, au réveil du village",
    blocks: [
      note("Le Montreur d'Ours n'a aucun appel de nuit : il dort comme tout le monde. Retiens simplement sa place autour de la table."),
      note("Chaque matin, au réveil de tout le village, juste après l'annonce des victimes, si un Loup-Garou vivant est l'un de ses deux voisins, grogne — « grrrr » — et dis la phrase de l'ours (chapitre VI). Sinon, silence : le silence aussi est une information."),
    ],
  },
  corbeau: {
    when: "Chaque nuit, avant les Loups-Garous",
    blocks: [
      say("Corbeau, réveillez-vous. Quel joueur suspect désignez-vous ? Il aura deux voix de plus contre lui au prochain vote."),
      note("Il désigne un joueur du doigt. Note-le dans l'application ; tu l'annonceras au moment du vote (chapitre VIII), sans jamais dire qui est le Corbeau."),
      say("Corbeau, rendormez-vous."),
    ],
  },
  salvateur: {
    when: "Chaque nuit, juste avant les Loups-Garous",
    blocks: [
      say("Salvateur, réveillez-vous. Qui protégez-vous cette nuit ?"),
      note("Il désigne un joueur — il peut se protéger lui-même, mais jamais le même joueur deux nuits de suite. Le joueur protégé ne peut pas être dévoré cette nuit-là, même si les loups le désignent — mais la protection ne protège ni de l'infection de l'Infect Père des Loups, ni du charme du Joueur de Flûte."),
      say("Salvateur, rendormez-vous."),
      note("Ne dis jamais qui il a protégé, même si la protection a sauvé quelqu'un : le village saura seulement qu'il n'y a pas eu de victime."),
    ],
  },
  chien_loup: {
    when: "Première nuit, juste avant l'appel de la meute",
    blocks: [
      say("Chien-Loup, réveillez-vous. Pouce levé : vous devenez Loup-Garou. Pouce baissé : vous restez villageois."),
      note("Il te montre son pouce, en silence. Note son choix dans l'application : s'il devient loup, il se réveillera avec la meute dès cette nuit ; sinon, il joue comme un villageois fidèle."),
      say("Chien-Loup, rendormez-vous."),
      note("Ne dis jamais quel camp il a choisi : c'est tout son secret."),
    ],
  },
  loup_garou: {
    when: "Chaque nuit, avec toute la meute",
    blocks: [
      say("Loups-Garous, réveillez-vous… et choisissez votre victime."),
      note("Tous les loups ouvrent les yeux et se reconnaissent, puis désignent une victime en silence, d'un commun accord. Pendant ce tour, la Petite Fille peut entrouvrir les yeux pour espionner : si un loup la surprend, elle peut être dévorée à la place de la victime."),
      say("Loups-Garous, rendormez-vous."),
      note("Ne nomme jamais la victime à voix haute : elle ne le saura qu'à l'aube."),
    ],
  },
  loup_blanc: {
    when: "Chaque nuit avec la meute, et seul les nuits paires",
    blocks: [
      say("Loup-Garou Blanc, réveillez-vous seul. Voulez-vous éliminer un Loup-Garou ?"),
      note("Cette phrase se dit après le tour de la meute, une nuit sur deux (les nuits 2, 4, 6…). Il peut désigner un Loup-Garou de la meute, ou ne rien faire. Son but : rester le seul survivant du village."),
      say("Loup-Garou Blanc, rendormez-vous."),
    ],
  },
  infect_pere_des_loups: {
    when: "Chaque nuit avec la meute, puis seul pour l'infection",
    blocks: [
      say("Infect Père des Loups, cette nuit, infectez-vous la victime au lieu de la dévorer ? Une seule fois dans la partie…"),
      note("Cette phrase se dit après le tour de la meute. S'il infecte, la victime survit mais devient secrètement un Simple Loup-Garou : elle se réveillera avec la meute dès la nuit suivante. L'infection ne fonctionne pas sur l'Ancien lors de sa première morsure."),
      say("Infect Père des Loups, rendormez-vous."),
      note("N'annonce rien à l'aube : pour le village, il n'y a simplement pas eu de victime."),
    ],
  },
  grand_mechant_loup: {
    when: "Chaque nuit, seul, après la meute",
    blocks: [
      say("Grand Méchant Loup, réveillez-vous une seconde fois. Une autre victime ?"),
      note("Tant qu'aucun Loup-Garou, Enfant Sauvage ou Chien-Loup n'a été éliminé, il peut dévorer une deuxième victime, seul. Dès que l'un d'eux tombe, ce tour disparaît."),
      say("Grand Méchant Loup, rendormez-vous."),
    ],
  },
  sorciere: {
    when: "Chaque nuit, après les loups",
    blocks: [
      say("Sorcière, réveillez-vous. Voici la victime des loups… Que font vos potions ?"),
      note("Montre-lui la ou les victimes de la nuit en silence. Elle peut utiliser sa potion de vie pour sauver une victime, et sa potion de mort pour éliminer un joueur de son choix — chacune une seule fois dans la partie, et les deux peuvent servir la même nuit. La victime du Loup-Garou Blanc, elle, ne lui est pas montrée et sa potion de vie ne peut pas la sauver."),
      say("Sorcière, rendormez-vous."),
      note("Ne dis jamais qui elle a sauvé ou empoisonné : l'aube le racontera à ta place."),
    ],
  },
  gitane: {
    when: "Chaque nuit, après la Sorcière",
    blocks: [
      say("Gitane, réveillez-vous. Quelle carte choisissez-vous, et qui deviendra Spirite ?"),
      note("Elle choisit l'une de ses cartes numérotées encore disponibles (1, 2, 3, 4) : la carte choisie est retirée — si elle a pris la 2, il restera 1, 3 et 4 la nuit suivante — et quand les quatre ont été choisies, le jeu se reconstitue pour la nuit suivante. Elle désigne aussi un Spirite : au matin, tu l'annonceras s'il est encore en vie, et il posera sa question au premier éliminé (chapitre VI). Puis elle se rendort, et le reste se passe en vrai, autour de la table."),
      say("Gitane, rendormez-vous."),
    ],
  },
  joueur_de_flute: {
    when: "Chaque nuit, en dernier",
    blocks: [
      say("Joueur de Flûte, réveillez-vous. Qui charme votre mélodie, cette nuit ?"),
      note("Il désigne deux joueurs à charmer. Note-les dans l'application, puis appelle les joueurs charmés pour qu'ils se reconnaissent : leur passage suit immédiatement. Quand tous les joueurs en vie sont charmés, il gagne seul."),
      say("Joueur de Flûte, rendormez-vous."),
      note("Ne dis jamais qui est charmé : les charmés eux-mêmes ne savent pas qui les a charmés."),
    ],
  },
};

Object.assign(ROLE_SCRIPTS, {
  villageois: {
    when: "Ne se réveille pas la nuit",
    blocks: [
      note("Le Simple Villageois n'a aucun appel : il dort toute la nuit, et son arme est la discussion et le vote du jour. Ne l'appelle jamais, sinon tu révélerais qui il est."),
      say("Villageois, c'est à vous de démasquer les loups : qui soupçonnez-vous ?"),
      note("Cette phrase se dit pendant les débats, à tout le village. À sa mort, annonce simplement : « On a retrouvé [prénom] sans vie. C'était un Simple Villageois. »"),
    ],
  },
  villageois_villageois: {
    when: "Ne se réveille pas la nuit",
    blocks: [
      note("Comme le Simple Villageois, il n'a aucun appel de nuit. Sa particularité : le village a la certitude absolue qu'il est un innocent. S'il révèle sa carte pour se défendre, confirme-le devant tout le monde :"),
      say("C'est exact : [prénom] est bien un Simple Villageois innocent, le village peut lui faire confiance."),
    ],
  },
  petite_fille: {
    when: "Pendant le tour des Loups-Garous, sans être appelée",
    blocks: [
      note("La Petite Fille n'est jamais appelée : pendant le tour des loups, elle peut entrouvrir les yeux pour tenter de les identifier. Ne la regarde jamais pendant ce tour, et ne dis jamais son nom."),
      note("Si un loup la surprend en train d'espionner, elle peut être dévorée à la place de la victime désignée. À l'aube, annonce sa mort comme celle de n'importe quelle victime, sans expliquer comment elle a été prise."),
    ],
  },
  chasseur: {
    when: "Au moment de sa mort, à l'aube ou après le vote",
    blocks: [
      say("[Prénom] était le Chasseur ! Dans un dernier souffle, il lève son fusil… Chasseur, qui emportes-tu avec toi ?"),
      say("Le coup de feu retentit : [prénom] s'effondre. Révèle ta carte : c'était [rôle]."),
      note("Le tir est immédiat et obligatoire : laisse le Chasseur désigner sa cible avant toute autre annonce — succession du Maire comprise, qui vient après."),
    ],
  },
  ancien: {
    when: "Ne se réveille pas la nuit",
    blocks: [
      note("L'Ancien n'a aucun appel. Il survit à la première attaque des Loups-Garous : cette nuit-là, annonce à l'aube, sans le nommer :"),
      say("Les loups ont attaqué cette nuit, mais l'Ancien a survécu à leur première morsure."),
      note("S'il est éliminé par le village — vote, poison ou tir du Chasseur — tous les villageois perdent leurs pouvoirs : annonce-le aussitôt seulement si vous révélez les rôles à la mort (chapitre IX) ; sans révélation, ne dis rien, le téléphone te prévient en secret. Dévoré une seconde fois, il meurt comme tout le monde — sauf si la Sorcière le soigne avec sa potion de vie : il récupère alors une vie."),
    ],
  },
  ange: {
    when: "Ne se réveille pas la nuit",
    blocks: [
      note("L'Ange n'a aucun appel. Son rêve : être éliminé dès le premier tour, par le vote, la dévoration ou le poison. Si cela arrive, arrête la partie et proclame :"),
      say("Éliminé dès le premier tour, comme il l'espérait : l'Ange remporte la partie, seul !"),
      note("S'il survit au premier tour, il joue ensuite comme un simple villageois, et tu ne dois plus jamais faire allusion à son rêve."),
    ],
  },
  chevalier: {
    when: "Ne se réveille pas la nuit",
    blocks: [
      note("Le Chevalier à l'épée rouillée n'a aucun appel. S'il est dévoré, le premier Loup-Garou à sa gauche est contaminé par la rouille : il mourra au début de la nuit suivante, et sa mort sera révélée le matin d'après. Ne dis rien le jour de la mort du Chevalier."),
      say("On a retrouvé [prénom] sans vie, victime de la rouille du Chevalier. C'était [rôle]."),
      note("Cette phrase se dit le matin de la révélation, avec les autres victimes de la nuit (chapitre VI)."),
    ],
  },
  bouc_emissaire: {
    when: "Au vote, en cas d'égalité, puis en mourant",
    blocks: [
      note("Le Bouc Émissaire n'a aucun appel de nuit. En cas d'égalité au vote du village, c'est lui qui est éliminé à la place des ex æquo :"),
      say("Égalité au vote… et le Bouc Émissaire paie pour tout le monde : [prénom], c'est toi qui es éliminé."),
      say("Bouc Émissaire, en mourant, désigne un joueur : au prochain vote, il votera double — ou il ne votera pas du tout. À toi de choisir."),
      note("Il désigne un seul joueur, et choisit : vote double ou pas de vote au prochain vote seulement. L'application te demandera sa désignation à l'écran de vote suivant."),
    ],
  },
  idiot: {
    when: "Au vote, quand le village le condamne",
    blocks: [
      note("L'Idiot du Village n'a aucun appel de nuit. Si le village vote contre lui, il retourne sa carte et il est gracié :"),
      say("[Prénom] retourne sa carte : c'était l'Idiot du Village ! Le village le gracie : il reste parmi nous, mais il ne votera plus."),
      note("Il continue à débattre, mais sans voter. S'il était Maire, il perd aussi sa fonction, définitivement et sans succession : le village reste sans Maire. Dévoré ou abattu par le Chasseur, il est éliminé normalement."),
    ],
  },
  servante: {
    when: "Au vote, juste avant la révélation de la carte du condamné",
    blocks: [
      note("La Servante Dévouée n'a aucun appel de nuit. Quand le village condamne un joueur, avant que sa carte soit révélée, laisse un silence et dis :"),
      say("Avant de révéler cette carte… la Servante Dévouée veut-elle prendre la place du condamné ?"),
      note("Si elle se manifeste — et si elle n'est pas amoureuse — elle perd sa carte, prend celle du mort sans la dévoiler et endosse son rôle en secret. Annonce alors :"),
      say("La Servante Dévouée prend la place du mort : la carte du condamné n'est pas révélée — elle endosse son rôle en secret."),
      note("Ne révèle ni la carte du mort, ni le nouveau rôle de la Servante. Sa capacité est totalement renouvelée, comme s'il s'agissait de la première nuit : un rôle de première nuit (Cupidon, Juge Bègue, Enfant Sauvage, Chien-Loup, Voleur) la rappellera à son tour la nuit suivante — l'application l'appellera au bon moment. Si elle était charmée ou Maire, elle ne l'est plus."),
    ],
  },
  sectaire: {
    when: "Avant la partie, puis en silence jusqu'à sa victoire",
    blocks: [
      note("L'Abominable Sectaire n'a aucun appel, ni de nuit ni de jour. Avant la partie, divise le village en deux groupes à voix haute — par exemple les deux côtés de la table — et note dans l'application quel groupe il déteste, sans jamais le dire."),
      say("Le village est partagé en deux groupes : ce côté-ci, et ce côté-là. Que la partie commence…"),
      note("Quand tout le groupe détesté est éliminé et qu'il est encore en vie, arrête la partie et proclame sa victoire (chapitre X)."),
    ],
  },
} satisfies Record<string, RoleScript>);

/* ------------------------------------------------------------------ page */

function BlockList({ blocks }: { blocks: Block[] }) {
  return (
    <div className="mt-3 space-y-2.5">
      {blocks.map((b, i) =>
        "say" in b ? (
          <p key={i} className="print-say rounded-xl bg-black/25 px-4 py-3">
            <span className="font-display text-[16.5px] italic leading-snug text-[#e9dfc4]">
              <span aria-hidden className="mr-1 text-[var(--accent)]">«&nbsp;</span>
              {b.say}
              <span aria-hidden className="ml-1 text-[var(--accent)]">&nbsp;»</span>
            </span>
          </p>
        ) : (
          <p key={i} className="px-1 text-[14px] italic leading-relaxed text-[var(--dim)]">
            {b.note}
          </p>
        ),
      )}
    </div>
  );
}

/**
 * One passage of a night chapter, at its place in the call order: numbered
 * header (portrait, name, when it is called), then the role's own blocks —
 * call first, closing last — exactly as in the reference chapter XI. The
 * Petite Fille aside carries no number: she is never called.
 */
function NightPassageView({ passage, number }: { passage: NightPassage; number: number | null }) {
  if (passage.kind === "special") {
    const special = SPECIAL_PASSAGES[passage.id];
    const Icon = passage.id === "amoureux" ? Heart : Music;
    return (
      <div className="print-passage mt-7 border-t border-[var(--border)]/70 pt-5">
        <div className="flex items-center gap-3">
          <span className="font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#c9a24b]/50 bg-black/25 text-[16px] text-[var(--accent-hi)]">
            {number}
          </span>
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-black/25 text-[var(--accent-hi)]">
            <Icon size={24} aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="font-display text-[20px] leading-tight">{special.title}</h3>
            <p className="font-sc mt-0.5 flex items-center gap-1.5 text-[12px] uppercase text-[var(--accent-hi)]">
              <Moon size={12} aria-hidden className="shrink-0" />
              {special.when}
            </p>
          </div>
        </div>
        <BlockList blocks={special.blocks} />
      </div>
    );
  }
  const role = ROLES.find((r) => r.id === passage.roleId);
  const script = ROLE_SCRIPTS[passage.roleId];
  if (!role || !script) return null;
  // The pack is called together, not one Loup-Garou at a time.
  const title = passage.roleId === "loup_garou" ? "Tous les Loups-Garous" : role.name;
  return (
    <div className="print-passage mt-7 border-t border-[var(--border)]/70 pt-5">
      <div className="flex items-center gap-3">
        {passage.aside ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-dashed border-[#c9a24b]/50 bg-black/25 text-[var(--accent-hi)]">
            <Eye size={16} aria-hidden />
          </span>
        ) : (
          <span className="font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#c9a24b]/50 bg-black/25 text-[16px] text-[var(--accent-hi)]">
            {number}
          </span>
        )}
        <RolePortrait roleId={role.id} camp={role.camp} size="md" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h3 className="font-display text-[20px] leading-tight">{title}</h3>
            <CampTag camp={role.camp} />
          </div>
          <p className="font-sc mt-0.5 flex items-center gap-1.5 text-[12px] uppercase text-[var(--accent-hi)]">
            <Moon size={12} aria-hidden className="shrink-0" />
            {passage.aside ? `Aparté — ${script.when.charAt(0).toLowerCase()}${script.when.slice(1)}` : script.when}
          </p>
        </div>
      </div>
      <BlockList blocks={script.blocks} />
    </div>
  );
}

export function NarratorScriptPage({ onBack, backLabel }: { onBack: () => void; backLabel: string }) {
  const [query, setQuery] = useState("");
  // Le chapitre dont le texte est ouvert (un seul à la fois), ou aucun :
  // les sous-titres vivent sur une même ligne, en roulette horizontale,
  // et toucher un sous-titre amène son chapitre en face et ouvre son
  // texte ; le retoucher le referme. Le texte défile dans la carte,
  // jamais dans la page.
  const [openId, setOpenId] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const { ref: rouletteRef, edges: rouletteEdges } = useRouletteEdges<HTMLDivElement>(openId);
  // Chapitres : un seul arrêt Tab, flèches pour changer de chapitre.
  // La recherche du chapitre des rôles garde son arrêt propre.
  const narratorRovingRef = useRovingTabIndex<HTMLDivElement>(".narrator-card-title");
  // Open at the title, not at whatever scroll position the previous
  // screen (home or mid-game) was left in. The scrolling element is the
  // shell's root container, not the window, so scroll that (and the
  // window, harmlessly) before paint.
  const scrollTop = () => {
    document.querySelector(".hatch-space-root")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    topRef.current?.scrollIntoView({ block: "start" });
  };
  useLayoutEffect(scrollTop, []);
  const handleBack = () => {
    scrollTop();
    onBack();
  };
  const centreCard = (card: HTMLElement | null | undefined, behaviour?: ScrollBehavior) => {
    const el = rouletteRef.current;
    if (!el || !card) return;
    const left = Math.max(0, card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2);
    el.scrollTo({
      left,
      behavior:
        behaviour ??
        (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"),
    });
  };
  const toggleChapter = (id: string) => (e: { currentTarget: HTMLButtonElement }) => {
    setOpenId((prev) => (prev === id ? null : id));
    centreCard(e.currentTarget.closest<HTMLElement>(".narrator-card"));
  };
  // Au clavier, Tab sur un sous-titre amène son chapitre en face (sans
  // l'ouvrir : Entrée ou Espace ouvre le texte, comme le toucher).
  const focusChapter = (e: { currentTarget: HTMLButtonElement }) => {
    centreCard(e.currentTarget.closest<HTMLElement>(".narrator-card"));
  };
  // Fermer le texte (Échap) rend le focus au sous-titre : sans cela le
  // focus clavier retombe en haut de page, loin de la roulette.
  const closeChapter = (id: string) => {
    setOpenId(null);
    rouletteRef.current
      ?.querySelector<HTMLButtonElement>(`[aria-controls="script-text-${id}"]`)
      ?.focus({ preventScroll: true });
  };
  const escapeChapter = (id: string) => (e: { key: string; preventDefault: () => void }) => {
    if (e.key !== "Escape" || openId !== id) return;
    e.preventDefault();
    closeChapter(id);
  };
  // Échap ferme d'abord le chapitre ouvert, quel que soit le focus
  // dans la roulette, avant de quitter la page. Dans un champ de
  // saisie, Échap garde son sens local (effacer la recherche).
  useEffect(() => {
    if (!openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      e.stopPropagation();
      closeChapter(openId);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
    // closeChapter lit rouletteRef, stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);
  // Rotation / redimensionnement : le chapitre ouvert reste le chapitre
  // ouvert, recentré dans la nouvelle largeur (comme les Règles et les
  // Personnages) — à scrollLeft inchangé, le snap sauterait sur un
  // voisin.
  useEffect(() => {
    if (!openId) return;
    const onResize = () => {
      const card = rouletteRef.current
        ?.querySelector<HTMLButtonElement>(`[aria-controls="script-text-${openId}"]`)
        ?.closest<HTMLElement>(".narrator-card");
      centreCard(card, "auto");
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const nightRoles = [...ROLES]
    .filter((r) => !r.hidden && r.nightOrder !== null)
    .sort((a, b) => (a.nightOrder ?? 0) - (b.nightOrder ?? 0));
  const dayRoles = [
    "montreur_d_ours",
    "sectaire",
    "villageois",
    "villageois_villageois",
    "petite_fille",
    "ancien",
    "ange",
    "chevalier",
    "bouc_emissaire",
    "idiot",
    "servante",
    "chasseur",
  ]
    .map((id) => ROLES.find((r) => r.id === id))
    .filter((r): r is (typeof ROLES)[number] => Boolean(r));
  // Même recherche que les personnages : accents et casse indifférents,
  // chaque mot doit correspondre (« comedien », « loup blanc »…).
  const matches = (r: (typeof ROLES)[number]) => matchesSearch(query, r.name, ROLE_SCRIPTS[r.id]?.when);
  const shownNight = nightRoles.filter(matches);
  const shownDay = dayRoles.filter(matches);

  const roleCard = (r: (typeof ROLES)[number]) => {
    const script = ROLE_SCRIPTS[r.id];
    if (!script) return null;
    return (
      <li key={r.id} className="print-card rounded-2xl border border-[var(--border)] bg-black/20 p-4">
        <div className="flex gap-4">
          <RolePortrait roleId={r.id} camp={r.camp} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <h3 className="font-display text-[19px] leading-tight">{r.name}</h3>
              <CampTag camp={r.camp} />
            </div>
            <p className="font-sc mt-1 flex items-center gap-1.5 text-[12px] uppercase text-[var(--accent-hi)]">
              <Moon size={12} aria-hidden />
              {script.when}
            </p>
          </div>
        </div>
        <BlockList blocks={script.blocks} />
      </li>
    );
  };

  // L'en-tête d'une carte de chapitre : le sous-titre est le bouton qui
  // ouvre (ou referme) le texte, comme les cases des Règles.
  const chapterHeader = (id: string, numeral: string, title: string) => {
    const open = openId === id;
    return (
      <h2 className="shrink-0">
        <button
          type="button"
          aria-expanded={open}
          aria-current={open ? "true" : undefined}
          aria-controls={`script-text-${id}`}
          onClick={toggleChapter(id)}
          onFocus={focusChapter}
          onKeyDown={escapeChapter(id)}
          className="narrator-card-title flex min-h-20 w-full items-center gap-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="font-sc block text-[12px] uppercase text-[var(--accent-hi)]">
              Chapitre {numeral}
            </span>
            <span className="font-display mt-1 block text-[20px] leading-tight min-[360px]:text-[22px]">
              {title}
            </span>
          </span>
          <ChevronDown
            size={22}
            aria-hidden
            className={`narrator-card-chevron shrink-0 text-[var(--accent-hi)] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
          />
        </button>
      </h2>
    );
  };

  const chapterCardClass = (id: string) =>
    `panel texture-grain print-chapter narrator-card flex w-[min(86vw,420px)] shrink-0 snap-center flex-col p-4 transition-opacity duration-300 min-[360px]:p-5 sm:p-6 ${
      openId && openId !== id ? "opacity-55" : ""
    }`;

  const chapterContentClass = (id: string) =>
    `narrator-card-content rules-card-content mt-2 max-h-[min(560px,max(200px,calc(100dvh-18rem)))] overflow-y-auto overscroll-contain pr-1 [@media(max-height:500px)]:max-h-[max(160px,calc(100dvh-13rem))] ${
      openId === id ? "" : "hidden"
    }`;

  return (
    <div ref={topRef} className="print-reference selectable-text min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-safe-offset-3 py-3">
          <button type="button" onClick={handleBack} aria-label={`Retour : ${backLabel}`} className="btn-ghost flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm">
            <ArrowLeft size={17} aria-hidden />
            {backLabel}
          </button>
          <div className="min-w-0 flex-1 text-right">
            <p className="font-sc text-[11px] uppercase text-[var(--accent-hi)]">Le grimoire · À dire à voix haute</p>
            <p className="font-display truncate text-[19px] leading-tight">Texte du narrateur</p>
          </div>
        </div>
        <div aria-hidden className="h-[3px] border-t border-[#c9a24b]/25" />
      </header>

      <main className="mx-auto max-w-3xl px-safe-offset-4 pb-6 pt-6">
        <h1 className="font-display text-center text-[22px] leading-tight">
          Tout ce que le narrateur doit dire
        </h1>

        <div className="relative -mx-4 mt-6">
          <div
            ref={(el) => {
              rouletteRef.current = el;
              narratorRovingRef(el);
            }}
            role="group"
            aria-label="Chapitres du texte du narrateur, à faire défiler horizontalement"
            className="games-roulette narrator-roulette flex snap-x snap-mandatory items-start gap-3 overflow-x-auto pb-2"
          >
            {SECTIONS.map((section) => {
              // Number the called passages in order; the Petite Fille aside
              // (never called) keeps no number and does not break the count.
              let passageNumber = 0;
              const numbered = (section.passages ?? []).map((passage) => ({
                passage,
                number: passage.kind === "role" && passage.aside ? null : ++passageNumber,
              }));
              return (
                <section
                  key={section.id}
                  id={`script-${section.id}`}
                  data-open={openId === section.id ? "true" : undefined}
                  className={chapterCardClass(section.id)}
                >
                  {chapterHeader(section.id, section.numeral, section.title)}
                  <div
                    id={`script-text-${section.id}`}
                    role="region"
                    aria-label={`Texte : ${section.title}`}
                    tabIndex={openId === section.id ? 0 : -1}
                    onKeyDown={escapeChapter(section.id)}
                    className={chapterContentClass(section.id)}
                  >
                    {section.intro && (
                      <p className="mt-1 text-[15px] leading-relaxed text-[var(--dim)]">{section.intro}</p>
                    )}
                    <BlockList blocks={section.blocks} />
                    {numbered.map(({ passage, number }, i) => (
                      <NightPassageView
                        key={passage.kind === "special" ? passage.id : `${passage.roleId}-${i}`}
                        passage={passage}
                        number={number}
                      />
                    ))}
                    {section.outro && (
                      <>
                        <OrnamentRule className="mx-auto mt-8 w-40" />
                        <BlockList blocks={section.outro} />
                      </>
                    )}
                  </div>
                </section>
              );
            })}

            <section
              id="script-roles"
              data-open={openId === "roles" ? "true" : undefined}
              className={chapterCardClass("roles")}
            >
              {chapterHeader("roles", "XI", "Pour chaque rôle, le texte exact")}
              <div
                id="script-text-roles"
                role="region"
                aria-label="Texte : Pour chaque rôle, le texte exact"
                tabIndex={openId === "roles" ? 0 : -1}
                onKeyDown={escapeChapter("roles")}
                className={chapterContentClass("roles")}
              >
                <p className="mt-1 text-[15px] leading-relaxed text-[var(--dim)]">
                  Le chapitre de référence : les mêmes passages que dans les chapitres de nuit, réunis ici rôle par
                  rôle pour retrouver un texte en un instant — d'abord ceux que tu appelles la nuit, dans l'ordre
                  d'appel officiel, puis ceux qui ne se réveillent pas mais ont leur moment le jour, ou au moment de
                  leur mort.
                </p>

                <div className="no-print sticky top-0 z-10 -mx-1 mt-4 bg-[#141126]/95 px-1 py-2 backdrop-blur">
                  <label className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-1">
                    <Search size={17} aria-hidden className="shrink-0 text-[var(--dim)]" />
                    <span className="sr-only">Rechercher un rôle</span>
                    <input
                      ref={searchRef}
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && query) {
                          // Effacer la recherche, sans refermer le
                          // chapitre : sans stopPropagation, Échap
                          // remonte à la région et la ferme aussi.
                          e.preventDefault();
                          e.stopPropagation();
                          setQuery("");
                        }
                      }}
                      placeholder="Rechercher un rôle : Sorcière, Chasseur…"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                      enterKeyHint="search"
                      className="min-w-0 flex-1 bg-transparent py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none"
                    />
                  </label>
                </div>

                {shownNight.length === 0 && shownDay.length === 0 && (
                  <div className="no-print mt-8 text-center">
                    <p className="text-[var(--dim)]">Aucun rôle ne correspond à cette recherche.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        searchRef.current?.focus();
                      }}
                      className="btn-ghost mt-3 rounded-full px-4 py-2 text-sm font-medium text-[var(--text)] transition active:scale-[0.97]"
                    >
                      Tout afficher
                    </button>
                  </div>
                )}

                {/* Sous recherche active, l'écran montre le filtre mais
                    le papier reçoit tous les rôles : listes filtrées
                    hors impression, liste complète réservée au papier. */}
                <div className={query ? "no-print" : undefined}>
                  {shownNight.length > 0 && (
                    <>
                      <h3 className="font-display mt-6 px-1 text-[21px]">Ceux que tu appelles la nuit, dans l'ordre</h3>
                      <ul className="mt-3 space-y-3">{shownNight.map(roleCard)}</ul>
                    </>
                  )}

                  {shownDay.length > 0 && (
                    <>
                      <h3 className="font-display mt-8 px-1 text-[21px]">Ceux qui ne se réveillent pas la nuit</h3>
                      <ul className="mt-3 space-y-3">{shownDay.map(roleCard)}</ul>
                    </>
                  )}
                </div>
                {query && (
                  <div className="hidden print:block" aria-hidden>
                    <h3 className="font-display mt-6 px-1 text-[21px]">Ceux que tu appelles la nuit, dans l'ordre</h3>
                    <ul className="mt-3 space-y-3">{nightRoles.map(roleCard)}</ul>
                    <h3 className="font-display mt-8 px-1 text-[21px]">Ceux qui ne se réveillent pas la nuit</h3>
                    <ul className="mt-3 space-y-3">{dayRoles.map(roleCard)}</ul>
                  </div>
                )}
              </div>
            </section>
          </div>
          <div
            aria-hidden
            className={`no-print pointer-events-none absolute inset-y-0 left-0 z-10 w-9 bg-gradient-to-r from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rouletteEdges.left ? "opacity-100" : "opacity-0"}`}
          />
          <div
            aria-hidden
            className={`no-print pointer-events-none absolute inset-y-0 right-0 z-10 w-9 bg-gradient-to-l from-[var(--bg)] via-[var(--bg)]/55 to-transparent transition-opacity duration-300 ${rouletteEdges.right ? "opacity-100" : "opacity-0"}`}
          />
        </div>

        <button type="button" onClick={handleBack} className="btn-primary font-sc mt-6 w-full rounded-xl px-5 py-3 text-[16px]">
          Retour : {backLabel}
        </button>
      </main>
    </div>
  );
}
