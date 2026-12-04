"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  MAX_MEDIATION_PIECES,
  MAX_MEDIATION_PIECE_BYTES,
  MEDIATION_MOTIFS,
  MEDIATION_PROPOSALS,
  isAllowedPieceType,
  motifLabel,
  proposalLabel,
  proposalsForRole,
  type MediationMotif,
  type MediationProposalKind,
} from "@/lib/mediation-opening";

type Piece = { name: string; mimeType: string; size: number; url: string };
type Elements = {
  motif: MediationMotif;
  description: string;
  proposal: MediationProposalKind;
  providerSharePercent?: number;
  pieces: Piece[];
};
type Mediation = {
  id: string;
  reason: string;
  proposedResolution: string | null;
  clientAccepted: boolean | null;
  providerAccepted: boolean | null;
  outcome: "en_cours" | "agreement" | "no_agreement" | "withdrawn";
  createdAt: string;
  negotiationDeadline: string | null;
  clientElements: Elements | null;
  providerElements: Elements | null;
};
type Dossier = {
  role: "client" | "provider" | "other";
  heldAmount: number;
  currency: string;
  negotiationHours: number;
  canOpen: boolean;
  items: Mediation[];
};

const OUTCOME_LABEL: Record<Mediation["outcome"], string> = {
  en_cours: "En cours",
  agreement: "Accord trouvé",
  no_agreement: "Sans accord",
  withdrawn: "Retiré",
};

const OPEN_ERRORS: Record<string, string> = {
  mission_not_mediable: "Un litige ne peut pas être ouvert à cette étape de la mission.",
  work_validated: "Le travail a été validé à 100 % : la mission est acceptée, aucun litige ne peut plus être ouvert. Le paiement suit les clauses du contrat.",
  mediation_already_open: "Un litige est déjà ouvert sur cette mission.",
  too_many_pieces: `${MAX_MEDIATION_PIECES} pièces au plus.`,
  piece_too_large: "Une pièce dépasse 10 Mo.",
  piece_type_not_allowed: "Seuls les photos, vidéos et PDF sont acceptés.",
  proposal_not_allowed: "Cette proposition n'est pas possible pour votre rôle.",
};

function money(n: number, currency: string) {
  return `${Math.round(n).toLocaleString("fr-FR")} ${currency}`;
}

function durationLabel(hours: number) {
  if (hours % 24 === 0) return `${hours / 24} jour${hours / 24 > 1 ? "s" : ""}`;
  return `${hours} heure${hours > 1 ? "s" : ""}`;
}

