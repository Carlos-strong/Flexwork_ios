import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createUser, type TestUser } from "./support/accounts";
import { login } from "./support/auth";
import { prisma } from "./support/db";
import { applyTo, publishMission } from "./support/missions";
import { operateVirtualPsp } from "../src/lib/psp-virtual";

// Cohérence des NAVIGATIONS sur tout le parcours d'une mission (2026-12-02) :
// publication → candidature → acceptation → signatures → séquestre → livraison → validation 100 %
// → versement confirmé.
//
// Client et prestataire ont chacun leur session (deux contextes). La mission avance par les
// mêmes routes que les écrans ; à CHAQUE étape, les pages concernées sont ouvertes dans Chrome :
//   - la page s'affiche (pas de 404, pas d'erreur applicative, pas d'exception JavaScript) ;
//   - les boutons clés du parcours mènent au bon endroit ;
//   - TOUS les liens internes de la page répondent (ni 404, ni 500, ni renvoi vers la connexion).
// Les écarts sont relevés sans arrêter le parcours, puis listés à la fin.

type Finding = { etape: string; role: string; page: string; constat: string };
const findings: Finding[] = [];
const visited: { etape: string; role: string; page: string; liens: number }[] = [];
const linkCache = new Map<string, string | null>(); // `${role}|${href}` → problème ou null

function note(etape: string, role: string, page: string, constat: string) {
  findings.push({ etape, role, page, constat });
}

const PASSPHRASE = "parcours-navigation-2026";

/** Ouvre `path`, vérifie l'affichage et tous ses liens internes. */
async function inspect(page: Page, etape: string, role: string, path: string): Promise<void> {
  const errors: string[] = [];
  const onError = (e: Error) => errors.push(e.message);
  page.on("pageerror", onError);
  const res = await page.goto(path, { waitUntil: "domcontentloaded" });
  // Les pages chargent leurs données après l'hydratation : attendre que le réseau se calme, deux
  // fois, pour lire la page avec ses données (liens, boutons) et non son squelette.
  for (let i = 0; i < 2; i++) {
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(1_500);
  }
  page.off("pageerror", onError);

  const status = res?.status() ?? 0;
  if (status >= 400) note(etape, role, path, `la page répond HTTP ${status}`);
  if (/\/signin/.test(page.url()) && !/signin/.test(path)) note(etape, role, path, "renvoyé vers la connexion");
  const body = (await page.locator("body").innerText().catch(() => "")) ?? "";
  if (/Application error|Unhandled Runtime Error|This page could not be found|404\s*\|/i.test(body)) {
    note(etape, role, path, `erreur affichée : ${body.match(/Application error[^\n]*|Unhandled Runtime Error|This page could not be found|404[^\n]*/i)?.[0]}`);
  }
  for (const e of errors) note(etape, role, path, `exception JavaScript : ${e.slice(0, 160)}`);

  // Liens internes de la page (hors API, ancres, téléchargements, déconnexion).
  const hrefs = await page.$$eval("a[href]", (as) =>
    Array.from(new Set(as.map((a) => a.getAttribute("href") || "")))
  );
  const internal = hrefs
    .filter((h) => h.startsWith("/") && !h.startsWith("//") && !h.startsWith("/api/") && !h.includes("signout") && !h.includes("logout"))
    .map((h) => h.split("#")[0])
    .filter((h, i, a) => h && a.indexOf(h) === i);
  for (const href of internal) {
    const key = `${role}|${href}`;
    if (!linkCache.has(key)) {
      const r = await page.request.get(href, { maxRedirects: 5, timeout: 90_000 }).catch((e: Error) => e);
      let problem: string | null = null;
      if (r instanceof Error) problem = `injoignable (${r.message.slice(0, 80)})`;
      else if (r.status() >= 400) problem = `HTTP ${r.status()}`;
      else if (/\/signin/.test(r.url()) && !/signin|signup/.test(href)) problem = "renvoie vers la connexion";
      linkCache.set(key, problem);
    }
    const problem = linkCache.get(key);
    if (problem) note(etape, role, path, `lien « ${href} » : ${problem}`);
  }
  visited.push({ etape, role, page: path, liens: internal.length });
}

/** Le lien nommé `name` existe sur la page et pointe vers `expected`. */
async function expectLink(page: Page, etape: string, role: string, name: RegExp, expected: string | RegExp) {
  const link = page.getByRole("link", { name }).first();
  const seen = await link.waitFor({ state: "attached", timeout: 20_000 }).then(() => true, () => false);
  if (!seen) {
    note(etape, role, new URL(page.url()).pathname, `lien « ${name.source} » absent`);
    return;
  }
  const href = (await link.getAttribute("href")) ?? "";
  const ok = typeof expected === "string" ? href === expected : expected.test(href);
  if (!ok) note(etape, role, new URL(page.url()).pathname, `lien « ${name.source} » → ${href} (attendu ${expected})`);
}

