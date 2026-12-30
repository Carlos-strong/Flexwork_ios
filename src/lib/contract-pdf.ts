// Export PDF du contrat (2026-11-30) — même modèle que l'export HTML (src/lib/contract-html.ts),
// dessiné avec pdf-lib : bandeau marque + référence, titre, pastille d'état des signatures,
// encadré « L'essentiel », cartes Parties, articles numérotés (paragraphes, étapes, tableau,
// déclarations), signatures avec QR, pied de page paginé. Serveur uniquement.

import QRCode from "qrcode";
import {
  PDFDocument,
  StandardFonts,
  fill,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingRgbColor,
  type Color,
  type PDFFont,
  type PDFOperator,
  type PDFPage,
} from "pdf-lib";
import type { ContractBlock, ContractDocumentModel, ContractSignatureView } from "@/lib/contract-model";

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MX = 42.5; // 15 mm
const MT = 45; // 16 mm
const MB = 51; // 18 mm
const CW = PAGE_W - MX * 2;

const c = (r: number, g: number, b: number) => rgb(r / 255, g / 255, b / 255);
const INK = c(23, 33, 30);
const MUTED = c(91, 102, 99);
const LINE = c(220, 225, 221);
const TEAL = c(15, 92, 77);
const TEAL_SOFT = c(232, 243, 240);
const OK = c(22, 101, 52);
const WARN = c(146, 64, 14);
const WARN_SOFT = c(255, 246, 227);
const BAD = c(180, 35, 24);
const BAD_SOFT = c(254, 236, 235);
const WHITE = rgb(1, 1, 1);

const BODY = 9.6;
const LH = 1.5;

type Fonts = { regular: PDFFont; bold: PDFFont };

class ContractPdf {
  private page!: PDFPage;
  private pages: PDFPage[] = [];
  private y = 0;
  private safeCache = new Map<string, boolean>();

  constructor(
    private pdf: PDFDocument,
    private f: Fonts,
    private m: ContractDocumentModel,
    private qr: { client: QrMatrix | null; provider: QrMatrix | null }
  ) {}

  /**
   * QR code dessiné en VECTORIEL, module par module (2026-12-11). Il était auparavant encodé en
   * PNG (qrcode → pngjs → deflate) puis décodé par pdf-lib (pako → inflate) pour être intégré
   * comme image : dans le bundle serveur de Next, ce aller-retour zlib cassait
   * (« invalid distance too far back ») et l'export PDF répondait 500. Le vectoriel supprime
   * l'aller-retour et reste net à toute échelle d'impression.
   *
   * Rendu groupé : les modules sombres contigus d'une ligne forment un seul rectangle, et tous
   * les rectangles sont remplis en UNE opération (une couleur, un `fill`). Mesuré : ~30 % plus
   * rapide que l'ancien PNG ; un `drawRectangle` par module était, lui, presque deux fois plus
   * lent (chaque appel empile état graphique, couleur et remplissage). Un remplissage unique
   * fond aussi les rectangles en une seule forme : pas de filets blancs entre deux lignes.
   * Zone de silence de QR_QUIET modules blancs autour du code (norme ISO/IEC 18004 : 4). Elle
   * était d'un seul module, avec un cadre gris juste autour : les lecteurs de téléphone ne
   * trouvaient pas les repères (2026-12-11).
   */
  private drawQr(qr: QrMatrix, x: number, y: number, side: number) {
    const cell = side / (qr.size + 2 * QR_QUIET);
    this.page.drawRectangle({ x, y, width: side, height: side, color: rgb(1, 1, 1) });
    const ops: PDFOperator[] = [pushGraphicsState(), setFillingRgbColor(QR_DARK_RGB[0], QR_DARK_RGB[1], QR_DARK_RGB[2])];
    for (let r = 0; r < qr.size; r++) {
      const ry = y + side - (r + QR_QUIET + 1) * cell;
      let c = 0;
      while (c < qr.size) {
        if (!qr.data[r * qr.size + c]) {
          c++;
          continue;
        }
        const start = c;
        while (c < qr.size && qr.data[r * qr.size + c]) c++;
        ops.push(rectangle(x + (start + QR_QUIET) * cell, ry, (c - start) * cell, cell));
      }
    }
    ops.push(fill(), popGraphicsState());
    this.page.pushOperators(...ops);
  }

