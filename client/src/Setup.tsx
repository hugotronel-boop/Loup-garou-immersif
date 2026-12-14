// Game preparation: players, role composition, secret role attribution, mayor election.

import { useRef, useState } from "react";
import { BookOpen, Map, Minus, MonitorSmartphone, Plus, Projector, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { GameState } from "./game";
import { ROLES, ROLE_MAP, isPackWolf, isWolfRole, journal, nightStepPlanOf, nightSteps, uid } from "./game";
import { GhostButton, normalizePlayerName, PlayerNamesEditor, playerNameKey, PlayerPicker, PrimaryButton, StepCard } from "./ui";
import { CampTag, RoleIcon, RoleMedallion, RolePortrait } from "./icons";

type Save = (next: GameState) => void;

type DisplayMode = GameState["options"]["displayMode"];

const DISPLAY_MODES: { id: DisplayMode; title: string; desc: string; Icon: LucideIcon }[] = [
  {
    id: "projection",
    title: "Avec projection",
    desc: "Un deuxième écran (vidéoprojecteur ou TV) affiche le village et se pilote tour par tour au clic : les noms des joueurs y apparaissent à chaque tour. Ton téléphone reste ton écran secret.",
    Icon: Projector,
  },
  {
    id: "table",
    title: "Projecteur sur la table",
    desc: "Le vidéoprojecteur est au-dessus de la table : il projette le village vivant vu du dessus, comme une carte de jeu de rôle. Tu places chaque joueur là où il est assis, sa maison se dresse juste devant lui ; le jour les villageois se baladent sur la place, à la tombée de la nuit ils rentrent tous chez eux — un temps entier les y montre — puis ils sortent à leur tour, les loups sous forme de loups, avec un temps « personne dehors » entre chaque rôle, et entre la nuit et le jour. Tout se joue en touchant les maisons : élection du Maire, la Voyante qui dévoile la carte sondée en grand devant la maison, les loups qui désignent leur victime, les cartes du Voleur, du Comédien et de la Gitane au milieu du village, le vote… Seuls les prénoms s'affichent, jamais les rôles — sauf ceux que le jeu révèle. Un bouton discret « Suivant » fait avancer le village, avec juste à côté une petite étiquette qui dit où on en est.",
    Icon: Map,
  },
  {
    id: "appareil_unique",
    title: "Un seul appareil",
    desc: "Ce téléphone fait tout : posé face aux joueurs, il devient l'écran collectif et la partie s'y pilote du doigt, tour par tour ; tes écrans secrets se rouvrent avec ton code à 4 chiffres.",
    Icon: MonitorSmartphone,
  },
  {
    id: "sans_ecran",
    title: "Sans écran",
    desc: "Aucune projection : tu annonces tout au village à voix haute, l'application reste ton carnet secret de narrateur.",
    Icon: BookOpen,
  },
];

export function SetupPlayers({ game, save }: { game: GameState; save: Save }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  // Compte rendu du dernier collage de liste : combien de prénoms sont
  // entrés, lesquels ont été refusés et pourquoi. Distinct de `error`
  // (saisie unitaire, renommage) : un collage partiellement accepté
  // n'est pas une erreur, c'est un résultat à lire.
  const [pasteFeedback, setPasteFeedback] = useState<{ text: string; warn: boolean } | null>(null);
  // Brouillons de renommage : un prénom ne s'enregistre qu'une fois
  // validé (mêmes règles qu'à la distribution et en fin de partie —
  // jamais vide, jamais en double à la casse et aux espaces près).
  // Avant, chaque frappe s'enregistrait telle quelle : un champ vidé
  // ou un doublon partait dans la partie sans un mot.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const addInputRef = useRef<HTMLInputElement | null>(null);
  // Renommages annulés par Échap : le blur qui suit ne doit pas
  // enregistrer le brouillon qu'on vient d'abandonner.
  const cancelledRenamesRef = useRef(new Set<string>());

  const commitRename = (playerId: string) => {
    if (cancelledRenamesRef.current.delete(playerId)) return;
    const draft = drafts[playerId];
    if (draft === undefined) return;
    const player = game.players.find((p) => p.id === playerId);
    setDrafts((d) => {
      const next = { ...d };
      delete next[playerId];
      return next;
    });
    if (!player) return;
    const normalized = normalizePlayerName(draft);
    if (!normalized) {
      setError(`Chaque joueur doit garder un prénom : « ${player.name} » est conservé.`);
      return;
    }
    if (
      game.players.some((p) => p.id !== playerId && playerNameKey(p.name) === playerNameKey(normalized))
    ) {
      setError(`« ${normalized} » est déjà dans la liste : deux joueurs ne peuvent pas porter le même prénom.`);
      return;
    }
    setError("");
    if (normalized !== player.name) {
      save({
        ...game,
        players: game.players.map((x) => (x.id === playerId ? { ...x, name: normalized } : x)),
      });
    }
  };

  // Coller une liste de prénoms (copiée d'un message, d'une note…) :
  // un prénom par ligne, ou séparés par des virgules / points-virgules.
  // Même validation que la saisie unitaire — espaces normalisés, vide
  // ignoré, doublons refusés à la casse et aux espaces près, y compris
  // à l'intérieur de la liste collée et contre les joueurs déjà là,
  // plafond de 47 — mais tous les prénoms valides entrent d'un coup,
  // en une seule sauvegarde, et le compte rendu dit ce qui est entré
  // et ce qui a été refusé, avec la raison. Sans cela, le collage
  // créait un seul prénom géant (tronqué à 40 caractères par le champ)
  // ou échouait en silence.
  const addNameList = (rawText: string) => {
    addInputRef.current?.focus();
    const existingKeys = new Set(game.players.map((p) => playerNameKey(p.name)));
    const accepted: string[] = [];
    const acceptedKeys = new Set<string>();
    const refused: string[] = [];
    for (const token of rawText.split(/[\n\r,;]+/)) {
      const trimmed = normalizePlayerName(token);
      if (!trimmed) continue;
      const key = playerNameKey(trimmed);
      if (trimmed.length > 40) {
        refused.push(`« ${trimmed.slice(0, 40)}… » (plus de 40 caractères)`);
      } else if (existingKeys.has(key)) {
        refused.push(`« ${trimmed} » (déjà dans la partie)`);
      } else if (acceptedKeys.has(key)) {
        refused.push(`« ${trimmed} » (en double dans la liste collée)`);
      } else if (game.players.length + accepted.length >= 47) {
        refused.push(`« ${trimmed} » (47 joueurs maximum)`);
      } else {
        accepted.push(trimmed);
        acceptedKeys.add(key);
      }
    }
    if (accepted.length === 0 && refused.length === 0) {
      setPasteFeedback({ text: "Aucun prénom à ajouter dans le texte collé.", warn: true });
      return;
    }
    setError("");
    setName("");
    const addedText =
      accepted.length === 0
        ? "Aucun prénom ajouté."
        : accepted.length === 1
          ? `1 prénom ajouté : ${accepted[0]}.`
          : `${accepted.length} prénoms ajoutés : ${accepted.join(", ")}.`;
    setPasteFeedback({
      text: refused.length > 0 ? `${addedText} Refusés : ${refused.join(", ")}.` : addedText,
      warn: refused.length > 0,
    });
    if (accepted.length > 0) {
      save({
        ...game,
        players: [
          ...game.players,
          ...accepted.map((playerName) => ({
            id: uid("p"),
            name: playerName,
            roleId: null,
            alive: true,
            isMayor: false,
            loverId: null,
            deathCause: null,
            idiotRevealed: false,
          })),
        ],
      });
    }
    // Le champ reste prêt pour la suite : focus revenu, clavier ouvert.
    addInputRef.current?.focus();
  };

  const addPlayer = () => {
    // Saisie en série : après chaque validation — prénom ajouté,
    // doublon ou champ vide — le focus revient aussitôt au champ, dans
    // le même geste, pour que le clavier du téléphone reste ouvert et
    // qu'on enchaîne les prénoms sans retoucher l'écran. Un doublon
    // garde sa saisie telle quelle, à corriger sur place.
    addInputRef.current?.focus();
    // Une liste tapée ou collée dans le champ (virgules, points-virgules,
    // retours à la ligne) part par le même chemin que le collage direct.
    if (/[\n\r,;]/.test(name)) {
      addNameList(name);
      return;
    }
    setPasteFeedback(null);
    if (game.players.length >= 47) {
      setError("Le jeu officiel « Le Pacte » va jusqu'à 47 joueurs : la liste est pleine.");
      return;
    }
    const trimmed = normalizePlayerName(name);
    if (!trimmed) {
      setError("Écris d'abord le prénom du joueur.");
      return;
    }
    if (game.players.some((p) => playerNameKey(p.name) === playerNameKey(trimmed))) {
      setError(`${trimmed} est déjà dans la liste.`);
      return;
    }
    setError("");
    setName("");
    save({
      ...game,
      players: [
        ...game.players,
        { id: uid("p"), name: trimmed, roleId: null, alive: true, isMayor: false, loverId: null, deathCause: null, idiotRevealed: false },
      ],
    });
  };

  return (
    <div className="space-y-4">
      <StepCard kicker="Préparation · 1 sur 3" title="Qui joue ce soir ?" call="Ajoute le prénom de chaque participant, dans l'ordre où ils sont assis si possible.">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addPlayer();
          }}
          className="flex gap-2"
        >
          <input
            ref={addInputRef}
            aria-label="Prénom du joueur"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              // Un seul prénom collé : comportement ordinaire du champ.
              if (!/[\n\r,;]/.test(pasted)) return;
              // Une liste : on la traite entière, avant que le champ
              // (40 caractères) ne la tronque en un prénom géant. Ce
              // qui était déjà tapé dans le champ compte comme premier
              // prénom, sauf s'il était entièrement sélectionné (le
              // collage le remplace alors, comme d'habitude).
              e.preventDefault();
              const el = e.currentTarget;
              const fullySelected =
                el.value.length > 0 && el.selectionStart === 0 && el.selectionEnd === el.value.length;
              addNameList(!fullySelected && name.trim() ? `${name}\n${pasted}` : pasted);
            }}
            placeholder="Prénom…"
            maxLength={40}
            autoCapitalize="words"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            enterKeyHint="done"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2.5 text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          <button type="submit" className="shrink-0 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-[var(--on-accent)]">
            Ajouter
          </button>
        </form>
        {error && <p role="alert" className="text-sm text-[#e88a80]">{error}</p>}
        {pasteFeedback && (
          <p
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed ${
              pasteFeedback.warn
                ? "border-[#6d5c2e] bg-[#2b2110] text-[#eec27a]"
                : "border-[#4d6425] bg-[#1d2b16] text-[#c4dd96]"
            }`}
          >
            {pasteFeedback.text}
          </p>
        )}
        <p className="text-sm text-[var(--dim)]">
          Tu peux aussi coller une liste de prénoms d'un coup : un par ligne, ou séparés par des virgules.
        </p>
        <ul className="divide-y divide-[var(--border)]">
          {game.players.map((p, i) => (
            <li key={p.id} className="flex items-center gap-2 py-2">
              <span className="w-6 text-center text-sm text-[var(--dim)]">{i + 1}</span>
              <input
                aria-label={`Prénom du joueur ${i + 1}`}
                value={drafts[p.id] ?? p.name}
                maxLength={40}
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                onBlur={() => commitRename(p.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  } else if (e.key === "Escape") {
                    // Échap abandonne le renommage : le prénom
                    // d'origine revient, rien n'est enregistré.
                    e.preventDefault();
                    cancelledRenamesRef.current.add(p.id);
                    setDrafts((d) => {
                      const next = { ...d };
                      delete next[p.id];
                      return next;
                    });
                    e.currentTarget.blur();
                  }
                }}
                className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-[var(--text)] focus:border-[var(--border)] focus:bg-[var(--surface-2)]"
              />
              <button
                type="button"
                aria-label={`Retirer ${p.name}`}
                onClick={() => save({ ...game, players: game.players.filter((x) => x.id !== p.id) })}
                className="flex min-w-11 shrink-0 items-center justify-center rounded-lg px-2.5 py-1.5 text-[var(--dim)] hover:text-[#e88a80]"
              >
                <X size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        {game.players.length === 0 && <p className="text-sm text-[var(--dim)]">Aucun joueur pour l'instant. L'application accepte une partie à partir de 4 participants — le jeu officiel, lui, en demande 9 au minimum.</p>}

        <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
          <p className="font-sc text-[13px] uppercase text-[var(--dim)]">Comment le village sera-t-il montré ?</p>
          <div role="radiogroup" aria-label="Mode d'affichage de la partie" className="space-y-2">
            {DISPLAY_MODES.map((m) => {
              const selected = game.options.displayMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => save({ ...game, options: { ...game.options, displayMode: m.id } })}
                  className={`flex w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.99] ${
                    selected
                      ? "border-[var(--accent)] bg-[#2b2110] shadow-[0_0_0_1px_var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface-2)]"
                  }`}
                >
                  <m.Icon size={20} strokeWidth={1.7} aria-hidden className={`mt-0.5 shrink-0 ${selected ? "text-[var(--accent-hi)]" : "text-[var(--dim)]"}`} />
                  <span>
                    <span className={`font-display block text-[16.5px] leading-tight ${selected ? "text-[#ffe9ad]" : ""}`}>{m.title}</span>
                    <span className="mt-0.5 block text-[13.5px] leading-snug text-[var(--dim)]">{m.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <label className="flex cursor-pointer items-center gap-3 pt-1.5 text-[15px]">
            <input
              type="checkbox"
              aria-label="Révéler le rôle des joueurs éliminés"
              checked={game.options.revealRoleOnDeath}
              onChange={(e) => save({ ...game, options: { ...game.options, revealRoleOnDeath: e.target.checked } })}
              className="h-5 w-5 accent-[#c9a24b]"
            />
            Révéler le rôle des joueurs éliminés (dans les annonces du village)
          </label>
          <label className="flex cursor-pointer items-center gap-3 text-[15px]">
            <input
              type="checkbox"
              aria-label="Élection du Maire"
              checked={game.options.mayorEnabled}
              onChange={(e) => save({ ...game, options: { ...game.options, mayorEnabled: e.target.checked } })}
              className="h-5 w-5 accent-[#c9a24b]"
            />
            Élection du Maire (sa voix compte double au vote)
          </label>
        </div>
      </StepCard>

      {game.players.length > 47 && (
        <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-3 text-sm leading-relaxed text-[#e8a49b]">
          <TriangleAlert size={17} aria-hidden className="mt-0.5 shrink-0" />
          <span>Le jeu officiel « Le Pacte » va jusqu'à 47 joueurs : retire {game.players.length - 47} joueur(s) avant de continuer.</span>
        </p>
      )}
      {game.players.length >= 4 && game.players.length < 9 && (
        <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#6d5c2e] bg-[#2b2110] px-3.5 py-3 text-sm leading-relaxed text-[#eec27a]">
          <TriangleAlert size={17} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            <strong>Petite partie :</strong> le jeu officiel « Le Pacte » se joue de 9 à 47 joueurs. À {game.players.length} joueurs,
            c'est une variante maison — la partie sera plus courte et moins équilibrée, avec peu de place pour le bluff.
            L'application l'autorise quand même, pour les petites parties en famille ou les tests.
          </span>
        </p>
      )}

      <PrimaryButton guarded
        disabled={game.players.length < 4 || game.players.length > 47}
        onClick={() => {
          // Même validation qu'aux autres endroits : aucun prénom vide,
          // aucun doublon à la casse et aux espaces près — y compris
          // pour une partie ancienne aux prénoms hérités.
          const keys = game.players.map((p) => playerNameKey(p.name));
          if (keys.some((k) => k.length === 0)) {
            setError("Chaque joueur doit garder un prénom : l'un des champs est vide.");
            return;
          }
          if (new Set(keys).size !== keys.length) {
            setError("Deux joueurs portent le même prénom : corrige la liste avant de continuer.");
            return;
          }
          setError("");
          save({
            ...game,
            phase: "setup_roles",
            scene: "day",
            sceneText: "Le village se rassemble sur la place…",
            journal: journal(game, `Partie créée avec ${game.players.length} joueurs : ${game.players.map((p) => p.name).join(", ")}.`),
          });
        }}
      >
        {game.players.length < 4 ? `Encore ${4 - game.players.length} joueur(s) minimum` : game.players.length > 47 ? "47 joueurs maximum" : "Choisir les personnages →"}
      </PrimaryButton>
    </div>
  );
}

export function SetupRoles({ game, save }: { game: GameState; save: Save }) {
  const total = Object.values(game.composition).reduce((a, b) => a + b, 0);
  const hasVoleurEarly = (game.composition["voleur"] ?? 0) > 0;
  // Avec le Voleur, on ajoute deux cartes Simple Villageois au paquet :
  // le paquet compte donc deux cartes de plus que de joueurs, et les
  // deux cartes non distribuées resteront au centre pour son échange.
  const target = game.players.length + (hasVoleurEarly ? 2 : 0);
  const wolves = Object.entries(game.composition)
    .filter(([id]) => ROLE_MAP[id]?.camp === "loups")
    .reduce((a, [, n]) => a + n, 0);
  const soeursCount = game.composition["deux_soeurs"] ?? 0;
  const freresCount = game.composition["trois_freres"] ?? 0;
  const familyError =
    soeursCount !== 0 && soeursCount !== 2
      ? "Les Deux Sœurs se prennent par paire : 0 ou 2 cartes."
      : freresCount !== 0 && freresCount !== 3
        ? "Les Trois Frères se prennent par trio : 0 ou 3 cartes."
        : null;
  const hasComedien = (game.composition["comedien"] ?? 0) > 0;
  // Le groupe détesté doit aussi être désigné si la carte Sectaire est
  // au centre pour le Comédien : en l'empruntant, il pourra gagner seul
  // si tout le groupe est éliminé avant la nuit suivante.
  const hasSectaire =
    (game.composition["sectaire"] ?? 0) > 0 || game.comedienCards.includes("sectaire");
  // Le groupe détesté se juge sur les joueurs actuels : un identifiant
  // périmé (joueur retiré depuis) ne compte ni pour le groupe vide, ni
  // pour le groupe qui couvrirait tout le village.
  const currentPlayerIds = new Set(game.players.map((p) => p.id));
  const sectaireHatedCurrent = new Set(game.sectaireHated.filter((id) => currentPlayerIds.has(id)));
  // Le meneur divise le village en DEUX groupes : si tout le monde est
  // dans le groupe détesté, le Sectaire en fait forcément partie et sa
  // victoire devient impossible en silence.
  const sectaireHatedAll =
    game.players.length > 0 && sectaireHatedCurrent.size >= game.players.length;
  const hasVoleur = (game.composition["voleur"] ?? 0) > 0;
  // Prénoms hérités d'une partie recommencée ou ancienne : même
  // validation qu'à la préparation — aucun vide, aucun doublon à la
  // casse et aux espaces près. La correction se fait à l'écran
  // Joueurs (bouton « ← Joueurs » ci-dessous).
  const nameKeys = game.players.map((p) => playerNameKey(p.name));
  const nameError =
    nameKeys.some((k) => k.length === 0)
      ? "Un joueur n'a pas de prénom : corrige la liste à l'écran Joueurs."
      : new Set(nameKeys).size !== nameKeys.length
        ? "Deux joueurs portent le même prénom : corrige la liste à l'écran Joueurs."
        : null;
  // Le paquet lui-même : ce qui rendrait la partie impossible ou
  // cassée en silence est bloqué ici, avec le message qui dit quoi
  // corriger — cartes inconnues ou ancienne carte « Garde » (jamais
  // attribuables à l'écran suivant), rôle unique en double, cartes
  // du centre du Comédien en double ou interdites, et surtout aucun
  // loup dans le paquet (le village gagnerait sans jouer). Ce qui
  // peut être une variante maison assumée n'est qu'averti, plus bas.
  const deckEntries = Object.entries(game.composition).filter(([, n]) => n > 0);
  const unknownCards = deckEntries.filter(([id]) => !ROLE_MAP[id]).map(([id]) => id);
  const overMaxRoles = ROLES.filter((r) => r.max !== undefined && (game.composition[r.id] ?? 0) > r.max);
  const comedienCentreInvalid =
    hasComedien &&
    (new Set(game.comedienCards).size !== game.comedienCards.length ||
      game.comedienCards.some(
        (id) =>
          !ROLE_MAP[id] ||
          isWolfRole(id) ||
          id === "villageois" ||
          id === "villageois_villageois" ||
          id === "comedien",
      ));
  const packWolvesInDeck = deckEntries
    .filter(([id]) => isPackWolf(id))
    .reduce((a, [, n]) => a + n, 0);
  const wolfKindInDeck = deckEntries
    .filter(([id]) => isWolfRole(id))
    .reduce((a, [, n]) => a + n, 0);
  // Un loup peut encore apparaître sans carte de loup au paquet : le
  // Chien-Loup qui choisit la meute, l'Enfant Sauvage dont le modèle
  // meurt — y compris empruntés par le Comédien. Partie très
  // particulière, mais pas impossible : avertie, pas bloquée.
  const wolfMayAppear =
    (game.composition["chien_loup"] ?? 0) > 0 ||
    (game.composition["enfant_sauvage"] ?? 0) > 0 ||
    game.comedienCards.includes("chien_loup") ||
    game.comedienCards.includes("enfant_sauvage");
  const deckError =
    unknownCards.length > 0
      ? `Carte inconnue dans le paquet (${unknownCards.join(", ")}) : retire-la ci-dessous avant de distribuer.`
      : (game.composition["garde"] ?? 0) > 0
        ? "L'ancienne carte « Garde » ne peut plus être distribuée : retire-la ci-dessous et ajoute le Salvateur à la place."
        : overMaxRoles.length > 0
          ? `Rôle unique en double dans le paquet : ${overMaxRoles.map((r) => r.name).join(", ")}. Il n'existe qu'une carte de chaque.`
          : comedienCentreInvalid
            ? "Les cartes du centre du Comédien sont incohérentes (double, carte de loup, Simple Villageois ou Comédien) : choisis 3 cartes à pouvoirs spéciaux différentes, hors cartes de loups."
            : total === target && wolfKindInDeck === 0 && !wolfMayAppear
              ? "Aucun loup dans le paquet : le village gagnerait sans jouer. Ajoute au moins un Loup-Garou ou un loup spécial."
              : null;
  const deckWarnings: string[] = [];
  if (total === target && wolfKindInDeck === 0 && wolfMayAppear) {
    deckWarnings.push(
      "Aucune carte de loup au paquet : un loup ne pourra apparaître que si le Chien-Loup choisit la meute ou si le modèle de l'Enfant Sauvage meurt. Sinon, le village gagnera dès la première aube.",
    );
  }
  if (total === target && packWolvesInDeck === 0 && wolfKindInDeck > 0) {
    deckWarnings.push(
      "Aucun loup de meute : seul le Loup-Garou Blanc chassera, pour son propre compte. Variante assumée seulement.",
    );
  }
  if (total === target && hasVoleur && (game.composition["villageois"] ?? 0) < 2) {
    deckWarnings.push(
      `Le Voleur demande deux cartes Simple Villageois ajoutées au paquet : il n'y en a que ${game.composition["villageois"] ?? 0}. Les deux cartes du centre seront celles que personne ne prendra — vérifie que ce sont bien les cartes physiques distribuées.`,
    );
  }
  const configError = nameError
    ? nameError
    : familyError
    ? familyError
    : deckError
      ? deckError
    : hasComedien && game.comedienCards.length !== 3
      ? "Choisis les 3 cartes du Comédien ci-dessous."
      : hasSectaire && sectaireHatedCurrent.size === 0
        ? "Désigne le groupe que le Sectaire déteste ci-dessous."
        : hasSectaire && sectaireHatedAll
          ? "Le groupe détesté ne peut pas contenir tout le village : laisse au moins un joueur dans l'autre groupe."
          : null;

  const setCount = (roleId: string, n: number) => {
    const next = { ...game.composition };
    if (n <= 0) delete next[roleId];
    else next[roleId] = n;
    save({ ...game, composition: next });
  };

  const classic = () => {
    const n = game.players.length;
    const wolfCount = Math.max(1, Math.round(n / 4));
    const comp: Record<string, number> = { loup_garou: wolfCount };
    comp.voyante = 1;
    if (n >= 6) comp.sorciere = 1;
    if (n >= 7) comp.chasseur = 1;
    if (n >= 9) comp.cupidon = 1;
    if (n >= 11) comp.petite_fille = 1;
    if (n >= 13) comp.salvateur = 1;
    const specials = Object.values(comp).reduce((a, b) => a + b, 0);
    comp.villageois = Math.max(0, n - specials);
    if (comp.villageois === 0) delete comp.villageois;
    save({ ...game, composition: comp });
  };

  return (
    <div className="space-y-4">
      <StepCard
        kicker="Préparation · 2 sur 3"
        title="La composition du village"
        call="Choisis les cartes du paquet. Le total doit égaler le nombre de joueurs — deux de plus si le Voleur est en jeu, car on ajoute alors deux cartes Simple Villageois et deux cartes resteront au centre."
      >
        <div className="flex flex-wrap items-center gap-2">
          <GhostButton onClick={classic}>Composition classique</GhostButton>
          <GhostButton onClick={() => save({ ...game, composition: {} })}>Tout effacer</GhostButton>
          <span className={`font-sc ml-auto rounded-full border px-3 py-1.5 text-[13px] ${total === target ? "border-[#4d6425] bg-[#1d2b16] text-[#c4dd96]" : "border-[#6d5c2e] bg-[#2b2110] text-[#eec27a]"}`}>
            {total} / {target} cartes · {wolves} loup(s)
          </span>
        </div>
        {game.players.length > 0 && wolves * 2 >= game.players.length && (
          <p role="alert" className="rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-2.5 text-sm leading-relaxed text-[#e8a49b]">
            Attention : avec autant de loups, le village est condamné d'avance — réduis le nombre de loups.
          </p>
        )}
        <ul className="space-y-2">
          {ROLES.filter((role) => !role.hidden).map((role) => {
            const count = game.composition[role.id] ?? 0;
            const max = role.max ?? target;
            return (
              <li key={role.id} className={`rounded-2xl border px-3.5 py-3 transition ${count > 0 ? "border-[#6d5c2e] bg-[#1d1836]" : "border-[var(--border)] bg-[var(--surface-2)]/60"}`}>
                <div className="flex items-center gap-3">
                  <RolePortrait roleId={role.id} camp={role.camp} dimmed={count === 0} />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-[17.5px] leading-tight">{role.name}</p>
                    <CampTag camp={role.camp} />
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button type="button" aria-label={`Retirer un ${role.name}`} disabled={count <= 0} onClick={() => setCount(role.id, count - 1)} className="btn-ghost flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"><Minus size={16} aria-hidden /></button>
                    <span aria-live="polite" className={`font-display w-7 text-center text-[19px] ${count > 0 ? "text-[var(--accent-hi)]" : "text-[var(--dim)]"}`}>{count}</span>
                    <button type="button" aria-label={`Ajouter un ${role.name}`} disabled={count >= max} onClick={() => setCount(role.id, count + 1)} className="btn-ghost flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"><Plus size={16} aria-hidden /></button>
                  </div>
                </div>
                <p className="mt-2 text-[13.5px] leading-snug text-[var(--dim)]">{role.description}</p>
              </li>
            );
          })}
          {/* Cartes du paquet hors catalogue actuel (Pyromane d'une
              partie déjà commencée, ancienne carte « Garde », carte
              inconnue) : visibles ici pour pouvoir les retirer —
              sinon elles compteraient dans le total sans jamais
              pouvoir être distribuées ni corrigées. */}
          {deckEntries
            .filter(([id]) => !ROLES.some((r) => r.id === id && !r.hidden))
            .map(([id, count]) => {
              const def = ROLE_MAP[id];
              const label =
                id === "garde" ? "Garde (ancienne carte)" : def ? def.name : `Carte inconnue : ${id}`;
              return (
                <li key={id} className="rounded-2xl border border-[#7c3a30] bg-[#1d1836] px-3.5 py-3">
                  <div className="flex items-center gap-3">
                    {def ? (
                      <RolePortrait roleId={def.id} camp={def.camp} />
                    ) : (
                      <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#7c3a30] text-[#e88a80]">?</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[17.5px] leading-tight">{label}</p>
                      <p className="text-[13px] leading-snug text-[var(--dim)]">
                        {id === "pyromane"
                          ? "Retiré des nouvelles parties en attendant les bâtiments du Village ; une partie déjà commencée avec lui reste jouable."
                          : id === "garde"
                            ? "Remplacée par le Salvateur : retire-la et ajoute le Salvateur."
                            : "Cette carte ne correspond à aucun personnage connu : retire-la du paquet."}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button type="button" aria-label={`Retirer un ${label}`} disabled={count <= 0} onClick={() => setCount(id, count - 1)} className="btn-ghost flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"><Minus size={16} aria-hidden /></button>
                      <span aria-live="polite" className="font-display w-7 text-center text-[19px] text-[var(--accent-hi)]">{count}</span>
                    </div>
                  </div>
                </li>
              );
            })}
        </ul>

        {deckError && (
          <p role="alert" className="rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-2.5 text-sm leading-relaxed text-[#e8a49b]">
            {deckError}
          </p>
        )}
        {deckWarnings.map((warning) => (
          <p key={warning} role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#6d5c2e] bg-[#2b2110] px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
            <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
            <span>{warning}</span>
          </p>
        ))}

        {familyError && (
          <p role="alert" className="rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-2.5 text-sm leading-relaxed text-[#e8a49b]">
            {familyError}
          </p>
        )}

        {hasComedien && (
          <div className="rounded-2xl border border-[#6d5c2e] bg-black/25 p-4">
            <p className="font-display text-[17px]">Les 3 cartes du Comédien</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              Pose au centre 3 cartes à pouvoirs spéciaux (hors cartes de loups) : chaque nuit, le Comédien pourra en
              jouer une et emprunter son pouvoir jusqu'à la nuit suivante. Il sera rappelé à l'appel du rôle
              emprunté même si le vrai rôle est absent ou mort ; si le vrai rôle est en jeu, ils partageront un seul
              pouvoir — une seule carte sondée pour la Voyante, des potions communes pour la Sorcière. Choisis-les
              ici — {game.comedienCards.length} / 3.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {ROLES.filter(
                (r) => !r.hidden && !isWolfRole(r.id) && r.id !== "villageois" && r.id !== "villageois_villageois" && r.id !== "comedien",
              ).map((r) => {
                const selected = game.comedienCards.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      const nextCards = selected
                        ? game.comedienCards.filter((c) => c !== r.id)
                        : game.comedienCards.length < 3
                          ? [...game.comedienCards, r.id]
                          : game.comedienCards;
                      // Les cartes choisies sont aussi mémorisées telles
                      // quelles : jouées au fil des nuits, elles sortent
                      // de `comedienCards`, mais « Recommencer la
                      // partie » reposera les trois mêmes au centre.
                      save({ ...game, comedienCards: nextCards, comedienCentreCards: nextCards });
                    }}
                    className={`flex min-h-[3rem] items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-sm transition active:scale-[0.97] ${
                      selected
                        ? "border-[var(--accent)] bg-[#2b2110] font-semibold text-[#ffe9ad]"
                        : "border-[var(--border)] bg-[var(--surface-2)]"
                    }`}
                  >
                    <RoleMedallion roleId={r.id} camp={r.camp} size="sm" selected={selected} />
                    {r.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hasVoleur && (
          <div className="rounded-2xl border border-[#6d5c2e] bg-black/25 p-4">
            <p className="font-display text-[17px]">Le Voleur : deux cartes de plus dans le paquet</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              Quand le Voleur est en jeu, on ajoute <strong>deux cartes Simple Villageois</strong> au paquet : il
              compte donc {game.players.length + 2} cartes pour {game.players.length} joueurs. À la distribution,
              les deux cartes qui resteront non distribuées seront posées au centre — c'est contre l'une d'elles
              que le Voleur pourra échanger la sienne, la première nuit. L'application les retiendra toute seule :
              ce seront les deux cartes que personne n'aura prises à l'attribution.
            </p>
            <div className="mt-3">
              <GhostButton
                onClick={() =>
                  save({
                    ...game,
                    composition: { ...game.composition, villageois: (game.composition["villageois"] ?? 0) + 2 },
                  })
                }
              >
                Ajouter les 2 Simple Villageois du Voleur
              </GhostButton>
            </div>
          </div>
        )}

        {hasSectaire && (
          <div className="rounded-2xl border border-[#584a7d] bg-black/25 p-4">
            <p className="font-display text-[17px]">Le groupe que le Sectaire déteste</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              Le meneur divise le village en deux groupes : touche les joueurs du groupe détesté. Le Sectaire ne
              gagnera que lorsque chacun d'eux sera éliminé — et le Comédien aussi, s'il emprunte la carte Sectaire
              posée au centre. (Les rôles ne sont pas encore attribués : désigne les joueurs, quels que soient leurs
              futurs rôles.)
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {game.players.map((p) => {
                const selected = game.sectaireHated.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() =>
                      save({
                        ...game,
                        sectaireHated: selected
                          ? game.sectaireHated.filter((id) => id !== p.id)
                          : [...game.sectaireHated, p.id],
                      })
                    }
                    className={`min-h-[2.75rem] max-w-full rounded-full border px-4 py-2 text-sm [overflow-wrap:anywhere] transition active:scale-[0.97] ${
                      selected
                        ? "border-[#9a86d6] bg-[#2e2352] font-semibold text-[#e9e1ff]"
                        : "border-[var(--border)] bg-[var(--surface-2)]"
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
            {sectaireHatedAll && (
              <p role="alert" className="mt-3 rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-2.5 text-sm leading-relaxed text-[#e8a49b]">
                Le groupe détesté ne peut pas contenir tout le village : laisse au moins un joueur dans
                l'autre groupe — le Sectaire ne peut pas faire partie du groupe qu'il doit éliminer.
              </p>
            )}
          </div>
        )}
      </StepCard>
      <div className="flex gap-2">
        <GhostButton onClick={() => save({ ...game, phase: "setup_players" })}>← Joueurs</GhostButton>
        <div className="flex-1">
          <PrimaryButton guarded
            disabled={total !== target || configError !== null}
            onClick={() =>
              save({
                ...game,
                phase: "assign",
                scene: "night",
                sceneText: "Chacun découvre secrètement son destin…",
                journal: journal(game, `Composition arrêtée : ${Object.entries(game.composition).map(([id, n]) => `${n}× ${ROLE_MAP[id]?.name ?? id}`).join(", ")}.`),
              })
            }
          >
            {total !== target ? `Il faut exactement ${target} cartes` : configError ? configError : "Distribuer les cartes →"}
          </PrimaryButton>
        </div>
      </div>
      <p className="text-center text-sm text-[var(--dim)]">Distribue maintenant les vraies cartes physiques correspondant à cette composition.</p>
    </div>
  );
}

export function AssignRoles({ game, save }: { game: GameState; save: Save }) {
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const assignedCount = game.players.filter((p) => p.roleId).length;
  const remaining = (roleId: string) => {
    const inComp = game.composition[roleId] ?? 0;
    const used = game.players.filter((p) => p.roleId === roleId).length;
    return inComp - used;
  };
  const current = game.players.find((p) => p.id === selectedPlayer) ?? null;

  const assign = (roleId: string) => {
    if (!current) return;
    save({ ...game, players: game.players.map((p) => (p.id === current.id ? { ...p, roleId } : p)) });
    setSelectedPlayer(null);
  };

  // Les cartes du paquet que personne n'a prises : avec le Voleur, ce
  // sont les deux cartes posées au centre pour son échange.
  const centreCards = Object.entries(game.composition).flatMap(([roleId, n]) =>
    Array.from({ length: Math.max(0, n - game.players.filter((p) => p.roleId === roleId).length) }, () => roleId),
  );

  // La distribution elle-même peut rendre la partie impossible, même
  // avec un paquet correct : les cartes du centre peuvent emporter
  // les villageois jusqu'à la parité des loups, ou laisser des cartes
  // non distribuées sans Voleur. Ce qui est définitivement cassé
  // bloque le départ ; ce qui peut encore basculer pendant la nuit
  // (loup au centre, Chien-Loup, Enfant Sauvage) part en avertissement
  // privé au journal et à l'écran du Maire du narrateur — jamais en
  // annonce sur cet écran que les joueurs se passent.
  const assignedRoles = game.players.map((pl) => pl.roleId).filter((r): r is string => Boolean(r));
  const assignedPack = assignedRoles.filter((r) => isPackWolf(r)).length;
  const assignedWolfKind = assignedRoles.filter((r) => isWolfRole(r)).length;
  const assignedCounts: Record<string, number> = {};
  assignedRoles.forEach((r) => {
    assignedCounts[r] = (assignedCounts[r] ?? 0) + 1;
  });
  const duplicateUnique = ROLES.filter(
    (r) => r.max === 1 && (assignedCounts[r.id] ?? 0) > 1,
  );
  const hasVoleurInDeck = (game.composition["voleur"] ?? 0) > 0;
  const allAssigned = assignedCount === game.players.length;
  const startBlocker = !allAssigned
    ? null
    : centreCards.length !== 0 && centreCards.length !== 2
      ? `Il reste ${centreCards.length} carte(s) non distribuée(s) : le paquet ne correspond pas aux joueurs. Reviens à la composition.`
      : centreCards.length === 2 && !hasVoleurInDeck
        ? "Deux cartes restent non distribuées alors que le Voleur n'est pas en jeu : le paquet compte deux cartes de trop. Reviens à la composition."
        : duplicateUnique.length > 0
          ? `Rôle unique attribué en double : ${duplicateUnique.map((r) => r.name).join(", ")}. Corrige la distribution.`
          : (assignedCounts["deux_soeurs"] ?? 0) > 2 || (assignedCounts["trois_freres"] ?? 0) > 3
            ? "Les Deux Sœurs sont deux, les Trois Frères sont trois : corrige la distribution."
            : assignedPack > 0 && assignedPack * 2 >= game.players.length
              ? `Les loups sont déjà à parité (${assignedPack} loup(s) de meute pour ${game.players.length} joueurs) : ils ont gagné avant la première nuit. Reviens à la composition et réduis le nombre de loups.`
              : assignedWolfKind === 0 &&
                  !centreCards.some((c) => isWolfRole(c)) &&
                  !assignedRoles.includes("chien_loup") &&
                  !assignedRoles.includes("enfant_sauvage") &&
                  !(assignedRoles.includes("comedien") && (game.comedienCards.includes("chien_loup") || game.comedienCards.includes("enfant_sauvage")))
                ? "Aucun loup n'est en jeu et aucun ne peut apparaître : le village gagnerait sans jouer. Reviens à la composition."
                : null;
  const startWarnings: string[] = [];
  if (allAssigned && !startBlocker) {
    if (assignedWolfKind === 0) {
      startWarnings.push(
        "Aucun loup parmi les cartes distribuées : si aucun loup n'apparaît cette nuit (échange du Voleur, choix du Chien-Loup, modèle de l'Enfant Sauvage), le village gagnera dès la première aube.",
      );
    }
    const soeursAssigned = assignedCounts["deux_soeurs"] ?? 0;
    if (soeursAssigned === 1) {
      startWarnings.push("Une seule des Deux Sœurs est en jeu : l'autre carte est restée au centre, elle se réveillera seule.");
    }
    const freresAssigned = assignedCounts["trois_freres"] ?? 0;
    if (freresAssigned > 0 && freresAssigned < 3) {
      startWarnings.push(`Seuls ${freresAssigned} des Trois Frères sont en jeu : les autres cartes sont restées au centre.`);
    }
    if (hasVoleurInDeck && !assignedRoles.includes("voleur")) {
      startWarnings.push("La carte du Voleur est restée au centre : personne n'échangera de carte cette nuit.");
    }
  }

  const start = () => {
    if (startBlocker) return;
    const mayor = game.options.mayorEnabled;
    save({
      ...game,
      // Les deux cartes restantes sont celles du centre, pour le Voleur
      // (une partie préparée avant cette règle garde ses cartes saisies).
      voleurCards: centreCards.length === 2 ? centreCards : game.voleurCards,
      phase: mayor ? "mayor_election" : "night",
      nightStepIndex: 0,
      nightStepKey: mayor ? null : (nightSteps(game)[0]?.key ?? null),
      // Sans élection du Maire, la première nuit tombe ici : sur la
      // table, tous les villageois sont d'abord chez eux, avant la
      // sortie du premier rôle.
      nightfallAllHomePending: !mayor,
      // Sans élection du Maire, la première nuit commence ici : on fige
      // son plan pour le compteur du narrateur (avec élection, il sera
      // figé au moment où la nuit tombe).
      nightStepPlan: mayor ? [] : nightStepPlanOf(game),
      scene: mayor ? "day" : "night",
      sceneText: mayor ? "Le village va élire son Maire." : "La première nuit tombe sur Thiercelieux…",
      journal: startWarnings.reduce(
        (entries, warning) => [...entries, { id: uid("j"), round: game.round, text: warning }],
        journal(game, "Les rôles ont été attribués secrètement à chaque joueur."),
      ),
    });
  };

  return (
    <div className="space-y-4">
      <StepCard
        kicker="Préparation · 3 sur 3"
        title="À qui est cette carte ?"
        call="Fais passer le téléphone à chaque joueur : il touche son prénom, puis la carte qu'il a reçue. Personne d'autre ne doit regarder."
      >
        <p className="text-sm text-[var(--dim)]">
          {assignedCount} / {game.players.length} rôles attribués
          {(game.composition["voleur"] ?? 0) > 0 &&
            " — le paquet compte deux cartes de plus : les deux cartes que personne ne prendra resteront au centre, pour le Voleur."}
        </p>
        <div className="flex flex-wrap gap-2">
          {game.players.map((p) => {
            // Sealed chip: once a role is attributed, the chip must reveal
            // nothing — generic "?" medallion, neutral ring, no role name —
            // because the phone passes to the next player right after.
            const sealed = p.roleId !== null;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={selectedPlayer === p.id}
                onClick={() => setSelectedPlayer(selectedPlayer === p.id ? null : p.id)}
                className={`flex min-h-[3.25rem] max-w-full items-center gap-2.5 rounded-full [overflow-wrap:anywhere] border py-1.5 pl-1.5 pr-4 transition active:scale-[0.97] ${
                  selectedPlayer === p.id
                    ? "border-[var(--accent)] bg-[#2b2110] font-semibold text-[#ffe9ad] shadow-[0_0_0_1px_var(--accent)]"
                    : "border-[var(--border)] bg-[var(--surface-2)]"
                }`}
              >
                {sealed ? (
                  <span
                    aria-hidden
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] shadow-[inset_0_1px_0_rgba(236,225,198,0.12),inset_0_0_0_3px_rgba(8,7,22,0.45)]"
                  >
                    <RoleIcon roleId={null} size={17} />
                  </span>
                ) : (
                  <RoleMedallion roleId={null} camp="village" size="sm" selected={selectedPlayer === p.id} />
                )}
                {p.name}
                {sealed && <span className="text-xs opacity-80">attribué</span>}
              </button>
            );
          })}
        </div>

        {current && (
          <div className="rounded-2xl border border-[#6d5c2e] bg-black/25 p-4">
            <p className="font-display mb-3 text-[18px]">{current.name}, quelle carte as-tu reçue ?</p>
            <div className="flex flex-wrap gap-2">
              {ROLES.filter((r) => remaining(r.id) > 0 || current.roleId === r.id).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={remaining(r.id) <= 0 && current.roleId !== r.id}
                  onClick={() => assign(r.id)}
                  className={`flex min-h-[3rem] items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-sm transition active:scale-[0.97] disabled:opacity-35 ${
                    current.roleId === r.id
                      ? "border-[var(--accent)] bg-[#2b2110] font-semibold text-[#ffe9ad]"
                      : "border-[var(--border)] bg-[var(--surface-2)]"
                  }`}
                >
                  <RolePortrait roleId={r.id} camp={r.camp} size="thumb" />
                  {r.name}
                  <span className="text-xs text-[var(--dim)]">
                    {current.roleId === r.id ? "sa carte actuelle" : `encore ${remaining(r.id)}`}
                  </span>
                </button>
              ))}
              {current.roleId && (
                <button
                  type="button"
                  onClick={() => {
                    save({ ...game, players: game.players.map((p) => (p.id === current.id ? { ...p, roleId: null } : p)) });
                    setSelectedPlayer(null);
                  }}
                  className="min-h-[2.75rem] rounded-lg border border-[var(--blood)] px-3 py-2 text-sm text-[#e88a80]"
                >
                  Retirer le rôle
                </button>
              )}
            </div>
          </div>
        )}
      </StepCard>
      {renaming ? (
        <PlayerNamesEditor game={game} save={save} onDone={() => setRenaming(false)} />
      ) : (
        <GhostButton className="w-full" onClick={() => setRenaming(true)}>
          Modifier les prénoms des joueurs
        </GhostButton>
      )}
      {startBlocker && (
        <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-3 text-sm leading-relaxed text-[#e8a49b]">
          <TriangleAlert size={17} aria-hidden className="mt-0.5 shrink-0" />
          <span>{startBlocker}</span>
        </p>
      )}
      <div className="flex gap-2">
        <GhostButton onClick={() => save({ ...game, phase: "setup_roles" })}>← Composition</GhostButton>
        <div className="flex-1">
          <PrimaryButton guarded disabled={assignedCount !== game.players.length || startBlocker !== null} onClick={start}>
            {assignedCount !== game.players.length ? "Tous les rôles doivent être attribués" : startBlocker ? "Distribution à corriger" : "Commencer la partie →"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

export function MayorElection({ game, save }: { game: GameState; save: Save }) {
  // Avertissements privés du narrateur sur la distribution qui vient
  // d'avoir lieu (cet écran est le sien ; la projection et la table
  // montrent l'élection sans ces notes).
  const assigned = game.players.map((pl) => pl.roleId).filter((r): r is string => Boolean(r));
  const warnings: string[] = [];
  if (!assigned.some((r) => isWolfRole(r))) {
    warnings.push(
      "Aucun loup parmi les cartes distribuées : si aucun loup n'apparaît cette nuit (échange du Voleur, choix du Chien-Loup, modèle de l'Enfant Sauvage), le village gagnera dès la première aube.",
    );
  }
  if (assigned.filter((r) => r === "deux_soeurs").length === 1) {
    warnings.push("Une seule des Deux Sœurs est en jeu : l'autre carte est restée au centre, elle se réveillera seule.");
  }
  const freres = assigned.filter((r) => r === "trois_freres").length;
  if (freres > 0 && freres < 3) {
    warnings.push(`Seuls ${freres} des Trois Frères sont en jeu : les autres cartes sont restées au centre.`);
  }
  if ((game.composition["voleur"] ?? 0) > 0 && !assigned.includes("voleur")) {
    warnings.push("La carte du Voleur est restée au centre : personne n'échangera de carte cette nuit.");
  }
  const sectairePlayer = game.players.find((pl) => pl.roleId === "sectaire");
  if (sectairePlayer && game.sectaireHated.includes(sectairePlayer.id)) {
    warnings.push(
      `Le Sectaire (${sectairePlayer.name}) est lui-même dans le groupe désigné : c'est donc l'autre groupe qu'il déteste et doit éliminer.`,
    );
  }
  return (
    <div className="space-y-4">
      {warnings.map((warning) => (
        <p key={warning} role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#6d5c2e] bg-[#2b2110] px-3.5 py-3 text-sm leading-relaxed text-[#eec27a]">
          <TriangleAlert size={17} aria-hidden className="mt-0.5 shrink-0" />
          <span>{warning}</span>
        </p>
      ))}
      <StepCard
        kicker={`Jour ${game.round} · Élection`}
        title="Le village élit son Maire"
        call="Après les débats et le vote à main levée, touche le joueur élu. Sa voix comptera double lors des votes. En cas d'égalité, revotez entre les ex æquo avant de toucher l'élu."
      >
        <PlayerPicker
          game={game}
          label="Qui est élu Maire ?"
          selectedId={game.mayorId}
          onPick={(id) =>
            save({
              ...game,
              mayorId: id,
              players: game.players.map((p) => ({ ...p, isMayor: p.id === id })),
            })
          }
        />
      </StepCard>
      <PrimaryButton guarded
        disabled={!game.mayorId}
        onClick={() => {
          const mayor = game.players.find((p) => p.id === game.mayorId);
          save({
            ...game,
            phase: "night",
            nightStepIndex: 0,
            nightStepKey: nightSteps(game)[0]?.key ?? null,
            // La nuit tombe : sur la table, tous chez eux d'abord, le
            // premier rôle ne sort qu'au « Suivant » suivant.
            nightfallAllHomePending: true,
            // La première nuit commence : plan figé pour le compteur et
            // le fil d'étapes du narrateur.
            nightStepPlan: nightStepPlanOf(game),
            scene: "night",
            sceneText: "La nuit tombe sur Thiercelieux… Le village s'endort.",
            journal: journal(game, `${mayor?.name ?? "?"} est élu Maire du village.`),
          });
        }}
      >
        La nuit tombe →
      </PrimaryButton>
    </div>
  );
}
