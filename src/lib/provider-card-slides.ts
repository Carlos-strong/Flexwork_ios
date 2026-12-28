// Photos de la carte prestataire (2026-12-28) — fichier PUR, utilisé par le serveur
// (src/lib/provider-card.ts) et testé seul.
//
// La carte n'affiche des diapos QUE si le prestataire a chargé lui-même des photos :
//   1. les photos de son portfolio (fichiers image, jamais le CV ni un PDF) ;
//   2. puis les photos de ses services publiés (Gig.imagePaths).
// Une diapo = une photo, montrée en entier. Sans photo : pas de zone d'images du tout — aucun
// visuel générique ne peut être pris pour une réalisation du prestataire.

export const PORTFOLIO_IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;
const PORTFOLIO_REL_PATH = /^portfolio\/[^/]+\/[^/]+$/;
export const MAX_CARD_PHOTOS = 9;

/**
 * Photos du portfolio affichables sur la carte : fichiers IMAGE téléversés, servis par
 * /api/profile/portfolio-image. Les liens externes ne sont pas repris : rien ne garantit qu'ils
 * mènent à une image, ni qu'elle reste en ligne.
 */
export function portfolioImageUrls(portfolioUrls: string[] | null | undefined): string[] {
  return (portfolioUrls ?? [])
    .filter((p) => PORTFOLIO_REL_PATH.test(p) && PORTFOLIO_IMAGE_EXT.test(p))
    .map((p) => `/api/profile/portfolio-image?p=${encodeURIComponent(p)}`);
}

/** Photos de la carte : portfolio d'abord, puis services publiés, 9 au plus, sans doublon. */
export function cardPhotos(portfolio: string[], services: string[]): string[] {
  return [...new Set([...portfolio, ...services])].slice(0, MAX_CARD_PHOTOS);
}
