// Faute de frappe dans le domaine d'une adresse e-mail (2026-12-18) : « gmial.com »,
// « yahoo.fe », « hotmail.con ». C'est la première cause d'un code de vérification qui
// n'arrive jamais. On PROPOSE la correction (« Vouliez-vous dire … ? »), on ne l'impose
// jamais : un domaine voisin d'un domaine connu peut être parfaitement réel.

const COMMON_DOMAINS = [
  "gmail.com",
  "yahoo.com",
  "yahoo.fr",
  "hotmail.com",
  "hotmail.fr",
  "outlook.com",
  "outlook.fr",
  "live.com",
  "live.fr",
  "icloud.com",
  "aol.com",
  "orange.fr",
  "protonmail.com",
  "proton.me",
  "gmx.fr",
];

// Extensions qui, derrière le nom d'un grand fournisseur, sont presque toujours une faute :
// « gmail.co », « yahoo.cm », « hotmail.con ».
const TLD_TYPOS = new Set(["con", "cmo", "comm", "cm", "co", "om", "vom", "xom", "cpm", "fe", "ft", "gr", "frr"]);

const PROVIDER_NAMES = new Set(COMMON_DOMAINS.map((d) => d.split(".")[0]));

/** Distance d'édition avec transposition de deux lettres voisines (« gmial » → « gmail » = 1). */
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** Adresse corrigée à proposer, ou `null` quand rien ne ressemble à une faute de frappe. */
export function suggestEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).replace(/\.+$/, "");
  if (!domain.includes(".") || COMMON_DOMAINS.includes(domain)) return null;

  // Nom exact d'un fournisseur avec une AUTRE extension réelle (yahoo.be, outlook.de) : légitime.
  const [name, ...rest] = domain.split(".");
  const tld = rest.join(".");
  if (PROVIDER_NAMES.has(name) && !TLD_TYPOS.has(tld)) return null;

  let best: string | null = null;
  let bestDistance = Infinity;
  for (const candidate of COMMON_DOMAINS) {
    const distance = editDistance(domain, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  // Seuil serré : au-delà, on proposerait gmail.com à des domaines d'entreprise réels.
  const limit = domain.length >= 8 ? 2 : 1;
  return best && bestDistance > 0 && bestDistance <= limit ? `${local}@${best}` : null;
}