/**
 * Le texte est visible (ou absent si `present` est faux). Les pages chargent leurs données après
 * l'affichage : on attend jusqu'à 20 s qu'il apparaisse ; l'absence se vérifie après qu'un texte
 * attendu de la même page a été trouvé.
 */
async function expectText(page: Page, etape: string, role: string, text: RegExp, present = true) {
  const where = new URL(page.url()).pathname;
  if (present) {
    const seen = await page.getByText(text).first().waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false);
    if (!seen) note(etape, role, where, `texte « ${text.source} » absent`);
  } else if ((await page.getByText(text).count()) > 0) {
    note(etape, role, where, `texte « ${text.source} » encore affiché`);
  }
}

async function pspConfirmsPending(contractId: string) {
  const ops = await prisma.pspEscrowOperation.findMany({ where: { contractId, status: "pending" }, orderBy: { instructionSentAt: "asc" } });
  for (const op of ops) {
    const action = op.instructionType === "hold" ? "authorize" : op.instructionType === "refund" ? "refund" : "release";
    const r = await operateVirtualPsp(action as never, op.pspReference!);
    expect(r, `${op.instructionType}`).toMatchObject({ ok: true });
  }
}

async function sessionFor(context: BrowserContext, user: TestUser): Promise<Page> {
  const page = await context.newPage();
  await login(page, user);
  return page;
}

