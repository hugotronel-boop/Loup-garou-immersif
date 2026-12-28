// Hand-drawn storybook iconography: every role gets its own engraved-style
// SVG mark (no emoji), drawn on a 24×24 grid with a single 1.5 stroke so the
// whole set reads as one family of woodcut pictograms.

import { useEffect, useRef, useState } from "react";
import type { Camp } from "./game";
import { roleArt, roleArtSrcSet, roleArtThumb } from "./roleArt";

/**
 * Une image peinte du livre de contes, qui ne montre jamais ni icône
 * d'image cassée ni texte alternatif en pleine page si le fichier
 * échoue à charger (absent, corrompu, réseau coupé au premier
 * chargement) : elle s'efface en gardant exactement ses dimensions —
 * aucun saut de mise en page — et le fond ou le médaillon posé
 * derrière par l'appelant prend le relais. Le texte alternatif reste
 * dans l'arbre d'accessibilité (opacité, pas display:none) : un
 * lecteur d'écran garde la description publique du décor. Sur les
 * surfaces publiques, les appelants gardent des alt vides ou
 * génériques là où un rôle doit rester caché, comme avant.
 */
export function SafeImage({
  src,
  srcSet,
  sizes,
  alt,
  className = "",
  loading,
  fetchPriority,
}: {
  src: string;
  /** Variantes responsives optionnelles (décors plein cadre) : le
   *  navigateur choisit selon sizes et la densité de l'écran, src
   *  restant le repli pleine taille. L'échec se comporte comme avant. */
  srcSet?: string;
  sizes?: string;
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
  fetchPriority?: "high" | "low" | "auto";
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  // Une image déjà en échec dans le cache du navigateur peut ne
  // jamais redéclencher onError : on vérifie l'état réel au montage
  // et à chaque changement de source.
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) setFailedSrc(src);
  }, [src]);
  const failed = failedSrc === src;
  return (
    <img
      ref={imgRef}
      draggable={false}
      src={src}
      srcSet={srcSet}
      sizes={sizes}
      alt={alt}
      loading={loading}
      fetchPriority={fetchPriority}
      decoding="async"
      onError={() => setFailedSrc(src)}
      onLoad={() => setFailedSrc((prev) => (prev === src ? null : prev))}
      className={`${className}${failed ? " opacity-0" : ""}`}
    />
  );
}

type P = { d: string; fill?: boolean };

