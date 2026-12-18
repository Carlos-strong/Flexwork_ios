"use client";

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

// Description d'une ligne de devis (2026-12-19) : un champ d'une ligne coupait le texte saisi
// (« Ponçage et ' »). La zone grandit avec son contenu — tout ce qui est saisi reste visible,
// dans le tableau comme sur mobile. Entrée n'insère pas de retour à la ligne : une ligne de
// devis reste un libellé, le texte passe simplement à la ligne à l'affichage.
export function AutoGrowTextarea({ value, className = "", ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      className={`resize-none overflow-hidden leading-5 ${className}`}
      {...rest}
    />
  );
}
