// Réserve et désistement (2026-11-11) — src/lib/engagement-withdrawal.ts, src/lib/mission-expiry.ts.
// Les favoris (candidats shortlistés) survivent à la clôture de l'annonce et forment la réserve ;
// un prestataire retenu qui se désiste (ou que le client retire) libère sa place, que le client
// pourvoit depuis la réserve sans republier ; la réserve est libérée à son expiration.
import { expect, test } from "@playwright/test";
import { createUser } from "./support/accounts";
import { login } from "./support/auth";
import { prisma } from "./support/db";
import { signedFixedContract } from "./support/contracts";
import { applyTo } from "./support/missions";
import { closeExpiredAnnonces, releaseReserves } from "../src/lib/scheduled-tasks";

const DAY = 86_400_000;

test.describe("R — réserve et désistement", () => {
  test("R-01 désistement, remplacement depuis la réserve sans republier, retrait par le client, expiration", async ({ browser }) => {
  test.setTimeout(600_000);
  const client = await createUser({ label: "resclient", firstname: "Rubens", lastname: "Florès" });
  const cp = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage();
  await login(cp, client);
  const res = await cp.request.post("/api/missions", { data: { titre: "Climatisation de ma maison", description: "Installation de trois climatiseurs split dans la maison, pose et mise en service.", domaine: "batiment", mode: "presentiel", budgetType: "FIXED", budget: 300_000, currency: "XOF", delaiJours: 10, professionalType: "ARTISAN", maxCandidatures: 1, status: "publiee" } });
  const body = await res.json();
  const annonceId = body.id ?? body.mission?.id;
  const people: Record<string, { userId: string; pid: string; email: string }> = {};
  for (const [fn, ln] of [["Kofi", "Mensah"], ["Ama", "Dossa"], ["Yao", "Agbo"], ["Awa", "Sossou"]] as const) {
    const u = await createUser({ label: `res${ln.toLowerCase()}`, role: "artisan", firstname: fn, lastname: ln });
    const pp = await (await browser.newContext()).newPage();
    await login(pp, u);
    people[fn] = { userId: u.id, email: u.email, pid: await applyTo(pp, annonceId, 280_000) };
    await pp.context().close();
  }
  // Favoris : Ama et Yao ; Kofi retenu
  for (const fn of ["Ama", "Yao"]) {
    expect((await cp.request.post(`/api/missions/${annonceId}/proposals/${people[fn].pid}/shortlist`, { data: { shortlisted: true } })).ok()).toBe(true);
  }
  expect((await cp.request.post(`/api/missions/${annonceId}/proposals/${people.Kofi.pid}/accept`)).ok()).toBe(true);
  const eng1 = await prisma.mission.findFirstOrThrow({ where: { parentMissionId: annonceId } });

  // Place pourvue : les favoris choisis d'abord, puis Awa, ajoutée d'office
  await prisma.mission.update({ where: { id: annonceId }, data: { dateExpiration: new Date(Date.now() - 1000) } });
  await closeExpiredAnnonces();
  const st = async (fn: string) => (await prisma.missionProposal.findUniqueOrThrow({ where: { id: people[fn].pid } })).status;
  expect(await st("Ama")).toBe("preselectionnee");
  expect(await st("Yao")).toBe("preselectionnee");
  expect(await st("Awa")).toBe("preselectionnee");

  // Kofi se désiste
  const kp = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  const kofi = await prisma.user.findUniqueOrThrow({ where: { id: people.Kofi.userId } });
  await login(kp, { id: kofi.id, email: kofi.email, tel: kofi.tel ?? "" });
  await kp.goto(`/missions/${eng1.id}/proposals`);
  await kp.getByRole("button", { name: "Me désister de cette mission" }).click();
  await kp.getByLabel(/Motif de votre désistement/).fill("Indisponible pour raisons familiales");
  await kp.getByRole("dialog").getByRole("button", { name: "Confirmer le désistement" }).click();
  await expect.poll(async () => (await prisma.mission.findUniqueOrThrow({ where: { id: eng1.id } })).status, { timeout: 30_000 }).toBe("annulee");
  expect((await prisma.mission.findUniqueOrThrow({ where: { id: eng1.id } })).annuleePar).toBe("prestataire");
  expect(await st("Kofi")).toBe("annulee_definitive");

  // Client : Ama en réserve, la retenir
  await cp.goto(`/missions/${annonceId}/proposals`);
  // Vue « Cartes » (le tableau est la vue par défaut depuis 2026-11-24) — mémorisée ensuite.
  await cp.getByRole("button", { name: "Cartes" }).click();
  const carte = (name: string) => cp.locator("article", { has: cp.getByRole("heading", { name }) });
  await expect(carte("Ama Dossa").getByText("En réserve n°1", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(cp.getByText(/(Votre réserve reste disponible jusqu'au|restent repêchables dans vos favoris)/)).toBeVisible();
  // Filtre « Favoris » : les trois candidats de la réserve.
  await expect(carte("Awa Sossou").getByText("En réserve n°3", { exact: true })).toBeVisible();
  await cp.getByRole("button", { name: "⭐ Favoris (3)" }).click();
  await expect(cp.locator("article")).toHaveCount(3);
  await cp.getByRole("button", { name: /^Toutes/ }).click();
  // Accepter le devis vaut choix du prestataire (2026-12-30) : plus de bouton « Choisir ».
  await expect(cp.getByRole("button", { name: /Choisir/ })).toHaveCount(0);
  await carte("Ama Dossa").getByRole("button", { name: /^Voir (le devis|l'offre)$/ }).click();
  await cp.getByRole("button", { name: "Accepter le devis" }).click();
  await expect.poll(() => st("Ama"), { timeout: 30_000 }).toBe("acceptee");
  const eng2 = await prisma.mission.findFirstOrThrow({ where: { parentMissionId: annonceId, status: { not: "annulee" } } });
  expect(eng2.id).not.toBe(eng1.id);
  expect(await st("Ama")).toBe("acceptee");

  // Le client retire Ama
  await cp.goto(`/missions/${annonceId}/proposals`);
  await carte("Ama Dossa").getByRole("button", { name: "Changer ce prestataire" }).click();
  await cp.getByLabel(/Pourquoi changer Ama Dossa/).fill("Ne répond plus depuis 5 jours");
  await cp.getByRole("button", { name: "Confirmer le changement" }).click();
  await expect.poll(async () => (await prisma.mission.findUniqueOrThrow({ where: { id: eng2.id } })).status, { timeout: 30_000 }).toBe("annulee");
  expect((await prisma.mission.findUniqueOrThrow({ where: { id: eng2.id } })).annuleePar).toBe("client");

  // Réserve expirée : Yao libéré
  await prisma.mission.update({ where: { id: annonceId }, data: { dateExpiration: new Date(Date.now() - 31 * DAY) } });
  const { released } = await releaseReserves();
  expect(released).toBeGreaterThanOrEqual(1);
  expect(await st("Yao")).toBe("refusee");
});

  test("R-05 financement confirmé : les non-retenus quittent la liste et restent dans Favoris", async ({ browser }, info) => {
    test.setTimeout(300_000);
    const client = await createUser({ label: "favcli", firstname: "Rubens", lastname: "Florès" });
    const mk = (label: string, firstname: string, lastname: string) => createUser({ label, role: "artisan", firstname, lastname });
    const [kofi, ama, yao] = [await mk("favkofi", "Kofi", "Mensah"), await mk("favama", "Ama", "Dossa"), await mk("favyao", "Yao", "Agbo")];
    const base = { clientId: client.id, titre: "Peinture de la clôture", description: "Peinture de la clôture extérieure.", domaine: "batiment", budget: 120_000, budgetType: "FIXED", currency: "XOF", delaiJours: 5 };
    const annonce = await prisma.mission.create({ data: { ...base, status: "annonce_close", maxCandidatures: 1, dateExpiration: new Date() } });
    const eng = await prisma.mission.create({ data: { ...base, status: "contrat_signe", parentMissionId: annonce.id } });
    await prisma.missionProposal.create({ data: { missionId: eng.id, providerId: kofi.id, montant: 110_000, status: "acceptee" } });
    for (const u of [ama, yao]) await prisma.missionProposal.create({ data: { missionId: annonce.id, providerId: u.id, montant: 100_000, status: "preselectionnee" } });

    const cp = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
    await login(cp, client);
    const url = `/missions/${annonce.id}/proposals`;
    await cp.goto(url);
    await expect(cp.getByRole("button", { name: "Toutes (3)" })).toBeVisible({ timeout: 60_000 });
    await prisma.mission.update({ where: { id: eng.id }, data: { status: "fonds_sous_sequestre" } });
    await cp.goto(url);
    await expect(cp.getByRole("button", { name: "Toutes (1)" })).toBeVisible({ timeout: 60_000 });
    await expect(cp.getByRole("button", { name: "⭐ Favoris (2)" })).toBeVisible();
    await expect(cp.getByText("Ama Dossa").filter({ visible: true })).toHaveCount(0);
    await cp.screenshot({ path: info.outputPath("liste-financee.png") });

    await cp.goto("/client/propositions");
    await expect(cp.getByText("Kofi Mensah").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect(cp.getByText("Yao Agbo").filter({ visible: true })).toHaveCount(0);
    await cp.getByRole("button", { name: "Menu du compte" }).click();
    await cp.getByRole("menuitem", { name: "Favoris" }).click();
    await expect(cp).toHaveURL(/\/client\/favoris/, { timeout: 60_000 });
    await expect(cp.getByRole("heading", { name: "Favoris" })).toBeVisible({ timeout: 60_000 });
    for (const n of ["Ama Dossa", "Yao Agbo"]) await expect(cp.getByText(n).filter({ visible: true }).first()).toBeVisible();
    // Le retenu est nommé en tête de la mission, pas parmi les candidats.
    await expect(cp.getByRole("listitem").filter({ hasText: "Kofi Mensah" })).toHaveCount(0);
    await cp.screenshot({ path: info.outputPath("favoris-client.png") });
    const bloc = cp.getByRole("region", { name: "Peinture de la clôture" });
    await expect(bloc.getByText("Places pourvues")).toBeVisible();
    await expect(bloc.getByRole("link", { name: /^Repêcher/ })).toHaveCount(0);

    // Seconde mission : le choix d'une mission n'affiche que ses candidats.
    const autre = await prisma.mission.create({ data: { ...base, titre: "Pose de carrelage", status: "annonce_close", dateExpiration: new Date() } });
    await prisma.missionProposal.create({ data: { missionId: autre.id, providerId: yao.id, montant: 90_000, status: "preselectionnee" } });
    await prisma.mission.update({ where: { id: eng.id }, data: { status: "remboursee" } });
    await cp.reload();
    await expect(cp.getByRole("region")).toHaveCount(2, { timeout: 60_000 });
    await cp.screenshot({ path: info.outputPath("favoris-toutes.png"), fullPage: true });
    await cp.getByLabel("Mission", { exact: true }).selectOption({ label: "Peinture de la clôture (2)" });
    await expect(cp.getByRole("region")).toHaveCount(1);
    await expect(bloc.getByText("1 place à pourvoir")).toBeVisible();
    await cp.screenshot({ path: info.outputPath("favoris-mission.png"), fullPage: true });
    await cp.setViewportSize({ width: 390, height: 844 });
    expect(await cp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await cp.screenshot({ path: info.outputPath("favoris-telephone.png"), fullPage: true });
    await cp.setViewportSize({ width: 1300, height: 900 });

    // « Repêcher » ouvre l'offre du candidat ; l'accepter le retient.
    await bloc.getByRole("link", { name: "Repêcher Ama Dossa" }).click();
    await expect(cp.getByRole("button", { name: "Accepter le devis" })).toBeEnabled({ timeout: 60_000 });
    await cp.screenshot({ path: info.outputPath("repechage.png") });
    await cp.getByRole("button", { name: "Accepter le devis" }).click();
    await expect.poll(() => prisma.mission.count({ where: { parentMissionId: annonce.id, status: { notIn: ["annulee", "remboursee"] } } }), { timeout: 30_000 }).toBe(1);
  });

  test("R-02 sans favori disponible, le client ne peut pas changer de prestataire", async ({ browser }) => {
    test.setTimeout(300_000);
    const client = await createUser({ label: "nofavcli", firstname: "Rubens", lastname: "Florès" });
    const cp = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage();
    await login(cp, client);
    const res = await cp.request.post("/api/missions", { data: { titre: "Peinture du salon", description: "Peinture complète du salon, murs et plafond, fournitures comprises.", domaine: "batiment", mode: "presentiel", budgetType: "FIXED", budget: 120_000, currency: "XOF", delaiJours: 5, professionalType: "ARTISAN", maxCandidatures: 1, status: "publiee" } });
    const body = await res.json();
    const annonceId = body.id ?? body.mission?.id;
    const u = await createUser({ label: "nofavpro", role: "artisan", firstname: "Kofi", lastname: "Mensah" });
    const pp = await (await browser.newContext()).newPage();
    await login(pp, u);
    const pid = await applyTo(pp, annonceId, 110_000);
    await pp.context().close();
    expect((await cp.request.post(`/api/missions/${annonceId}/proposals/${pid}/accept`)).ok()).toBe(true);
    const eng = await prisma.mission.findFirstOrThrow({ where: { parentMissionId: annonceId } });

    await cp.goto(`/missions/${annonceId}/proposals`);
    await cp.getByRole("button", { name: "Cartes" }).click();
    const carte = cp.locator("article", { has: cp.getByRole("heading", { name: "Kofi Mensah" }) });
    await expect(carte.getByRole("link", { name: /Générer le contrat|En attente de signature/ })).toBeVisible({ timeout: 30_000 });
    await expect(carte.getByRole("button", { name: "Changer ce prestataire" })).toHaveCount(0);
    // L'annonce pourvue est close (2026-12-14) : plus de shortlist possible, le message le dit.
    await expect(carte.getByText("Aucun favori disponible pour changer de prestataire.")).toBeVisible();

    // Le serveur applique la même règle.
    const r = await cp.request.post(`/api/missions/${eng.id}/withdraw`, { data: { reason: "Test sans favori" } });
    expect(r.status()).toBe(409);
    expect((await r.json()).error).toBe("no_favorites");
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: eng.id } })).status).not.toBe("annulee");
  });

  test("R-03 le client classe sa réserve, un réserviste la quitte ; démarrage déclaré puis confirmé", async ({ browser }, info) => {
    test.setTimeout(300_000);
    const client = await createUser({ label: "startcli", firstname: "Rubens", lastname: "Florès" });
    const pro = await createUser({ label: "startpro", role: "artisan", firstname: "Kofi", lastname: "Mensah" });
    const ama = await createUser({ label: "startama", role: "artisan", firstname: "Ama", lastname: "Dossa" });
    const yao = await createUser({ label: "startyao", role: "artisan", firstname: "Yao", lastname: "Agbo" });
    const annonce = await prisma.mission.create({
      data: { clientId: client.id, titre: "Pose de carrelage", description: "Pose de carrelage dans deux pièces.", domaine: "batiment", budget: 120_000, budgetType: "FIXED", currency: "XOF", delaiJours: 5, status: "annonce_close", dateExpiration: new Date(Date.now() - 1000) },
    });
    for (const [i, u] of [ama, yao].entries()) {
      await prisma.missionProposal.create({ data: { missionId: annonce.id, providerId: u.id, montant: 100_000, status: "preselectionnee", reserveRank: i + 1 } });
    }

    const cp = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
    await login(cp, client);
    await cp.goto(`/missions/${annonce.id}/proposals`);
    await cp.getByRole("button", { name: "Cartes" }).click();
    const carte = (name: string) => cp.locator("article", { has: cp.getByRole("heading", { name }) });
    await expect(carte("Yao Agbo").getByText("En réserve n°2", { exact: true })).toBeVisible({ timeout: 30_000 });
    await carte("Yao Agbo").getByRole("button", { name: "Passer n°1 de la réserve" }).click();
    await expect(carte("Yao Agbo").getByText("En réserve n°1", { exact: true })).toBeVisible();
    await expect(carte("Ama Dossa").getByText("En réserve n°2", { exact: true })).toBeVisible();
    await cp.screenshot({ path: info.outputPath("reserve-client.png") });

    // Écran de téléphone : le réserviste se retire.
    const ap = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
    await login(ap, ama);
    await ap.goto(`/missions/${annonce.id}/proposals`);
    await expect(ap.getByText("Vous êtes en réserve pour cette mission")).toBeVisible({ timeout: 30_000 });
    await ap.screenshot({ path: info.outputPath("reserve-prestataire.png") });
    await ap.getByRole("button", { name: "Je ne suis plus disponible" }).click();
    await ap.getByRole("button", { name: "Quitter la réserve" }).click();
    await expect(ap.getByText("Vous êtes en réserve pour cette mission")).toHaveCount(0);

    const signed = await signedFixedContract(client.id, pro.id);
    const missionId = signed.mission.id;
    await prisma.mission.update({ where: { id: missionId }, data: { status: "fonds_sous_sequestre", startDueAt: new Date(Date.now() + DAY) } });
    const pp = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
    await login(pp, pro);
    await pp.goto(`/missions/${missionId}/deliverable`);
    await expect(pp.getByText(/Démarrage attendu avant le/)).toBeVisible({ timeout: 30_000 });
    await pp.screenshot({ path: info.outputPath("demarrage-prestataire.png") });
    await pp.getByRole("button", { name: "J'ai démarré" }).click();
    await expect(pp.getByText("Démarrage signalé")).toBeVisible();

    await cp.goto(`/missions/${missionId}`);
    await expect(cp.getByText("Le prestataire a démarré")).toBeVisible({ timeout: 30_000 });
    await cp.screenshot({ path: info.outputPath("demarrage-client.png") });
    await cp.getByRole("button", { name: "Confirmer le démarrage" }).click();
    await expect(cp.getByText("Le prestataire a démarré")).toHaveCount(0);
    expect((await prisma.mission.findUniqueOrThrow({ where: { id: missionId } })).startConfirmedAt).not.toBeNull();
  });

  test("R-04 non-démarrage signalé, prestataire muet : le support constate, le client choisit un remplaçant", async ({ browser }, info) => {
    test.setTimeout(300_000);
    const client = await createUser({ label: "nscli", firstname: "Rubens", lastname: "Florès" });
    const pro = await createUser({ label: "nspro", role: "artisan", firstname: "Kofi", lastname: "Mensah" });
    const yao = await createUser({ label: "nsyao", role: "artisan", firstname: "Yao", lastname: "Agbo" });
    const admin = await createUser({ label: "nsadmin", firstname: "Aïcha", lastname: "Support" });
    await prisma.user.update({ where: { id: admin.id }, data: { isAdmin: true, adminRole: "mediation" } });
    const annonce = await prisma.mission.create({
      data: { clientId: client.id, titre: "Pose de carrelage", description: "Pose de carrelage dans deux pièces.", domaine: "batiment", budget: 120_000, budgetType: "FIXED", currency: "XOF", delaiJours: 5, status: "annonce_close", dateExpiration: new Date(Date.now() - 1000) },
    });
    await prisma.missionProposal.create({ data: { missionId: annonce.id, providerId: yao.id, montant: 100_000, status: "preselectionnee", reserveRank: 1 } });
    const signed = await signedFixedContract(client.id, pro.id);
    const missionId = signed.mission.id;
    await prisma.mission.update({ where: { id: missionId }, data: { status: "fonds_sous_sequestre", parentMissionId: annonce.id, startDueAt: new Date(Date.now() - 3_600_000) } });
    const contract = await prisma.prestationContract.findUniqueOrThrow({ where: { missionId } });
    await prisma.prestationContract.update({ where: { id: contract.id }, data: { termsSnapshot: { ...(contract.termsSnapshot as object), clauseNonDemarrage: "Non-démarrage." } } });

    const cp = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
    await login(cp, client);
    await cp.goto(`/missions/${missionId}`);
    await expect(cp.getByText("Démarrage en retard")).toBeVisible({ timeout: 30_000 });
    await cp.getByRole("button", { name: "Signaler le non-démarrage" }).click();
    await cp.getByLabel("Que s'est-il passé ?").fill("Personne ne s'est présenté ce matin et il ne répond plus au téléphone.");
    await cp.screenshot({ path: info.outputPath("signalement-client.png") });
    await cp.getByRole("button", { name: "Envoyer le signalement" }).click();
    await expect(cp.getByText("Non-démarrage signalé")).toBeVisible();

    // Écran de téléphone : le prestataire voit le signalement et les réponses possibles.
    const pp = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
    await login(pp, pro);
    await pp.goto(`/missions/${missionId}`);
    await pp.getByLabel("Je propose une nouvelle date").check();
    await expect(pp.getByLabel("Démarrage avant le")).toBeVisible();
    await pp.screenshot({ path: info.outputPath("signalement-prestataire.png"), fullPage: true });

    const ap = await (await browser.newContext({ viewport: { width: 1300, height: 1000 } })).newPage();
    await login(ap, admin);
    await ap.goto("/admin/disputes");
    const card = ap.locator("article", { hasText: "Personne ne s'est présenté ce matin" });
    await card.getByLabel("Motif, transmis aux deux parties").fill("Aucune réponse aux relances du support.");
    await expect(card.getByRole("button", { name: "Constater, résilier et rembourser" })).toBeDisabled();
    await prisma.mediation.updateMany({ where: { contractId: contract.id }, data: { responseDueAt: new Date(Date.now() - 1000) } });
    await ap.reload();
    await card.getByLabel("Motif, transmis aux deux parties").fill("Aucune réponse aux relances du support.");
    await card.scrollIntoViewIfNeeded();
    await ap.screenshot({ path: info.outputPath("alertes-support.png") });
    await card.getByRole("button", { name: "Constater, résilier et rembourser" }).click();
    await expect(ap.getByText("contrat résilié, remboursement lancé")).toBeVisible();

    await cp.goto(`/missions/${missionId}`);
    await expect(cp.getByText("Contrat résilié pour non-démarrage")).toBeVisible({ timeout: 30_000 });
    await cp.screenshot({ path: info.outputPath("resiliation-client.png") });
    await cp.getByRole("link", { name: "Choisir un remplaçant" }).click();
    await cp.getByRole("link", { name: "Repêcher Yao Agbo" }).click({ timeout: 60_000 });
    await expect(cp.getByRole("button", { name: "Accepter le devis" })).toBeEnabled({ timeout: 60_000 });
  });
});
