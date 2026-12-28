// Game preparation: players, role composition, secret role attribution, mayor election.

import { useEffect, useRef, useState } from "react";
import { BookOpen, Map, Minus, MonitorSmartphone, Plus, Projector, Smartphone, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { GameState, RoleDef } from "./game";
import { ROLES, ROLE_MAP, applyPlayerRenames, isPackWolf, isWolfRole, journal, nightStepPlanOf, nightSteps, uid } from "./game";
import { GhostButton, normalizePlayerName, PlayerNamesEditor, playerNameKey, PlayerPicker, PrimaryButton, SeatOrderButtons, StepCard, useModalDialog } from "./ui";
import { CampTag, RoleIcon, RoleMedallion, RolePortrait } from "./icons";
import { NAME_LIST_MAX_CHARS, normalizeSearchText, parsePlayerNameList } from "./search";
import { pluralFr, truncateUtf16 } from "./text";
import { useDisarmOnHide } from "./lifecycle";
import { armAdvanceGuard, claimAdvance } from "./tapGuard";

/**
 * Retire la marque de liste en tête d'un élément collé : numérotation
 * (« 1. Hugo », « 2) Léa », « 3 - Noah »), puce (« - Hugo », « • Léa »,
 * « * Noah », « – Hugo », case à cocher « - [ ] Hugo »). Seulement en
 * tête d'élément et seulement quand la marque est évidente (puce
 * suivie d'une espace, chiffres suivis de . ou )) : un vrai prénom
 * n'est jamais mangé, ni au milieu du nom, ni quand il commence par
 * un trait d'union collé au reste. Répété pour les marques doubles
 * (« 1. - Hugo »), borné pour ne pas boucler.
 */
function stripListMarker(token: string): string {
  let rest = token;
  for (let i = 0; i < 3; i++) {
    const next = rest.replace(
      /^\s*(?:\d{1,3}\s*[.)]\s*|\d{1,3}\s+[-–—]\s+|[-*–—]\s+(?:\[[ xX]\]\s*)?|[•·]\s*(?:\[[ xX]\]\s*)?)/,
      "",
    );
    if (next === rest) break;
    rest = next;
  }
  return rest;
}

/** Ce texte ressemble-t-il à une liste (ou à un élément de liste) plutôt
 *  qu'à un prénom seul ? Séparateurs de liste, ou marque en tête. */
function looksLikeNameList(text: string): boolean {
  return /[\n\r,;\t]/.test(text) || /^\s*(?:\d{1,3}\s*[.)]|\d{1,3}\s+[-–—]\s|[-*–—]\s|[•·]\s*)/.test(text);
}

type Save = (next: GameState) => void;

type DisplayMode = GameState["options"]["displayMode"];

const DISPLAY_MODES: { id: DisplayMode; title: string; desc: string; Icon: LucideIcon }[] = [
  {
    id: "projection",
    title: "Avec projection",
    desc: "Un deuxième écran (vidéoprojecteur ou TV) affiche le village et se pilote tour par tour au clic : les noms des joueurs y apparaissent à chaque tour. Ton téléphone reste ton écran secret.",
    Icon: Projector,
  },
  {
    id: "table",
    title: "Projecteur sur la table",
    desc: "Le vidéoprojecteur est au-dessus de la table : il projette le village vivant vu du dessus, comme une carte de jeu de rôle. Tu places chaque joueur là où il est assis, sa maison se dresse juste devant lui ; le jour les villageois se baladent sur la place, à la tombée de la nuit ils rentrent tous chez eux — un temps entier les y montre — puis ils sortent à leur tour, les loups sous forme de loups-garous — Loup Blanc en blanc, Infect Père des Loups gris et plus grand — avec un temps « personne dehors » entre chaque rôle, et entre la nuit et le jour. Tout se joue en touchant les maisons : élection du Maire, la Voyante qui dévoile la carte sondée en grand devant la maison, les loups qui désignent leur victime, les cartes du Voleur, du Comédien et de la Gitane au milieu du village, le vote… Seuls les prénoms s’affichent, jamais les rôles — sauf ceux que le jeu révèle. Un bouton discret « Suivant » fait avancer le village, avec juste à côté une petite étiquette qui dit où on en est.",
    Icon: Map,
  },
  {
    id: "appareil_unique",
    title: "Un seul appareil",
    desc: "Ce téléphone fait tout : posé face aux joueurs, il devient l’écran collectif et la partie s’y pilote du doigt, tour par tour ; tes écrans secrets se rouvrent avec ton code à 4 chiffres.",
    Icon: MonitorSmartphone,
  },
  {
    id: "sans_ecran",
    title: "Sans écran",
    desc: "Aucune projection : tu annonces tout au village à voix haute, l’application reste ton carnet secret de narrateur.",
    Icon: BookOpen,
  },
];

/**
 * Confirmation en deux touchers des actions de préparation qui
 * écrasent ou perdent quelque chose (composition classique, tout
 * effacer, retirer un joueur, ajouter les Villageois du Voleur) :
 * premier toucher arme en nommant la cible, second confirme.
 * Désarmement : 8 s, Échap, passage en arrière-plan — et l'appelant
 * désarme au changement de cible ou de composition. Le garde
 * anti-double-toucher (boutons `guarded` / armAdvanceGuard) empêche
 * le second toucher d'un double-toucher de confirmer seul.
 */