const PATHS: Record<string, P[]> = {
  // Crescent moon + star
  loup_garou: [
    { d: "M20 13.6A8.4 8.4 0 1 1 10.4 4a6.8 6.8 0 0 0 9.6 9.6Z" },
    { d: "M17.2 3.2l.85 1.95 1.95.85-1.95.85-.85 1.95-.85-1.95-1.95-.85 1.95-.85Z", fill: true },
  ],
  // Wolf face inside a full moon
  grand_mechant_loup: [
    { d: "M12 20.4a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.8Z" },
    { d: "M6.6 7.6 5.2 3.4l4.1 2M17.4 7.6l1.4-4.2-4.1 2" },
    { d: "M9.3 11.6h.01M14.7 11.6h.01", fill: true },
    { d: "M10.2 15.2c.6.5 1.2.7 1.8.7s1.2-.2 1.8-.7M12 15.9v1.3" },
  ],
  // Cottage
  villageois: [
    { d: "M4 11 12 4l8 7" },
    { d: "M6.2 9.6V20h11.6V9.6" },
    { d: "M10.3 20v-5.4h3.4V20" },
    { d: "M12 4v3" },
  ],
  // Eye
  voyante: [
    { d: "M2.6 12c2.4-5.3 5.7-7.4 9.4-7.4S19 6.7 21.4 12C19 17.3 15.7 19.4 12 19.4S5 17.3 2.6 12Z" },
    { d: "M12 15.1a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2Z" },
    { d: "M12 12h.01", fill: true },
  ],
  // Potion flask
  sorciere: [
    { d: "M10 3h4M10.8 3v5L6.4 15a3.4 3.4 0 0 0 3 5.4h5.2a3.4 3.4 0 0 0 3-5.4L13.2 8V3" },
    { d: "M7.8 14.6h8.4" },
    { d: "M10.6 17.4h.01M13.8 18.4h.01", fill: true },
  ],
  // Bow and arrow
  chasseur: [
    { d: "M7 3.2C4.2 7 4.2 17 7 20.8" },
    { d: "M7 3.2v17.6" },
    { d: "M6.8 12h11.4" },
    { d: "M15 8.8 18.4 12 15 15.2" },
    { d: "M6.8 12l-2-1.8M6.8 12l-2 1.8" },
  ],
  // Heart
  cupidon: [
    { d: "M12 20.2C6.2 15.8 3.6 12.5 3.6 9.2A4.4 4.4 0 0 1 12 6.7a4.4 4.4 0 0 1 8.4 2.5c0 3.3-2.6 6.6-8.4 11Z" },
    { d: "M15.8 3.4 20.6 8.2M20.6 4.6v3.6h-3.6" },
  ],
  // Little flower
  petite_fille: [
    { d: "M12 12.4a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z" },
    { d: "M12 7.4c-1-.9-1-2.6 0-3.6 1 1 1 2.7 0 3.6ZM13.9 8.6c1.3-.2 2.6.7 3 1.9-1.3.2-2.6-.7-3-1.9ZM13.4 11.6c1.2.6 1.7 2.2 1.4 3.5-1.3-.6-1.8-2.2-1.4-3.5ZM10.6 11.6c-.4 1.3.2 2.9 1.4 3.5-.3-1.3.2-2.9 1.4-3.5ZM10.1 8.6c-.4 1.2-1.7 2.1-3 1.9.4-1.2 1.7-2.1 3-1.9Z" },
    { d: "M12 15.4c0 2 .3 3.6 1 5.2M12 18.4c-1.6.2-2.8-.5-3.4-1.7 1.5-.2 2.7.4 3.4 1.7Z" },
  ],
  // Bandit mask
  voleur: [
    { d: "M3.4 8.6C3.4 7.3 4.4 6.4 5.8 6.4h12.4c1.4 0 2.4.9 2.4 2.2v1.8c0 2.9-3.7 4.3-8.6 4.3S3.4 13.3 3.4 10.4Z" },
    { d: "M8.3 9.4a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5ZM15.7 9.4a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" },
    { d: "M3.4 9.4 1.8 8M20.6 9.4l1.6-1.4" },
  ],
  // Shield (Salvateur — « garde » kept as the pre-rename alias)
  salvateur: [
    { d: "M12 3 19 5.4v5.4c0 4.9-2.9 8.1-7 10.2C7.9 18.9 5 15.7 5 10.8V5.4Z" },
    { d: "M12 7.4l1.1 2.3 2.5.3-1.8 1.8.4 2.5L12 13.1l-2.2 1.2.4-2.5-1.8-1.8 2.5-.3Z" },
  ],
  garde: [
    { d: "M12 3 19 5.4v5.4c0 4.9-2.9 8.1-7 10.2C7.9 18.9 5 15.7 5 10.8V5.4Z" },
    { d: "M12 7.4l1.1 2.3 2.5.3-1.8 1.8.4 2.5L12 13.1l-2.2 1.2.4-2.5-1.8-1.8 2.5-.3Z" },
  ],
  // Full moon with a falling drop of infection
  infect_pere_des_loups: [
    { d: "M12 15.4a6.4 6.4 0 1 0 0-12.8 6.4 6.4 0 0 0 0 12.8Z" },
    { d: "M8.9 6.6 7.4 4.6l3 1M15.1 6.6l1.5-2-3 1" },
    { d: "M12 16.8c1.2 1.5 1.9 2.6 1.9 3.5a1.9 1.9 0 1 1-3.8 0c0-.9.7-2 1.9-3.5Z" },
  ],
  // Pale full moon
  loup_blanc: [
    { d: "M12 20.6a8.6 8.6 0 1 0 0-17.2 8.6 8.6 0 0 0 0 17.2Z" },
    { d: "M7.4 8.2 6.2 4.8l3.4 1.6M16.6 8.2l1.2-3.4-3.4 1.6" },
    { d: "M9.5 12h.01M14.5 12h.01", fill: true },
    { d: "M10.4 15.6c.5.4 1 .6 1.6.6s1.1-.2 1.6-.6" },
  ],
  // Theatre mask
  comedien: [
    { d: "M4 5.4c5.3-1.7 10.7-1.7 16 0-.3 6.8-2.7 11.3-8 13.4C6.7 16.7 4.3 12.2 4 5.4Z" },
    { d: "M7.6 10.2c.8-.9 2-.9 2.8 0-.8.9-2 .9-2.8 0ZM13.6 10.2c.8-.9 2-.9 2.8 0-.8.9-2 .9-2.8 0Z" },
    { d: "M9.4 15.4c1.7.8 3.5.8 5.2 0" },
  ],
  // Raven in profile
  corbeau: [
    { d: "M15.4 4.2 20.8 6c-1.2.6-2 1.4-2.4 2.5" },
    { d: "M15.4 4.2c-3.9-.4-7.6 2.3-8.4 6.2L4 19.8c2.5-.6 4.3-1.7 5.6-3.4.7 1 1.9 1.6 3.2 1.6 3 0 5-2.4 5-5.4 0-3.4-1-6.6-2.4-8.4Z" },
    { d: "M13.4 8.2h.01", fill: true },
    { d: "M7.6 15.8 4.8 13.4M8.8 17.2l-2.4-2.8" },
  ],
  // Flame
  pyromane: [
    { d: "M12 21.4c-3.4 0-5.6-2.3-5.6-5.4 0-2.2 1.2-3.9 2.5-5.6.5 1 1.2 1.7 2.1 2.1-.3-2.9.8-5.9 3.4-8.2-.2 2.3.6 3.7 1.7 5.3 1 1.4 1.9 2.9 1.9 4.4 0 3.1-2.6 5.4-6 5.4Z" },
    { d: "M12 21.4c-1.5 0-2.6-1.1-2.6-2.6 0-1.3 1-2.3 2.6-3.9 1.6 1.6 2.6 2.6 2.6 3.9 0 1.5-1.1 2.6-2.6 2.6Z" },
  ],
  // Fool's cap with bells
  idiot: [
    { d: "M5 15.6c-.4-3.8.6-6.7 3-8.8.3 2.2 1.6 3.7 4 4.4 2.4-.7 3.7-2.2 4-4.4 2.4 2.1 3.4 5 3 8.8" },
    { d: "M4.6 15.6h14.8v2.6H4.6Z" },
    { d: "M5.2 5.2a1.5 1.5 0 1 0 .1 0ZM18.8 5.2a1.5 1.5 0 1 0 .1 0ZM12 3.4a1.5 1.5 0 1 0 .1 0", fill: false },
  ],
  // Bear face
  montreur_d_ours: [
    { d: "M6.8 7.4a2.6 2.6 0 1 0-.1-5.2 2.6 2.6 0 0 0 .1 5.2ZM17.2 7.4a2.6 2.6 0 1 0-.1-5.2 2.6 2.6 0 0 0 .1 5.2Z" },
    { d: "M12 20.8c-4 0-6.8-3-6.8-7.2 0-4 3-6.9 6.8-6.9s6.8 2.9 6.8 6.9c0 4.2-2.8 7.2-6.8 7.2Z" },
    { d: "M9.2 11.6h.01M14.8 11.6h.01", fill: true },
    { d: "M10.2 15.2h3.6L12 17.4Z" },
  ],
  // Gavel
  juge_begue: [
    { d: "M13.2 4.4 19.6 10.8M10.8 6.8l6.4 6.4M9.4 5.4l5-5M15.4 11.4l5-5" },
    { d: "m12.6 9.4-6.8 6.8M4 20.4l2.4-2.4" },
    { d: "M3.4 20.6h9" },
  ],
  // Two sisters, side by side
  deux_soeurs: [
    { d: "M7 10.4a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4ZM17 10.4a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4Z" },
    { d: "M2.8 20.4c.5-3.2 2-4.9 4.2-4.9s3.7 1.7 4.2 4.9M12.8 20.4c.5-3.2 2-4.9 4.2-4.9s3.7 1.7 4.2 4.9" },
  ],
  // Three brothers in a row
  trois_freres: [
    { d: "M5.2 9.6a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM12 9.6a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM18.8 9.6a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z" },
    { d: "M1.8 19.6c.4-2.6 1.6-4 3.4-4s3 1.4 3.4 4M8.6 19.6c.4-2.6 1.6-4 3.4-4s3 1.4 3.4 4M15.4 19.6c.4-2.6 1.6-4 3.4-4s3 1.4 3.4 4" },
  ],
  // Serving bell
  servante: [
    { d: "M12 6.2a7 7 0 0 1 7 7H5a7 7 0 0 1 7-7Z" },
    { d: "M12 6.2V4.4M10.4 4.4h3.2" },
    { d: "M3.4 16.8h17.2M5.4 20.4h13.2" },
  ],
  // Hooded eye of the sect
  sectaire: [
    { d: "M12 3.4 21 20H3Z" },
    { d: "M7.4 14.6c1.4-2.3 2.9-3.4 4.6-3.4s3.2 1.1 4.6 3.4c-1.4 2.3-2.9 3.4-4.6 3.4s-3.2-1.1-4.6-3.4Z" },
    { d: "M12 13.8a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2Z" },
  ],
  // Cottage with a certifying star
  villageois_villageois: [
    { d: "M3.4 11.4 9.4 5.4l6 5.4" },
    { d: "M5.4 9.8V20h8V9.8" },
    { d: "M8 20v-4.4h2.8V20" },
    { d: "M18.6 4.2l.7 1.6 1.7.2-1.2 1.2.3 1.7-1.5-.8-1.5.8.3-1.7-1.2-1.2 1.7-.2Z" },
  ],
  // Gypsy hand with moon and star
  gitane: [
    { d: "M7 20.6c-1.8-2.4-2.6-5-2.2-8 .2-1.7 1-3 2.2-3.9V6.2c0-1 .8-1.8 1.7-1.8.9 0 1.6.7 1.7 1.6l.4 3.4.6-4.2c.2-.9 1-1.5 1.9-1.4.9.1 1.5.9 1.4 1.8l-.3 3.2 1-2.6c.4-.9 1.4-1.3 2.2-.9.9.4 1.3 1.4.9 2.3l-1.8 4.6c-.9 3.2-2.6 5.7-5 7.4" },
    { d: "M18.8 3.4a3.4 3.4 0 1 0 2.4 5.8 4.2 4.2 0 0 1-2.4-5.8Z" },
  ],
  // Candle
  ancien: [
    { d: "M12 8.4c-1.3-1.3-1.1-3 .1-4.6 1.2 1.6 1.4 3.3.1 4.6Z" },
    { d: "M8.6 11.4h6.8M9.4 11.4V21h5.2v-9.6" },
    { d: "M12 8.6v2.8M6.8 21h10.4" },
  ],
  // Fox face
  renard: [
    { d: "M4.6 3.6 8.8 6 12 4.8 15.2 6l4.2-2.4-1 8.2c-.5 3.9-3 6.7-6.4 8.4-3.4-1.7-5.9-4.5-6.4-8.4Z" },
    { d: "M8.8 11.2h.01M15.2 11.2h.01", fill: true },
    { d: "M10.6 15.4h2.8L12 17.2Z" },
  ],
  // Leaf sprig
  enfant_sauvage: [
    { d: "M12 21.4c0-6 .1-12 .1-18" },
    { d: "M12.1 9.4C9.4 9.4 7.4 7.9 7.2 5.2c2.7.2 4.7 1.7 4.9 4.2ZM12.1 9.4c2.7 0 4.7-1.5 4.9-4.2-2.7.2-4.7 1.7-4.9 4.2ZM12.1 15c-2.7 0-4.7-1.5-4.9-4.2 2.7.2 4.7 1.7 4.9 4.2ZM12.1 15c2.7 0 4.7-1.5 4.9-4.2-2.7.2-4.7 1.7-4.9 4.2Z" },
  ],
  // Paw print
  chien_loup: [
    { d: "M12 15.2c2.2 0 4.3 1.8 4.3 3.6 0 1.2-1 2-2.4 1.9-.7 0-1.2-.2-1.9-.2s-1.2.2-1.9.2c-1.4.1-2.4-.7-2.4-1.9 0-1.8 2.1-3.6 4.3-3.6Z" },
    { d: "M5.9 9.4a1.6 1.9 0 1 0 .1 0ZM9.4 6.4a1.7 2 0 1 0 .1 0ZM14.6 6.4a1.7 2 0 1 0 .1 0ZM18.1 9.4a1.6 1.9 0 1 0 .1 0Z" },
  ],
  // Feather
  ange: [
    { d: "M19.4 4.2C13.6 5 7.6 10 5.9 16.8L4 20.2l3.4-1.9C14.2 16.6 19.2 10.4 19.4 4.2Z" },
    { d: "M5.9 16.8C8.8 12.8 12.4 9.4 16.8 6.8" },
    { d: "M6.6 6.2a3.4 1.4 0 1 0 .1 0", fill: false },
  ],
  // Music note (the flute's tune)
  joueur_de_flute: [
    { d: "M9.2 18.4V6l10-1.8v11.4" },
    { d: "M9.2 6l10-1.8" },
    { d: "M6.9 21a2.5 2 0 1 0 .1-4 2.5 2 0 0 0-.1 4ZM16.9 18.2a2.5 2 0 1 0 .1-4 2.5 2 0 0 0-.1 4Z" },
  ],
  // Sword
  chevalier: [
    { d: "M12 2.6 13.7 4.4v8.4h-3.4V4.4Z" },
    { d: "M6.4 15.4h11.2" },
    { d: "M12 15.4v3.4" },
    { d: "M12 20.6a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Z" },
  ],
  // Goat horns
  bouc_emissaire: [
    { d: "M8.2 10.2C5.6 8.6 4.9 5.4 6.2 2.8c.5 2.3 1.6 3.6 3.2 4.4M15.8 10.2c2.6-1.6 3.3-4.8 2-7.4-.5 2.3-1.6 3.6-3.2 4.4" },
    { d: "M8.2 9.6c0 4.4 1.5 7.7 3.8 9.6 2.3-1.9 3.8-5.2 3.8-9.6" },
    { d: "M8.2 10.4 5.4 9.2M15.8 10.4l2.8-1.2" },
    { d: "M9.9 13.6h.01M14.1 13.6h.01", fill: true },
    { d: "M12 18.4v2.2" },
  ],
};

