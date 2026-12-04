// Modèle de document du contrat de prestation (2026-11-30). Logique PURE, sans dépendance
// serveur ni navigateur : partagée par la page contrat (écran), l'export HTML et l'export PDF.
//
// Le CONTENU juridique reste celui de buildContractSections / buildContractParties
// (src/lib/contract-clauses.ts) : ce module ne réécrit aucune clause. Il le met en forme selon
// le modèle « Contrat de prestation de services » (référence CMWWAZ72) :
//   - en-tête marque + référence, titre, objet, pastille d'état des signatures ;
//   - encadré « L'essentiel en un coup d'œil » (montant, durée, paiement, validation) — résumé
//     de lecture SANS valeur contractuelle, dérivé du même snapshot figé ;
//   - cartes Parties, préambule ;
//   - articles numérotés, dont le contenu est découpé en blocs : paragraphes, étapes
//     numérotées (Article 4), tableau (Article 2, prix en dernière colonne, délai renvoyant à
//     l'Article 3), déclarations (Article 11) ;
//   - bloc des signatures électroniques.

import { buildContractParties, buildContractSections, contractReference, type ContractPartyBlock, type ContractSnapshot } from "@/lib/contract-clauses";
import { totalRetentionAmount } from "@/lib/jalons";

export type ContractBlock =
  | { kind: "p"; text: string }
  | { kind: "steps"; items: string[] }
  | { kind: "decl"; items: { label: string; value: string }[] }
  | {
      kind: "table";
      columns: string[];
      rows: string[][];
      totalLabel: string;
      totalValue: string;
      /** Colonnes alignées à droite (montants). */
      numeric: number[];
    };

export type ContractArticle = { number: number; title: string; blocks: ContractBlock[] };

export type ContractEssential = { label: string; value: string; hint: string };

export type ContractStatusChip = { tone: "signed" | "pending" | "cancelled"; text: string };

export type ContractSignatureView = {
  signerRole: "CLIENT" | "PRESTATAIRE";
  heading: string;
  name: string;
  roleLabel: string;
  fingerprint: string | null;
  certRef: string | null;
  signedAt: Date | null;
  /** « 28 novembre 2026 à 00:38 », ou null tant que la partie n'a pas signé. */
  signedAtLabel: string | null;
};

export type ContractDocumentModel = {
  reference: string;
  objet: string;
  status: ContractStatusChip;
  essentials: ContractEssential[];
  essentialsNote: string;
  parties: { client: ContractPartyBlock; provider: ContractPartyBlock };
  preamble: string;
  articles: ContractArticle[];
  signatureLead: string;
  signatures: [ContractSignatureView, ContractSignatureView];
  generatedLabel: string;
};

export type ContractSignatureInput = { signedAt: Date; fingerprint?: string | null; certId?: string | null } | null;

export const SIGNATURE_LEAD =
  "Fait électroniquement, en un exemplaire numérique unique faisant foi entre les Parties, qui reconnaissent avoir pris connaissance de l'ensemble des clauses qui précèdent et les accepter sans réserve. Chaque signature est matérialisée par un QR code cryptographique vérifiable (RSA-SHA256, conforme eIDAS).";

const ESSENTIALS_NOTE = "Résumé de lecture sans valeur contractuelle. Seules les clauses ci-dessous font foi.";

const UNIT_ONE: Record<string, string> = { hour: "heure", day: "jour", week: "semaine", month: "mois" };

