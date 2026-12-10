"use client";

import { useEffect } from "react";
import { polyfillCountryFlagEmojis } from "country-flag-emoji-polyfill";

// Les drapeaux (src/lib/country-flag.ts) sont des émojis. Chrome et Edge sous Windows ne savent
// pas les dessiner et affichent les deux lettres du pays (« BJ »). Ce composant charge alors une
// police qui ne contient que les drapeaux, servie depuis /public/fonts (pas de CDN externe).
// Sur Mac, iOS, Android et Firefox, les drapeaux natifs sont déjà affichés : rien n'est chargé.
// Le nom de police doit rester celui placé en tête des font-family (globals.css, tailwind.config.ts).
let applied = false;

export function CountryFlagPolyfill() {
  useEffect(() => {
    // Une seule injection, même quand React exécute l'effet deux fois (StrictMode en dev).
    if (applied) return;
    applied = true;
    polyfillCountryFlagEmojis("Twemoji Country Flags", "/fonts/TwemojiCountryFlags.woff2");
  }, []);
  return null;
}