export function RoleIcon({ roleId, size = 22 }: { roleId: string | null; size?: number }) {
  const paths = (roleId && PATHS[roleId]) || [
    { d: "M12 20.4a8.4 8.4 0 1 0 0-16.8 8.4 8.4 0 0 0 0 16.8Z" },
    { d: "M9.6 9.4A2.6 2.6 0 1 1 12 12.2v1.4M12 16.8h.01", fill: true },
  ];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {paths.map((p, i) =>
        p.fill ? (
          <path key={i} d={p.d} fill="currentColor" stroke="none" />
        ) : (
          <path key={i} d={p.d} />
        ),
      )}
    </svg>
  );
}

const CAMP_RING: Record<Camp, string> = {
  loups: "border-[#7c3a30] text-[#e8a49b] bg-[#2a1215]",
  village: "border-[#6d5c2e] text-[#e3c169] bg-[#241d0e]",
  solo: "border-[#584a7d] text-[#cdbcf2] bg-[#1d1733]",
};

const CAMP_RING_SELECTED: Record<Camp, string> = {
  loups: "border-[#c05a4a] text-[#ffd9d2] bg-[#4a1a16]",
  village: "border-[#e3c169] text-[#ffe9ad] bg-[#4a3810]",
  solo: "border-[#9a86d6] text-[#e9e1ff] bg-[#2e2352]",
};

