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
import { StartPanel } from "@/components/engagement/StartPanel";
import { AVENANT_BLOCKER_MESSAGE, AVENANT_STATUS_LABEL, amicableRevisionMessage, type AvenantBlocker } from "@/lib/avenant-rules";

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
  outcome: "en_cours" | "agreement" | "no_agreement" | "withdrawn" | "nouvelle_date" | "non_demarrage_constate" | "non_demarrage_ecarte";
  kind: "litige" | "non_demarrage";
  createdAt: string;
  negotiationDeadline: string | null;
  clientElements: Elements | null;
  providerElements: Elements | null;
};
type JalonItem = { id: string; ordre: number; titre: string; montant: number; status: string; mediable: boolean; validated: boolean };
type Avenant = {
  id: string;
  numero: number;
  sourceJalonId: string | null;
  titre: string;
  description: string;
  montant: number;
  delaiJours: number | null;
  status: keyof typeof AVENANT_STATUS_LABEL;
  responseNote: string | null;
  createdAt: string;
};
type Dossier = {
  role: "client" | "provider" | "other";
  heldAmount: number;
  currency: string;
  negotiationHours: number;
  canOpen: boolean;
  items: Mediation[];
  jalons: JalonItem[];
  avenants: Avenant[];
  avenantBlocker: AvenantBlocker | null;
  messagesHref: string;
};

const OUTCOME_LABEL: Record<Mediation["outcome"], string> = {
  en_cours: "En cours",
  agreement: "Accord trouvé",
  no_agreement: "Sans accord",
  withdrawn: "Retiré",
  nouvelle_date: "Nouvelle date acceptée",
  non_demarrage_constate: "Contrat résilié",
  non_demarrage_ecarte: "Signalement écarté",
};

