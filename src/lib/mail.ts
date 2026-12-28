import nodemailer from "nodemailer";
import { isDemoEmail } from "@/lib/demo-email";

// Envoi d'e-mails de notification (OTP par e-mail, mise en relation d'une mission) via
// Mailtrap. En "Sandbox" (MAILTRAP_MODE=sandbox, par défaut), rien ne part réellement vers
// une boîte destinataire — tout est capturé dans l'inbox de test Mailtrap, pratique en dev.
// En "send"/production, passer MAILTRAP_MODE=send avec les identifiants d'un compte Sending
// Mailtrap (host live.smtp.mailtrap.io) pour une livraison réelle.
let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;

function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.MAILTRAP_HOST ?? "localhost";
  const port = Number(process.env.MAILTRAP_PORT ?? 1025);
  const user = process.env.MAILTRAP_USER || undefined;
  const pass = process.env.MAILTRAP_PASS || undefined;

  // Mailpit (localhost:1025) n'a pas d'auth — si user/pass absents, on n'en met pas.
  const auth = user && pass ? { user, pass } : undefined;

  transporter = nodemailer.createTransport({ host, port, auth, secure: false });
  return transporter;
}

export type MailParams = { to: string; subject: string; text: string; html?: string };

/**
 * Remet l'e-mail au serveur SMTP, et LÈVE en cas d'échec — c'est ce que la boîte d'envoi
 * (src/lib/mail-queue.ts) attend pour programmer une reprise. Les appelants directs passent par
 * `sendMail`, qui absorbe l'erreur.
 */
/**
 * Boîte qui reçoit les e-mails des comptes de démonstration (2026-12-28), lue dans
 * DEMO_MAIL_REDIRECT_TO — jamais écrite dans le code. Absente ou invalide : e-mails écartés.
 */
export function demoMailRedirect(): string | null {
  const to = process.env.DEMO_MAIL_REDIRECT_TO?.trim();
  return to && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) ? to : null;
}

/** E-mail d'un compte démo réécrit vers la boîte de l'équipe, destinataire d'origine en clair. */
export function redirectDemoMail(params: MailParams, to: string): MailParams {
  const note = `[Compte démo] Message destiné à ${params.to}`;
  return {
    to,
    subject: `[Démo → ${params.to}] ${params.subject}`,
    text: `${note}\n\n${params.text ?? ""}`,
    html: params.html
      ? `<p style="margin:0 0 16px;padding:8px 12px;background:#F0EAFF;color:#4C1D95;border-radius:8px;font:13px sans-serif">${note.replace(/</g, "&lt;")}</p>${params.html}`
      : undefined,
  };
}

export async function deliverMail(params: MailParams): Promise<void> {
  // Comptes de démonstration (2026-12-28) : leur adresse n'existe pas. L'e-mail part vers la
  // boîte de l'équipe (DEMO_MAIL_REDIRECT_TO), qui pilote ces comptes ; sans elle, il est
  // écarté sans erreur, pour ne pas encombrer la boîte d'envoi de reprises vouées à l'échec.
  if (isDemoEmail(params.to)) {
    const redirect = demoMailRedirect();
    if (!redirect) {
      console.log(`[mail] compte démo, e-mail non envoyé : to=${params.to} subject="${params.subject}"`);
      return;
    }
    params = redirectDemoMail(params, redirect);
  }
  await getTransporter().sendMail({
    from: process.env.MAIL_FROM ?? "Jobkito <noreply@jobkito.com>",
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
}

export async function sendMail(params: MailParams) {
  try {
    await deliverMail(params);
    return { delivered: true as const };
  } catch (err: any) {
    console.error(`[MAIL ERROR] ${err.message || err}`);
    console.log(`[MAIL FALLBACK — OTP] to=${params.to} subject="${params.subject}" code visible in OTP STUB log above`);
    return { delivered: false as const };
  }
}
