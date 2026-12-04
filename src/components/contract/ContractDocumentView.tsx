// Corps du contrat à l'écran (2026-11-30) — même modèle que les exports HTML et PDF
// (src/lib/contract-model.ts) : en-tête marque + référence, pastille d'état des signatures,
// « L'essentiel en un coup d'œil », cartes Parties, articles numérotés. Les signatures sont
// gérées par la colonne « Signatures » de la page, pas ici.

import type { ReactNode } from "react";
import { Check, Clock, Download, Printer } from "lucide-react";
import type { ContractBlock, ContractDocumentModel } from "@/lib/contract-model";

const TONE: Record<ContractDocumentModel["status"]["tone"], string> = {
  signed: "bg-[#E8F3F0] text-[#0F5C4D]",
  pending: "bg-[#FFF6E3] text-[#92400E]",
  cancelled: "bg-[#FEECEB] text-[#B42318]",
};

function Block({ b }: { b: ContractBlock }) {
  switch (b.kind) {
    case "p":
      return <p className="mb-1.5">{b.text}</p>;
    case "steps":
      return (
        <ol className="my-2 space-y-1.5">
          {b.items.map((item, i) => (
            <li key={i} className="flex gap-2.5">
              <span
                aria-hidden
                className="mt-[3px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-[1.5px] border-[#0F5C4D] text-[10px] font-bold text-[#0F5C4D]"
              >
                {i + 1}
              </span>
              <span className="sr-only">{i + 1}. </span>
              <span>{item}</span>
            </li>
          ))}
        </ol>
      );
    case "decl":
      return (
        <dl className="my-1.5 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-[13.5px]">
          {b.items.map((i) => (
            <div key={i.label} className="contents">
              <dt className="text-[#5B6663]">{i.label}</dt>
              <dd className="m-0">{i.value}</dd>
            </div>
          ))}
        </dl>
      );
    case "table":
      return (
        <div className="my-2.5 overflow-x-auto">
          <table className="w-full min-w-[460px] border-collapse text-[13px]">
            <thead>
              <tr>
                {b.columns.map((col, ci) => (
                  <th
                    key={col}
                    scope="col"
                    className={`border-b-[1.5px] border-[#0F5C4D] bg-transparent px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0F5C4D] ${b.numeric.includes(ci) ? "text-right" : "text-left"}`}
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, ri) => (
                <tr key={ri} className="hover:bg-transparent">
                  {row.map((cell, ci) => (
                    <td key={ci} className={`border-b border-[#DCE1DD] px-2 py-2 ${b.numeric.includes(ci) ? "whitespace-nowrap text-right" : ""}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="bg-[#E8F3F0] font-bold hover:bg-[#E8F3F0]">
                <td colSpan={b.columns.length - 1} className="rounded-l-md px-2 py-2">
                  {b.totalLabel}
                </td>
                <td className="whitespace-nowrap rounded-r-md px-2 py-2 text-right">{b.totalValue}</td>
              </tr>
            </tbody>
          </table>
        </div>
      );
  }
}

export function ContractDocumentView({ model, missionId, footer }: { model: ContractDocumentModel; missionId: string; footer?: ReactNode }) {
  const docHref = `/api/missions/${missionId}/contract/document`;
  return (
    <article className="min-w-0 overflow-hidden rounded-3xl border border-[#E7E2F0] bg-white text-[#17211E]">
      <div className="px-5 py-6 lg:px-8 lg:py-8">
        <div className="flex items-center justify-between gap-3 border-b-2 border-[#0F5C4D] pb-2.5">
          <span className="text-[17px] font-bold tracking-[.01em] text-[#0F5C4D]">Flexwork</span>
          <div className="flex items-center gap-1">
            <span className="mr-2 text-[12px] text-[#5B6663]">
              Référence <b className="font-semibold tracking-wider text-[#17211E]">{model.reference}</b>
            </span>
            <a
              href={`${docHref}?format=html`}
              target="_blank"
              rel="noreferrer"
              title="Version imprimable"
              aria-label="Ouvrir la version imprimable du contrat"
              className="grid h-9 w-9 place-items-center rounded-lg text-[#0F5C4D] transition hover:bg-[#E8F3F0]"
            >
              <Printer className="h-[18px] w-[18px]" aria-hidden />
            </a>
            <a
              href={`${docHref}?format=pdf`}
              target="_blank"
              rel="noreferrer"
              title="Télécharger le contrat (PDF)"
              aria-label="Télécharger le contrat (PDF)"
              className="grid h-9 w-9 place-items-center rounded-lg text-[#0F5C4D] transition hover:bg-[#E8F3F0]"
            >
              <Download className="h-[18px] w-[18px]" aria-hidden />
            </a>
          </div>
        </div>

        <h1 className="mt-5 font-bold leading-tight tracking-[-.01em]" style={{ fontSize: "clamp(22px, 2.8vw, 28px)" }}>
          Contrat de prestation de services
        </h1>
        <p className="mb-3 mt-1.5 text-[15px] text-[#5B6663]">Mission : {model.objet}</p>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${TONE[model.status.tone]}`}>
          {model.status.tone === "signed" ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Clock className="h-3.5 w-3.5" aria-hidden />}
          {model.status.text}
        </span>

        <section aria-label="L'essentiel" className="mb-4 mt-5 rounded-xl bg-[#E8F3F0] px-4 py-3.5">
          <h2 className="mb-2.5 text-[11px] font-bold uppercase tracking-[.09em] text-[#0F5C4D]">L&apos;essentiel en un coup d&apos;œil</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {model.essentials.map((x) => (
              <div key={x.label}>
                <div className="text-[10.5px] uppercase tracking-[.06em] text-[#5B6663]">{x.label}</div>
                <div className="mt-0.5 text-[15px] font-bold leading-tight">{x.value}</div>
                <div className="mt-0.5 text-[12px] text-[#5B6663]">{x.hint}</div>
              </div>
            ))}
          </div>
          <p className="mt-2.5 text-[11.5px] text-[#5B6663]">{model.essentialsNote}</p>
        </section>

        <section aria-label="Les parties" className="mb-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[model.parties.client, model.parties.provider].map((p) => (
            <div key={p.heading} className="rounded-xl border border-[#DCE1DD] px-3.5 py-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-[.09em] text-[#0F5C4D]">{p.heading}</div>
              <div className="mb-2 mt-0.5 text-[16px] font-bold">{p.name}</div>
              <dl className="m-0 grid grid-cols-[76px_1fr] gap-x-2 gap-y-0.5 text-[12.5px]">
                {p.lines.map((l) => (
                  <div key={l.label} className="contents">
                    <dt className="text-[#5B6663]">{l.label}</dt>
                    <dd className="m-0 break-words">{l.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </section>

        <p className="mb-1.5 text-[14px] text-[#5B6663]">{model.preamble}</p>

        <div className="text-[14px] leading-relaxed">
          {model.articles.map((a) => (
            <section key={a.number} className="mt-5" aria-labelledby={`art-${a.number}`}>
              <h2 id={`art-${a.number}`} className="mb-1.5 flex items-center gap-2.5 text-[15px] font-bold">
                <span aria-hidden className="grid h-[24px] w-[24px] shrink-0 place-items-center rounded-md bg-[#0F5C4D] text-[12px] text-white">
                  {a.number}
                </span>
                <span className="sr-only">Article {a.number} — </span>
                {a.title}
              </h2>
              <div className="sm:pl-[34px]">
                {a.blocks.map((b, i) => (
                  <Block key={i} b={b} />
                ))}
              </div>
            </section>
          ))}
        </div>

        {footer}
      </div>
    </article>
  );
}