function NegotiationBanner({ deadline }: { deadline: string }) {
  // Horloge rafraîchie chaque minute : le compte à rebours se lit en heures.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const end = new Date(deadline);
  const left = end.getTime() - now;
  const when = end.toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  if (left <= 0) {
    return (
      <div className="rounded-xl border border-[#E7E2F0] bg-[#F6F5FA] p-3 text-[12.5px] text-[#4A4258]">
        <strong>Délai de négociation écoulé</strong> depuis le {when}. L&apos;Admin Médiation instruit le dossier.
      </div>
    );
  }
  const totalMin = Math.ceil(left / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return (
    <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[12.5px] text-[#92400E] leading-relaxed">
      <strong>Négociation directe jusqu&apos;au {when}</strong> — encore {h > 0 ? `${h} h${m > 0 ? ` ${m} min` : ""}` : `${m} min`}.
      <br />
      Échangez avec l&apos;autre partie pour trouver un accord. Passé ce délai, l&apos;Admin Médiation instruit le dossier.
    </div>
  );
}

function sizeLabel(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

// Litige — maquettes « Ouvrir un litige » et « Litige en cours » (2026-11-27).
// Ouverture structurée (motif, description, pièces, proposition), puis proposition de l'Admin
// Médiation acceptée ou refusée par chaque partie. La plateforme ne tranche jamais.
export default function MediationPage({ params }: { params: { id: string } }) {
  const { id: missionId } = params;

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/missions/${missionId}/mediation`, { cache: "no-store" });
    if (res.ok) setDossier(await res.json());
  }, [missionId]);

  useEffect(() => {
    load();
  }, [load]);

  async function respond(mediationId: string, accept: boolean) {
    const res = await fetch(`/api/admin/mediations/${mediationId}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept }),
    });
    if (res.ok) {
      setResult(
        accept
          ? "Vous avez accepté la proposition. En attente de l'accord de l'autre partie..."
          : "Vous avez refusé la proposition. Les fonds restent gelés selon les conditions du PSP. Vous pouvez saisir la juridiction compétente."
      );
      load();
    }
  }

  const role = dossier?.role ?? "other";
  const open = dossier?.items.find((m) => m.outcome === "en_cours") ?? null;
  const past = dossier?.items.filter((m) => m.outcome !== "en_cours") ?? [];

  return (
    <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
      <div className="fluid-doc [--fw:720px] mx-auto px-4 lg:px-0 py-5 space-y-4">
        <div className="flex items-center gap-1.5 text-[12px] text-[#6B6478] flex-wrap">
          <Link href={`/missions/${missionId}`} className="hover:text-[#191224]" style={{ textDecoration: "none" }}>Mission</Link>
          <span>›</span>
          <span className="text-[#191224] font-medium">Litige</span>
        </div>

        {error && <div className="rounded-xl border border-[#FECACA] bg-[#FEECEB] p-3 text-[13px] text-[#B42318]">{error}</div>}

        {!dossier && <p className="text-[13px] text-[#6B6478]">Chargement…</p>}

        {dossier && open && (
          <OpenDispute mediation={open} role={role} heldAmount={dossier.heldAmount} currency={dossier.currency} onRespond={respond} />
        )}

        {dossier && !open && dossier.canOpen && (role === "client" || role === "provider") && (
          <OpenDisputeForm
            missionId={missionId}
            role={role}
            heldAmount={dossier.heldAmount}
            currency={dossier.currency}
            negotiationHours={dossier.negotiationHours}
            onError={setError}
            onOpened={() => {
              setError(null);
              load();
            }}
          />
        )}

        {dossier && !open && !dossier.canOpen && past.length === 0 && (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 text-[13px] text-[#6B6478]">
            Aucun litige ne peut être ouvert à cette étape de la mission : il faut des fonds engagés et un travail
            pas encore validé à 100 %. Une fois le travail validé par le client, la mission est acceptée et le
            paiement suit les clauses du contrat.
          </div>
        )}

        {result && <div className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 text-[13px] text-[#1D4ED8]">{result}</div>}

        {past.length > 0 && (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-3">
            <h2 className="text-[13px] font-semibold">Litiges clos</h2>
            {past.map((m) => (
              <div key={m.id} className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-3 text-[12.5px] text-[#4A4258]">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[#9A93A8]">Ouvert le {new Date(m.createdAt).toLocaleDateString("fr-FR")}</span>
                  <span className="font-semibold text-[#191224]">{OUTCOME_LABEL[m.outcome]}</span>
                </div>
                <p className="whitespace-pre-line">{m.reason}</p>
              </div>
            ))}
          </div>
        )}

        <Link href={`/missions/${missionId}`} className="inline-block text-[#6B6478] text-[13px]" style={{ textDecoration: "none" }}>
          ← Retour au détail de la mission
        </Link>
      </div>
    </div>
  );
}

function OpenDisputeForm({
  missionId,
  role,
  heldAmount,
  currency,
  negotiationHours,
  onError,
  onOpened,
}: {
  missionId: string;
  role: "client" | "provider";
  heldAmount: number;
  currency: string;
  negotiationHours: number;
  onError: (msg: string | null) => void;
  onOpened: () => void;
}) {
  const proposals = proposalsForRole(role);
  const [motif, setMotif] = useState<MediationMotif | null>(null);
  const [description, setDescription] = useState("");
  const [proposal, setProposal] = useState<MediationProposalKind | null>(null);
  const [share, setShare] = useState(50);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const picked = Array.from(list);
    const rejected = picked.find((f) => !isAllowedPieceType(f.type) || f.size > MAX_MEDIATION_PIECE_BYTES);
    if (rejected) {
      onError(`« ${rejected.name} » : photos, vidéos ou PDF de 10 Mo au plus.`);
      return;
    }
    onError(null);
    setFiles((prev) => [...prev, ...picked].slice(0, MAX_MEDIATION_PIECES));
  }

  const descriptionOk = description.trim().length >= 20;
  const ready = !!motif && descriptionOk && !!proposal && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    onError(null);
    const form = new FormData();
    form.set(
      "payload",
      JSON.stringify({
        motif,
        description: description.trim(),
        proposal,
        ...(proposal === "repartition" ? { providerSharePercent: share } : {}),
      })
    );
    for (const f of files) form.append("pieces", f);
    const res = await fetch(`/api/missions/${missionId}/mediation`, { method: "POST", body: form });
    setBusy(false);
    if (res.ok) {
      onOpened();
    } else {
      const code = (await res.json().catch(() => null))?.error as string | undefined;
      onError((code && OPEN_ERRORS[code]) ?? "Échec de l'ouverture du litige.");
    }
  }

  const chip = (active: boolean) =>
    `px-3 py-2 rounded-lg border text-[12.5px] text-left transition-colors ${
      active ? "border-[#4C1D95] bg-[#F3EEFB] text-[#4C1D95] font-semibold" : "border-[#E7E2F0] bg-white text-[#4A4258] hover:bg-[#F6F5FA]"
    }`;

  return (
    <form onSubmit={submit} className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-5">
      <h1 className="text-[15px] font-semibold">Ouvrir un litige</h1>

      <div className="rounded-xl border border-[#FECACA] bg-[#FEECEB] p-3 text-[12.5px] text-[#B42318] leading-relaxed">
        {heldAmount > 0 ? (
          <>
            Les <strong>{money(heldAmount, currency)}</strong> sous séquestre seront <strong>gelés</strong> dès
            l&apos;ouverture. Aucune libération, automatique ou manuelle, n&apos;aura lieu tant que le litige est ouvert.
          </>
        ) : (
          <>Aucun fonds n&apos;est actuellement sous séquestre. Le litige suspendra néanmoins la mission jusqu&apos;à sa clôture.</>
        )}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-[12px] font-medium text-[#4A4258] mb-1">Motif</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {MEDIATION_MOTIFS.map((m) => (
            <button type="button" key={m.value} onClick={() => setMotif(m.value)} className={chip(motif === m.value)} aria-pressed={motif === m.value}>
              {m.label}
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="litige-description" className="block text-[12px] font-medium text-[#4A4258] mb-1">Description</label>
        <textarea
          id="litige-description"
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={4000}
          placeholder="Décrivez précisément ce qui ne va pas : ce qui était prévu, ce qui a été livré, ce qui manque."
          className="w-full px-3 py-2 rounded-lg border border-[#E7E2F0] text-[13px] resize-y focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
        />
        {!descriptionOk && description.length > 0 && <p className="text-[11.5px] text-[#9A93A8] mt-1">20 caractères au moins.</p>}
      </div>

      <div>
        <span className="block text-[12px] font-medium text-[#4A4258] mb-1">Photos ou fichiers</span>
        {files.length > 0 && (
          <ul className="space-y-1 mb-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0] px-3 py-1.5 text-[12.5px]">
                <span className="truncate">{f.name} <span className="text-[#9A93A8]">· {sizeLabel(f.size)}</span></span>
                <button type="button" onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))} className="text-[#B42318] text-[12px]">
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length < MAX_MEDIATION_PIECES && (
          <label className="inline-flex items-center h-9 px-4 rounded-lg border border-dashed border-[#C9BFDB] text-[12.5px] text-[#4C1D95] cursor-pointer hover:bg-[#F6F5FA]">
            + Ajouter une pièce
            <input
              type="file"
              multiple
              accept="image/*,video/*,application/pdf"
              className="sr-only"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
        <p className="text-[11.5px] text-[#9A93A8] mt-1">{MAX_MEDIATION_PIECES} pièces au plus, 10 Mo chacune.</p>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-[12px] font-medium text-[#4A4258] mb-1">Ma proposition</legend>
        <div className="grid grid-cols-1 gap-2">
          {proposals.map((p) => (
            <button type="button" key={p} onClick={() => setProposal(p)} className={chip(proposal === p)} aria-pressed={proposal === p}>
              {MEDIATION_PROPOSALS[p]}
            </button>
          ))}
        </div>
        {proposal === "repartition" && (
          <div className="rounded-xl border border-[#E7E2F0] p-3 space-y-2">
            <input
              type="range"
              min={1}
              max={99}
              value={share}
              onChange={(e) => setShare(Number(e.target.value))}
              className="w-full accent-[#4C1D95]"
              aria-label="Part du prestataire"
            />
            <ShareBar providerPercent={share} heldAmount={heldAmount} currency={currency} />
          </div>
        )}
      </fieldset>

      <p className="text-[12px] text-[#6B6478] leading-relaxed">
        Votre proposition est transmise à l&apos;autre partie et à l&apos;Admin Médiation. Vous aurez ensuite{" "}
        <strong>{durationLabel(negotiationHours)}</strong> pour trouver un accord directement. Une proposition n&apos;engage
        personne : un accord n&apos;est effectif que si les deux parties l&apos;acceptent.
      </p>

      <button
        type="submit"
        disabled={!ready}
        className="h-10 px-5 rounded-full bg-[#B42318] text-white text-[13px] font-semibold hover:bg-[#912018] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {busy ? "Ouverture…" : "Ouvrir le litige"}
      </button>
    </form>
  );
}

function ShareBar({ providerPercent, heldAmount, currency }: { providerPercent: number; heldAmount: number; currency: string }) {
  const provider = (heldAmount * providerPercent) / 100;
  return (
    <div className="space-y-1.5">
      <div className="flex h-2.5 rounded-full overflow-hidden bg-[#E7E2F0]">
        <div className="bg-[#4C1D95]" style={{ width: `${providerPercent}%` }} />
        <div className="bg-[#38BDF8]" style={{ width: `${100 - providerPercent}%` }} />
      </div>
      <div className="flex justify-between text-[11.5px] text-[#4A4258]">
        <span><span className="inline-block w-2 h-2 rounded-full bg-[#4C1D95] mr-1" />Prestataire {providerPercent} %{heldAmount > 0 && ` · ${money(provider, currency)}`}</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-[#38BDF8] mr-1" />Client {100 - providerPercent} %{heldAmount > 0 && ` · ${money(heldAmount - provider, currency)}`}</span>
      </div>
    </div>
  );
}

function DossierBlock({ title, el, heldAmount, currency }: { title: string; el: Elements; heldAmount: number; currency: string }) {
  return (
    <div className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-4 text-[13px] space-y-2">
      <h3 className="text-[12px] font-semibold text-[#6B6478] uppercase tracking-wide">{title}</h3>
      <p><strong>Motif :</strong> {motifLabel(el.motif)}</p>
      <p className="whitespace-pre-line text-[#4A4258]">{el.description}</p>
      <p><strong>Proposition :</strong> {proposalLabel(el)}</p>
      {el.proposal === "repartition" && el.providerSharePercent !== undefined && (
        <ShareBar providerPercent={el.providerSharePercent} heldAmount={heldAmount} currency={currency} />
      )}
      {el.pieces.length > 0 && (
        <ul className="space-y-1 pt-1">
          {el.pieces.map((p) => (
            <li key={p.url}>
              <a href={p.url} target="_blank" rel="noreferrer" className="text-[#4C1D95] text-[12.5px]">
                {p.name}
              </a>
              <span className="text-[#9A93A8] text-[12px]"> · {sizeLabel(p.size)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OpenDispute({
  mediation: m,
  role,
  heldAmount,
  currency,
  onRespond,
}: {
  mediation: Mediation;
  role: Dossier["role"];
  heldAmount: number;
  currency: string;
  onRespond: (id: string, accept: boolean) => void;
}) {
  const myAnswer = role === "client" ? m.clientAccepted : role === "provider" ? m.providerAccepted : true;
  const canAnswer = (role === "client" || role === "provider") && myAnswer === null;
  const hasDossier = !!(m.clientElements || m.providerElements);

  return (
    <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h1 className="text-[15px] font-semibold">Litige en cours</h1>
        <span className="text-[12px] text-[#9A93A8]">Ouvert le {new Date(m.createdAt).toLocaleDateString("fr-FR")}</span>
      </div>

      <div className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 flex items-center justify-between gap-3">
        <span className="text-[12.5px] text-[#1D4ED8]">Fonds gelés</span>
        <strong className="text-[15px] text-[#1D4ED8]">{money(heldAmount, currency)}</strong>
      </div>

      <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[12.5px] text-[#92400E] leading-relaxed">
        Flexwork peut proposer une médiation, mais <strong>ne tranche pas</strong>. Un accord n&apos;est effectif que si les
        deux parties l&apos;acceptent.
      </div>

      {m.negotiationDeadline && <NegotiationBanner deadline={m.negotiationDeadline} />}

      {m.clientElements && <DossierBlock title="Dossier du client" el={m.clientElements} heldAmount={heldAmount} currency={currency} />}
      {m.providerElements && <DossierBlock title="Dossier du prestataire" el={m.providerElements} heldAmount={heldAmount} currency={currency} />}
      {!hasDossier && (
        <div className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-4 text-[13px]">
          <strong>Motif :</strong> <span className="text-[#4A4258] whitespace-pre-line">{m.reason}</span>
        </div>
      )}

      {m.proposedResolution ? (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-4">
          <h3 className="text-[13px] font-semibold mb-2">Proposition de résolution (Admin Médiation)</h3>
          <p className="text-[13px] text-[#4A4258] leading-relaxed mb-3">{m.proposedResolution}</p>
          <p className="text-[12px] text-[#9A93A8]">
            Cette proposition est facultative. Chaque partie peut l&apos;accepter ou la refuser librement.
          </p>
          {canAnswer && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
              <button onClick={() => onRespond(m.id, true)} className="h-10 rounded-lg bg-[#4C1D95] text-white text-[13px] font-semibold hover:bg-[#3B1578] transition-colors">
                ✓ J&apos;accepte la proposition
              </button>
              <button onClick={() => onRespond(m.id, false)} className="h-10 rounded-lg border border-[#E7E2F0] bg-white text-[13px] font-medium hover:bg-[#F6F5FA] transition-colors">
                ✗ Je refuse la proposition
              </button>
            </div>
          )}
          {myAnswer !== null && (role === "client" || role === "provider") && (
            <p className="text-[12.5px] text-[#4A4258] mt-3">
              Votre réponse : <strong>{myAnswer ? "acceptée" : "refusée"}</strong>.
            </p>
          )}
        </div>
      ) : (
        <p className="text-[13px] text-[#6B6478]">En attente d&apos;une proposition de l&apos;Admin Médiation.</p>
      )}
    </div>
  );
}
