// Polices du livre de contes, auto-hébergées (woff2, sous-ensembles
// latins, licence OFL) : la typographie ne doit jamais dépendre d'un
// réseau. Les faces sont déclarées ici, depuis le JS, et non dans
// theme.css : référencées en url() depuis le CSS, Bun les inlinait
// en base64 dans la feuille de style (~385 Kio), téléchargées et
// parsées à chaque ouverture même sur un écran qui n'en utilise que
// deux ou trois, et le CSS ne pouvait pas être mis en cache sans
// elles. Importées comme des assets (comme les portraits .jpg, les
// sons .mp3 et les modèles .glb), elles partent en fichiers séparés
// et le navigateur ne télécharge que les faces réellement utilisées
// par l'écran affiché (font-display: swap, comme avant).
// Importé tôt dans main.tsx, avant le premier rendu : aucun texte
// n'est peint avant que les faces soient déclarées.

import imFell400 from "./assets/fonts/im-fell-english-400.woff2";
import imFell400Italic from "./assets/fonts/im-fell-english-400-italic.woff2";
import imFellSc400 from "./assets/fonts/im-fell-english-sc-400.woff2";
import spectral400 from "./assets/fonts/spectral-400.woff2";
import spectral500 from "./assets/fonts/spectral-500.woff2";
import spectral600 from "./assets/fonts/spectral-600.woff2";
import spectral400Italic from "./assets/fonts/spectral-400-italic.woff2";
import spectral500Italic from "./assets/fonts/spectral-500-italic.woff2";

interface FontFaceDecl {
  family: string;
  url: string;
  weight: number;
  style: "normal" | "italic";
}

const FACES: FontFaceDecl[] = [
  { family: "IM Fell English", url: imFell400, weight: 400, style: "normal" },
  { family: "IM Fell English", url: imFell400Italic, weight: 400, style: "italic" },
  { family: "IM Fell English SC", url: imFellSc400, weight: 400, style: "normal" },
  { family: "Spectral", url: spectral400, weight: 400, style: "normal" },
  { family: "Spectral", url: spectral500, weight: 500, style: "normal" },
  { family: "Spectral", url: spectral600, weight: 600, style: "normal" },
  { family: "Spectral", url: spectral400Italic, weight: 400, style: "italic" },
  { family: "Spectral", url: spectral500Italic, weight: 500, style: "italic" },
];

const style = document.createElement("style");
style.textContent = FACES.map(
  (face) => `@font-face {
  font-family: "${face.family}";
  src: url("${face.url}") format("woff2");
  font-weight: ${face.weight};
  font-style: ${face.style};
  font-display: swap;
}`,
).join("\n");
document.head.appendChild(style);

// Impression des pages de référence (Texte du narrateur, Règles,
// Personnages) : le papier déplie toutes les cartes, y compris
// celles jamais ouvertes à l'écran, dont les faces (italiques,
// petites capitales…) n'ont peut-être pas encore été téléchargées.
// Au moment d'imprimer, on demande explicitement les huit faces :
// l'aperçu d'impression se repeint dès qu'elles arrivent, au lieu
// de partir en police de repli. Hors impression, rien n'est
// préchargé : chaque écran ne paie que ses propres faces.
window.addEventListener("beforeprint", () => {
  for (const face of FACES) {
    void document.fonts.load(
      `${face.style === "italic" ? "italic " : ""}${face.weight} 16px "${face.family}"`,
    );
  }
});
