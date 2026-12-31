// Du devis au financement (2026-12-30) : le prestataire scinde ses jalons dans son offre, le client
// accepte le devis (seule confirmation de son choix), le contrat reprend le chiffrage sans délai par
// jalon, puis le client paie un jalon ou tous. Une seule page valide les livrables.
import { expect, test } from "@playwright/test";
import { createUser } from "./support/accounts";
import { login } from "./support/auth";
import { prisma } from "./support/db";

test("D-01 scinder dans l'offre, accepter le devis, financer tous les jalons, une seule page de validation", async ({ browser }, info) => {
  test.setTimeout(600_000);
  const shot = (name: string) => info.outputPath(`${name}.png`);
  const client = await createUser({ label: "djcli", firstname: "Rubens", lastname: "Florès" });
  const pro = await createUser({ label: "djpro", role: "artisan", firstname: "Kofi", lastname: "Mensah", payout: "verifie" });
  const ama = await createUser({ label: "djama", role: "artisan", firstname: "Ama", lastname: "Dossa" });
  const annonce = await prisma.mission.create({
    data: { clientId: client.id, titre: "Peinture de la maison", description: "Peinture complète, murs et plafonds.", domaine: "batiment", budget: 120_000, budgetType: "FIXED", currency: "XOF", delaiJours: 10, status: "publiee", dateExpiration: new Date(Date.now() + 7 * 86_400_000) },
  });
  await prisma.missionProposal.create({ data: { missionId: annonce.id, providerId: ama.id, montant: 130_000, status: "envoyee" } });

  const pp = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage();
  await login(pp, pro);
  await pp.goto(`/missions/${annonce.id}`);
  const desc = pp.getByLabel("Jalon 1 : description");
  await pp.getByRole("button", { name: "Candidater" }).click({ timeout: 60_000 });
  await desc.fill("Peinture");
  await pp.getByLabel(/Jalon 1 : prix unitaire/).fill("120000");
  await pp.getByRole("button", { name: "Scinder le jalon 1" }).click();
  await expect(pp.getByLabel(/Jalon 2 : prix unitaire/)).toHaveValue("60000");
  await pp.getByLabel("Jalon 2 : description").fill("Finitions");
  await pp.screenshot({ path: shot("1-offre"), fullPage: true });
  await pp.getByRole("button", { name: "Envoyer ma candidature" }).click();
  await expect.poll(() => prisma.missionProposal.count({ where: { missionId: annonce.id, providerId: pro.id } }), { timeout: 30_000 }).toBe(1);

  const cp = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  await login(cp, client);
  await cp.goto(`/missions/${annonce.id}/proposals`);
  const row = cp.getByRole("row", { name: /Kofi Mensah/ });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await expect(cp.getByRole("button", { name: /Choisir/ })).toHaveCount(0);
  await cp.screenshot({ path: shot("2-tableau") });
  await row.getByRole("button", { name: /^Voir (le devis|l'offre)$/ }).click();
  const accepter = cp.getByRole("button", { name: "Accepter le devis" });
  await expect(accepter).toBeEnabled();
  await cp.screenshot({ path: shot("3-devis") });
  await accepter.click();
  await expect.poll(() => prisma.mission.count({ where: { parentMissionId: annonce.id } }), { timeout: 30_000 }).toBe(1);
  const eng = await prisma.mission.findFirstOrThrow({ where: { parentMissionId: annonce.id } });
  await cp.waitForTimeout(1500);
  await cp.screenshot({ path: shot("4-accepte") });

  await cp.goto(`/missions/${eng.id}/contract`);
  await expect(cp.getByRole("columnheader", { name: /unité/i }).first()).toBeVisible({ timeout: 60_000 });
  await expect(cp.getByRole("columnheader", { name: /délai/i })).toHaveCount(0);
  await cp.locator("table").first().screenshot({ path: shot("5-contrat") });

  const contract = await prisma.prestationContract.findUniqueOrThrow({ where: { missionId: eng.id }, include: { jalons: true } });
  expect(contract.jalons).toHaveLength(2);
  await prisma.prestationContract.update({ where: { id: contract.id }, data: { clientSignedAt: new Date(), providerSignedAt: new Date() } });
  await prisma.mission.update({ where: { id: eng.id }, data: { status: "contrat_signe" } });

  // L'annonce pourvue ne montre plus son propre écran de validation : elle mène à l'engagement.
  await prisma.mission.update({ where: { id: annonce.id }, data: { status: "annonce_close" } });
  await cp.goto(`/missions/${annonce.id}`);
  await expect(cp).toHaveURL(new RegExp(`/missions/${eng.id}`), { timeout: 60_000 });
  const second = cp.getByRole("link", { name: "Financer ce jalon" }).first();
  await expect(second).toBeVisible({ timeout: 60_000 });
  // Étape de financement ouverte : les badges disent ce qu'on attend, plus « Contrat signé ».
  await expect(cp.getByText("Contrat signé", { exact: true })).toHaveCount(0);
  // Suivi du contrat, puis bandeau + tableau des étapes de chacun des deux jalons.
  await expect(cp.getByText("En attente de financement", { exact: true }).filter({ visible: true })).toHaveCount(5);
  await cp.screenshot({ path: shot("6-validation"), fullPage: true });
  await second.click();
  await expect(cp).toHaveURL(/\/escrow\?jalon=/, { timeout: 60_000 });
  await expect(cp.getByRole("button", { name: /Scinder/ })).toHaveCount(0);
  await expect(cp.locator("#funding-amount")).toHaveValue(/^60\s000$/);
  await cp.getByText("Tous les jalons (2)").click();
  await expect(cp.locator("#funding-amount")).toHaveValue(/^120\s000$/);
  await cp.screenshot({ path: shot("7-financement"), fullPage: true });
  await cp.locator("form").getByRole("button", { name: /Payer|Financer|séquestre/i }).last().click();
  await expect.poll(async () => (await prisma.jalon.findMany({ where: { contractId: contract.id } })).map((j) => j.status), { timeout: 30_000 }).toEqual(["fonds_sous_sequestre", "fonds_sous_sequestre"]);

  // Un seul jalon payé : l'autre ne passe pas « sous séquestre », ni côté client ni côté prestataire.
  await prisma.jalon.updateMany({ where: { contractId: contract.id, ordre: 2 }, data: { status: "en_attente" } });
  for (const [page, url] of [[cp, `/missions/${eng.id}`], [pp, `/missions/${eng.id}/deliverable`]] as const) {
    await page.goto(url);
    await expect(page.getByText("Fonds sous séquestre", { exact: true })).toHaveCount(1, { timeout: 60_000 });
    await expect(page.getByText("En attente de financement", { exact: true }).filter({ visible: true })).toHaveCount(2);
    await expect(page.getByText(/^(En attente des preuves|À soumettre)$/).filter({ visible: true })).toHaveCount(1);
  }
  await cp.screenshot({ path: shot("8-un-seul-paye"), fullPage: true });
  await pp.screenshot({ path: shot("9-prestataire"), fullPage: true });
});
