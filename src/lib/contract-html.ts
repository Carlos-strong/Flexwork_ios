// Export HTML du contrat (2026-11-30) — reproduction du modèle « Contrat de prestation de
// services » (référence CMWWAZ72) : document autonome, imprimable en A4 (impression → PDF).
// Pure : reçoit le modèle (src/lib/contract-model.ts) et les QR codes déjà générés.

import type { ContractBlock, ContractDocumentModel, ContractSignatureView } from "@/lib/contract-model";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
const e = escapeHtml;

const CSS = `:root{--ink:#17211E;--muted:#5B6663;--line:#DCE1DD;--teal:#0F5C4D;--teal-soft:#E8F3F0;--ok:#166534;--warn:#92400E;--warn-soft:#FFF6E3;--bad:#B42318;--bad-soft:#FEECEB}
@page{size:A4;margin:16mm 15mm 18mm}
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:9.6pt;line-height:1.55;color:var(--ink);background:#fff}
@media screen{body{background:#EEF0EE;padding:24px 0}.doc{max-width:794px;margin:0 auto;background:#fff;padding:48px 56px;box-shadow:0 1px 8px #0000001a}}
@media screen and (max-width:640px){body{padding:0}.doc{padding:28px 18px}.grid4{grid-template-columns:repeat(2,minmax(0,1fr))!important}.parties,.sigs{grid-template-columns:1fr!important}}
.top{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid var(--teal);padding-bottom:10px;margin-bottom:22px}
.brand{font-weight:700;font-size:13pt;color:var(--teal);letter-spacing:.01em}
.ref{font-size:8.6pt;color:var(--muted)}.ref b{color:var(--ink);font-weight:600;letter-spacing:.04em}
h1{margin:0;font-size:21pt;line-height:1.15;font-weight:700;letter-spacing:-.01em}
.sub{margin:6px 0 12px;font-size:11pt;color:var(--muted)}
.chip{display:inline-flex;align-items:center;gap:6px;background:var(--teal-soft);color:var(--teal);font-weight:600;font-size:8.6pt;padding:4px 10px;border-radius:999px}
.chip.pending{background:var(--warn-soft);color:var(--warn)}.chip.cancelled{background:var(--bad-soft);color:var(--bad)}
.essentiel{margin:20px 0 16px;background:var(--teal-soft);border-radius:10px;padding:14px 16px;break-inside:avoid}
.essentiel h2{margin:0 0 10px;font-size:8.4pt;text-transform:uppercase;letter-spacing:.09em;color:var(--teal)}
.grid4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.k{font-size:7.8pt;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.v{font-size:11pt;font-weight:700;line-height:1.25;margin-top:2px}
.v small{display:block;font-size:8.2pt;font-weight:400;color:var(--muted);margin-top:2px}
.note{margin:10px 0 0;font-size:8pt;color:var(--muted)}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:0 0 14px}
.card{border:1px solid var(--line);border-radius:10px;padding:12px 14px;break-inside:avoid}
.card .role{font-size:7.8pt;text-transform:uppercase;letter-spacing:.09em;color:var(--teal);font-weight:600}
.card .name{font-size:12pt;font-weight:700;margin:2px 0 8px}
.card dl{margin:0;display:grid;grid-template-columns:62px 1fr;gap:3px 8px;font-size:8.8pt}
.card dt{color:var(--muted)}.card dd{margin:0;word-break:break-word}
.intro{margin:0 0 6px;color:var(--muted)}
.art{margin-top:16px;break-inside:avoid}
.art h2{margin:0 0 6px;display:flex;align-items:center;gap:9px;font-size:11pt;font-weight:700;break-after:avoid}
.art h2 .n{flex:none;width:22px;height:22px;border-radius:6px;background:var(--teal);color:#fff;font-size:9pt;display:flex;align-items:center;justify-content:center}
.art p{margin:0 0 6px}
.art .body{padding-left:31px}
.tw{overflow-x:auto}
table{width:100%;border-collapse:collapse;margin:8px 0 8px;font-size:9pt}
th{font-size:7.8pt;text-transform:uppercase;letter-spacing:.06em;color:var(--teal);text-align:left;padding:6px 8px;border-bottom:1.5px solid var(--teal)}
td{padding:8px;border-bottom:1px solid var(--line)}
.r{text-align:right;white-space:nowrap}
tr.total td{border-bottom:0;font-weight:700;background:var(--teal-soft)}
tr.total td:first-child{border-radius:6px 0 0 6px}tr.total td:last-child{border-radius:0 6px 6px 0}
ol.steps{margin:6px 0 8px;padding:0;list-style:none;counter-reset:s}
ol.steps li{counter-increment:s;position:relative;padding-left:28px;margin-bottom:5px}
ol.steps li::before{content:counter(s);position:absolute;left:0;top:1px;width:18px;height:18px;border-radius:50%;border:1.5px solid var(--teal);color:var(--teal);font-size:7.8pt;font-weight:700;display:flex;align-items:center;justify-content:center}
.decl{display:grid;grid-template-columns:96px 1fr;gap:4px 10px;margin:4px 0 8px;font-size:9pt}
.decl dt{color:var(--muted)}.decl dd{margin:0}
.sign{margin-top:22px;break-inside:avoid}
.sign h2{margin:0 0 6px;font-size:11pt}
.sign .lead{margin:0 0 12px;color:var(--muted);font-size:9pt}
.sigs{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.sig{border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.sig .role{font-size:7.8pt;text-transform:uppercase;letter-spacing:.09em;color:var(--teal);font-weight:600;margin-bottom:8px}
.sig .row{display:flex;gap:12px;align-items:flex-start}
.sig img,.sig .qr-empty{width:26mm;height:26mm;flex:none;border:1px solid var(--line);border-radius:4px;padding:2px}
.sig .qr-empty{display:flex;align-items:center;justify-content:center;text-align:center;font-size:7pt;color:var(--muted);border-style:dashed}
.sig .nm{font-weight:700;font-size:10.5pt}.sig .meta{font-size:7.8pt;color:var(--muted);line-height:1.45;word-break:break-all}
.ok{display:flex;align-items:center;gap:6px;margin-top:10px;padding-top:9px;border-top:1px solid var(--line);color:var(--ok);font-weight:600;font-size:8.8pt}
.ok.wait{color:var(--muted)}
.ok svg{flex:none}.when{color:var(--muted);font-weight:400;font-size:8.4pt;margin-top:2px}
.gen{margin-top:16px;text-align:center;font-size:7.8pt;color:var(--muted)}`;