/** Circular engraved medallion carrying a role's mark, ringed by its camp colour. */
export function RoleMedallion({
  roleId,
  camp,
  size = "md",
  selected,
  dimmed,
}: {
  roleId: string | null;
  camp: Camp;
  size?: "sm" | "md" | "lg";
  selected?: boolean;
  dimmed?: boolean;
}) {
  const dims = size === "lg" ? "h-14 w-14" : size === "sm" ? "h-8 w-8" : "h-11 w-11";
  const icon = size === "lg" ? 30 : size === "sm" ? 17 : 23;
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full border shadow-[inset_0_1px_0_rgba(236,225,198,0.12),inset_0_0_0_3px_rgba(8,7,22,0.45)] ${dims} ${
        selected ? CAMP_RING_SELECTED[camp] : CAMP_RING[camp]
      } ${dimmed ? "opacity-45 saturate-50" : ""}`}
    >
      <RoleIcon roleId={roleId} size={icon} />
    </span>
  );
}

const CAMP_FRAME: Record<Camp, string> = {
  loups: "border-[#7c3a30]",
  village: "border-[#6d5c2e]",
  solo: "border-[#584a7d]",
};

/**
 * The character's painted portrait, framed like a card from the tale book
 * (camp-coloured frame, aged-gold inner line). Falls back to the engraved
 * medallion when a role has no portrait. `size`: thumb (picker chips),
 * md (lists), lg (character sheets), xl (projection reveals).
 *
 * La variante chargée suit la taille d'affichage, jamais plus : thumb
 * (40 px) et md (56 px) prennent la vignette 192 px — encore plus de
 * trois fois leur taille, nette même sur écran dense, pour ~12 Ko au
 * lieu de ~71 Ko par portrait (la liste de composition en affiche 31) ;
 * lg (112–128 px) propose 192/512 en srcSet et le navigateur choisit
 * selon la densité ; xl (176 px, 240 sur TV — les révélations en
 * grand) garde la pleine taille seule.
 */
export function RolePortrait({
  roleId,
  camp,
  size = "md",
  dimmed,
  className = "",
}: {
  roleId: string | null;
  camp: Camp;
  size?: "thumb" | "md" | "lg" | "xl";
  dimmed?: boolean;
  className?: string;
}) {
  const full = roleArt(roleId);
  const art = size === "thumb" || size === "md" ? (roleArtThumb(roleId) ?? full) : full;
  const dims =
    size === "thumb"
      ? "h-10 w-10 rounded-[10px]"
      : size === "lg"
        ? "h-28 w-28 rounded-2xl sm:h-32 sm:w-32"
        : size === "xl"
          ? "h-44 w-44 rounded-2xl tv:h-60 tv:w-60"
          : "h-14 w-14 rounded-xl";
  if (!art) {
    return (
      <span className={`role-portrait inline-flex shrink-0 items-center justify-center ${dims} ${className}`}>
        <RoleMedallion roleId={roleId} camp={camp} size={size === "thumb" ? "sm" : "lg"} dimmed={dimmed} />
      </span>
    );
  }
  return (
    <span
      className={`role-portrait relative inline-block shrink-0 overflow-hidden border-2 bg-[#1d1836] shadow-[0_10px_24px_-10px_rgba(0,0,0,0.8),inset_0_0_0_2px_rgba(227,193,105,0.35)] ${dims} ${CAMP_FRAME[camp]} ${dimmed ? "opacity-45 saturate-50" : ""} ${className}`}
    >
      {/* Le médaillon gravé attend derrière le portrait : si l'image
          échoue à charger, il paraît à sa place, dans le même cadre. */}
      <span aria-hidden className="absolute inset-0 flex items-center justify-center">
        <RoleMedallion roleId={roleId} camp={camp} size={size === "thumb" ? "sm" : "lg"} dimmed={dimmed} />
      </span>
      <SafeImage
        src={art}
        srcSet={size === "lg" ? roleArtSrcSet(roleId) : undefined}
        sizes={size === "lg" ? "(min-width: 640px) 128px, 112px" : undefined}
        alt=""
        className="relative h-full w-full object-cover"
        loading="lazy"
      />
    </span>
  );
}

/** Hairline rule with a central diamond — the book's chapter ornament. */
export function OrnamentRule({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden className={`flex items-center gap-2.5 ${className}`}>
      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#c9a24b]/60 to-[#c9a24b]/60" />
      <span className="block h-[7px] w-[7px] rotate-45 border border-[#c9a24b] bg-[#c9a24b]/25" />
      <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#c9a24b]/60 to-[#c9a24b]/60" />
    </span>
  );
}

/** Small-caps camp tag, coloured by side. */
export function CampTag({ camp }: { camp: Camp }) {
  const styles =
    camp === "loups"
      ? "text-[#e8a49b]"
      : camp === "solo"
        ? "text-[#cdbcf2]"
        : "text-[#b7ac93]";
  return (
    <span className={`font-sc text-[11px] uppercase ${styles}`}>
      {camp === "loups" ? "Camp des loups" : camp === "solo" ? "Solitaire" : "Village"}
    </span>
  );
}
