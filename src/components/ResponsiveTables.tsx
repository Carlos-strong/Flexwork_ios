"use client";

import { useEffect } from "react";

// ---------------------------------------------------------------------------
// Tableaux responsives (2026-12-19) — complément JS de la règle CSS `table.rt`
// (src/app/globals.css). Monté une seule fois dans le layout racine, il couvre tous les
// tableaux marqués `rt`, y compris ceux rendus ou re-rendus après coup (MutationObserver).
//
//   - Mode carte (`rt-stack`) sous 1024 px, OU dès que le tableau ne tient pas dans son conteneur
//     (pages à barre latérale, tableaux larges) : chaque ligne devient une carte, la CSS affiche
//     devant chaque valeur le libellé de sa colonne, lu dans `data-label`. Ce composant recopie ce
//     libellé depuis l'en-tête (colSpan compris) — sans l'écrire à la main dans les 30 tableaux.
//     Aucun défilement horizontal, aucune colonne hors écran.
//   - En tableau, l'en-tête d'une colonne prend l'alignement de ses cellules : un titre aligné à
//     gauche au-dessus de montants alignés à droite décalait visuellement la colonne.
//
// N'observe que l'arbre (childList/characterData), jamais les attributs : écrire `data-label`
// ne relance donc pas l'observateur.
// ---------------------------------------------------------------------------

const DESKTOP = "(min-width: 1024px)";

function headerLabels(table: HTMLTableElement): string[] {
  const row = table.tHead?.rows[table.tHead.rows.length - 1];
  if (!row) return [];
  const labels: string[] = [];
  for (const th of Array.from(row.cells)) {
    // Un en-tête d'icônes sans texte (ex. colonne d'actions) garde son nom accessible.
    const text = (th.textContent ?? "").replace(/\s+/g, " ").trim() || th.getAttribute("aria-label") || "";
    for (let i = 0; i < Math.max(1, th.colSpan); i++) labels.push(text);
  }
  return labels;
}

function normalizeAlign(value: string): string {
  if (value === "start" || value === "left" || value === "-webkit-left") return "left";
  if (value === "end" || value === "right" || value === "-webkit-right") return "right";
  return value;
}

// Largeur naturelle mesurée en mode tableau, pour savoir quand on peut y revenir : en mode carte,
// le tableau tient toujours dans son conteneur, on ne peut plus la mesurer.
const naturalWidth = new WeakMap<HTMLTableElement, number>();

function updateStack(table: HTMLTableElement, desktop: boolean): boolean {
  const container = table.parentElement;
  const available = container ? container.clientWidth : window.innerWidth;
  const stacked = table.classList.contains("rt-stack");
  if (!desktop) {
    if (!stacked) table.classList.add("rt-stack");
    return true;
  }
  if (stacked) {
    const natural = naturalWidth.get(table);
    if (natural !== undefined && natural > available + 1) return true;
    table.classList.remove("rt-stack");
  }
  // Mode tableau : le tableau (w-full + largeur minimale) déborde-t-il de son conteneur ?
  const width = Math.max(table.scrollWidth, table.offsetWidth);
  naturalWidth.set(table, width);
  if (width > available + 1) {
    table.classList.add("rt-stack");
    return true;
  }
  return false;
}

// Un tableau affiché en blocs/grille perd sa sémantique dans certains navigateurs (Safari) : les
// rôles ARIA la rétablissent pour les lecteurs d'écran. Sans effet visuel, laissés en place.
function keepSemantics(table: HTMLTableElement) {
  const set = (el: Element, role: string) => {
    if (!el.hasAttribute("role")) el.setAttribute("role", role);
  };
  set(table, "table");
  for (const group of Array.from(table.querySelectorAll(":scope > thead, :scope > tbody, :scope > tfoot"))) set(group, "rowgroup");
  for (const row of Array.from(table.rows)) {
    set(row, "row");
    for (const cell of Array.from(row.cells)) {
      const header = cell.tagName === "TH";
      set(cell, header ? (cell.closest("thead") ? "columnheader" : "rowheader") : "cell");
    }
  }
}

function enhance(table: HTMLTableElement, desktop: boolean) {
  const labels = headerLabels(table);
  if (labels.length === 0) return;
  const stacked = updateStack(table, desktop);
  if (stacked) keepSemantics(table);

  let reference: HTMLTableRowElement | null = null;
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      let col = 0;
      let spans = false;
      for (const cell of Array.from(row.cells)) {
        const label = cell.colSpan > 1 ? "" : labels[col] ?? "";
        if (cell.colSpan > 1) spans = true;
        if (cell.getAttribute("data-label") !== label) cell.setAttribute("data-label", label);
        col += Math.max(1, cell.colSpan);
      }
      // Ligne de référence pour l'alignement : la première ligne « normale » (pas un état vide
      // ni une ligne de détail fusionnée).
      if (!reference && !spans && row.cells.length === labels.length) reference = row;
    }
  }

  if (stacked || !reference) return;
  const ths = Array.from(table.tHead!.rows[table.tHead!.rows.length - 1].cells);
  ths.forEach((th, i) => {
    const cell = reference!.cells[i];
    if (!cell || th.colSpan > 1) return;
    // Seul un alignement EXPLICITE (droite, centre) est recopié : « gauche » est aussi la valeur
    // par défaut d'une cellule dont le contenu est aligné autrement (ex. boutons en flex
    // justify-end), et y ramener l'en-tête le décalerait.
    const want = normalizeAlign(getComputedStyle(cell).textAlign);
    if (want !== "right" && want !== "center") return;
    if (normalizeAlign(getComputedStyle(th).textAlign) !== want) th.style.textAlign = want;
  });
}

export function ResponsiveTables() {
  useEffect(() => {
    const media = window.matchMedia(DESKTOP);
    let frame = 0;
    const run = () => {
      frame = 0;
      document.querySelectorAll<HTMLTableElement>("table.rt").forEach((t) => enhance(t, media.matches));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(run);
    };
    run();
    // L'attribut `class` de <table> est écrit ici même : on n'observe que l'arbre et le texte.
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    media.addEventListener("change", schedule);
    // Largeur disponible qui change sans mutation (redimensionnement, barre latérale repliée).
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
