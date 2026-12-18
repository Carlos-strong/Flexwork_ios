import Image from "next/image";

// Logo officiel Jobkito (public/brand). « full » (par défaut) : avec le slogan
// « Plus vite ! Plus sûr ! ». « wordmark » : nom seul, en réserve pour les très petites tailles. Sur fond sombre, le bleu
// marine du logo ne se lit pas : `onDark` le pose sur une pastille blanche.
const FILES = {
  wordmark: { src: "/brand/jobkito-wordmark.png", width: 1224, height: 375 },
  full: { src: "/brand/jobkito-logo.png", width: 1210, height: 399 },
} as const;

export function JobkitoLogo({
  variant = "full",
  onDark = false,
  className = "h-8",
  priority = false,
}: {
  variant?: keyof typeof FILES;
  onDark?: boolean;
  className?: string;
  priority?: boolean;
}) {
  const f = FILES[variant];
  // `sizes` (2026-12-18) : sans lui, next/image servait la version 1920 px (66 Ko) d'un logo
  // affiché au plus à 56 px de haut, soit ~170 px de large — 256/384 px suffisent, même en 2x.
  const img = (
    <Image src={f.src} alt="Jobkito" width={f.width} height={f.height} priority={priority} sizes="180px" className={`${className} w-auto`} />
  );
  return onDark ? <span className="inline-flex rounded-xl bg-white px-3 py-2">{img}</span> : img;
}
