"use client";

import { useEffect, useState } from "react";
import { parseQuantity } from "@/lib/devis-units";

// Quantité d'une ligne de devis (2026-12-18). L'ancien champ `type=number` de 72 px laissait
// les flèches du navigateur masquer les chiffres, et ramenait toute saisie à un entier ≥ 1 à
// chaque frappe : « 2,5 » m² devenait impossible à taper. Champ texte au clavier décimal : la
// saisie reste telle quelle, la ligne n'est mise à jour qu'avec une quantité valide, et le
// champ reprend la dernière valeur valide quand on le quitte.
export function QuantityInput({
  value,
  onChange,
  className,
  ariaLabel = "Quantité",
}: {
  value: number;
  onChange: (n: number) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(() => formatQuantity(value));
  useEffect(() => {
    // Valeur changée de l'extérieur (brouillon restauré, ligne déplacée) : on la reprend.
    if (parseQuantity(text) !== value) setText(formatQuantity(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const invalid = parseQuantity(text) === null;
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = parseQuantity(e.target.value);
        if (n !== null) onChange(n);
      }}
      onBlur={() => setText(formatQuantity(value))}
      className={`${className ?? ""} ${invalid ? "border-[#FCA5A5] bg-[#FEECEB]" : ""}`}
    />
  );
}

function formatQuantity(n: number): string {
  return String(n).replace(".", ",");
}
