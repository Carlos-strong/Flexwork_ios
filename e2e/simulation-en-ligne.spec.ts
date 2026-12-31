// Paiements simulés sur le site EN LIGNE (2026-12-31, src/lib/payment-simulation.ts). Se joue contre
// une version de production déjà lancée sur le port 3100 avec son worker, d'où la variable :
//   NEXT_PUBLIC_PAYMENT_SIMULATION=true npm run build && npm run start -- -p 3100   (+ npm run worker)
//   E2E_SIMULATION=1 npx playwright test simulation-en-ligne
import { expect, test } from "@playwright/test";
import { createUser } from "./support/accounts";
import { login } from "./support/auth";
import { signedFixedContract } from "./support/contracts";
import { prisma } from "./support/db";
import { emitScopedRelease } from "../src/lib/escrow";

test.skip(!process.env.E2E_SIMULATION, "demande une version de production avec la simulation activée");

test("S-01 démo : refus, paiement, versement ; console réservée à l'administration", async ({ browser }, info) => {
  test.setTimeout(240_000);
  process.env.QUEUE_MODE = "worker"; // le versement est laissé au worker, comme en ligne
  process.env.NEXT_PUBLIC_APP_ENV = "development"; // ce processus-ci crée une opération simulée
  const client = await createUser({ label: "simcli", firstname: "Rubens", lastname: "Florès" });
  const pro = await createUser({ label: "simpro", role: "artisan", firstname: "Kofi", lastname: "Mensah", payout: "verifie" });
  const admin = await createUser({ label: "simadm", adminRole: "superviseur" });
  await prisma.user.updateMany({ where: { id: { in: [client.id, pro.id] } }, data: { isDemo: true } });
  const { mission, contract } = await signedFixedContract(client.id, pro.id);

  const cp = await (await browser.newContext({ viewport: { width: 1200, height: 1500 } })).newPage();
  await login(cp, client);
  await cp.goto(`/missions/${mission.id}/escrow`);
  const issue = cp.getByLabel("Réponse de l'opérateur à simuler");
  const payer = cp.getByRole("button", { name: /^Payer/ });
  await issue.selectOption("refused");
  await payer.click();
  await expect(cp.getByRole("alert").filter({ hasText: "Paiement refusé" })).toBeVisible();
  await cp.screenshot({ path: info.outputPath("refus.png") });
  await issue.selectOption("accepted");
  await payer.click();
  await expect.poll(async () => (await prisma.mission.findUniqueOrThrow({ where: { id: mission.id } })).status, { timeout: 20_000 }).toBe("fonds_sous_sequestre");
  await cp.screenshot({ path: info.outputPath("paye.png") });

  const release = await emitScopedRelease({ contractId: contract.id, jalonId: null, currency: "XOF", plafond: 120_000, targetCumulative: 120_000 });
  if (!release.ok) throw new Error(release.reason);
  await expect.poll(async () => (await prisma.pspEscrowOperation.findUniqueOrThrow({ where: { id: release.operation.id } })).status, { timeout: 20_000 }).toBe("confirmed");

  await cp.goto("/psp-sandbox");
  await expect(cp.getByText("Console PSP indisponible")).toBeVisible();
  const ap = await (await browser.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  await login(ap, admin);
  await ap.goto("/admin/paiements");
  await ap.getByRole("link", { name: "Paiements simulés" }).click();
  await expect(ap.getByText("Site en test")).toBeVisible();
  await ap.screenshot({ path: info.outputPath("console.png") });
});

test("S-02 compte réel : aucune simulation proposée, aucun financement", async ({ browser }, info) => {
  const client = await createUser({ label: "simreel" });
  const pro = await createUser({ label: "simreelpro", role: "artisan", payout: "verifie" });
  const { mission, contract } = await signedFixedContract(client.id, pro.id);
  const cp = await (await browser.newContext({ viewport: { width: 1200, height: 1300 } })).newPage();
  await login(cp, client);
  await cp.goto(`/missions/${mission.id}/escrow`);
  await expect(cp.getByRole("button", { name: /^Payer/ })).toBeEnabled();
  await expect(cp.getByText("Mode test")).toHaveCount(0);
  await cp.getByRole("button", { name: /^Payer/ }).click();
  await expect(cp.getByText(/pas encore activé/)).toBeVisible();
  await cp.screenshot({ path: info.outputPath("reel.png") });
  expect(await prisma.pspEscrowOperation.count({ where: { contractId: contract.id } })).toBe(0);
});
