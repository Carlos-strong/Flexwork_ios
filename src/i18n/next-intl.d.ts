import type fr from "./messages/fr.json";
import type { Locale } from "./config";

// Clés de traduction typées d'après le catalogue français (la référence) : une clé mal
// orthographiée dans t("…") est une erreur de compilation, pas un texte manquant à l'écran.
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof fr;
  }
}