function useArmedConfirm<T extends string>() {
  const [armed, setArmed] = useState<T | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(null), 8000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;
      setArmed(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [armed]);
  useDisarmOnHide(armed !== null, () => setArmed(null));
  return [armed, setArmed] as const;
}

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
  // Retrait d'un joueur en deux touchers : le ✕, collé aux flèches de
  // place, perdait le prénom en un toucher distrait.
  const [armedRemoveId, setArmedRemoveId] = useArmedConfirm<string>();
  useEffect(() => {
    if (armedRemoveId && !game.players.some((p) => p.id === armedRemoveId)) setArmedRemoveId(null);
  }, [armedRemoveId, game.players, setArmedRemoveId]);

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
      setError(`Chaque joueur doit garder un prénom : « ${player.name} » est conservé.`);
      return;
    }
    if (
      game.players.some((p) => p.id !== playerId && playerNameKey(p.name) === playerNameKey(normalized))
    ) {
      setError(`« ${normalized} » est déjà dans la liste : deux joueurs ne peuvent pas porter le même prénom.`);
      return;
    }
    setError("");
    if (normalized !== player.name) {
      save(applyPlayerRenames(game, [{ id: playerId, name: normalized }]));
    }
  };

  // Coller une liste de prénoms (copiée d'un message, d'une note, d'un
  // tableur…) : un prénom par ligne, ou séparés par des virgules,
  // points-virgules ou tabulations, numérotation et puces retirées en
  // tête de chaque élément (voir stripListMarker).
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
    // Collage massif plafonné avant tout traitement (caractères puis
    // nombre de noms, voir parsePlayerNameList) : refus comptés sans
    // être listés un par un, l'onglet ne gèle jamais.
    const prepared = rawText
      .slice(0, NAME_LIST_MAX_CHARS)
      .split(/[\n\r,;\t]+/)
      .map((token) => stripListMarker(token))
      .join("\n");
    const { accepted, refused, refusedOverflow, truncated } = parsePlayerNameList(
      prepared,
      game.players.map((p) => p.name),
      game.players.length,
      47,
    );
    const refusedLabels = refused.map(({ name, reason }) =>
      reason === "long"
        ? `« ${truncateUtf16(name, 40)}… » (plus de 40 caractères)`
        : reason === "duplicate"
          ? `« ${name} » (déjà dans la partie)`
          : reason === "lookalike"
            ? `« ${name} » (ressemble trop à un prénom déjà là : accents ou caractères confondables)`
            : `« ${name} » (47 joueurs maximum)`,
    );
    if (refusedOverflow > 0) {
      refusedLabels.push(`…et ${refusedOverflow} ${pluralFr(refusedOverflow, "autre refusé", "autres refusés")}`);
    }
    if (accepted.length === 0 && refusedLabels.length === 0) {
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
          : `${accepted.length} ${pluralFr(accepted.length, "prénom ajouté", "prénoms ajoutés")} : ${accepted.join(", ")}.`;
    const truncatedText = truncated ? " Le texte collé dépassait la limite traitée : la fin n’a pas été lue." : "";
    setPasteFeedback({
      text:
        (refusedLabels.length > 0 ? `${addedText} Refusés : ${refusedLabels.join(", ")}.` : addedText) +
        truncatedText,
      warn: refusedLabels.length > 0 || truncated,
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
    // tabulations, retours à la ligne, numérotation ou puce en tête)
    // part par le même chemin que le collage direct.
    if (looksLikeNameList(name)) {
      addNameList(name);
      return;
    }
    setPasteFeedback(null);
    if (game.players.length >= 47) {
      setError("Le jeu officiel « Le Pacte » va jusqu’à 47 joueurs : la liste est pleine.");
      return;
    }
    const trimmed = normalizePlayerName(name);
    if (!trimmed) {
      setError("Écris d’abord le prénom du joueur.");
      return;
    }
    if (game.players.some((p) => normalizePlayerName(p.name).toLowerCase() === trimmed.toLowerCase())) {
      setError(`${trimmed} est déjà dans la liste.`);
      return;
    }
    if (game.players.some((p) => playerNameKey(p.name) === playerNameKey(trimmed))) {
      setError(
        `« ${trimmed} » ressemble trop à un prénom déjà dans la liste (accents ou caractères confondables) : deux boutons identiques à l’œil pendant l’attribution seraient une fuite de secret.`,
      );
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
      <StepCard title="Qui joue ce soir ?">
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
            onChange={(e) => setName(truncateUtf16(e.target.value, 40))}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              // Un seul prénom collé : comportement ordinaire du champ.
              if (!looksLikeNameList(pasted)) return;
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
        <ul className="divide-y divide-[var(--border)]">
          {game.players.map((p, i) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="w-6 shrink-0 text-center text-sm text-[var(--dim)]">{i + 1}</span>
              <input
                aria-label={`Prénom du joueur ${i + 1}`}
                value={drafts[p.id] ?? p.name}
                maxLength={40}
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: truncateUtf16(e.target.value, 40) }))}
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
                className="min-w-[8rem] flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-[var(--text)] focus:border-[var(--border)] focus:bg-[var(--surface-2)]"
              />
              <span className="ml-auto flex shrink-0 items-center">
                <SeatOrderButtons game={game} player={p} index={i} save={save} />
                <button
                  type="button"
                  data-advance-guard={armedRemoveId === p.id ? "" : undefined}
                  aria-label={armedRemoveId === p.id ? `Confirmer le retrait de ${p.name}` : `Retirer ${p.name}`}
                  onClick={() => {
                    if (armedRemoveId !== p.id) {
                      setArmedRemoveId(p.id);
                      armAdvanceGuard();
                      return;
                    }
                    if (!claimAdvance()) return;
                    setArmedRemoveId(null);
                    save({ ...game, players: game.players.filter((x) => x.id !== p.id) });
                  }}
                  className={`flex min-w-11 shrink-0 items-center justify-center rounded-lg px-2.5 py-1.5 [overflow-wrap:anywhere] ${armedRemoveId === p.id ? "border border-[#6e2a22] bg-[#3d1712] text-sm font-semibold text-[#f0b3aa]" : "text-[var(--dim)] hover:text-[#e88a80]"}`}
                >
                  {armedRemoveId === p.id ? `Retirer ${p.name} ?` : <X size={16} aria-hidden />}
                </button>
              </span>
            </li>
          ))}
        </ul>

        <div className="space-y-2.5 border-t border-[var(--border)] pt-4">
          <p className="font-sc text-[13px] uppercase text-[var(--dim)]">Comment le village sera-t-il montré ?</p>
          <div role="group" aria-label="Mode d’affichage de la partie" className="space-y-2">
            {DISPLAY_MODES.map((m) => {
              const selected = game.options.displayMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    save({
                      ...game,
                      options: { ...game.options, displayMode: m.id, revealRoleOnDeath: true, mayorEnabled: true },
                    })
                  }
                  className={`flex w-full items-start gap-3.5 rounded-2xl border px-4 py-4 text-left transition active:scale-[0.99] ${
                    selected
                      ? "border-[var(--accent)] bg-[#2b2110] shadow-[0_0_0_1px_var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface-2)]"
                  }`}
                >
                  <m.Icon size={24} strokeWidth={1.7} aria-hidden className={`mt-0.5 shrink-0 ${selected ? "text-[var(--accent-hi)]" : "text-[var(--dim)]"}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`font-display block text-[21px] leading-tight ${selected ? "text-[#ffe9ad]" : ""}`}>{m.title}</span>
                    {/* Le texte du choix ne paraît que lorsqu'il est
                        sélectionné : au repos, seuls les grands titres
                        se lisent, d'un coup d'œil. */}
                    {selected && (
                      <span className="mt-1.5 block text-[14.5px] leading-relaxed text-[var(--dim)]">{m.desc}</span>
                    )}
                  </span>
                  {/* Signe de sélection qui ne tient pas à la couleur :
                      le losange du livre, comme sur l'onglet actif. */}
                  <span
                    aria-hidden
                    className={`mt-2 block h-[9px] w-[9px] shrink-0 rotate-45 border ${
                      selected ? "border-[var(--accent)] bg-[var(--accent)]" : "border-[var(--border)] bg-transparent"
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </StepCard>

      {game.players.length > 47 && (
        <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-3 text-sm leading-relaxed text-[#e8a49b]">
          <TriangleAlert size={17} aria-hidden className="mt-0.5 shrink-0" />
          <span>Le jeu officiel « Le Pacte » va jusqu’à 47 joueurs : retire {game.players.length - 47} {pluralFr(game.players.length - 47, "joueur", "joueurs")} avant de continuer.</span>
        </p>
      )}
      {game.players.length >= 4 && game.players.length < 9 && (
        <p role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#6d5c2e] bg-[#2b2110] px-3.5 py-3 text-sm leading-relaxed text-[#eec27a]">
          <TriangleAlert size={17} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            <strong>Petite partie :</strong> le jeu officiel « Le Pacte » se joue de 9 à 47 joueurs. À {game.players.length} joueurs,
            c’est une variante maison — la partie sera plus courte et moins équilibrée, avec peu de place pour le bluff.
            L’application l’autorise quand même, pour les petites parties en famille ou les tests.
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
            setError("Chaque joueur doit garder un prénom : l’un des champs est vide.");
            return;
          }
          if (new Set(keys).size !== keys.length) {
            setError("Deux joueurs portent le même prénom : corrige la liste avant de continuer.");
            return;
          }
          setError("");
          save({
            ...game,
            // Révélation des rôles éliminés et élection du Maire :
            // obligatoires, plus d'option à cocher.
            options: { ...game.options, revealRoleOnDeath: true, mayorEnabled: true },
            phase: "setup_roles",
            scene: "day",
            sceneText: "Le village se rassemble sur la place…",
            journal: journal(game, `Partie créée avec ${game.players.length} joueurs : ${game.players.map((p) => p.name).join(", ")}.`),
          });
        }}
      >
        {game.players.length < 4 ? `Encore ${4 - game.players.length} ${pluralFr(4 - game.players.length, "joueur", "joueurs")} minimum` : game.players.length > 47 ? "47 joueurs maximum" : "Choisir les personnages →"}
      </PrimaryButton>
    </div>
  );
}

export function SetupRoles({ game, save }: { game: GameState; save: Save }) {
  // 4e carte du Comédien touchée alors que 3 sont déjà choisies : le
  // toucher ne doit pas rester silencieux.
  const [comedienFull, setComedienFull] = useState(false);
  // Composition classique / tout effacer / Villageois du Voleur :
  // deux touchers, le premier nomme ce qui va se passer.
  const [armedAction, setArmedAction] = useArmedConfirm<"classique" | "effacer" | "voleur">();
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
      ? "Les Deux Sœurs se prennent par paire : 0 ou 2 cartes."
      : freresCount !== 0 && freresCount !== 3
        ? "Les Trois Frères se prennent par trio : 0 ou 3 cartes."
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
      ? "Un joueur n’a pas de prénom : corrige la liste à l’écran Joueurs."
      : new Set(nameKeys).size !== nameKeys.length
        ? "Deux joueurs portent le même prénom : corrige la liste à l’écran Joueurs."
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
          // Carte retirée des nouvelles parties (Pyromane, en attendant
          // les bâtiments) : le sélecteur ne la propose pas, mais une
          // partie héritée pourrait encore la porter au centre.
          ROLE_MAP[id]?.hidden ||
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
      ? `Carte inconnue dans le paquet (${unknownCards.join(", ")}) : retire-la ci-dessous avant de distribuer.`
      : (game.composition["garde"] ?? 0) > 0
        ? "L’ancienne carte « Garde » ne peut plus être distribuée : retire-la ci-dessous et ajoute le Salvateur à la place."
        : overMaxRoles.length > 0
          ? `Rôle unique en double dans le paquet : ${overMaxRoles.map((r) => r.name).join(", ")}. Il n’existe qu’une carte de chaque.`
          : comedienCentreInvalid
            ? "Les cartes du centre du Comédien sont incohérentes (double, carte de loup, Simple Villageois, Comédien ou carte retirée des nouvelles parties) : choisis 3 cartes à pouvoirs spéciaux différentes, hors cartes de loups."
            : total === target && wolfKindInDeck === 0 && !wolfMayAppear
              ? "Aucun loup dans le paquet : le village gagnerait sans jouer. Ajoute au moins un Loup-Garou ou un loup spécial."
              : // Parité dès le départ, sans Voleur : le paquet est
                // exactement ce qui sera distribué, la partie est donc
                // déjà gagnée par les loups — on bloque ici plutôt
                // qu'après avoir fait passer le téléphone à tout le
                // village. Avec le Voleur, deux cartes resteront au
                // centre : la parité se jugera à la distribution.
                total === target &&
                  !hasVoleur &&
                  packWolvesInDeck > 0 &&
                  packWolvesInDeck * 2 >= game.players.length
                ? `Les loups sont déjà à parité (${packWolvesInDeck} ${pluralFr(packWolvesInDeck, "loup", "loups")} de meute pour ${game.players.length} joueurs) : ils auraient gagné avant la première nuit. Réduis le nombre de loups.`
                : null;
  const deckWarnings: string[] = [];
  if (total === target && wolfKindInDeck === 0 && wolfMayAppear) {
    deckWarnings.push(
      "Aucune carte de loup au paquet : un loup ne pourra apparaître que si le Chien-Loup choisit la meute ou si le modèle de l’Enfant Sauvage meurt. Sinon, le village gagnera dès la première aube.",
    );
  }
  if (total === target && packWolvesInDeck === 0 && wolfKindInDeck > 0) {
    deckWarnings.push(
      "Aucun loup de meute : seul le Loup-Garou Blanc chassera, pour son propre compte. Variante assumée seulement.",
    );
  }
  if (total === target && hasVoleur && (game.composition["villageois"] ?? 0) < 2) {
    deckWarnings.push(
      `Le Voleur demande deux cartes Simple Villageois ajoutées au paquet : il n’y en a que ${game.composition["villageois"] ?? 0}. Les deux cartes du centre seront celles que personne ne prendra — vérifie que ce sont bien les cartes physiques distribuées.`,
    );
  }
  // Rôles qui gagnent seuls (Ange, Joueur de Flûte, Sectaire, Loup-Garou
  // Blanc) en très petite partie : pas impossible, mais l'Ange peut
  // gagner dès le premier vote, le Flûtiste charme tout le village en
  // deux nuits, le Sectaire n'a que quelques joueurs à éliminer…
  // Variante maison assumée seulement — averti, jamais bloqué.
  const soloInDeck = ["ange", "joueur_de_flute", "sectaire", "loup_blanc"].filter(
    (id) => (game.composition[id] ?? 0) > 0 || (hasComedien && game.comedienCards.includes(id)),
  );
  if (total === target && game.players.length < 9 && soloInDeck.length > 0) {
    deckWarnings.push(
      `Petite partie (${game.players.length} joueurs) avec ${soloInDeck.length > 1 ? "des rôles qui gagnent seuls" : "un rôle qui gagne seul"} (${soloInDeck.map((id) => ROLE_MAP[id]?.name ?? id).join(", ")}) : à si peu de joueurs, il peut l’emporter très vite et déséquilibrer la partie. Variante maison assumée seulement.`,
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
          ? "Le groupe détesté ne peut pas contenir tout le village : laisse au moins un joueur dans l’autre groupe."
          : null;

  const setCount = (roleId: string, n: number) => {
    // La composition change sous l'armement : il ne vaut plus.
    setArmedAction(null);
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
      <StepCard title="La composition du village">
        <div className="flex flex-wrap items-center gap-2">
          <GhostButton
            guarded
            danger={armedAction === "classique"}
            onClick={() => {
              if (armedAction !== "classique") {
                setArmedAction("classique");
                return;
              }
              setArmedAction(null);
              classic();
            }}
          >
            {armedAction === "classique" ? "Remplacer la composition ?" : "Composition classique"}
          </GhostButton>
          <GhostButton
            guarded
            danger={armedAction === "effacer"}
            onClick={() => {
              if (armedAction !== "effacer") {
                setArmedAction("effacer");
                return;
              }
              setArmedAction(null);
              save({ ...game, composition: {} });
            }}
          >
            {armedAction === "effacer" ? "Tout effacer ?" : "Tout effacer"}
          </GhostButton>
          <span className={`font-sc ml-auto rounded-full border px-3 py-1.5 text-[13px] ${total === target ? "border-[#4d6425] bg-[#1d2b16] text-[#c4dd96]" : "border-[#6d5c2e] bg-[#2b2110] text-[#eec27a]"}`}>
            {total} / {target} {pluralFr(target, "carte", "cartes")} · {wolves} {pluralFr(wolves, "loup", "loups")}
          </span>
        </div>
        {game.players.length > 0 && wolves * 2 >= game.players.length && (
          <p role="alert" className="rounded-xl border border-[#7c3a30] bg-[#2a1215] px-3.5 py-2.5 text-sm leading-relaxed text-[#e8a49b]">
            Attention : avec autant de loups, le village est condamné d’avance — réduis le nombre de loups.
          </p>
        )}
        <ul className="space-y-2">
          {ROLES.filter((role) => !role.hidden).map((role) => {
            const count = game.composition[role.id] ?? 0;
            const max = role.max ?? target;
            return (
              <li key={role.id} className={`rounded-2xl border px-3.5 py-3 transition ${count > 0 ? "border-[#6d5c2e] bg-[#1d1836]" : "border-[var(--border)] bg-[var(--surface-2)]/60"}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <RolePortrait roleId={role.id} camp={role.camp} dimmed={count === 0} />
                  <div className="min-w-[7.5rem] flex-1">
                    <p className="font-display text-[17.5px] leading-tight">{role.name}</p>
                    <CampTag camp={role.camp} />
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                    <button type="button" aria-label={`Retirer un ${role.name}`} disabled={count <= 0} onClick={() => setCount(role.id, count - 1)} className="btn-ghost flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"><Minus size={16} aria-hidden /></button>
                    <span aria-live="polite" className={`font-display w-7 text-center text-[19px] ${count > 0 ? "text-[var(--accent-hi)]" : "text-[var(--dim)]"}`}>
                      <span aria-hidden>{count}</span>
                      <span className="sr-only">{role.name} : {count}</span>
                    </span>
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
                id === "garde" ? "Garde (ancienne carte)" : def ? def.name : `Carte inconnue : ${id}`;
              return (
                <li key={id} className="rounded-2xl border border-[#7c3a30] bg-[#1d1836] px-3.5 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    {def ? (
                      <RolePortrait roleId={def.id} camp={def.camp} />
                    ) : (
                      <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[#7c3a30] text-[#e88a80]">?</span>
                    )}
                    <div className="min-w-[7.5rem] flex-1">
                      <p className="font-display text-[17.5px] leading-tight">{label}</p>
                      <p className="text-[13px] leading-snug text-[var(--dim)]">
                        {id === "pyromane"
                          ? "Retiré des nouvelles parties en attendant les bâtiments du Village ; une partie déjà commencée avec lui reste jouable."
                          : id === "garde"
                            ? "Remplacée par le Salvateur : retire-la et ajoute le Salvateur."
                            : "Cette carte ne correspond à aucun personnage connu : retire-la du paquet."}
                      </p>
                    </div>
                    <div className="ml-auto flex shrink-0 items-center gap-1.5">
                      <button type="button" aria-label={`Retirer un ${label}`} disabled={count <= 0} onClick={() => setCount(id, count - 1)} className="btn-ghost flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30"><Minus size={16} aria-hidden /></button>
                      <span aria-live="polite" className="font-display w-7 text-center text-[19px] text-[var(--accent-hi)]">
                        <span aria-hidden>{count}</span>
                        <span className="sr-only">{label} : {count}</span>
                      </span>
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
              Pose au centre 3 cartes à pouvoirs spéciaux (hors cartes de loups) : chaque nuit, le Comédien pourra en
              jouer une et emprunter son pouvoir jusqu’à la nuit suivante. Il sera rappelé à l’appel du rôle
              emprunté même si le vrai rôle est absent ou mort ; si le vrai rôle est en jeu, ils partageront un seul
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
                      if (!selected && game.comedienCards.length >= 3) {
                        // 4e carte : rien ne change, mais c'est dit.
                        setComedienFull(true);
                        return;
                      }
                      setComedienFull(false);
                      const nextCards = selected
                        ? game.comedienCards.filter((c) => c !== r.id)
                        : [...game.comedienCards, r.id];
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
            {comedienFull && game.comedienCards.length >= 3 && (
              <p role="status" aria-live="polite" className="mt-3 rounded-xl border border-[#6d5c2e] bg-[#2b2110] px-3.5 py-2.5 text-sm leading-relaxed text-[#eec27a]">
                3 cartes déjà choisies — retire-en une pour en changer.
              </p>
            )}
          </div>
        )}

        {hasVoleur && (
          <div className="rounded-2xl border border-[#6d5c2e] bg-black/25 p-4">
            <p className="font-display text-[17px]">Le Voleur : deux cartes de plus dans le paquet</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              Quand le Voleur est en jeu, on ajoute <strong>deux cartes Simple Villageois</strong> au paquet : il
              compte donc {game.players.length + 2} cartes pour {game.players.length} joueurs. À la distribution,
              les deux cartes qui resteront non distribuées seront posées au centre — c’est contre l’une d’elles
              que le Voleur pourra échanger la sienne, la première nuit. L’application les retiendra toute seule :
              ce seront les deux cartes que personne n’aura prises à l’attribution.
            </p>
            <div className="mt-3">
              <GhostButton
                guarded
                danger={armedAction === "voleur"}
                disabled={total + 2 > target}
                onClick={() => {
                  if (armedAction !== "voleur") {
                    setArmedAction("voleur");
                    return;
                  }
                  setArmedAction(null);
                  save({
                    ...game,
                    composition: { ...game.composition, villageois: (game.composition["villageois"] ?? 0) + 2 },
                  });
                }}
              >
                {armedAction === "voleur"
                  ? `Ajouter 2 Simple Villageois ? (${total} → ${total + 2} cartes)`
                  : "Ajouter les 2 Simple Villageois du Voleur"}
              </GhostButton>
            </div>
          </div>
        )}

        {hasSectaire && (
          <div className="rounded-2xl border border-[#584a7d] bg-black/25 p-4">
            <p className="font-display text-[17px]">Le groupe que le Sectaire déteste</p>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
              Le meneur divise le village en deux groupes : touche les joueurs du groupe détesté. Le Sectaire ne
              gagnera que lorsque chacun d’eux sera éliminé — et le Comédien aussi, s’il emprunte la carte Sectaire
              posée au centre. (Les rôles ne sont pas encore attribués : désigne les joueurs, quels que soient leurs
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
                Le groupe désigné ne peut pas contenir tout le village : laisse au moins un joueur dans
                l’autre groupe, sinon le Sectaire n’aurait aucun groupe à éliminer.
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
                journal: journal(game, `Composition arrêtée : ${Object.entries(game.composition).map(([id, n]) => `${n}× ${ROLE_MAP[id]?.name ?? id}`).join(", ")}.`),
              })
            }
          >
            {total < target
              ? `Encore ${target - total} ${pluralFr(target - total, "carte", "cartes")} à ajouter`
              : total > target
                ? `${total - target} ${pluralFr(total - target, "carte", "cartes")} de trop`
                : configError
                  ? configError
                  : "Distribuer les cartes →"}
          </PrimaryButton>
        </div>
      </div>
      <p className="text-center text-sm text-[var(--dim)]">Distribue maintenant les vraies cartes physiques correspondant à cette composition.</p>
    </div>
  );
}

/**
 * Reconnaissance du nom de rôle tapé par le joueur.
 *
 * Le joueur écrit le nom de sa carte au lieu de la toucher dans une
 * grille : il ne voit donc jamais le paquet, ni ce qui reste, ni ce
 * qui est déjà pris. La reconnaissance se fait sur tout le catalogue
 * des personnages, pas seulement sur les cartes du paquet — taper
 * « voyante » fait apparaître la Voyante même si elle n'est pas dans
 * cette partie, donc sonder des noms ne révèle rien de la
 * composition. Ce n'est qu'à la confirmation (« Valider »)
 * que l'attribution peut être refusée, par le même message générique
 * que la carte soit absente du paquet ou déjà attribuée à quelqu'un
 * d'autre : les deux cas sont indiscernables.
 *
 * Tolérances : accents, casse, traits d'union et apostrophes ignorés
 * (« loup garou », « sorciere », « montreur d ours »), débuts de mots
 * acceptés dès qu'ils désignent un seul rôle (« voy », « sectaire »,
 * « flute », « bouc »), nom complet exact toujours prioritaire
 * (« loup garou » = Loup-Garou, pas Loup-Garou Blanc). Si plusieurs
 * rôles correspondent encore, ils sont proposés en suggestions à
 * toucher pour compléter le nom ; si aucun ne correspond, des
 * suggestions approchantes (« tu voulais dire… ») rattrapent les
 * fautes de frappe, sans jamais reconnaître un rôle à la place du
 * joueur.
 */

/**
 * Le catalogue de reconnaissance : les 32 personnages, Pyromane
 * compris même quand il est retiré des nouvelles parties, plus le
 * Garde Champêtre (bâtiments, pas encore géré) en entrée tapée
 * uniquement. Si un nom hors jeu répondait « aucun rôle ne porte ce
 * nom » pendant qu'un rôle simplement absent du paquet affiche sa
 * carte puis se fait refuser à la confirmation, sonder les noms
 * apprendrait lesquels sont retirés du jeu. Ici, tout nom de
 * personnage connu se reconnaît, s'affiche et se refuse de la même
 * façon ; seuls la composition et l'attribution décident ensuite.
 * Le Garde Champêtre n'existe nulle part ailleurs : ni composition,
 * ni Personnages, ni moteur — son portrait (roleArt.ts) et ce texte
 * d'ambiance, qui ne promet aucun pouvoir, ne servent qu'à cette
 * carte-leurre.
 */
export const TYPED_ROLE_CATALOG: RoleDef[] = [
  ...ROLES,
  {
    id: "garde_champetre",
    name: "Garde Champêtre",
    camp: "village",
    nightOrder: null,
    max: 1,
    hidden: true,
    description:
      "Il veille sur le village, sa lanterne à la main et son tambour au côté, et paraît sur la place quand le jour se lève.",
  },
];

/** Noms courts que les joueurs tapent spontanément, en plus du nom
 *  officiel : « villageois » pour le Simple Villageois (sinon le
 *  Villageois-Villageois rendrait le mot ambigu), « flûtiste » pour
 *  le Joueur de Flûte. */
const ROLE_TYPED_ALIASES: Record<string, string[]> = {
  villageois: ["villageois"],
  joueur_de_flute: ["flutiste"],
};

function roleNameWords(name: string): string[] {
  return normalizeSearchText(name).split(/\s+/).filter(Boolean);
}

/** Chaque mot tapé est le début d'un mot différent du nom du rôle :
 *  « loup blanc » et « blanc loup » désignent le Loup-Garou Blanc,
 *  « loup loup » ne désigne personne. */
function typedWordsMatchRole(queryWords: string[], role: RoleDef): boolean {
  const words = roleNameWords(role.name);
  const used = words.map(() => false);
  const assign = (qi: number): boolean => {
    if (qi >= queryWords.length) return true;
    const queryWord = queryWords[qi] ?? "";
    for (let i = 0; i < words.length; i++) {
      if (used[i] || !(words[i] ?? "").startsWith(queryWord)) continue;
      used[i] = true;
      if (assign(qi + 1)) return true;
      used[i] = false;
    }
    return false;
  };
  return assign(0);
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current.push(
        Math.min(
          (previous[j] ?? 0) + 1,
          (current[j - 1] ?? 0) + 1,
          (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

export function matchTypedRole(
  query: string,
  catalog: RoleDef[],
): { recognized: RoleDef | null; suggestions: RoleDef[]; fuzzy: boolean } {
  // Collage et saisie réelle : ponctuation, guillemets, emoji et
  // articles en trop (« la Voyante », « l'Ancien », « les Deux
  // Sœurs », « « Voyante ». ») ne doivent pas empêcher la
  // reconnaissance — le joueur copie le nom de sa carte, il ne
  // récite pas le catalogue. Les petits mots sont retirés des deux
  // côtés pour la comparaison exacte comme pour les débuts de mots ;
  // ils ne distinguent aucun rôle (« Joueur de Flûte » reste
  // reconnaissable sans son « de », « Chevalier à l'épée rouillée »
  // sans son « à l' »).
  const stopWords = new Set(["a", "l", "d", "de", "des", "du", "le", "la", "les", "au", "aux", "en", "et", "un", "une"]);
  const stripStopWords = (words: string[]) => words.filter((w) => !stopWords.has(w));
  const normalized = stripStopWords(
    normalizeSearchText(query)
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean),
  ).join(" ");
  if (!normalized) return { recognized: null, suggestions: [], fuzzy: false };
  // Nom complet exact (ou nom court connu) : prioritaire sur les
  // débuts de mots, pour que « loup garou » ne reste pas ambigu avec
  // le Loup-Garou Blanc et « villageois » avec le Villageois-Villageois.
  const exact = catalog.find(
    (role) =>
      stripStopWords(roleNameWords(role.name)).join(" ") === normalized ||
      (ROLE_TYPED_ALIASES[role.id] ?? []).some(
        (alias) => normalizeSearchText(alias) === normalized,
      ),
  );
  if (exact) return { recognized: exact, suggestions: [], fuzzy: false };
  const candidates = catalog.filter((role) =>
    typedWordsMatchRole(normalized.split(" "), role),
  );
  // « loups » seul ne doit pas reconnaître l'Infect Père des Loups
  // par son dernier mot : le joueur qui tape le pluriel désigne la
  // meute en général, pas ce rôle précis. Un mot unique au pluriel
  // dont le singulier désigne plusieurs rôles reste ambigu, avec les
  // mêmes suggestions que le singulier (« loup » → 5 rôles).
  if (candidates.length === 1 && !normalized.includes(" ") && normalized.endsWith("s")) {
    const singular = normalized.slice(0, -1);
    const singularCandidates = catalog.filter((role) =>
      typedWordsMatchRole([singular], role),
    );
    if (singularCandidates.length > 1) {
      return { recognized: null, suggestions: singularCandidates, fuzzy: false };
    }
  }
  const only = candidates.length === 1 ? (candidates[0] ?? null) : null;
  if (only) return { recognized: only, suggestions: [], fuzzy: false };
  if (candidates.length > 1) return { recognized: null, suggestions: candidates, fuzzy: false };
  // Aucun début de mot ne correspond : faute de frappe probable.
  // Suggestions approchantes seulement, jamais de reconnaissance
  // automatique — le joueur touche le bon nom ou corrige sa saisie.
  const compact = normalized.replace(/ /g, "");
  if (compact.length >= 4) {
    // Les petits mots sont déjà retirés de la saisie ci-dessus ; on
    // les retire aussi du nom du rôle avant de comparer :
    // « chevalier epee rouilee » (sans « à l' », avec une faute)
    // doit retrouver son rôle, pas échouer sur les mots qu'on ne
    // tape pas.
    const near = catalog
      .map((role) => ({
        role,
        distance: Math.min(
          editDistance(compact, roleNameWords(role.name).join("")),
          editDistance(compact, stripStopWords(roleNameWords(role.name)).join("")),
          ...(ROLE_TYPED_ALIASES[role.id] ?? []).map((alias) =>
            editDistance(compact, normalizeSearchText(alias).replace(/ /g, "")),
          ),
        ),
      }))
      .filter(({ distance }) => distance <= 2)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 4)
      .map(({ role }) => role);
    if (near.length > 0) return { recognized: null, suggestions: near, fuzzy: true };
  }
  return { recognized: null, suggestions: [], fuzzy: false };
}

/**
 * La saisie du rôle, en fenêtre par-dessus la liste des joueurs,
 * volontairement simple : le titre, la zone de saisie, et le bouton
 * « Valider » qui n'apparaît qu'avec la carte reconnue (portrait et
 * nom, rien d'autre). Toucher le fond ou Échap referme sans rien
 * attribuer.
 *
 * Secret : ni le paquet, ni les cartes déjà prises, ni le nombre
 * d'exemplaires ne sont montrés — la reconnaissance porte sur tout
 * le catalogue (voir matchTypedRole). Une carte dont tous les
 * exemplaires sont déjà attribués, ou qui n'est pas dans le paquet,
 * ne peut pas être confirmée : la fenêtre reste ouverte avec un
 * message générique qui ne dit pas pourquoi. Attribution déjà
 * scellée : la fenêtre ne dit pas quelle carte le joueur avait ;
 * la correction reste possible en écrivant le nom de la bonne
 * carte (encore libre), ou en retirant le rôle.
 */
/**
 * La zone réellement visible de l'écran, clavier virtuel compris.
 * Sur téléphone, le clavier recouvre le bas de la fenêtre sans la
 * redimensionner : une fenêtre ancrée en bas (fixed inset-0) passe
 * dessous, case de saisie comprise. visualViewport, lui, suit la
 * partie restée visible — on y cale la fenêtre, qui remonte donc
 * au-dessus du clavier dès qu'il s'ouvre, et redescend quand il se
 * referme. Sans visualViewport (vieux navigateur), on garde le
 * plein écran classique.
 */
function useVisibleViewport(): { top: number; left: number; width: number; height: number } | null {
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    // offsetLeft/width aussi : en zoom pincé ou en paysage, la zone
    // visible peut être décalée latéralement, pas seulement réduite
    // en hauteur par le clavier.
    const update = () =>
      setBox({ top: vv.offsetTop, left: vv.offsetLeft, width: vv.width, height: vv.height });
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return box;
}

function AssignRolePopup({
  current,
  canCorrect,
  onAssign,
  onClose,
  onRemoveRole,
  onGuardNames,
}: {
  current: GameState["players"][number];
  /** Le narrateur a repris le téléphone et confirmé : correction et
   *  retrait d'une carte déjà attribuée deviennent possibles. Pendant
   *  la circulation, un prénom scellé n'ouvre même pas cette fenêtre. */
  canCorrect: boolean;
  /** Attribue la carte ; renvoie false si elle ne peut pas l'être. */
  onAssign: (roleId: string) => boolean;
  onClose: () => void;
  onRemoveRole: () => void;
  /** Arme le garde anti-double-toucher des prénoms (voir AssignRoles). */
  onGuardNames: () => void;
}) {
  const close = () => {
    onGuardNames();
    onClose();
  };
  const dialogRef = useModalDialog<HTMLDivElement>(close);
  const visible = useVisibleViewport();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [typed, setTyped] = useState("");
  // Confirmation refusée (carte épuisée ou hors paquet) : message
  // générique, qui ne dit pas pourquoi — sinon il révélerait ce qui
  // est déjà pris ou absent du paquet.
  const [refused, setRefused] = useState(false);
  // Entrée sans rôle reconnu : petit retour discret, qui ne parle que
  // du catalogue (jamais du paquet ni des cartes prises).
  const [unrecognized, setUnrecognized] = useState(false);
  // Arrière-plan pendant la saisie (appel, écran éteint, téléphone
  // passé au joueur suivant) : le nom de rôle tapé et son portrait
  // s'effacent, ils ne doivent pas accueillir le prochain regard.
  useDisarmOnHide(true, () => {
    setTyped("");
    setRefused(false);
    setUnrecognized(false);
  });
  // Anti-double-toucher local : à l'ouverture, le second toucher ne
  // referme pas la fenêtre par le fond ; après le choix d'une
  // suggestion, il ne tombe pas sur « Valider » apparu au même endroit.
  const guardUntilRef = useRef(0);
  useEffect(() => {
    guardUntilRef.current = performance.now() + 450;
    onGuardNames();
    // Armé une fois à l'ouverture seulement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Fermeture par le fond : seulement si le toucher commence ET se
  // relâche sur le fond (un glissement commencé dans le panneau ne
  // ferme rien), et jamais pendant une saisie en cours — toucher le
  // fond pour fermer le clavier ne doit pas perdre la saisie.
  const backdropDownRef = useRef(false);
  // Tout le catalogue, pas le paquet : reconnaître un nom ne doit
  // rien apprendre sur la composition — ni sur les cartes retirées
  // des nouvelles parties (Pyromane, Garde Champêtre), qui se
  // reconnaissent et se refusent comme n'importe quel rôle absent.
  const { recognized, suggestions, fuzzy } = matchTypedRole(typed, TYPED_ROLE_CATALOG);
  const title = current.roleId
    ? `${current.name} a déjà reçu sa carte`
    : `${current.name}, quelle carte as-tu reçue ?`;
  const confirm = () => {
    if (!recognized) {
      if (typed.trim()) setUnrecognized(true);
      return;
    }
    if (performance.now() < guardUntilRef.current) return;
    // Pas de garde consommé avant le résultat : un refus ne doit pas
    // bloquer la confirmation suivante, et un succès ferme la fenêtre
    // sous le garde des prénoms (double-toucher traversant).
    const assigned = onAssign(recognized.id);
    if (assigned) onGuardNames();
    setRefused(!assigned);
  };
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onPointerDown={(e) => {
        backdropDownRef.current = e.target === e.currentTarget;
      }}
      onPointerUp={(e) => {
        const startedOnBackdrop = backdropDownRef.current;
        backdropDownRef.current = false;
        if (!startedOnBackdrop || e.target !== e.currentTarget) return;
        if (performance.now() < guardUntilRef.current) return;
        if (typed.trim()) {
          // Saisie en cours : ce toucher ferme le clavier, pas la fenêtre.
          inputRef.current?.blur();
          return;
        }
        close();
      }}
      // Calée sur la zone visible : quand le clavier s'ouvre, la
      // fenêtre (et donc la case de saisie) remonte au-dessus de lui
      // au lieu de passer dessous.
      style={
        visible
          ? {
              top: visible.top,
              left: visible.left,
              width: visible.width,
              height: visible.height,
              right: "auto",
              bottom: "auto",
            }
          : undefined
      }
      className="game-surface fixed inset-0 z-50 flex items-end justify-center bg-[#060512]/80 px-safe-offset-3 py-safe-offset-3 backdrop-blur-sm sm:items-center sm:py-safe-offset-5"
    >
      <div
        className="panel texture-grain rise-in flex max-h-[min(88dvh,100%)] w-full max-w-sm flex-col overflow-y-auto overscroll-contain p-5"
      >
        {/* Fenêtre volontairement simple : le titre, la saisie, et
            « Valider » quand la carte est reconnue. Fermeture en
            touchant le fond ou avec Échap, sans rien attribuer. */}
        <h3 className="font-display text-center text-[22px] leading-tight [overflow-wrap:anywhere]">
          {title}
        </h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            confirm();
          }}
          className="mt-4 flex min-h-0 flex-col"
        >
          <input
            ref={inputRef}
            // Le clavier s'ouvre tout de suite : le joueur n'a qu'à
            // écrire le nom de sa carte.
            autoFocus
            aria-label="Nom de ton rôle"
            value={typed}
            onChange={(e) => {
              setTyped(truncateUtf16(e.target.value, 40));
              setRefused(false);
              setUnrecognized(false);
            }}
            placeholder="Nom de ton rôle…"
            maxLength={40}
            autoCapitalize="words"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            enterKeyHint="done"
            className="w-full shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-[17px] text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          {refused && (
            <p
              role="alert"
              className="mt-3 flex shrink-0 items-start gap-2.5 rounded-xl border border-[#6d5c2e] bg-[#2b2110] px-3.5 py-3 text-sm leading-relaxed text-[#eec27a]"
            >
              <TriangleAlert size={17} aria-hidden className="mt-0.5 shrink-0" />
              <span>
                Cette carte ne peut pas être choisie. Vérifie ta carte, ou appelle le
                narrateur sans la montrer.
              </span>
            </p>
          )}
          {unrecognized && !recognized && (
            <p role="status" className="mt-3 shrink-0 text-sm text-[var(--dim)]">
              Aucun rôle reconnu — vérifie l’orthographe.
            </p>
          )}
          <p aria-live="polite" className="sr-only">
            {recognized ? `Carte reconnue : ${recognized.name}.` : ""}
          </p>
          {recognized ? (
            <div className="rise-in mt-4 flex min-h-0 flex-col items-center overflow-y-auto overscroll-contain text-center">
              {/* Hauteur visible très réduite (paysage + clavier, zoom) :
                  portrait réduit pour que « Valider » reste atteignable
                  sans faire défiler. */}
              <RolePortrait
                roleId={recognized.id}
                camp={recognized.camp}
                size={visible && visible.height < 480 ? "md" : "lg"}
              />
              <p className="font-display mt-3 text-[26px] leading-tight">{recognized.name}</p>
            </div>
          ) : suggestions.length > 0 ? (
            <div className="mt-3 grid min-h-0 grid-cols-2 gap-2 overflow-y-auto overscroll-contain">
              <p className="col-span-2 text-sm text-[var(--dim)]">
                {fuzzy ? "Tu voulais dire :" : "Précise :"}
              </p>
              {suggestions.map((role) => (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => {
                    guardUntilRef.current = performance.now() + 450;
                    onGuardNames();
                    setTyped(role.name);
                    setRefused(false);
                    setUnrecognized(false);
                    inputRef.current?.focus();
                  }}
                  className="flex min-h-[3.5rem] items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] py-1.5 pl-1.5 pr-2.5 text-left text-sm leading-snug transition active:scale-[0.97]"
                >
                  <RolePortrait roleId={role.id} camp={role.camp} size="thumb" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{role.name}</span>
                </button>
              ))}
            </div>
          ) : null}
          {recognized && (
            <button
              type="submit"
              className="btn-primary font-sc mt-4 w-full shrink-0 rounded-xl px-5 py-3.5 text-[17px] transition active:scale-[0.98]"
            >
              Valider
            </button>
          )}
        </form>
        {/* Sortie toujours visible : le fond (bandes de ~12 px) et
            Échap ne suffisent pas sur iPhone, surtout saisie en cours
            où toucher le fond ne ferme que le clavier. En correction
            narrateur, « Garder » ci-dessous joue déjà ce rôle. */}
        {!(current.roleId && canCorrect) && (
          <button
            type="button"
            onClick={close}
            className="mx-auto mt-3 min-h-[2.75rem] shrink-0 rounded-lg px-4 py-2 text-sm text-[var(--dim)] transition hover:text-[var(--text)]"
          >
            Annuler
          </button>
        )}
        {current.roleId && canCorrect && (
          <div className="mt-3 flex shrink-0 gap-2">
            <button
              type="button"
              onClick={close}
              className="min-h-[2.75rem] flex-1 rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
            >
              Garder
            </button>
            <button
              type="button"
              onClick={() => {
                onGuardNames();
                onRemoveRole();
              }}
              className="min-h-[2.75rem] flex-1 rounded-lg border border-[var(--blood)] px-3 py-2 text-sm text-[#e88a80]"
            >
              Retirer le rôle
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function AssignRoles({ game, save }: { game: GameState; save: Save }) {
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  // Dernière page avant le départ : le téléphone a circulé de main en
  // main pour l'attribution, il doit revenir au narrateur — dit en
  // très gros, avant que l'écran du narrateur ne s'ouvre.
  const [showHandoff, setShowHandoff] = useState(false);
  // Détail d'une distribution à corriger (doublon, parité…) : il ne
  // s'affiche qu'après que le narrateur a repris le téléphone et
  // confirmé — jamais sur l'écran d'attribution qui circule, où il
  // donnerait des indices aux joueurs suivants.
  const [showCorrection, setShowCorrection] = useState(false);
  // Le narrateur a repris le téléphone (page « Donne le téléphone au
  // narrateur » confirmée) : lui seul peut alors rouvrir un prénom
  // scellé pour corriger ou retirer une carte. Pendant la circulation,
  // un prénom déjà servi ne doit ouvrir ni saisie ni retrait — sinon
  // un joueur peut sonder les cartes libres (succès = oracle) ou
  // modifier l'attribution d'autrui, ce que Hugo a explicitement
  // refusé. Conservé en sessionStorage (clé propre à cette partie :
  // première entrée du journal) pour survivre au retour depuis
  // l'élection du Maire et à un rechargement, sans fuiter vers la
  // partie suivante.
  const narratorKey = `assign-narrator-confirmed:${game.journal[0]?.id ?? game.title}`;
  const [narratorConfirmed, setNarratorConfirmedState] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(narratorKey) === "1";
    } catch {
      return false;
    }
  });
  const setNarratorConfirmed = (value: boolean) => {
    setNarratorConfirmedState(value);
    try {
      if (value) sessionStorage.setItem(narratorKey, "1");
      else sessionStorage.removeItem(narratorKey);
    } catch {
      // Stockage indisponible : l'état en mémoire suffit pour ce passage.
    }
  };
  // Garde anti-double-toucher des prénoms : armé à l'ouverture et à la
  // fermeture de la fenêtre de saisie (et au choix d'une suggestion),
  // il ignore le second toucher qui traverserait la fenêtre fermée
  // pour ouvrir le prénom dessous.
  const namesGuardUntilRef = useRef(0);
  const guardNames = () => {
    namesGuardUntilRef.current = performance.now() + 450;
  };
  const assignedCount = game.players.filter((p) => p.roleId).length;
  const current = game.players.find((p) => p.id === selectedPlayer) ?? null;

  const assign = (roleId: string): boolean => {
    if (!current) return false;
    // Pendant la circulation, une attribution scellée ne se modifie
    // pas : seule la correction du narrateur, téléphone repris et
    // confirmé, peut réattribuer un prénom déjà servi.
    if (current.roleId && !narratorConfirmed) return false;
    // Une carte attribuée ne peut plus l'être : si tous les
    // exemplaires du paquet sont déjà portés par d'autres joueurs —
    // ou si la carte n'est pas dans le paquet du tout, ce qui arrive
    // quand un nom tapé désigne un rôle absent de cette partie — la
    // confirmation est refusée et rien n'est enregistré, par le même
    // message générique dans les deux cas. (Reconfirmer sa propre
    // carte, en correction, reste permis : ce n'est pas une nouvelle
    // attribution.) Les rôles en plusieurs exemplaires —
    // Loups-Garous, Villageois, Deux Sœurs, Trois Frères — peuvent
    // donc être attribués autant de fois qu'il y a de cartes, pas
    // une de plus.
    // Le Garde Champêtre n'est qu'une carte-leurre de la saisie : même
    // une composition héritée qui le porterait ne peut pas l'attribuer
    // (le moteur ne le connaît pas) — refus générique, comme les autres.
    if (!ROLES.some((r) => r.id === roleId)) return false;
    const inPack = game.composition[roleId] ?? 0;
    const heldByOthers = game.players.filter(
      (p) => p.id !== current.id && p.roleId === roleId,
    ).length;
    if (current.roleId !== roleId && heldByOthers >= inPack) return false;
    save({ ...game, players: game.players.map((p) => (p.id === current.id ? { ...p, roleId } : p)) });
    setSelectedPlayer(null);
    return true;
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
      ? `Il reste ${centreCards.length} ${pluralFr(centreCards.length, "carte non distribuée", "cartes non distribuées")} : le paquet ne correspond pas aux joueurs. Reviens à la composition.`
      : centreCards.length === 2 && !hasVoleurInDeck
        ? "Deux cartes restent non distribuées alors que le Voleur n’est pas en jeu : le paquet compte deux cartes de trop. Reviens à la composition."
        : duplicateUnique.length > 0
          ? `Rôle unique attribué en double : ${duplicateUnique.map((r) => r.name).join(", ")}. Corrige la distribution.`
          : (assignedCounts["deux_soeurs"] ?? 0) > 2 || (assignedCounts["trois_freres"] ?? 0) > 3
            ? "Les Deux Sœurs sont deux, les Trois Frères sont trois : corrige la distribution."
            : assignedPack > 0 && assignedPack * 2 >= game.players.length
              ? `Les loups sont déjà à parité (${assignedPack} ${pluralFr(assignedPack, "loup", "loups")} de meute pour ${game.players.length} joueurs) : ils ont gagné avant la première nuit. Reviens à la composition et réduis le nombre de loups.`
              : assignedWolfKind === 0 &&
                  !centreCards.some((c) => isWolfRole(c)) &&
                  !assignedRoles.includes("chien_loup") &&
                  !assignedRoles.includes("enfant_sauvage") &&
                  !(assignedRoles.includes("comedien") && (game.comedienCards.includes("chien_loup") || game.comedienCards.includes("enfant_sauvage")))
                ? "Aucun loup n’est en jeu et aucun ne peut apparaître : le village gagnerait sans jouer. Reviens à la composition."
                : null;
  // Une carte peut encore se retrouver attribuée plus de fois
  // qu'elle n'existe dans le paquet dans une partie héritée
  // (attribuée avant le refus des doublons à la confirmation) ou si la
  // composition a été modifiée après le début de l'attribution.
  // Le départ est bloqué, mais rien ne le
  // dit sur cet écran qui circule de main en main : le détail — rôle
  // en trop et porteurs — n'apparaît qu'après la page de remise au
  // narrateur, pour lui seul.
  const overAssignedRoles = ROLES.filter(
    (r) => (assignedCounts[r.id] ?? 0) > (game.composition[r.id] ?? 0),
  );
  // Le doublon d'abord : c'est lui qui explique le plus souvent la
  // carte restante ou le rôle unique en double que startBlocker
  // signale aussi ; une fois corrigé, un éventuel autre blocage
  // s'affichera à son tour.
  const distributionBlocker =
    overAssignedRoles.length > 0
      ? "Une carte est attribuée plus de fois qu’elle n’existe dans le paquet : corrige la distribution avant de commencer."
      : startBlocker;
  const startWarnings: string[] = [];
  if (allAssigned && !distributionBlocker) {
    if (assignedWolfKind === 0) {
      startWarnings.push(
        "Aucun loup parmi les cartes distribuées : si aucun loup n’apparaît cette nuit (échange du Voleur, choix du Chien-Loup, modèle de l’Enfant Sauvage), le village gagnera dès la première aube.",
      );
    }
    const soeursAssigned = assignedCounts["deux_soeurs"] ?? 0;
    if (soeursAssigned === 1) {
      startWarnings.push("Une seule des Deux Sœurs est en jeu : l’autre carte est restée au centre, elle se réveillera seule.");
    }
    const freresAssigned = assignedCounts["trois_freres"] ?? 0;
    if (freresAssigned > 0 && freresAssigned < 3) {
      startWarnings.push(
        freresAssigned === 1
          ? "Un seul des Trois Frères est en jeu : les autres cartes sont restées au centre, il se réveillera seul."
          : `Seuls ${freresAssigned} des Trois Frères sont en jeu : l’autre carte est restée au centre.`,
      );
    }
    if (hasVoleurInDeck && !assignedRoles.includes("voleur")) {
      startWarnings.push("La carte du Voleur est restée au centre : personne n’échangera de carte cette nuit.");
    }
    // Le Sectaire dans le groupe désigné : c'est l'autre groupe qu'il
    // déteste. Dit ici au journal (et à l'écran du Maire quand il y a
    // élection) — sans élection, cet avertissement-ci est le seul.
    const sectairePlayer = game.players.find((pl) => pl.roleId === "sectaire");
    if (sectairePlayer && game.sectaireHated.includes(sectairePlayer.id)) {
      startWarnings.push(
        `Le Sectaire (${sectairePlayer.name}) est lui-même dans le groupe désigné : c’est donc l’autre groupe qu’il déteste et doit éliminer.`,
      );
    }
  }

  const start = () => {
    if (distributionBlocker) return;
    // L'élection du Maire est obligatoire : elle suit toujours
    // l'attribution, même pour une partie ancienne qui l'avait
    // décochée (l'option héritée n'est plus lue ici — le serveur la
    // force aussi à la lecture et à l'écriture).
    save({
      ...game,
      options: { ...game.options, revealRoleOnDeath: true, mayorEnabled: true },
      // Les deux cartes restantes sont celles du centre, pour le Voleur
      // (une partie préparée avant cette règle garde ses cartes saisies).
      voleurCards: centreCards.length === 2 ? centreCards : game.voleurCards,
      phase: "mayor_election",
      nightStepIndex: 0,
      nightStepKey: null,
      nightfallAllHomePending: false,
      // Le plan de la première nuit sera figé au moment où elle tombe,
      // après l'élection.
      nightStepPlan: [],
      scene: "day",
      sceneText: "Le village va élire son Maire.",
      // Retour arrière depuis l'élection du Maire puis nouveau départ :
      // la chronique dit la correction, sans répéter les avertissements
      // déjà journalisés tels quels.
      journal: startWarnings
        .filter((warning) => !game.journal.some((entry) => entry.text === warning))
        .reduce(
          (entries, warning) => [...entries, { id: uid("j"), round: game.round, text: warning }],
          journal(
            game,
            game.journal.some(
              (entry) => entry.text === "Les rôles ont été attribués secrètement à chaque joueur.",
            )
              ? "Attribution corrigée et validée à nouveau, secrètement."
              : "Les rôles ont été attribués secrètement à chaque joueur.",
          ),
        ),
    });
  };

  if (showHandoff) {
    // Le narrateur a repris le téléphone et confirmé : c'est ici, et
    // seulement ici, qu'une distribution à corriger se dit en détail
    // (rôle en trop, porteurs) — l'écran d'attribution, lui, n'a rien
    // laissé paraître aux joueurs.
    if (showCorrection && distributionBlocker) {
      return (
        <div className="space-y-4">
          <section className="panel texture-grain px-5 py-6">
            <p className="flex items-start gap-2.5 text-[#eec27a]">
              <TriangleAlert size={20} aria-hidden className="mt-1 shrink-0" />
              <span className="font-display text-[26px] leading-tight">Distribution à corriger</span>
            </p>
            <p className="mt-3 text-[15px] leading-relaxed text-[var(--dim)]">{distributionBlocker}</p>
            {overAssignedRoles.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-[15px] leading-relaxed">
                {overAssignedRoles.map((r) => {
                  const inPack = game.composition[r.id] ?? 0;
                  const holders = game.players
                    .filter((p) => p.roleId === r.id)
                    .map((p) => p.name)
                    .join(", ");
                  return (
                    <li key={r.id}>
                      {r.name} : {holders} — {inPack} {pluralFr(inPack, "carte", "cartes")} dans le
                      paquet.
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 text-[15px] leading-relaxed text-[var(--dim)]">
              Retourne à l’attribution, touche le prénom concerné et réattribue la bonne carte
              (ou retire le rôle). Si le paquet lui-même doit changer, reviens ensuite à la
              composition. Cet écran est pour toi seul : les joueurs n’ont rien vu.
            </p>
          </section>
          <GhostButton
            className="w-full"
            onClick={() => {
              setShowCorrection(false);
              setShowHandoff(false);
            }}
          >
            ← Retour à l’attribution
          </GhostButton>
          <GhostButton
            className="w-full"
            onClick={() => save({ ...game, phase: "setup_roles" })}
          >
            ← Composition
          </GhostButton>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        <section className="panel texture-grain frame-engraved px-6 py-12 text-center sm:py-16">
          <span
            aria-hidden
            className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-[#6d5c2e] bg-[#2b2110] text-[var(--accent-hi)] shadow-[inset_0_0_0_4px_rgba(8,7,22,0.45)]"
          >
            <Smartphone size={38} strokeWidth={1.6} />
          </span>
          <h2 className="font-display mx-auto mt-7 max-w-md text-[44px] leading-[1.08] text-[var(--parchment)] sm:text-[56px]">
            Donne le téléphone au narrateur
          </h2>
          <p className="mx-auto mt-4 max-w-sm text-[16px] leading-relaxed text-[var(--dim)]">
            La partie va commencer : à partir d’ici, seul le narrateur doit regarder l’écran.
          </p>
        </section>
        <PrimaryButton
          guarded
          autoFocus
          onClick={() => {
            // Téléphone repris et confirmé : les prénoms scellés
            // deviennent corrigeables par le narrateur (retour depuis
            // l'écran de correction ou depuis l'élection du Maire).
            setNarratorConfirmed(true);
            if (distributionBlocker) setShowCorrection(true);
            else start();
          }}
        >
          Je suis le narrateur, commencer →
        </PrimaryButton>
        <GhostButton className="w-full" onClick={() => setShowHandoff(false)}>
          ← Retour à l’attribution
        </GhostButton>
        {/* La composition ne se rouvre qu'ici, téléphone revenu au
            narrateur : sur l'écran d'attribution qui circule, ce
            bouton montrait le paquet au joueur suivant. */}
        <GhostButton
          className="w-full"
          onClick={() => save({ ...game, phase: "setup_roles" })}
        >
          ← Composition
        </GhostButton>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <StepCard title="À qui est cette carte ?">
        <p className="text-sm text-[var(--dim)]">
          {assignedCount} / {game.players.length} {pluralFr(assignedCount, "rôle attribué", "rôles attribués")}
          {/* La présence du Voleur ne se dit qu'avant la première
              attribution, téléphone encore chez le narrateur : sur
              l'écran qui circule, cette phrase révélerait une carte
              du paquet au joueur suivant. */}
          {assignedCount === 0 &&
            (game.composition["voleur"] ?? 0) > 0 &&
            " — le paquet compte deux cartes de plus : les deux cartes que personne ne prendra resteront au centre, pour le Voleur."}
        </p>
        {/* Deux joueurs par ligne, et toucher un prénom ouvre la
            saisie du rôle en fenêtre par-dessus la page : le joueur
            écrit le nom de sa carte, elle apparaît, il confirme —
            sans jamais voir le paquet ni les cartes déjà prises. */}
        <div className="grid grid-cols-2 gap-2">
          {game.players.map((p) => {
            // Sealed chip: once a role is attributed, the chip must reveal
            // nothing — generic "?" medallion, neutral ring, no role name —
            // because the phone passes to the next player right after.
            const sealed = p.roleId !== null;
            return (
              <button
                key={p.id}
                type="button"
                aria-haspopup={!sealed || narratorConfirmed ? "dialog" : undefined}
                aria-disabled={sealed && !narratorConfirmed ? true : undefined}
                onClick={() => {
                  // Double-toucher traversant la fenêtre qui vient de
                  // se fermer : ignoré, il n'ouvre pas le prénom dessous.
                  if (performance.now() < namesGuardUntilRef.current) return;
                  // Prénom scellé pendant la circulation : il ne
                  // s'ouvre pas (apparence inchangée, aucun grisé
                  // nouveau) — ni saisie-sonde, ni retrait. Le
                  // narrateur corrigera après la remise du téléphone.
                  if (sealed && !narratorConfirmed) return;
                  setSelectedPlayer(p.id);
                }}
                className={`flex min-h-[3.25rem] w-full items-center gap-2.5 rounded-2xl [overflow-wrap:anywhere] border py-1.5 pl-1.5 pr-3 text-left transition active:scale-[0.97] ${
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
                <span className="min-w-0 flex-1 leading-snug">
                  {p.name}
                  {sealed && <span className="block text-xs font-normal opacity-80">attribué</span>}
                </span>
              </button>
            );
          })}
        </div>

      </StepCard>
      {current && (
        <AssignRolePopup
          current={current}
          canCorrect={narratorConfirmed}
          onAssign={assign}
          onClose={() => setSelectedPlayer(null)}
          onGuardNames={guardNames}
          onRemoveRole={() => {
            if (!narratorConfirmed) return;
            save({ ...game, players: game.players.map((p) => (p.id === current.id ? { ...p, roleId: null } : p)) });
            setSelectedPlayer(null);
          }}
        />
      )}
      {/* Prénoms, places et composition : seulement avant la première
          attribution, quand le téléphone est encore chez le
          narrateur. Dès qu'une carte est attribuée, cet écran
          circule de main en main : ni l'éditeur de prénoms ni le
          retour à la composition (qui montre le paquet) ne doivent
          rester sous le doigt du joueur suivant. La correction reste
          possible, mais seulement téléphone repris : page « Donne le
          téléphone au narrateur » confirmée, puis retour à
          l'attribution (ou retour depuis l'élection du Maire) pour
          rouvrir un prénom scellé ; composition depuis cette même
          page, prénoms et places à l'élection du Maire. */}
      {assignedCount === 0 &&
        (renaming ? (
          <PlayerNamesEditor game={game} save={save} seatOrder onDone={() => setRenaming(false)} />
        ) : (
          <GhostButton className="w-full" onClick={() => setRenaming(true)}>
            Modifier les prénoms et les places
          </GhostButton>
        ))}
      {/* Aucune alerte de distribution ici : cet écran circule de main
          en main, un doublon ou un paquet impossible ne se dit qu'au
          narrateur, après la page de remise du téléphone. */}
      <div className="flex gap-2">
        {assignedCount === 0 && (
          <GhostButton onClick={() => save({ ...game, phase: "setup_roles" })}>← Composition</GhostButton>
        )}
        <div className="flex-1">
          <PrimaryButton guarded disabled={assignedCount !== game.players.length} onClick={() => setShowHandoff(true)}>
            {assignedCount !== game.players.length ? "Tous les rôles doivent être attribués" : "Commencer la partie →"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

export function MayorElection({ game, save }: { game: GameState; save: Save }) {
  const [renaming, setRenaming] = useState(false);
  // Avertissements privés du narrateur sur la distribution qui vient
  // d'avoir lieu (cet écran est le sien ; la projection et la table
  // montrent l'élection sans ces notes).
  const assigned = game.players.map((pl) => pl.roleId).filter((r): r is string => Boolean(r));
  const warnings: string[] = [];
  if (!assigned.some((r) => isWolfRole(r))) {
    warnings.push(
      "Aucun loup parmi les cartes distribuées : si aucun loup n’apparaît cette nuit (échange du Voleur, choix du Chien-Loup, modèle de l’Enfant Sauvage), le village gagnera dès la première aube.",
    );
  }
  if (assigned.filter((r) => r === "deux_soeurs").length === 1) {
    warnings.push("Une seule des Deux Sœurs est en jeu : l’autre carte est restée au centre, elle se réveillera seule.");
  }
  const freres = assigned.filter((r) => r === "trois_freres").length;
  if (freres > 0 && freres < 3) {
    warnings.push(
        freres === 1
          ? "Un seul des Trois Frères est en jeu : les autres cartes sont restées au centre, il se réveillera seul."
          : `Seuls ${freres} des Trois Frères sont en jeu : l’autre carte est restée au centre.`,
      );
  }
  if ((game.composition["voleur"] ?? 0) > 0 && !assigned.includes("voleur")) {
    warnings.push("La carte du Voleur est restée au centre : personne n’échangera de carte cette nuit.");
  }
  const sectairePlayer = game.players.find((pl) => pl.roleId === "sectaire");
  if (sectairePlayer && game.sectaireHated.includes(sectairePlayer.id)) {
    warnings.push(
      `Le Sectaire (${sectairePlayer.name}) est lui-même dans le groupe désigné : c’est donc l’autre groupe qu’il déteste et doit éliminer.`,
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
        call="Après les débats et le vote à main levée, touche le joueur élu. Sa voix comptera double lors des votes. En cas d’égalité, revotez entre les ex æquo avant de toucher l’élu."
      >
        <PlayerPicker
          game={game}
          label="Qui est élu Maire ?"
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
      {renaming ? (
        <PlayerNamesEditor game={game} save={save} seatOrder onDone={() => setRenaming(false)} />
      ) : (
        <GhostButton className="w-full" onClick={() => setRenaming(true)}>
          Modifier les prénoms et les places
        </GhostButton>
      )}
      <div className="flex gap-2">
        {/* Retour arrière avant la première nuit : une attribution
            fausse découverte ici se corrige à l'écran précédent, sans
            passer par les corrections manuelles du panneau Joueurs.
            La couronne provisoire est retirée (elle ne doit pas rester
            affichée sur la table pendant la réattribution) et
            l'élection repartira de zéro. */}
        <GhostButton
          onClick={() =>
            save({
              ...game,
              phase: "assign",
              mayorId: null,
              players: game.players.map((p) => ({ ...p, isMayor: false })),
              scene: "night",
              sceneText: "Chacun découvre secrètement son destin…",
              journal: journal(
                game,
                "Retour à l’attribution des cartes avant la première nuit (correction du narrateur) : l’élection du Maire repartira de zéro.",
              ),
            })
          }
        >
          ← Attribution
        </GhostButton>
        <div className="flex-1">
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
            sceneText: "La nuit tombe sur Thiercelieux… Le village s’endort.",
            journal: journal(game, `${mayor?.name ?? "?"} est élu Maire du village.`),
          });
        }}
      >
        La nuit tombe →
      </PrimaryButton>
        </div>
      </div>
    </div>
  );
}
