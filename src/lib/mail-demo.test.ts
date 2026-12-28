import { afterEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn().mockResolvedValue({});
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

import { deliverMail, demoMailRedirect } from "@/lib/mail";

afterEach(() => {
  sendMail.mockClear();
  delete process.env.DEMO_MAIL_REDIRECT_TO;
});

const demo = { to: "awa.kone@demo.jobkito.local", subject: "Nouvelle mission", text: "Bonjour", html: "<p>Bonjour</p>" };

describe("e-mails des comptes de démonstration", () => {
  it("sans boîte configurée : écartés", async () => {
    await deliverMail(demo);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("boîte configurée : renvoyés vers elle, destinataire d'origine en clair", async () => {
    process.env.DEMO_MAIL_REDIRECT_TO = "equipe@exemple.test";
    await deliverMail(demo);
    const sent = sendMail.mock.calls[0][0];
    expect(sent.to).toBe("equipe@exemple.test");
    expect(sent.subject).toBe("[Démo → awa.kone@demo.jobkito.local] Nouvelle mission");
    expect(sent.text).toContain("awa.kone@demo.jobkito.local");
    expect(sent.html).toContain("<p>Bonjour</p>");
  });

  it("adresse invalide ignorée ; un vrai compte n'est jamais réécrit", async () => {
    process.env.DEMO_MAIL_REDIRECT_TO = "pas-une-adresse";
    expect(demoMailRedirect()).toBeNull();
    process.env.DEMO_MAIL_REDIRECT_TO = "equipe@exemple.test";
    await deliverMail({ ...demo, to: "client@reel.test" });
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: "client@reel.test", subject: "Nouvelle mission" });
  });
});
