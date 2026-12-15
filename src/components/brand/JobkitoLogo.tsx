import Image from "next/image";

// Logo officiel Jobkito (fichiers dans public/brand, découpés depuis le logo fourni le
// 2026-12-15). « wordmark » : nom seul, pour les tailles réduites où le slogan serait
// illisible. « full » : avec le slogan « Plus vite ! Plus sûr ! ». Sur fond sombre, le bleu
// marine du logo ne se lit pas : `onDark` le pose sur une pastille blanche.
const FILES = {
  wordmark: { src: "/brand/jobkito-wordmark.png", width: 1224, height: 375 },
  full: { src: "/brand/jobkito-logo.png", width: 1232, height: 421 },
} as const;

export function JobkitoLogo({
  variant = "wordmark",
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
  const img = (
    <Image src={f.src} alt="Jobkito" width={f.width} height={f.height} priority={priority} className={`${className} w-auto`} />
  );
  return onDark ? <span className="inline-flex rounded-xl bg-white px-3 py-2">{img}</span> : img;
}