const CHECK_CHIP = `<svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 7.5l2.5 2.5L11 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CLOCK_CHIP = `<svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.6"/><path d="M7 4.2V7l1.9 1.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const CHECK_OK = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="7" stroke="#166534" stroke-width="1.5"/><path d="M5 8.3l2 2 4-4.3" stroke="#166534" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function block(b: ContractBlock): string {
  switch (b.kind) {
    case "p":
      return `<p>${e(b.text)}</p>`;
    case "steps":
      return `<ol class="steps">\n${b.items.map((i) => `<li>${e(i)}</li>`).join("\n")}\n</ol>`;
    case "decl":
      return `<dl class="decl">${b.items.map((i) => `<dt>${e(i.label)}</dt><dd>${e(i.value)}</dd>`).join("")}</dl>`;
    case "table": {
      const cls = (ci: number) => (b.numeric.includes(ci) ? ` class="r"` : "");
      const head = b.columns.map((c, ci) => `<th${ci === 0 ? ` style="width:34px"` : ""}${cls(ci)}>${e(c)}</th>`).join("");
      const rows = b.rows.map((r) => `<tr>${r.map((c, ci) => `<td${cls(ci)}>${e(c)}</td>`).join("")}</tr>`).join("\n");
      return `<div class="tw"><table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${rows}\n<tr class="total"><td colspan="${b.columns.length - 1}">${e(b.totalLabel)}</td><td class="r">${e(b.totalValue)}</td></tr>\n</tbody>\n</table></div>`;
    }
  }
}

function signature(s: ContractSignatureView, qr: string | null): string {
  const visual = qr
    ? `<img src="${e(qr)}" alt="QR code de la signature du ${s.signerRole === "CLIENT" ? "Client" : "Prestataire"}">`
    : `<div class="qr-empty">QR code à la signature</div>`;
  const meta = [s.roleLabel, s.fingerprint, s.certRef].filter(Boolean).map((m) => e(m as string)).join("<br>");
  const status = s.signedAtLabel
    ? `<div class="ok">${CHECK_OK}<div>Signature vérifiable<div class="when">${e(s.signedAtLabel)}</div></div></div>`
    : `<div class="ok wait"><div>En attente de signature</div></div>`;
  return `<div class="sig">
<div class="role">${e(s.heading)}</div>
<div class="row">${visual}<div><div class="nm">${e(s.name)}</div><div class="meta">${meta}</div></div></div>
${status}
</div>`;
}

export function renderContractHtml(m: ContractDocumentModel, qr: { client: string | null; provider: string | null }): string {
  const party = (p: ContractDocumentModel["parties"]["client"]) => `<div class="card">
<div class="role">${e(p.heading)}</div>
<div class="name">${e(p.name)}</div>
<dl>${p.lines.map((l) => `<dt>${e(l.label)}</dt><dd>${e(l.value)}</dd>`).join("")}</dl>
</div>`;

  const articles = m.articles
    .map(
      (a) => `<section class="art">
<h2><span class="n">${a.number}</span>${e(a.title)}</h2>
<div class="body">
${a.blocks.map(block).join("\n")}
</div>
</section>`
    )
    .join("\n\n");

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Contrat de prestation de services — ${e(m.reference)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
${CSS}
</style>
</head>
<body>
<div class="doc">

<div class="top">
<span class="brand">Flexwork</span>
<span class="ref">Référence <b>${e(m.reference)}</b></span>
</div>

<h1>Contrat de prestation de services</h1>
<p class="sub">Mission : ${e(m.objet)}</p>
<span class="chip${m.status.tone === "signed" ? "" : ` ${m.status.tone}`}">${m.status.tone === "signed" ? CHECK_CHIP : CLOCK_CHIP}${e(m.status.text)}</span>

<section class="essentiel" aria-label="L'essentiel">
<h2>L'essentiel en un coup d'œil</h2>
<div class="grid4">
${m.essentials.map((x) => `<div><div class="k">${e(x.label)}</div><div class="v">${e(x.value)}<small>${e(x.hint)}</small></div></div>`).join("\n")}
</div>
<p class="note">${e(m.essentialsNote)}</p>
</section>

<section class="parties" aria-label="Les parties">
${party(m.parties.client)}
${party(m.parties.provider)}
</section>

<p class="intro">${e(m.preamble)}</p>

${articles}

<section class="sign" aria-label="Signatures électroniques">
<h2>Signatures électroniques</h2>
<p class="lead">${e(m.signatureLead)}</p>
<div class="sigs">
${signature(m.signatures[0], qr.client)}
${signature(m.signatures[1], qr.provider)}
</div>
<p class="gen">${e(m.generatedLabel)}</p>
</section>

</div>
</body>
</html>
`;
}
