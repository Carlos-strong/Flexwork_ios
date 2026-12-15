import type { MetadataRoute } from "next";

// sitemap.xml (audit 2026-12-15 : il répondait 404) : les pages publiques de la vitrine.
const BASE = (process.env.NEXT_PUBLIC_APP_URL ?? "https://jobkito.com").replace(/\/$/, "");

const PAGES: { path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" }[] = [
  { path: "/", priority: 1, changeFrequency: "daily" },
  { path: "/missions", priority: 0.8, changeFrequency: "daily" },
  { path: "/recherche", priority: 0.8, changeFrequency: "daily" },
  { path: "/comment-ca-marche", priority: 0.7, changeFrequency: "monthly" },
  { path: "/confiance", priority: 0.7, changeFrequency: "monthly" },
  { path: "/tarifs", priority: 0.7, changeFrequency: "monthly" },
  { path: "/faq", priority: 0.6, changeFrequency: "monthly" },
  { path: "/a-propos", priority: 0.5, changeFrequency: "monthly" },
  { path: "/contact", priority: 0.5, changeFrequency: "monthly" },
  { path: "/signup", priority: 0.5, changeFrequency: "monthly" },
  { path: "/cgu", priority: 0.3, changeFrequency: "monthly" },
  { path: "/confidentialite", priority: 0.3, changeFrequency: "monthly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return PAGES.map((p) => ({ url: `${BASE}${p.path}`, lastModified: now, changeFrequency: p.changeFrequency, priority: p.priority }));
}