  render() {
    this.newPage();
    this.header();
    this.essentials();
    this.parties();
    this.para(this.m.preamble, { color: MUTED, gap: 4 });
    for (const a of this.m.articles) this.article(a);
    this.signatures();
    this.pages.forEach((p, i) => this.footer(p, i));
  }

  // ── Pages ──
  private newPage() {
    this.page = this.pdf.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = PAGE_H - MT;
  }
  private ensure(h: number) {
    if (this.y - h < MB) this.newPage();
  }
  private footer(p: PDFPage, i: number) {
    const left = this.safe(`Jobkito · Contrat ${this.m.reference} · ${this.m.objet}`);
    p.drawText(left, { x: MX, y: 26, size: 7.2, font: this.f.regular, color: MUTED, maxWidth: CW - 90 });
    const right = `Page ${i + 1} sur ${this.pages.length}`;
    p.drawText(right, { x: PAGE_W - MX - this.f.regular.widthOfTextAtSize(right, 7.2), y: 26, size: 7.2, font: this.f.regular, color: MUTED });
  }

  // ── Texte ──
  // Helvetica (WinAnsi) ne porte pas tous les caractères Unicode : ceux qu'elle ne sait pas
  // encoder sont remplacés plutôt que de faire échouer tout l'export.
  private safe(s: string): string {
    let out = "";
    for (const ch of s.replace(/[   ]/g, " ").replace(/[‐‑]/g, "-")) {
      let ok = this.safeCache.get(ch);
      if (ok === undefined) {
        try {
          this.f.regular.encodeText(ch);
          ok = true;
        } catch {
          ok = false;
        }
        this.safeCache.set(ch, ok);
      }
      out += ok ? ch : "?";
    }
    return out;
  }
  private w(s: string, size: number, font = this.f.regular) {
    return font.widthOfTextAtSize(s, size);
  }
  // Découpe par mots, et par caractères pour un mot plus long que la ligne (e-mail, référence).
  private wrap(text: string, size: number, maxW: number, font = this.f.regular): string[] {
    const lines: string[] = [];
    let cur = "";
    // Ponctuation haute française (« ; », « : », « ? », « ! », « » ») jamais rejetée en début de
    // ligne : l'espace qui la précède est insécable le temps de la découpe.
    const glued = this.safe(text).replace(/ ([;:!?»])/g, "\u0001$1").replace(/« /g, "«\u0001");
    for (const word of glued.split(/\s+/).filter(Boolean).map((wd) => wd.replace(/\u0001/g, " "))) {
      const test = cur ? `${cur} ${word}` : word;
      if (this.w(test, size, font) <= maxW) {
        cur = test;
        continue;
      }
      if (cur) lines.push(cur);
      if (this.w(word, size, font) <= maxW) {
        cur = word;
        continue;
      }
      let chunk = "";
      for (const ch of word) {
        if (this.w(chunk + ch, size, font) > maxW && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else chunk += ch;
      }
      cur = chunk;
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  }
  private text(s: string, x: number, y: number, size: number, opts: { font?: PDFFont; color?: Color } = {}) {
    this.page.drawText(s, { x, y, size, font: opts.font ?? this.f.regular, color: opts.color ?? INK });
  }
  /** Paragraphe enveloppé à partir du curseur ; renvoie la hauteur consommée. */
  private para(t: string, o: { size?: number; color?: Color; font?: PDFFont; indent?: number; width?: number; gap?: number } = {}) {
    const size = o.size ?? BODY;
    const indent = o.indent ?? 0;
    const lines = this.wrap(t, size, (o.width ?? CW) - indent, o.font);
    for (const ln of lines) {
      this.ensure(size * LH);
      this.text(ln, MX + indent, this.y - size, size, { font: o.font, color: o.color });
      this.y -= size * LH;
    }
    this.y -= o.gap ?? 0;
  }

  // ── Formes ──
  private round(x: number, top: number, w: number, h: number, r: number, o: { fill?: Color; border?: Color; bw?: number; dash?: boolean }) {
    const rr = Math.min(r, w / 2, h / 2);
    const path = `M ${rr} 0 H ${w - rr} Q ${w} 0 ${w} ${rr} V ${h - rr} Q ${w} ${h} ${w - rr} ${h} H ${rr} Q 0 ${h} 0 ${h - rr} V ${rr} Q 0 0 ${rr} 0 Z`;
    this.page.drawSvgPath(path, {
      x,
      y: top,
      color: o.fill,
      borderColor: o.border,
      borderWidth: o.border ? (o.bw ?? 0.7) : 0,
      borderDashArray: o.dash ? [2.5, 2] : undefined,
    });
  }
  private check(x: number, y: number, color: Color, s = 1) {
    this.page.drawLine({ start: { x, y: y + 3 * s }, end: { x: x + 2.6 * s, y: y + 0.6 * s }, thickness: 1.4 * s, color });
    this.page.drawLine({ start: { x: x + 2.6 * s, y: y + 0.6 * s }, end: { x: x + 7 * s, y: y + 5.6 * s }, thickness: 1.4 * s, color });
  }

  // ── En-tête ──
  private header() {
    const top = this.y;
    this.text("Jobkito", MX, top - 13, 13, { font: this.f.bold, color: TEAL });
    const refB = this.m.reference;
    const bw = this.w(refB, 8.6, this.f.bold);
    const lab = "Référence ";
    this.text(refB, PAGE_W - MX - bw, top - 11, 8.6, { font: this.f.bold });
    this.text(lab, PAGE_W - MX - bw - this.w(lab, 8.6), top - 11, 8.6, { color: MUTED });
    this.y = top - 22;
    this.page.drawLine({ start: { x: MX, y: this.y }, end: { x: PAGE_W - MX, y: this.y }, thickness: 2, color: TEAL });
    this.y -= 24;

    for (const ln of this.wrap("Contrat de prestation de services", 21, CW, this.f.bold)) {
      this.text(ln, MX, this.y - 18, 21, { font: this.f.bold });
      this.y -= 25;
    }
    this.y -= 2;
    this.para(`Mission : ${this.m.objet}`, { size: 11, color: MUTED, gap: 6 });

    // Pastille d'état des signatures.
    const tone = this.m.status.tone;
    const [bg, fg] = tone === "signed" ? [TEAL_SOFT, TEAL] : tone === "cancelled" ? [BAD_SOFT, BAD] : [WARN_SOFT, WARN];
    const label = this.wrap(this.m.status.text, 8.6, CW - 34, this.f.bold)[0];
    const pw = this.w(label, 8.6, this.f.bold) + 34;
    const ph = 19;
    this.round(MX, this.y, pw, ph, ph / 2, { fill: bg });
    if (tone === "signed") this.check(MX + 10, this.y - 13, fg, 1);
    else {
      this.page.drawCircle({ x: MX + 13.5, y: this.y - ph / 2, size: 4.2, borderColor: fg, borderWidth: 1.2 });
      this.page.drawLine({ start: { x: MX + 13.5, y: this.y - ph / 2 }, end: { x: MX + 13.5, y: this.y - ph / 2 + 2.6 }, thickness: 1.1, color: fg });
    }
    this.text(label, MX + 23, this.y - 12.8, 8.6, { font: this.f.bold, color: fg });
    this.y -= ph + 18;
  }

  // ── L'essentiel ──
  private essentials() {
    const pad = 14;
    const gap = 12;
    const colW = (CW - pad * 2 - gap * 3) / 4;
    const cols = this.m.essentials.map((x) => ({
      x,
      value: this.wrap(x.value, 11, colW, this.f.bold),
      hint: this.wrap(x.hint, 8.2, colW),
    }));
    const colH = Math.max(...cols.map((cc) => 11 + cc.value.length * 13.5 + 2 + cc.hint.length * 10.5));
    const note = this.wrap(this.m.essentialsNote, 8, CW - pad * 2);
    const h = pad + 10 + 10 + colH + 8 + note.length * 11 + pad - 4;
    this.ensure(h + 14);
    const top = this.y;
    this.round(MX, top, CW, h, 10, { fill: TEAL_SOFT });
    let y = top - pad - 8.4;
    this.text("L'ESSENTIEL EN UN COUP D'ŒIL", MX + pad, y, 8.4, { font: this.f.bold, color: TEAL });
    y -= 18;
    cols.forEach((cc, i) => {
      const x = MX + pad + i * (colW + gap);
      let yy = y;
      this.text(this.safe(cc.x.label.toUpperCase()), x, yy - 7.8, 7.8, { color: MUTED });
      yy -= 11;
      for (const ln of cc.value) {
        this.text(ln, x, yy - 11, 11, { font: this.f.bold });
        yy -= 13.5;
      }
      yy -= 2;
      for (const ln of cc.hint) {
        this.text(ln, x, yy - 8.2, 8.2, { color: MUTED });
        yy -= 10.5;
      }
    });
    y -= colH + 8;
    for (const ln of note) {
      this.text(ln, MX + pad, y - 8, 8, { color: MUTED });
      y -= 11;
    }
    this.y = top - h - 16;
  }

  // ── Parties ──
  private parties() {
    const gap = 12;
    const cw = (CW - gap) / 2;
    const padX = 14;
    const padY = 12;
    const labelW = 62;
    const valW = cw - padX * 2 - labelW - 8;
    const layout = [this.m.parties.client, this.m.parties.provider].map((p) => {
      const name = this.wrap(p.name, 12, cw - padX * 2, this.f.bold);
      const lines = p.lines.map((l) => ({ label: l.label, value: this.wrap(l.value, 8.8, valW) }));
      const h = padY + 10 + 4 + name.length * 15 + 6 + lines.reduce((acc, l) => acc + l.value.length * 12 + 2, 0) + padY;
      return { p, name, lines, h };
    });
    const h = Math.max(...layout.map((l) => l.h));
    this.ensure(h + 14);
    const top = this.y;
    layout.forEach((l, i) => {
      const x = MX + i * (cw + gap);
      this.round(x, top, cw, h, 10, { border: LINE });
      let y = top - padY - 7.8;
      this.text(this.safe(l.p.heading.toUpperCase()), x + padX, y, 7.8, { font: this.f.bold, color: TEAL });
      y -= 6;
      for (const ln of l.name) {
        this.text(ln, x + padX, y - 12, 12, { font: this.f.bold });
        y -= 15;
      }
      y -= 6;
      for (const line of l.lines) {
        this.text(this.safe(line.label), x + padX, y - 8.8, 8.8, { color: MUTED });
        for (const v of line.value) {
          this.text(v, x + padX + labelW + 8, y - 8.8, 8.8);
          y -= 12;
        }
        y -= 2;
      }
    });
    this.y = top - h - 14;
  }

  // ── Articles ──
  private article(a: ContractDocumentModel["articles"][number]) {
    const indent = 31;
    // Le titre ne reste jamais seul en bas de page : il part avec au moins trois lignes.
    this.ensure(22 + BODY * LH * 3 + 16);
    this.y -= 16;
    const top = this.y;
    this.round(MX, top, 22, 22, 6, { fill: TEAL });
    const n = String(a.number);
    this.text(n, MX + 11 - this.w(n, 9, this.f.bold) / 2, top - 14.6, 9, { font: this.f.bold, color: WHITE });
    const titleLines = this.wrap(a.title, 11, CW - indent, this.f.bold);
    titleLines.forEach((ln, i) => this.text(ln, MX + indent, top - 14.8 - i * 14, 11, { font: this.f.bold }));
    this.y = top - Math.max(22, titleLines.length * 14 + 6) - 6;
    for (const b of a.blocks) this.block(b, indent);
  }

  private block(b: ContractBlock, indent: number) {
    const width = CW;
    switch (b.kind) {
      case "p":
        this.para(b.text, { indent, width, gap: 6 });
        return;
      case "steps":
        this.y -= 2;
        b.items.forEach((item, i) => {
          const lines = this.wrap(item, BODY, CW - indent - 28);
          this.ensure(BODY * LH * Math.min(lines.length, 2));
          const cx = MX + indent + 9;
          const cy = this.y - 6.6;
          this.page.drawCircle({ x: cx, y: cy, size: 7.6, borderColor: TEAL, borderWidth: 1.3 });
          const num = String(i + 1);
          this.text(num, cx - this.w(num, 7.8, this.f.bold) / 2, cy - 2.8, 7.8, { font: this.f.bold, color: TEAL });
          for (const ln of lines) {
            this.ensure(BODY * LH);
            this.text(ln, MX + indent + 28, this.y - BODY, BODY);
            this.y -= BODY * LH;
          }
          this.y -= 5;
        });
        this.y -= 4;
        return;
      case "decl": {
        const labelW = 96;
        this.y -= 2;
        for (const item of b.items) {
          const lines = this.wrap(item.value, 9, CW - indent - labelW - 10);
          this.ensure(lines.length * 13.5);
          this.text(this.safe(item.label), MX + indent, this.y - 9, 9, { color: MUTED });
          for (const ln of lines) {
            this.text(ln, MX + indent + labelW + 10, this.y - 9, 9);
            this.y -= 13.5;
          }
          this.y -= 2;
        }
        this.y -= 6;
        return;
      }
      case "table":
        this.table(b, indent);
        return;
    }
  }

  private table(b: Extract<ContractBlock, { kind: "table" }>, indent: number) {
    const x0 = MX + indent;
    const tw = CW - indent;
    // 4 colonnes (forfait), 5 (contrat au temps), 6 (chiffrage du devis : unité, quantité, PU).
    const fr =
      { 4: [0.08, 0.52, 0.18, 0.22], 5: [0.08, 0.38, 0.14, 0.2, 0.2], 6: [0.07, 0.33, 0.12, 0.13, 0.17, 0.18] }[b.columns.length] ??
      b.columns.map(() => 1 / b.columns.length);
    const widths = fr.map((f) => f * tw);
    const xs = widths.map((_, i) => x0 + widths.slice(0, i).reduce((a, v) => a + v, 0));
    const pad = 8;
    const draw = (cells: string[], y: number, o: { size: number; font: PDFFont; color: Color }, upper = false) => {
      let maxLines = 1;
      cells.forEach((cell, ci) => {
        const lines = this.wrap(upper ? cell.toUpperCase() : cell, o.size, widths[ci] - pad * 2, o.font);
        maxLines = Math.max(maxLines, lines.length);
        lines.forEach((ln, li) => {
          const lx = b.numeric.includes(ci) ? xs[ci] + widths[ci] - pad - this.w(ln, o.size, o.font) : xs[ci] + pad;
          this.text(ln, lx, y - pad - o.size + 1 - li * (o.size + 3), o.size, { font: o.font, color: o.color });
        });
      });
      return maxLines * (o.size + 3) + pad * 2 - 3;
    };
    const measure = (cells: string[], size: number, font: PDFFont) =>
      Math.max(...cells.map((cell, ci) => this.wrap(cell, size, widths[ci] - pad * 2, font).length)) * (size + 3) + pad * 2 - 3;

    this.y -= 6;
    // En-tête + première ligne ensemble.
    this.ensure(measure(b.columns, 7.8, this.f.bold) + measure(b.rows[0] ?? [""], 9, this.f.regular));
    let y = this.y;
    // En-tête du tableau, répété en haut de page quand les lignes débordent.
    const head = () => {
      y -= draw(b.columns, y, { size: 7.8, font: this.f.bold, color: TEAL }, true);
      this.page.drawLine({ start: { x: x0, y }, end: { x: x0 + tw, y }, thickness: 1.5, color: TEAL });
    };
    head();
    for (const r of b.rows) {
      const rh = measure(r, 9, this.f.regular);
      if (y - rh < MB) {
        this.newPage();
        y = this.y;
        head();
      }
      draw(r, y, { size: 9, font: this.f.regular, color: INK });
      y -= rh;
      this.page.drawLine({ start: { x: x0, y }, end: { x: x0 + tw, y }, thickness: 0.7, color: LINE });
    }
    // Ligne de total : libellé sur toutes les colonnes sauf la dernière.
    const th = 26;
    if (y - th - 2 < MB) {
      this.newPage();
      y = this.y;
    }
    y -= 2;
    this.round(x0, y, tw, th, 6, { fill: TEAL_SOFT });
    const label = this.wrap(b.totalLabel, 9, tw - widths[widths.length - 1] - pad * 2, this.f.bold)[0];
    this.text(label, x0 + pad, y - 16.5, 9, { font: this.f.bold });
    const tv = this.safe(b.totalValue);
    this.text(tv, x0 + tw - pad - this.w(tv, 9, this.f.bold), y - 16.5, 9, { font: this.f.bold });
    this.y = y - th - 10;
  }

  // ── Signatures ──
  private signatures() {
    const lead = this.wrap(this.m.signatureLead, 9, CW);
    const gap = 12;
    const cw = (CW - gap) / 2;
    // 34 mm (2026-12-11, 26 mm auparavant). Le QR transporte ~390 caractères (version 14,
    // 73 modules) : à 26 mm, avec sa marge, aucun lecteur de téléphone ne le lisait — décodage
    // vérifié en rendu à 72-216 dpi, seul 288 dpi passait. Voir drawQr pour la zone de silence.
    const qrS = 96.4;
    const padX = 14;
    const metaW = cw - padX * 2 - qrS - 12;
    const metas = this.m.signatures.map((s) => [s.roleLabel, s.fingerprint, s.certRef].filter(Boolean).flatMap((m) => this.wrap(m as string, 7.8, metaW)));
    const names = this.m.signatures.map((s) => this.wrap(s.name, 10.5, metaW, this.f.bold));
    const rowH = Math.max(qrS, ...names.map((n, i) => n.length * 13 + metas[i].length * 11.3));
    const cardH = 12 + 7.8 + 10 + rowH + 10 + 9 + 26 + 12;
    const total = 22 + 16 + lead.length * 13.5 + 12 + cardH + 30;
    this.ensure(total);
    this.y -= 22;
    this.text("Signatures électroniques", MX, this.y - 11, 11, { font: this.f.bold });
    this.y -= 17;
    for (const ln of lead) {
      this.text(ln, MX, this.y - 9, 9, { color: MUTED });
      this.y -= 13.5;
    }
    this.y -= 12;
    const top = this.y;
    this.m.signatures.forEach((s, i) => this.signatureCard(s, MX + i * (cw + gap), top, cw, cardH, qrS, names[i], metas[i], i === 0 ? this.qr.client : this.qr.provider));
    this.y = top - cardH - 16;
    const gen = this.safe(this.m.generatedLabel);
    this.text(gen, (PAGE_W - this.w(gen, 7.8)) / 2, this.y - 7.8, 7.8, { color: MUTED });
    this.y -= 14;
  }

  private signatureCard(s: ContractSignatureView, x: number, top: number, w: number, h: number, qrS: number, name: string[], meta: string[], qr: QrMatrix | null) {
    const padX = 14;
    this.round(x, top, w, h, 10, { border: LINE });
    let y = top - 12 - 7.8;
    this.text(this.safe(s.heading.toUpperCase()), x + padX, y, 7.8, { font: this.f.bold, color: TEAL });
    y -= 10;
    const rowTop = y;
    if (qr) {
      // Pas de cadre autour d'un QR signé : un trait dans sa zone de silence gênait la
      // détection des repères (même cause que la marge d'un seul module, voir drawQr).
      this.drawQr(qr, x + padX, rowTop - qrS, qrS);
    } else {
      this.round(x + padX, rowTop, qrS, qrS, 4, { border: LINE, dash: true });
      const t1 = "QR code à";
      const t2 = "la signature";
      this.text(t1, x + padX + (qrS - this.w(t1, 7)) / 2, rowTop - qrS / 2 + 2, 7, { color: MUTED });
      this.text(t2, x + padX + (qrS - this.w(t2, 7)) / 2, rowTop - qrS / 2 - 7, 7, { color: MUTED });
    }
    const tx = x + padX + qrS + 12;
    let ty = rowTop;
    for (const ln of name) {
      this.text(ln, tx, ty - 10.5, 10.5, { font: this.f.bold });
      ty -= 13;
    }
    for (const ln of meta) {
      this.text(ln, tx, ty - 7.8, 7.8, { color: MUTED });
      ty -= 11.3;
    }
    const rowH = Math.max(qrS, rowTop - ty);
    y = rowTop - rowH - 10;
    this.page.drawLine({ start: { x: x + padX, y }, end: { x: x + w - padX, y }, thickness: 0.7, color: LINE });
    y -= 9;
    if (s.signedAtLabel) {
      this.page.drawCircle({ x: x + padX + 8, y: y - 8, size: 7, borderColor: OK, borderWidth: 1.4 });
      this.check(x + padX + 4.6, y - 10.2, OK, 0.85);
      this.text("Signature vérifiable", x + padX + 22, y - 8.8, 8.8, { font: this.f.bold, color: OK });
      this.text(this.safe(s.signedAtLabel), x + padX + 22, y - 20.5, 8.4, { color: MUTED });
    } else {
      this.text("En attente de signature", x + padX, y - 10, 8.8, { color: MUTED });
    }
  }
}

/** Matrice d'un QR code : `size` × `size` modules, `data` ligne par ligne (1 = sombre). */
type QrMatrix = { size: number; data: Uint8Array };

/** Zone de silence autour du QR, en modules (norme : 4). */
const QR_QUIET = 4;
const QR_DARK_RGB = [0x17 / 255, 0x21 / 255, 0x1e / 255] as const; // #17211E, comme l'export HTML

// Correction d'erreur « L » (2026-12-11, « M » auparavant) : ~390 caractères tiennent en version 12
// (65 modules) au lieu de 14 (73), soit des modules ~12 % plus gros. Mesuré sur un vrai contrat
// rendu en image : lu à 108, 144, 216 et 288 dpi en L, avec un échec à 216 dpi en M. Un document
// imprimé ou affiché n'a pas besoin de la tolérance aux dégâts de M ; il a besoin d'être lu.
function qrMatrix(payload: string | null): QrMatrix | null {
  if (!payload) return null;
  const { modules } = QRCode.create(payload, { errorCorrectionLevel: "L" });
  return { size: modules.size, data: modules.data };
}

/**
 * PDF du contrat. `qr` : contenu (JSON) du QR de chaque signature, null tant que la partie
 * n'a pas signé — le QR est dessiné en vectoriel ici même (voir ContractPdf.drawQr).
 */
export async function renderContractPdf(m: ContractDocumentModel, qr: { client: string | null; provider: string | null }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Contrat de prestation de services — ${m.reference}`);
  pdf.setAuthor("Jobkito");
  pdf.setSubject(`Mission : ${m.objet}`);
  const [regular, bold] = await Promise.all([pdf.embedFont(StandardFonts.Helvetica), pdf.embedFont(StandardFonts.HelveticaBold)]);
  new ContractPdf(pdf, { regular, bold }, m, { client: qrMatrix(qr.client), provider: qrMatrix(qr.provider) }).render();
  return pdf.save();
}
