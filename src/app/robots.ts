import type { MetadataRoute } from "next";

// robots.txt (audit 2026-12-15 : il répondait 404). Les espaces privés et techniques sont
// exclus de l'indexation ; leur protection réelle reste l'authentification, pas ce fichier.
const BASE = (process.env.NEXT_PUBLIC_APP_URL ?? "https://jobkito.com").replace(/\/$/, "");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin",
        "/backoffice",
        "/dashboard",
        "/client",
        "/kyc",
        "/profile",
        "/declarations",
        "/psp-sandbox",
        "/chronologie",
        "/verify-otp",
        "/bienvenue",
      ],
    },
    sitemap: `${BASE}/sitemap.xml`,
  };
}
