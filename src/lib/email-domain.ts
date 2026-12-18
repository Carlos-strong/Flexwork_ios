import { Resolver } from "node:dns/promises";

// Le domaine d'une adresse e-mail reçoit-il du courrier ? (2026-12-18)
//
// Vérifié par le DNS (enregistrements MX, à défaut A/AAAA — RFC 5321 §5.1). Cela écarte les
// domaines qui n'existent pas (« gmail.cm », une entreprise mal orthographiée) AVANT de créer
// un compte dont le code de vérification ne pourrait jamais arriver.
//
// Ce que cela ne fait PAS : dire si la BOÎTE existe. Interroger le serveur de messagerie
// (RCPT TO) n'est pas fiable — Gmail, Yahoo et Outlook acceptent ou refusent sans rapport avec
// la réalité — et dégrade la réputation d'envoi du serveur. La preuve de la boîte reste le
// code reçu ; une adresse erronée se corrige sur /verify-otp.
//
// En cas de doute (DNS lent, en panne), on LAISSE PASSER : une panne de résolution ne doit
// jamais empêcher quelqu'un de s'inscrire.
//
// `EMAIL_DOMAIN_CHECK=off` désactive le contrôle (tests de bout en bout : domaines `.test`).

export type MailDomainStatus = "ok" | "no_mail" | "unknown";

const NOT_FOUND = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);

function codeOf(err: unknown): string | undefined {
  return typeof err === "object" && err && "code" in err ? String((err as { code: unknown }).code) : undefined;
}

export async function checkMailDomain(email: string, resolver: Pick<Resolver, "resolveMx" | "resolve4" | "resolve6"> = new Resolver({ timeout: 2500, tries: 2 })): Promise<MailDomainStatus> {
  if (process.env.EMAIL_DOMAIN_CHECK === "off") return "unknown";
  const domain = email.slice(email.lastIndexOf("@") + 1).trim().toLowerCase().replace(/\.+$/, "");
  if (!domain || !domain.includes(".")) return "no_mail";

  try {
    const mx = await resolver.resolveMx(domain);
    // « MX 0 . » (RFC 7505) : le domaine déclare explicitement ne recevoir aucun courrier.
    const real = mx.filter((r) => r.exchange && r.exchange !== ".");
    return real.length > 0 ? "ok" : "no_mail";
  } catch (err) {
    const code = codeOf(err);
    if (!code || !NOT_FOUND.has(code)) return "unknown";
    if (code === "ENOTFOUND" || code === "NXDOMAIN") return "no_mail";
  }

  // Domaine existant sans MX : le courrier va à son adresse IP, s'il en a une.
  for (const lookup of [resolver.resolve4.bind(resolver), resolver.resolve6.bind(resolver)]) {
    try {
      if ((await lookup(domain)).length > 0) return "ok";
    } catch (err) {
      const code = codeOf(err);
      if (!code || !NOT_FOUND.has(code)) return "unknown";
    }
  }
  return "no_mail";
}