// Espaces insécables de toLocaleString → espaces simples ; double ponctuation (clause +
// description vide) et espaces multiples nettoyés.
export function tidy(s: string): string {
  return s
    .replace(/[  ]/g, " ")
    .replace(/\.{2,}/g, ".")
    .replace(/\.\s+\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatDateLong(d: Date): string {
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

// Horodatage d'une signature : la date seule ne suffit pas, l'ORDRE des signatures est
// précisément ce que le contrat établit.
export function formatSignatureDate(d: Date): string {
  const heure = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(/ /g, " ");
  return `${formatDateLong(d)} à ${heure}`;
}

export function fingerprintShort(fp: string): string {
  return fp.replace(/[^A-Fa-f0-9]/g, "").slice(0, 12).toUpperCase();
}

// CERT-cmwwaz72-CLI-DY5054 : référence lisible, indiquant la partie couverte.
export function certificateReference(reference: string, role: "CLIENT" | "PRESTATAIRE", certId: string): string {
  return `CERT-${reference.toLowerCase()}-${role === "CLIENT" ? "CLI" : "PRE"}-${certId.slice(-6).toUpperCase()}`;
}

const COLUMN_LABEL: Record<string, string> = {
  "#": "N°",
  "LIVRABLE / JALON": "Livrable",
  PRESTATION: "Prestation",
  "UNITÉ": "Unité",
  PRIX: "Prix",
  "DÉLAI": "Délai",
  TARIF: "Tarif",
  "QUANTITÉ MAX.": "Quantité max.",
};

function sentenceCase(s: string): string {
  const lower = s.toLocaleLowerCase("fr-FR");
  return lower.charAt(0).toLocaleUpperCase("fr-FR") + lower.slice(1);
}

// Tableau de l'Article 2 au format du modèle : montant en dernière colonne, en-têtes en
// casse de phrase, délai par jalon renvoyant à l'Article 3 (le schéma ne porte pas de délai
// par jalon : l'échéance est celle de la mission).
function tableBlock(t: { columns: string[]; rows: string[][]; totalLabel: string; totalValue: string }): ContractBlock {
  const priceIdx = t.columns.findIndex((c) => c === "PRIX" || c === "TARIF");
  const order = t.columns.map((_, i) => i);
  if (priceIdx >= 0) {
    order.splice(priceIdx, 1);
    order.push(priceIdx);
  }
  const multi = t.rows.length > 1;
  const columns = order.map((i) => {
    const c = t.columns[i];
    if (c === "LIVRABLE / JALON") return multi ? "Jalon / livrable" : "Livrable";
    return COLUMN_LABEL[c] ?? sentenceCase(c);
  });
  const delaiIdx = t.columns.indexOf("DÉLAI");
  const rows = t.rows.map((r) => order.map((i) => (i === delaiIdx && r[i] === "À définir" ? "Voir Article 3" : tidy(r[i]))));
  const numeric = priceIdx >= 0 ? [columns.length - 1] : [];
  const qtyIdx = order.indexOf(t.columns.indexOf("QUANTITÉ MAX."));
  if (t.columns.includes("QUANTITÉ MAX.") && qtyIdx >= 0) numeric.unshift(qtyIdx);
  return { kind: "table", columns, rows, totalLabel: sentenceCase(t.totalLabel), totalValue: tidy(t.totalValue), numeric };
}

const STEP_RE = /^(\d+)\.\s+/;
const DECL_RE = /^(Assurance|Qualification)\s*:\s*/;

function stripFinalDot(s: string): string {
  return s.replace(/\.$/, "");
}

function articleBlocks(paragraphs: string[], table: Parameters<typeof tableBlock>[0] | undefined): ContractBlock[] {
  const blocks: ContractBlock[] = [];
  for (const raw of paragraphs) {
    const text = tidy(raw);
    if (!text) continue;
    const last = blocks[blocks.length - 1];
    if (STEP_RE.test(text)) {
      const item = text.replace(STEP_RE, "");
      if (last?.kind === "steps") last.items.push(item);
      else blocks.push({ kind: "steps", items: [item] });
      continue;
    }
    const decl = text.match(DECL_RE);
    if (decl) {
      const item = { label: decl[1], value: stripFinalDot(text.slice(decl[0].length)) };
      if (last?.kind === "decl") last.items.push(item);
      else blocks.push({ kind: "decl", items: [item] });
      continue;
    }
    blocks.push({ kind: "p", text });
  }
  // Le tableau suit le paragraphe d'introduction de l'article, comme dans le modèle.
  if (table) {
    const at = blocks.length > 0 && blocks[0].kind === "p" ? 1 : 0;
    blocks.splice(at, 0, tableBlock(table));
  }
  return blocks;
}

export function buildContractArticles(snapshot: ContractSnapshot): ContractArticle[] {
  return buildContractSections(snapshot)
    .map((s, idx) => {
      const m = s.title.match(/^Article\s+(\d+)\s*[—–-]\s*(.+)$/);
      return {
        number: m ? Number(m[1]) : idx + 1,
        title: m ? m[2].trim() : s.title,
        blocks: articleBlocks(s.paragraphs, s.table),
      };
    })
    .filter((a) => a.blocks.length > 0);
}

const shortDate = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
const fullDate = (d: Date) => d.toLocaleDateString("fr-FR");

export function buildContractEssentials(t: ContractSnapshot): ContractEssential[] {
  const devise = t.devise ?? "XOF";
  const money = (n: number) => tidy(`${n.toLocaleString("fr-FR")} ${devise}`);
  const temps = t.conditionsTemps ?? null;
  const jalons = t.jalons ?? [];
  const retentionRate = typeof t.retentionRate === "number" ? t.retentionRate : 0;

  const montant: ContractEssential = temps
    ? { label: "Plafond", value: money(t.prix ?? temps.maxAmount), hint: `${money(temps.rate)} / ${UNIT_ONE[temps.rateUnit] ?? temps.rateUnit}` }
    : { label: "Montant", value: money(t.prix ?? 0), hint: t.regimeRemuneration ?? "Prix fixe" };

  const jours = t.delaiJours ?? null;
  const debut = (t as { dateDebut?: string | null }).dateDebut ? new Date((t as { dateDebut: string }).dateDebut) : null;
  const debutOk = debut && !Number.isNaN(debut.getTime()) ? debut : null;
  const duree: ContractEssential = {
    label: "Durée",
    value: jours ? `${jours} jour${jours > 1 ? "s" : ""}` : "Non précisée",
    hint: debutOk && jours ? `${shortDate(debutOk)} au ${fullDate(new Date(debutOk.getTime() + jours * 86400000))}` : debutOk ? `À partir du ${fullDate(debutOk)}` : "Voir Article 3",
  };

  const paiement: ContractEssential = {
    label: "Paiement",
    value: "Sous séquestre",
    hint: temps
      ? "Versé selon le temps constaté"
      : jalons.length > 0
        ? retentionRate > 0
          ? `Par jalon validé, retenue ${Math.round(retentionRate * 100)} % (${money(totalRetentionAmount(jalons, retentionRate))})`
          : "Versé à la validation de chaque jalon"
        : "Versé à la validation du livrable",
  };

  const validation: ContractEssential = temps
    ? {
        label: "Validation",
        value: "Au relevé",
        hint: temps.attendanceValidation === "totale" ? "Relevé validé en totalité" : "Relevé validé en tout ou partie",
      }
    : {
        label: "Validation",
        value: "7 jours",
        hint: t.validationMode === "opr" ? "Vérifié par le responsable chantier" : "Sans réponse : accepté",
      };

  return [montant, duree, paiement, validation];
}

export function buildContractStatus(input: {
  clientSignedAt: Date | null;
  providerSignedAt: Date | null;
  cancelled?: boolean;
}): ContractStatusChip {
  const { clientSignedAt: c, providerSignedAt: p } = input;
  if (input.cancelled) return { tone: "cancelled", text: "Engagement annulé : ce contrat ne peut plus être signé" };
  if (c && p) {
    const last = c > p ? c : p;
    return { tone: "signed", text: `Signé électroniquement par les deux parties le ${formatDateLong(last)}` };
  }
  if (p) return { tone: "pending", text: `Signé par le prestataire le ${formatDateLong(p)}, en attente de la contre-signature du client` };
  if (c) return { tone: "pending", text: `Signé par le client le ${formatDateLong(c)}, en attente du prestataire` };
  return { tone: "pending", text: "En attente des signatures électroniques" };
}

export function buildContractDocument(input: {
  contractId: string;
  snapshot: ContractSnapshot;
  /** Noms joints par l'API : repli des snapshots antérieurs au bloc Parties (2026-08-31). */
  clientName: string;
  providerName: string;
  clientRoleLabel?: string;
  providerRoleLabel?: string;
  signatures: { client: ContractSignatureInput; provider: ContractSignatureInput };
  cancelled?: boolean;
  now?: Date;
}): ContractDocumentModel {
  const t = input.snapshot;
  const reference = contractReference(input.contractId);
  const parties = buildContractParties({
    reference,
    client: { ...(t.client ?? {}), name: t.client?.name ?? input.clientName },
    provider: { ...(t.provider ?? {}), name: t.provider?.name ?? input.providerName },
  });

  const sig = (s: ContractSignatureInput, signerRole: "CLIENT" | "PRESTATAIRE", name: string, roleLabel: string): ContractSignatureView => ({
    signerRole,
    heading: signerRole === "CLIENT" ? "Pour le Client" : "Pour le Prestataire",
    name,
    roleLabel,
    fingerprint: s?.fingerprint ? fingerprintShort(s.fingerprint) : null,
    certRef: s?.certId ? certificateReference(reference, signerRole, s.certId) : null,
    signedAt: s?.signedAt ?? null,
    signedAtLabel: s?.signedAt ? formatSignatureDate(s.signedAt) : null,
  });

  return {
    reference,
    objet: tidy(t.objet ?? "Mission"),
    status: buildContractStatus({
      clientSignedAt: input.signatures.client?.signedAt ?? null,
      providerSignedAt: input.signatures.provider?.signedAt ?? null,
      cancelled: input.cancelled,
    }),
    essentials: buildContractEssentials(t),
    essentialsNote: ESSENTIALS_NOTE,
    // Intitulés du modèle (« Le Client » / « Le Prestataire », capitalisés par le rendu).
    parties: { client: { ...parties.client, heading: "Le Client" }, provider: { ...parties.provider, heading: "Le Prestataire" } },
    preamble: parties.preamble,
    articles: buildContractArticles(t),
    signatureLead: SIGNATURE_LEAD,
    signatures: [
      sig(input.signatures.client, "CLIENT", parties.client.name, input.clientRoleLabel ?? "Client"),
      sig(input.signatures.provider, "PRESTATAIRE", parties.provider.name, input.providerRoleLabel ?? "Travailleur indépendant"),
    ],
    generatedLabel: `Document généré automatiquement sur Flexwork — ${formatDateLong(input.now ?? new Date())}`,
  };
}
