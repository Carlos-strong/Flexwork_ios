// Présentation d'une mission sous contrat (2026-12-31) : un en-tête (quoi, avec qui, argent), puis une
// ligne par jalon avec un seul statut et une seule action, historique replié. Client et prestataire.
import { expect, test, type Page } from "@playwright/test";
import { createUser } from "./support/accounts";
import { login } from "./support/auth";
import { signedFixedContract } from "./support/contracts";
import { prisma } from "./support/db";

const DESKTOP = { width: 1366, height: 900 };
const PHONE = { width: 390, height: 844 };
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const visible = (page: Page, text: string | RegExp) => page.getByText(text, typeof text === "string" ? { exact: true } : undefined).filter({ visible: true });
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("P-01 trois jalons : payé, à apprécier, à financer", async ({ browser }, info) => {
  test.setTimeout(300_000);
  const client = await createUser({ label: "prcli", firstname: "Rubens", lastname: "Florès" });
  const pro = await createUser({ label: "prpro", role: "artisan", firstname: "Kofi", lastname: "Mensah", payout: "verifie" });
  const { mission, contract } = await signedFixedContract(client.id, pro.id);
  await prisma.mission.update({
    where: { id: mission.id },
    data: { titre: "Rénovation complète de la maison familiale", ville: "Cotonou", quartier: "Fidjrossè", budget: 200_000, status: "livrable_soumis", startedAt: ago(6), startConfirmedAt: ago(6) },
  });
  await prisma.prestationContract.update({ where: { id: contract.id }, data: { termsSnapshot: { prix: 200_000, devise: "XOF", delaiJours: 20 } } });
  const jalon = (ordre: number, titre: string, montant: number, data: object) =>
    prisma.jalon.create({ data: { contractId: contract.id, ordre, titre, montant, ...data } });
  const j1 = await jalon(1, "Préparation des murs", 50_000, { status: "libere", declaredProgress: 100, observedProgress: 100, submittedAt: ago(5), clientValidatedAt: ago(4) });
  const j2 = await jalon(2, "Peinture du salon et des chambres", 100_000, { status: "livrable_soumis", declaredProgress: 60, submittedAt: ago(1) });
  await jalon(3, "Finitions", 50_000, {});
  const op = (jalonId: string, instructionType: "hold" | "release", amount: number) =>
    prisma.pspEscrowOperation.create({ data: { contractId: contract.id, jalonId, instructionType, amount, status: "confirmed", pspName: "psp-virtuelle", pspReference: `pr_${jalonId}_${instructionType}`, pspConfirmedAt: new Date() } });
  await op(j1.id, "hold", 50_000);
  await op(j1.id, "release", 50_000);
  await op(j2.id, "hold", 100_000);
  const proof = (jalonId: string, note: string, createdAt: Date, appreciation?: string) =>
    prisma.missionAttachment.create({ data: { missionId: mission.id, jalonId, uploaderId: pro.id, filePath: "", category: "other", note, createdAt, appreciation } });
  await proof(j1.id, "Murs poncés et enduits.", ago(5), "validee");
  await proof(j2.id, "Première couche du salon.", ago(1));
  await proof(j2.id, "Première couche des chambres.", ago(1));
  await prisma.progressCheckpoint.create({ data: { missionId: mission.id, jalonId: j1.id, progress: 100, validatedById: client.id, createdAt: ago(4) } });

  await Promise.all(
    ([["client", client, `/missions/${mission.id}`, "Kofi Mensah"], ["prestataire", pro, `/missions/${mission.id}/deliverable`, "Rubens Florès"]] as const).map(async ([role, user, url, other]) => {
      const page = await (await browser.newContext({ viewport: DESKTOP })).newPage();
      await login(page, user);
      await page.goto(url);
      const head = page.locator("header").filter({ has: page.getByRole("progressbar", { name: /Avancement/ }) });
      await expect(head.getByRole("heading", { name: "Rénovation complète de la maison familiale" })).toBeVisible({ timeout: 60_000 });
      await expect(head).toContainText(other);
      await expect(head).toContainText("Fidjrossè, Cotonou");
      await expect(head).toContainText(/Fin prévue le/);
      await expect(head).toContainText("25 % validé");
      await expect(head).toContainText(/Total 200\s000 XOF/);
      await expect(head).toContainText(/Séquestre 100\s000 XOF/);
      await expect(head).toContainText(/Versé 50\s000 XOF/);

      await expect(visible(page, "Payé")).toHaveCount(1);
      await expect(visible(page, "En attente de financement")).toHaveCount(1);
      await expect(visible(page, "Aucune preuve soumise")).toHaveCount(1);
      if (role === "client") {
        await expect(page.getByRole("button", { name: "Apprécier", exact: true })).toHaveCount(1);
        await expect(page.getByRole("link", { name: "Financer ce jalon" })).toHaveCount(1);
      } else {
        await expect(visible(page, "Réponse du client attendue")).toHaveCount(1);
        await expect(visible(page, "Paiement du client attendu")).toHaveCount(1);
      }
      await expect(page.locator("table")).toHaveCount(0);
      await page.screenshot({ path: info.outputPath(`${role}-ordinateur.png`), fullPage: true });

      // Un jalon déjà payé garde son historique.
      await page.getByRole("button", { name: "Afficher l'historique — Préparation des murs" }).filter({ visible: true }).click();
      await expect(visible(page, "01-V1")).toHaveCount(1);
      await page.screenshot({ path: info.outputPath(`${role}-historique.png`), fullPage: true });

      for (const [name, viewport] of [["telephone", PHONE], ["portable", { width: 1100, height: 800 }]] as const) {
        await page.setViewportSize(viewport);
        await page.reload();
        await expect(visible(page, "Finitions")).toBeVisible({ timeout: 60_000 });
        await expect(head).toContainText("25 % validé");
        expect(await noSideScroll(page)).toBe(true);
        await page.screenshot({ path: info.outputPath(`${role}-${name}.png`), fullPage: true });
      }
    })
  );
});

test("P-02 mission sans jalon : la même présentation, une seule ligne", async ({ browser }, info) => {
  test.setTimeout(300_000);
  const client = await createUser({ label: "pscli", firstname: "Rubens", lastname: "Florès" });
  const pro = await createUser({ label: "pspro", role: "artisan", firstname: "Kofi", lastname: "Mensah" });
  const { mission } = await signedFixedContract(client.id, pro.id);
  await Promise.all(
    ([["client", client, `/missions/${mission.id}`], ["prestataire", pro, `/missions/${mission.id}/deliverable`]] as const).map(async ([role, user, url]) => {
      const page = await (await browser.newContext({ viewport: DESKTOP })).newPage();
      await login(page, user);
      await page.goto(url);
      await expect(visible(page, "Livrable de la mission")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByRole("progressbar", { name: /Avancement/ })).toBeVisible();
      if (role === "client") await expect(page.getByRole("link", { name: "Financer la mission" }).first()).toBeVisible();
      else await expect(visible(page, "Paiement du client attendu")).toHaveCount(1);
      await page.screenshot({ path: info.outputPath(`${role}-sans-jalon.png`), fullPage: true });
    })
  );
});
