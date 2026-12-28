import { ResponsiveTables } from "@/components/ResponsiveTables";
import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "@/components/providers";
import { UserIdentityProvider } from "@/components/user-identity";
import { auth } from "@/auth";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { getPublishedFrontendConfig, resolveMenu, resolveSetting } from "@/lib/frontend-config";
import SiteHeader from "@/components/SiteHeader";
import { CountryFlagPolyfill } from "@/components/CountryFlagPolyfill";
import { DemoActingBanner } from "@/components/DemoActingBanner";
import { prisma } from "@/lib/db";
import { personFullName } from "@/lib/person-name";

// Polices du modèle UI/UX « Marketplace Escrow » (2026-11-11) : IBM Plex Sans pour le texte,
// Sora pour les titres et les montants clés (classes .font-display / .font-fraunces, globals.css).
// Hébergées dans src/app/fonts (version variable, sous-ensemble latin) plutôt que via
// next/font/google : sous Turbopack, Next 14.2 ne résout pas l'URL Google d'IBM Plex Sans
// (« next/font/google queries have exactly one entry ») et toutes les pages répondaient 500.
// Bonus : le build ne dépend plus du réseau.
const body = localFont({
  src: "./fonts/ibm-plex-sans-latin.woff2",
  weight: "400 700",
  variable: "--font-body",
  display: "swap",
});

const display = localFont({
  src: "./fonts/sora-latin.woff2",
  weight: "400 800",
  variable: "--font-display",
  display: "swap",
});

// Titre et description viennent des réglages publiés (module « Référencement global » de
// /backoffice/content). `generateMetadata` remplace l'objet statique : c'est la seule façon, dans
// l'App Router, de composer des métadonnées à partir d'une lecture asynchrone.
//
// Le reste — manifeste, icônes, réglages d'application web — n'est PAS éditable : ce sont des
// fichiers servis par le déploiement, et une console qui prétendrait les changer ne pourrait
// pas tenir sa promesse.
export async function generateMetadata(): Promise<Metadata> {
  const config = await getPublishedFrontendConfig();
  return {
    title: resolveSetting(config, "seo.title"),
    description: resolveSetting(config, "seo.description"),
    manifest: "/manifest.json",
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "48x48" },
        { url: "/brand/icon-192.png", type: "image/png", sizes: "192x192" },
      ],
      apple: "/brand/apple-touch-icon.png",
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: resolveSetting(config, "site.name"),
    },
    other: {
      "mobile-web-app-capable": "yes",
    },
  };
}

export const viewport = {
  themeColor: "#4C1D95",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [session, config, locale, messages] = await Promise.all([
    auth(),
    getPublishedFrontendConfig(),
    getLocale(),
    getMessages(),
  ]);

  // Pilotage d'un compte démo par le superviseur (src/lib/demo-accounts.ts) : bandeau permanent.
  const actingAs = session?.user?.impersonatorId
    ? await prisma.user.findUnique({ where: { id: session.user.id }, select: { firstname: true, lastname: true, email: true } })
    : null;

  return (
    <html lang={locale}>
      <body className={`overflow-x-hidden ${body.variable} ${display.variable}`}>
        {actingAs && <DemoActingBanner name={personFullName(actingAs) || actingAs.email} />}
        <CountryFlagPolyfill />
        <ResponsiveTables />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <Providers session={session}>
            <UserIdentityProvider>
              {/* Barre de navigation globale, identique sur toutes les pages (sauf consoles
                  d'administration et écrans d'authentification — voir SiteHeader). */}
              <SiteHeader exploreLinks={resolveMenu(config, "header_explore")} />
              {children}
            </UserIdentityProvider>
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
