# Loup-Garou Immersif

Application compagnon pour **Les Loups-Garous de Thiercelieux** (le jeu de cartes
physique reste au centre : l'application assiste le narrateur, elle ne le remplace pas).

## Ce que fait l'application

- **Écran narrateur privé** (téléphone) : composition de la partie, attribution des
  rôles, ordre d'appel officiel des personnages, résolution des pouvoirs, vote,
  journal de partie et texte complet du narrateur à lire à voix haute.
- **Projection publique synchronisée** (vidéoprojecteur / TV) : décors peints,
  portraits des rôles, tours de nuit interactifs jouables directement sur l'écran
  projeté, vote de jour complet.
- **Projecteur sur la table** : le village de Thiercelieux en 3D stylisée façon
  peint, vu du dessus, une maison devant chaque joueur ; les villageois se
  promènent le jour et rentrent chez eux la nuit, les rôles réveillés sortent
  avec leur lanterne, tout se joue en touchant les maisons. Ambiances et sons
  d'événements (loups, cloches, aube…) accompagnent la partie.
- **Un seul appareil** (écran collectif verrouillé par code pour les secrets du
  narrateur) et **sans écran** (carnet secret du narrateur) pour jouer sans projecteur.
- 31 personnages actifs d'après les règles officielles « Le Pacte » (Asmodée),
  direction artistique « livre de contes ancien » : parchemin, or vieilli,
  médaillons gravés, peintures originales.

## Jouer

La version jouable est en ligne sur GitHub Pages :
**https://hugotronel-boop.github.io/Loup-garou-immersif/**
`index.html` à la racine du dépôt charge `app.js`, `app.css` et les fichiers
`assets-*.js` (images, sons, modèles 3D et polices embarqués, aucune requête
externe) : on peut aussi ouvrir l'ensemble dans un navigateur en gardant les
fichiers côte à côte. Les parties sont enregistrées dans le navigateur
(localStorage) ; narrateur et projection se synchronisent entre deux onglets
ou fenêtres du même navigateur sur le même appareil — un téléphone narrateur
et un ordinateur de projection séparés ne se synchronisent pas dans cette
version statique. Les modes un seul appareil et sans écran fonctionnent aussi.

Cette copie est une photo du jeu au **28 décembre 2026** (version Muse du
passage d'amélioration n°64, 27 décembre au soir) : elle ne se met pas à jour
toute seule quand l'application d'origine évolue. Aucune partie enregistrée
dans l'application d'origine n'est incluse dans ce dépôt.

## Structure

- `client/src/` — interface React/TypeScript (narrateur, projection, table),
  assets sources sous `client/src/assets/` (décors, portraits et vignettes,
  sons, modèles 3D, polices) et `icon.webp` à la racine
- `server/src/` — actions serveur (parties, synchronisation des écrans)
- `drizzle/` — schéma de base de données (SQLite)
- `index.html`, `app.js`, `app.css`, `assets-*.js` — version statique jouable

## État du code

Ce dépôt publie le code source tel qu'il tourne dans son environnement d'origine
(Muse). Il dépend d'un SDK interne (`@hatch/space-sdk`, chemin local dans
`package.json`) : tel quel, il ne s'installe pas et ne tourne pas en dehors de
cet environnement. Le rendre autonome demande d'adapter la couche serveur
(`server/src/actions.ts` et `client/src/api.ts`) à un backend classique.

Les portraits et décors peints sont des créations originales pour ce projet.
Les Loups-Garous de Thiercelieux est un jeu d'Asmodée / Zygomatic ; ce projet
n'est ni affilié ni approuvé par l'éditeur.
