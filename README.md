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
- **Projecteur sur la table** : le village de Thiercelieux vu du dessus, une maison
  devant chaque joueur ; les villageois rentrent chez eux la nuit, les rôles
  réveillés sortent avec leur lanterne, tout se joue en touchant les maisons.
- **Un seul appareil** (écran collectif verrouillé par code pour les secrets du
  narrateur) et **sans écran** (carnet secret du narrateur) pour jouer sans projecteur.
- 31 personnages actifs d'après les règles officielles « Le Pacte » (Asmodée),
  direction artistique « livre de contes ancien » : parchemin, or vieilli,
  médaillons gravés, peintures originales.

## Jouer

`index.html` à la racine du dépôt est une version autonome du jeu en un seul
fichier (interface, images et polices incluses, aucune requête externe) : il
suffit de l'ouvrir dans un navigateur, ou de le servir via GitHub Pages.
Les parties sont enregistrées dans le navigateur (localStorage) ; narrateur et
projection se synchronisent entre deux onglets ou fenêtres du même navigateur
sur le même appareil. Les modes un seul appareil et sans écran fonctionnent
aussi.

## Structure

- `client/src/` — interface React/TypeScript (narrateur, projection, table)
- `server/src/` — actions serveur (parties, synchronisation des écrans)
- `drizzle/` — schéma de base de données (SQLite)

## État du code

Ce dépôt publie le code source tel qu'il tourne dans son environnement d'origine
(Muse). Il dépend d'un SDK interne (`@hatch/space-sdk`, chemin local dans
`package.json`) : tel quel, il ne s'installe pas et ne tourne pas en dehors de
cet environnement. Le rendre autonome demande d'adapter la couche serveur
(`server/src/actions.ts` et `client/src/api.ts`) à un backend classique.

Les portraits et décors peints sont des créations originales pour ce projet.
Les Loups-Garous de Thiercelieux est un jeu d'Asmodée / Zygomatic ; ce projet
n'est ni affilié ni approuvé par l'éditeur.