test("parcours complet : chaque page et chaque lien restent cohérents", async ({ browser }) => {
  test.setTimeout(30 * 60_000);
  const client = await createUser({ label: "nav-cli", firstname: "Awa" });
  const provider = await createUser({ label: "nav-pre", role: "expert_digital", payout: "verifie", firstname: "Kofi" });
  const cli = await sessionFor(await browser.newContext(), client);
  const pre = await sessionFor(await browser.newContext(), provider);
  const DASH = "/dashboard/expert-digital";

  // ── 1. Publication ──────────────────────────────────────────────────────────────────────────
  const annonce = await publishMission(cli, { budget: 150_000 });
  let E = "1. annonce publiée";
  for (const p of ["/client/dashboard", "/client/missions", `/missions/${annonce.id}`, `/missions/${annonce.id}/proposals`]) await inspect(cli, E, "client", p);
  for (const p of [DASH, `${DASH}/missions`, `/missions/${annonce.id}`]) await inspect(pre, E, "prestataire", p);

  // ── 2. Candidature ──────────────────────────────────────────────────────────────────────────
  const proposalId = await applyTo(pre, annonce.id, 140_000);
  E = "2. candidature envoyée";
  for (const p of [`${DASH}/candidatures`, `/missions/${annonce.id}`, `/missions/${annonce.id}/proposals`]) await inspect(pre, E, "prestataire", p);
  for (const p of [`/missions/${annonce.id}/proposals`, "/client/propositions"]) await inspect(cli, E, "client", p);

  // ── 3. Acceptation → engagement ─────────────────────────────────────────────────────────────
  const acc = await cli.request.post(`/api/missions/${annonce.id}/proposals/${proposalId}/accept`);
  expect(acc.ok(), await acc.text()).toBe(true);
  const eng = (await acc.json()).engagementId as string;
  if (!(await prisma.prestationContract.findUnique({ where: { missionId: eng } }))) {
    const gen = await cli.request.post(`/api/missions/${eng}/contract`, { data: {} });
    expect(gen.ok(), await gen.text()).toBe(true);
  }
  const contractId = (await prisma.prestationContract.findUniqueOrThrow({ where: { missionId: eng } })).id;
  E = "3. prestataire retenu";
  for (const p of [`/missions/${annonce.id}/proposals`, `/missions/${eng}`, `/missions/${eng}/contract`, "/client/devis-contrats"]) await inspect(cli, E, "client", p);
  for (const p of [`${DASH}/candidatures`, `/missions/${eng}/proposals`, `/missions/${eng}`, `/missions/${eng}/contract`]) await inspect(pre, E, "prestataire", p);

  // ── 4. Signatures (prestataire puis client) ─────────────────────────────────────────────────
  for (const [page, who] of [
    [pre, provider],
    [cli, client],
  ] as const) {
    const cert = await page.request.post("/api/signature/certificate", { data: { commonName: `Nav ${who.email}`, email: who.email, passphrase: PASSPHRASE } });
    expect(cert.status(), await cert.text()).toBe(201);
    const sign = await page.request.post("/api/signature/sign", { data: { contractId, certificateId: (await cert.json()).data.id, passphrase: PASSPHRASE } });
    expect(sign.ok(), await sign.text()).toBe(true);
  }
  E = "4. contrat signé";
  await inspect(pre, E, "prestataire", `/missions/${eng}/proposals`);
  await expectLink(pre, E, "prestataire", /Gérer la mission/, `/missions/${eng}/deliverable`);
  await inspect(pre, E, "prestataire", `/missions/${eng}`);
  await expectLink(pre, E, "prestataire", /Accéder au pilotage de la mission/, `/missions/${eng}/deliverable`);
  for (const p of [`/missions/${eng}/contract`, `/missions/${eng}/deliverable`]) await inspect(pre, E, "prestataire", p);
  for (const p of [`/missions/${eng}`, `/missions/${eng}/escrow`, `/missions/${eng}/contract`]) await inspect(cli, E, "client", p);

  // ── 5. Séquestre ────────────────────────────────────────────────────────────────────────────
  if ((await prisma.pspEscrowOperation.count({ where: { contractId, instructionType: "hold" } })) === 0) {
    const hold = await cli.request.post(`/api/missions/${eng}/escrow/hold`, { data: {} });
    expect(hold.ok(), await hold.text()).toBe(true);
  }
  await pspConfirmsPending(contractId);
  E = "5. fonds séquestrés";
  for (const p of [`/missions/${eng}`, "/client/paiements", `/missions/${eng}/escrow`]) await inspect(cli, E, "client", p);
  for (const p of [`/missions/${eng}/deliverable`, `${DASH}/wallet`, DASH]) await inspect(pre, E, "prestataire", p);

  // ── 6. Livraison à 100 % ────────────────────────────────────────────────────────────────────
  const up = await pre.request.post(`/api/missions/${eng}/deliverable`, {
    multipart: { category: "photo", note: "Mise en ligne", file: { name: "preuve.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]) } },
  });
  expect(up.ok(), await up.text()).toBe(true);
  expect((await pre.request.post(`/api/missions/${eng}/declare-progress`, { data: { progress: 100 } })).ok()).toBe(true);
  const sub = await pre.request.post(`/api/missions/${eng}/deliverable/submit`, { data: {} });
  expect(sub.ok(), await sub.text()).toBe(true);
  E = "6. livrable soumis à 100 %";
  await inspect(pre, E, "prestataire", `/missions/${eng}/deliverable`);
  await inspect(pre, E, "prestataire", `${DASH}/missions`);
  await inspect(cli, E, "client", `/missions/${eng}`);
  // Bandeau « Libération automatique » : seulement une fois 100 % constatés par le client.
  await expectText(cli, E, "client", /Libération automatique le/, false);
  await inspect(cli, E, "client", "/client/missions");

  // ── 7. Validation à 100 % par le client ─────────────────────────────────────────────────────
  const proofs = await prisma.missionAttachment.findMany({ where: { missionId: eng, appreciation: null }, select: { id: true } });
  const appr = await cli.request.post(`/api/missions/${eng}/deliverable/appreciations`, { data: { decisions: proofs.map((p) => ({ attachmentId: p.id, action: "validee" })) } });
  expect(appr.ok(), await appr.text()).toBe(true);
  const cp = await cli.request.post(`/api/missions/${eng}/checkpoint`, { data: { progress: 100 } });
  expect(cp.ok(), await cp.text()).toBe(true);
  E = "7. validée, versement en cours";
  await inspect(cli, E, "client", `/missions/${eng}`);
  await expectText(cli, E, "client", /Validée — versement en cours/);
  await expectText(cli, E, "client", /à vous de décider/, false);
  await expectText(cli, E, "client", /^Valider — /, false);
  await inspect(pre, E, "prestataire", `/missions/${eng}/deliverable`);
  await expectText(pre, E, "prestataire", /sous 72 h maximum/);
  await expectText(pre, E, "prestataire", /En attente de validation/, false);
  await inspect(pre, E, "prestataire", DASH);

  // ── 8. Versement confirmé → clôture et archives ─────────────────────────────────────────────
  await pspConfirmsPending(contractId);
  const st = (await prisma.mission.findUniqueOrThrow({ where: { id: eng }, select: { status: true } })).status;
  if (st !== "cloturee") note("8. versement confirmé", "—", "(base)", `mission « ${st} » au lieu de « cloturee »`);
  E = "8. mission clôturée";
  for (const p of [`/missions/${eng}`, "/client/archives", "/client/paiements", `/missions/${eng}/reviews`]) await inspect(cli, E, "client", p);
  for (const p of [`/missions/${eng}/deliverable`, `${DASH}/archives`, `${DASH}/wallet`, `/missions/${eng}/proposals`]) await inspect(pre, E, "prestataire", p);

  console.log("\n══ PAGES VISITÉES ══");
  console.table(visited);
  console.log(`\n══ INCOHÉRENCES DE NAVIGATION : ${findings.length} (liens distincts testés : ${linkCache.size}) ══`);
  if (findings.length) console.table(findings);
  expect.soft(findings, "incohérences de navigation").toEqual([]);
});