const OPEN_ERRORS: Record<string, string> = {
  mission_not_mediable: "Un litige ne peut pas être ouvert à cette étape de la mission.",
  work_validated: "Le travail a été validé à 100 % : la mission est acceptée, aucun litige ne peut plus être ouvert. Le paiement suit les clauses du contrat.",
  mediation_already_open: "Un litige est déjà ouvert sur cette mission.",
  too_many_pieces: `${MAX_MEDIATION_PIECES} pièces au plus.`,
  piece_too_large: "Une pièce dépasse 10 Mo.",
  piece_type_not_allowed: "Seuls les photos, vidéos et PDF sont acceptés.",
  proposal_not_allowed: "Cette proposition n'est pas possible pour votre rôle.",
  jalon_required: "Choisissez le jalon concerné par le litige.",
  jalon_validated: "Ce jalon est déjà validé : aucun litige n'est plus possible sur lui. Demandez des corrections à l'amiable ou, côté prestataire, proposez un avenant.",
  jalon_not_mediable: "Ce jalon n'est pas contestable : il doit être financé, livré ou en correction.",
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
      <div className="rounded-xl border border-[#E7E2F0] bg-[#F6F5FA] p-3 text-[14px] text-[#4A4258]">
        <strong>Délai de négociation écoulé</strong> depuis le {when}. L&apos;Admin Médiation instruit le dossier.
      </div>
    );
  }
  const totalMin = Math.ceil(left / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return (
    <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[14px] text-[#92400E] leading-relaxed">
      <strong>Négociation directe jusqu&apos;au {when}</strong> — encore {h > 0 ? `${h} h${m > 0 ? ` ${m} min` : ""}` : `${m} min`}.
      <br />
      Essayez de vous mettre d&apos;accord. Ensuite, un médiateur prend le dossier.
    </div>
  );
}

function sizeLabel(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

// Litige — maquettes « Ouvrir un litige » et « Litige en cours » (2026-11-27).
// Ouverture structurée (motif, description, pièces, proposition), puis proposition de l'Admin
// Médiation acceptée ou refusée par chaque partie. La plateforme ne tranche pas, sauf le constat de
// non-démarrage (src/lib/non-start-rules.ts), affiché par StartPanel.
export default function MediationPage({ params }: { params: { id: string } }) {
  const { id: missionId } = params;

  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  // Jalon présélectionné (?jalon=…) depuis la page de validation.
  const [initialJalon, setInitialJalon] = useState<string | null>(null);
  useEffect(() => {
    setInitialJalon(new URLSearchParams(window.location.search).get("jalon"));
  }, []);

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
          : open?.kind === "non_demarrage"
            ? "Vous avez refusé la proposition. Le signalement reste ouvert et les fonds gelés ; le support poursuit l'examen."
            : "Vous avez refusé la proposition : le litige est clos sans accord. La mission reprend et le gel des fonds est levé ; ils restent au séquestre, à libérer selon le contrat. Vous pouvez saisir la juridiction compétente."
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
        <div className="flex items-center gap-1.5 text-[13px] text-[#6B6478] flex-wrap">
          <Link href={`/missions/${missionId}`} className="hover:text-[#191224]" style={{ textDecoration: "none" }}>Mission</Link>
          <span>›</span>
          <span className="text-[#191224] font-medium">Litige</span>
        </div>

        {error && <div className="rounded-xl border border-[#FECACA] bg-[#FEECEB] p-3 text-[14px] text-[#B42318]">{error}</div>}

        {!dossier && <p className="text-[14px] text-[#6B6478]">Chargement…</p>}

        {/* Signalement de non-démarrage : son propre déroulé. Le litige classique ne s'affiche que
            si le support propose en plus une résolution amiable. */}
        {dossier && open?.kind === "non_demarrage" && <StartPanel missionId={missionId} onChanged={load} />}
        {dossier && open && (open.kind !== "non_demarrage" || open.proposedResolution) && (
          <OpenDispute mediation={open} role={role} heldAmount={dossier.heldAmount} currency={dossier.currency} onRespond={respond} />
        )}

        {dossier && !open && dossier.canOpen && (role === "client" || role === "provider") && (
          <OpenDisputeForm
            missionId={missionId}
            role={role}
            heldAmount={dossier.heldAmount}
            currency={dossier.currency}
            negotiationHours={dossier.negotiationHours}
            jalons={dossier.jalons.filter((j) => j.mediable)}
            initialJalonId={initialJalon}
            onError={setError}
            onOpened={() => {
              setError(null);
              load();
            }}
          />
        )}

        {dossier && !open && !dossier.canOpen && past.length === 0 && (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 text-[14px] text-[#6B6478]">
            Pas de litige possible ici : il faut de l&apos;argent bloqué et un travail pas encore validé.
          </div>
        )}

        {dossier && (role === "client" || role === "provider") && dossier.jalons.some((j) => j.validated) && (
          <ValidatedJalonsSection
            missionId={missionId}
            role={role}
            dossier={dossier}
            initialJalonId={initialJalon}
            onChanged={load}
          />
        )}

        {result && <div className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 text-[14px] text-[#1D4ED8]">{result}</div>}

        {past.length > 0 && (
          <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-3">
            <h2 className="text-[14px] font-semibold">Litiges clos</h2>
            {past.map((m) => (
              <div key={m.id} className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-3 text-[14px] text-[#4A4258]">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[#9A93A8]">Ouvert le {new Date(m.createdAt).toLocaleDateString("fr-FR")}</span>
                  <span className="font-semibold text-[#191224]">{OUTCOME_LABEL[m.outcome]}</span>
                </div>
                <p className="whitespace-pre-line">{m.reason}</p>
              </div>
            ))}
          </div>
        )}

        <Link href={`/missions/${missionId}`} className="inline-block text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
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
  jalons,
  initialJalonId,
  onError,
  onOpened,
}: {
  missionId: string;
  role: "client" | "provider";
  heldAmount: number;
  currency: string;
  negotiationHours: number;
  /** Jalons encore contestables (vide sur un contrat sans jalon). */
  jalons: JalonItem[];
  initialJalonId: string | null;
  onError: (msg: string | null) => void;
  onOpened: () => void;
}) {
  const proposals = proposalsForRole(role);
  const [jalonId, setJalonId] = useState<string | null>(null);
  useEffect(() => {
    if (jalons.length === 1) setJalonId(jalons[0].id);
    else if (initialJalonId && jalons.some((j) => j.id === initialJalonId)) setJalonId(initialJalonId);
  }, [jalons, initialJalonId]);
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
  const jalonOk = jalons.length === 0 || !!jalonId;
  const ready = !!motif && descriptionOk && !!proposal && jalonOk && !busy;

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
    if (jalonId) form.set("jalonId", jalonId);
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
    `px-3 py-2 rounded-lg border text-[14px] text-left transition-colors ${
      active ? "border-[#4C1D95] bg-[#F3EEFB] text-[#4C1D95] font-semibold" : "border-[#E7E2F0] bg-white text-[#4A4258] hover:bg-[#F6F5FA]"
    }`;

  return (
    <form onSubmit={submit} className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-5">
      <h1 className="text-[15px] font-semibold">Ouvrir un litige</h1>

      <div className="rounded-xl border border-[#FECACA] bg-[#FEECEB] p-3 text-[14px] text-[#B42318] leading-relaxed">
        {heldAmount > 0 ? (
          <>
            Les <strong>{money(heldAmount, currency)}</strong> bloqués restent <strong>gelés</strong> pendant tout le litige.
          </>
        ) : (
          <>Aucun argent bloqué. La mission sera suspendue pendant le litige.</>
        )}
      </div>

      {jalons.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-[#4A4258] mb-1">Jalon concerné</legend>
          <div className="grid grid-cols-1 gap-2">
            {jalons.map((j) => (
              <button type="button" key={j.id} onClick={() => setJalonId(j.id)} className={chip(jalonId === j.id)} aria-pressed={jalonId === j.id}>
                Jalon {j.ordre} — {j.titre} <span className="text-[#9A93A8] font-normal">· {money(j.montant, currency)}</span>
              </button>
            ))}
          </div>
          <p className="text-[13px] text-[#9A93A8]">Seuls les jalons pas encore validés peuvent faire l&apos;objet d&apos;un litige.</p>
        </fieldset>
      )}

      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-[#4A4258] mb-1">Motif</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {MEDIATION_MOTIFS.map((m) => (
            <button type="button" key={m.value} onClick={() => setMotif(m.value)} className={chip(motif === m.value)} aria-pressed={motif === m.value}>
              {m.label}
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="litige-description" className="block text-[13px] font-medium text-[#4A4258] mb-1">Description</label>
        <textarea
          id="litige-description"
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={4000}
          placeholder="Décrivez précisément ce qui ne va pas : ce qui était prévu, ce qui a été livré, ce qui manque."
          className="w-full px-3 py-2 rounded-lg border border-[#E7E2F0] text-[14px] resize-y focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]"
        />
        {!descriptionOk && description.length > 0 && <p className="text-[13px] text-[#9A93A8] mt-1">20 caractères au moins.</p>}
      </div>

      <div>
        <span className="block text-[13px] font-medium text-[#4A4258] mb-1">Photos ou fichiers</span>
        {files.length > 0 && (
          <ul className="space-y-1 mb-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-[#F6F5FA] border border-[#E7E2F0] px-3 py-1.5 text-[14px]">
                <span className="truncate">{f.name} <span className="text-[#9A93A8]">· {sizeLabel(f.size)}</span></span>
                <button type="button" onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))} className="text-[#B42318] text-[13px]">
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length < MAX_MEDIATION_PIECES && (
          <label className="inline-flex items-center h-9 px-4 rounded-lg border border-dashed border-[#C9BFDB] text-[14px] text-[#4C1D95] cursor-pointer hover:bg-[#F6F5FA]">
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
        <p className="text-[13px] text-[#9A93A8] mt-1">{MAX_MEDIATION_PIECES} pièces au plus, 10 Mo chacune.</p>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-[#4A4258] mb-1">Ma proposition</legend>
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

      <p className="text-[13px] text-[#6B6478] leading-relaxed">
        Votre proposition est envoyée à l&apos;autre partie et au médiateur. Vous aurez ensuite{" "}
        <strong>{durationLabel(negotiationHours)}</strong> pour vous mettre d&apos;accord.
      </p>

      <button
        type="submit"
        disabled={!ready}
        className="h-10 px-5 rounded-full bg-[#B42318] text-white text-[14px] font-semibold hover:bg-[#912018] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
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
      <div className="flex justify-between text-[13px] text-[#4A4258]">
        <span><span className="inline-block w-2 h-2 rounded-full bg-[#4C1D95] mr-1" />Prestataire {providerPercent} %{heldAmount > 0 && ` · ${money(provider, currency)}`}</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-[#38BDF8] mr-1" />Client {100 - providerPercent} %{heldAmount > 0 && ` · ${money(heldAmount - provider, currency)}`}</span>
      </div>
    </div>
  );
}

function DossierBlock({ title, el, heldAmount, currency }: { title: string; el: Elements; heldAmount: number; currency: string }) {
  return (
    <div className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-4 text-[14px] space-y-2">
      <h3 className="text-[13px] font-semibold text-[#6B6478] uppercase tracking-wide">{title}</h3>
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
              <a href={p.url} target="_blank" rel="noreferrer" className="text-[#4C1D95] text-[14px]">
                {p.name}
              </a>
              <span className="text-[#9A93A8] text-[13px]"> · {sizeLabel(p.size)}</span>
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
        <span className="text-[13px] text-[#9A93A8]">Ouvert le {new Date(m.createdAt).toLocaleDateString("fr-FR")}</span>
      </div>

      <div className="rounded-xl border border-[#BFDBFE] bg-[#EAF1FF] p-3 flex items-center justify-between gap-3">
        <span className="text-[14px] text-[#1D4ED8]">Fonds gelés</span>
        <strong className="text-[15px] text-[#1D4ED8]">{money(heldAmount, currency)}</strong>
      </div>

      <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[14px] text-[#92400E] leading-relaxed">
        Nous proposons une médiation, mais <strong>ne jugeons pas</strong>. Un accord doit être accepté par les deux parties.
      </div>

      {m.negotiationDeadline && <NegotiationBanner deadline={m.negotiationDeadline} />}

      {m.clientElements && <DossierBlock title="Dossier du client" el={m.clientElements} heldAmount={heldAmount} currency={currency} />}
      {m.providerElements && <DossierBlock title="Dossier du prestataire" el={m.providerElements} heldAmount={heldAmount} currency={currency} />}
      {!hasDossier && (
        <div className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-4 text-[14px]">
          <strong>Motif :</strong> <span className="text-[#4A4258] whitespace-pre-line">{m.reason}</span>
        </div>
      )}

      {m.proposedResolution ? (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-4">
          <h3 className="text-[14px] font-semibold mb-2">Proposition de résolution (Admin Médiation)</h3>
          <p className="text-[14px] text-[#4A4258] leading-relaxed mb-3">{m.proposedResolution}</p>
          <p className="text-[13px] text-[#9A93A8]">
            Cette proposition est facultative. Chaque partie peut l&apos;accepter ou la refuser librement.
          </p>
          {canAnswer && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
              <button onClick={() => onRespond(m.id, true)} className="h-10 rounded-lg bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] transition-colors">
                ✓ J&apos;accepte la proposition
              </button>
              <button onClick={() => onRespond(m.id, false)} className="h-10 rounded-lg border border-[#E7E2F0] bg-white text-[14px] font-medium hover:bg-[#F6F5FA] transition-colors">
                ✗ Je refuse la proposition
              </button>
            </div>
          )}
          {myAnswer !== null && (role === "client" || role === "provider") && (
            <p className="text-[14px] text-[#4A4258] mt-3">
              Votre réponse : <strong>{myAnswer ? "acceptée" : "refusée"}</strong>.
            </p>
          )}
        </div>
      ) : (
        <p className="text-[14px] text-[#6B6478]">En attente d&apos;une proposition de l&apos;Admin Médiation.</p>
      )}
    </div>
  );
}

// Jalons validés (2026-12-14) — plus de litige possible sur eux (src/lib/mediation-rules.ts).
// Le client demande d'éventuelles corrections supplémentaires à l'amiable, dans la messagerie ;
// le prestataire qui réclame une rémunération pour ce travail propose un avenant, que le client
// accepte ou refuse (src/lib/avenant-rules.ts).
function ValidatedJalonsSection({
  missionId,
  role,
  dossier,
  initialJalonId,
  onChanged,
}: {
  missionId: string;
  role: "client" | "provider";
  dossier: Dossier;
  initialJalonId: string | null;
  onChanged: () => void;
}) {
  const validated = dossier.jalons.filter((j) => j.validated);
  const [selected, setSelected] = useState<string>(() =>
    initialJalonId && validated.some((j) => j.id === initialJalonId) ? initialJalonId : validated[validated.length - 1]?.id ?? ""
  );
  const jalon = validated.find((j) => j.id === selected) ?? validated[0];
  const pendingAvenant = dossier.avenants.find((a) => a.status === "propose") ?? null;

  const [text, setText] = useState("");
  const [titre, setTitre] = useState("");
  const [montant, setMontant] = useState("");
  const [delai, setDelai] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const field =
    "w-full px-3 py-2 rounded-lg border border-[#E7E2F0] text-[14px] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20 focus:border-[#4C1D95]";

  async function requestCorrections(e: React.FormEvent) {
    e.preventDefault();
    if (!jalon || text.trim().length < 10) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ missionId, content: amicableRevisionMessage(jalon, text) }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setText("");
      setMsg({ ok: true, text: "Demande envoyée au prestataire dans la messagerie. Poursuivez l'échange à l'amiable." });
    } else {
      const code = (await res?.json().catch(() => null))?.error;
      setMsg({
        ok: false,
        text:
          code === "message_blocked_leakage_attempt"
            ? "Message bloqué : pas de numéro de téléphone ni de paiement hors plateforme."
            : "Envoi impossible. Réessayez.",
      });
    }
  }

  async function proposeAvenant(e: React.FormEvent) {
    e.preventDefault();
    if (!jalon) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch(`/api/missions/${missionId}/avenants`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceJalonId: jalon.id,
        titre: titre.trim(),
        description: text.trim(),
        montant: Number(montant),
        ...(delai ? { delaiJours: Number(delai) } : {}),
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setTitre("");
      setText("");
      setMontant("");
      setDelai("");
      setMsg({ ok: true, text: "Avenant proposé : le client est prévenu et doit l'accepter ou le refuser." });
      onChanged();
    } else {
      const data = (await res?.json().catch(() => null)) as { error?: string; message?: string } | null;
      setMsg({
        ok: false,
        text:
          data?.message ??
          (data?.error === "avenant_pending"
            ? "Un avenant attend déjà la réponse du client."
            : data?.error === "invalid_payload"
              ? "Vérifiez le titre (3 caractères au moins), la description (20 au moins) et le montant."
              : "Proposition impossible. Réessayez."),
      });
    }
  }

  async function respond(avenantId: string, accept: boolean) {
    if (!accept && !window.confirm("Refuser cet avenant ?")) return;
    setBusy(true);
    setMsg(null);
    const res = await fetch(`/api/missions/${missionId}/avenants/${avenantId}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setMsg({
        ok: true,
        text: accept
          ? "Avenant accepté : un jalon complémentaire est ajouté au contrat. Financez-le depuis le suivi de la mission."
          : "Avenant refusé. Le prestataire est prévenu.",
      });
      onChanged();
    } else {
      const data = (await res?.json().catch(() => null)) as { message?: string } | null;
      setMsg({ ok: false, text: data?.message ?? "Réponse impossible. Réessayez." });
    }
  }

  if (!jalon) return null;
  const avenantOk = titre.trim().length >= 3 && text.trim().length >= 20 && Number(montant) > 0;

  return (
    <section className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5 space-y-4" id="jalons-valides">
      <div>
        <h2 className="text-[15px] font-semibold">Jalons validés — corrections et avenants</h2>
        <p className="text-[14px] text-[#6B6478] mt-1 leading-relaxed">
          Un jalon validé ne peut plus faire l&apos;objet d&apos;un litige.{" "}
          {role === "client"
            ? "Pour d'éventuelles corrections supplémentaires, ouvrez une révision à l'amiable avec le prestataire dans la messagerie. S'il réclame une rémunération, il vous proposera un avenant."
            : "Si le client demande des corrections supplémentaires, échangez à l'amiable dans la messagerie. Si ce travail mérite une rémunération, proposez un avenant."}
        </p>
      </div>

      {validated.length > 1 && (
        <div>
          <label htmlFor="jalon-valide" className="block text-[13px] font-medium text-[#4A4258] mb-1">Jalon concerné</label>
          <select id="jalon-valide" value={jalon.id} onChange={(e) => setSelected(e.target.value)} className={field}>
            {validated.map((j) => (
              <option key={j.id} value={j.id}>
                Jalon {j.ordre} — {j.titre}
              </option>
            ))}
          </select>
        </div>
      )}
      {validated.length === 1 && (
        <p className="text-[14px]">
          <strong>Jalon {jalon.ordre}</strong> — {jalon.titre} <span className="text-[#047857] font-semibold">· validé</span>
        </p>
      )}

      {role === "client" ? (
        <form onSubmit={requestCorrections} className="space-y-2">
          <label htmlFor="corrections" className="block text-[13px] font-medium text-[#4A4258]">Corrections souhaitées</label>
          <textarea
            id="corrections"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={4000}
            placeholder="Décrivez les corrections que vous souhaitez sur ce jalon."
            className={`${field} resize-y`}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy || text.trim().length < 10}
              className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? "Envoi…" : "Demander une révision à l'amiable"}
            </button>
            <Link href={dossier.messagesHref} className="text-[14px] font-semibold text-[#4C1D95]">
              Ouvrir la messagerie →
            </Link>
          </div>
        </form>
      ) : dossier.avenantBlocker ? (
        <div className="space-y-2">
          <p className="rounded-xl border border-[#E7E2F0] bg-[#F6F5FA] p-3 text-[14px] text-[#4A4258]">
            {AVENANT_BLOCKER_MESSAGE[dossier.avenantBlocker]}
          </p>
          <Link href={dossier.messagesHref} className="text-[14px] font-semibold text-[#4C1D95]">
            Échanger avec le client dans la messagerie →
          </Link>
        </div>
      ) : pendingAvenant ? (
        <p className="rounded-xl border border-[#FDE68A] bg-[#FFF6E3] p-3 text-[14px] text-[#92400E]">
          L&apos;avenant n°{pendingAvenant.numero} attend la réponse du client.
        </p>
      ) : (
        <form onSubmit={proposeAvenant} className="space-y-3">
          <h3 className="text-[14px] font-semibold">Proposer un avenant</h3>
          <div>
            <label htmlFor="avenant-titre" className="block text-[13px] font-medium text-[#4A4258] mb-1">Intitulé du travail supplémentaire</label>
            <input id="avenant-titre" value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={120} className={field} />
          </div>
          <div>
            <label htmlFor="avenant-description" className="block text-[13px] font-medium text-[#4A4258] mb-1">Description</label>
            <textarea
              id="avenant-description"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              placeholder="Corrections demandées par le client, travail à réaliser, ce qui le distingue du jalon validé."
              className={`${field} resize-y`}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="avenant-montant" className="block text-[13px] font-medium text-[#4A4258] mb-1">Montant ({dossier.currency})</label>
              <input id="avenant-montant" inputMode="numeric" value={montant} onChange={(e) => setMontant(e.target.value.replace(/\D/g, ""))} className={field} />
            </div>
            <div>
              <label htmlFor="avenant-delai" className="block text-[13px] font-medium text-[#4A4258] mb-1">Délai (jours, facultatif)</label>
              <input id="avenant-delai" inputMode="numeric" value={delai} onChange={(e) => setDelai(e.target.value.replace(/\D/g, "").slice(0, 3))} className={field} />
            </div>
          </div>
          <p className="text-[13px] text-[#6B6478]">
            Si le client accepte, une étape à payer est ajoutée au contrat.
          </p>
          <button
            type="submit"
            disabled={busy || !avenantOk}
            className="h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[14px] font-semibold hover:bg-[#3B1578] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy ? "Envoi…" : "Proposer l'avenant"}
          </button>
        </form>
      )}

      {msg && (
        <p
          role="status"
          className={`rounded-xl border p-3 text-[14px] ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-[#FECACA] bg-[#FEECEB] text-[#B42318]"}`}
        >
          {msg.text}
        </p>
      )}

      {dossier.avenants.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[14px] font-semibold">Avenants</h3>
          {dossier.avenants.map((a) => (
            <div key={a.id} className="rounded-xl bg-[#F6F5FA] border border-[#E7E2F0] p-3 text-[14px] space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>
                  Avenant n°{a.numero} — {a.titre}
                </strong>
                <span className="font-semibold">{money(a.montant, dossier.currency)}</span>
              </div>
              <p className="whitespace-pre-line text-[#4A4258]">{a.description}</p>
              <p className="text-[13px] text-[#6B6478]">
                {AVENANT_STATUS_LABEL[a.status]}
                {a.delaiJours ? ` · délai ${a.delaiJours} j` : ""}
                {a.responseNote ? ` · « ${a.responseNote} »` : ""}
              </p>
              {role === "client" && a.status === "propose" && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => respond(a.id, true)}
                    className="h-9 px-4 rounded-full bg-[#4C1D95] text-white text-[13px] font-semibold hover:bg-[#3B1578] disabled:opacity-40"
                  >
                    Accepter l&apos;avenant
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => respond(a.id, false)}
                    className="h-9 px-4 rounded-full border border-[#E7E2F0] bg-white text-[13px] font-semibold hover:bg-[#F6F5FA] disabled:opacity-40"
                  >
                    Refuser
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
