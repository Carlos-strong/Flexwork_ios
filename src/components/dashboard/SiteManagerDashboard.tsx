"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import DashboardLayout, { type DashboardUser } from "@/components/dashboard/DashboardLayout";
import Messagerie from "@/components/dashboard/Messagerie";
import { AttendancePanel } from "@/components/spot-time/attendance-panel";
import { useUserIdentity } from "@/components/user-identity";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import type { Session } from "next-auth";

// Tableau de bord du RESPONSABLE DE CHANTIER (2026-09-14, §8 du prompt S2).
//
// Volontairement dépouillé, et c'est le point : ce rôle ne candidate pas, ne soumet pas de devis
// et n'est pas payé par la plateforme. Lui servir la navigation d'un prestataire — missions
// disponibles, candidatures, wallet — lui donnerait quatre rubriques sans objet et masquerait la
// seule qui compte : les relevés que son équipe attend de le voir constater.
//
// Son périmètre est entièrement dérivé des DÉSIGNATIONS que les clients lui ont faites, contrat
// par contrat. Un compte sans désignation voit un tableau vide — c'est exact, et c'est voulu :
// le rôle seul n'ouvre aucun droit.
//
// Depuis le mode de vérification OPR (2026-10-01), il vérifie aussi les JALONS et TÂCHES des
// missions qui lui sont confiées, et transmet au client — qui seul valide définitivement.

type RateUnit = "hour" | "day" | "week" | "month";

type Chantier = {
  missionId: string;
  missionTitre: string;
  missionStatus: string;
  currency: string;
  worker: { id: string; name: string; avatarUrl: string | null };
  terms: { rateUnit: RateUnit; rate: number; maxQuantity: number; maxAmount: number };
  consumedQuantity: number;
  remainingQuantity: number;
  funding: { remainingUnits: number; low: boolean };
  available: number;
  pending: { id: string; periodStart: string; declaredQuantity: number; amount: number }[];
};

type AVerifier = { missionId: string; missionTitre: string; currency: string; jalonId: string | null; titre: string; montant: number | null };

type Summary = {
  chantiers: Chantier[];
  missions?: { missionId: string; missionTitre: string; missionStatus: string }[];
  toVerify?: AVerifier[];
  toVerifyCount?: number;
  /** Livrables transmis : c'est au client d'autoriser le paiement (src/lib/payment-gate.ts). */
  awaitingClient?: { missionId: string; missionTitre: string }[];
  pendingCount: number;
  lowFundsCount: number;
};

const UNIT_LABEL: Record<RateUnit, { one: string; many: string }> = {
  hour: { one: "heure", many: "heures" },
  day: { one: "jour", many: "jours" },
  week: { one: "semaine", many: "semaines" },
  month: { one: "mois", many: "mois" },
};

function unite(n: number, unit: RateUnit) {
  const l = UNIT_LABEL[unit];
  return `${n.toLocaleString("fr-FR")} ${n > 1 ? l.many : l.one}`;
}

const FALLBACK_USER: DashboardUser = {
  initials: "RC",
  name: "Responsable chantier",
  role: "Responsable chantier",
  avatarGradient: "from-[#191224] to-[#4C1D95]",
};

// Navigation propre au rôle — trois rubriques, pas sept (src/components/dashboard/nav.ts).
import { SITE_MANAGER_NAV } from "./nav";
export { SITE_MANAGER_NAV };

function StatCard({ label, value, sub, alert }: { label: string; value: string; sub: string; alert?: boolean }) {
  return (
    <div className="bg-white rounded-[16px] border border-gray-100 p-4 relative overflow-hidden">
      <div className={`absolute top-0 left-0 w-full h-1 ${alert ? "bg-[#B42318]" : "bg-[#4C1D95]"}`} />
      <div className="text-[11px] uppercase tracking-widest text-zinc-400 font-semibold mb-1">{label}</div>
      <div className="text-[28px] font-bold tracking-tight text-[#191224]">{value}</div>
      <div className="text-[12px] text-zinc-400 mt-0.5">{sub}</div>
    </div>
  );
}

export default function SiteManagerDashboard({ initialNav = "dashboard" }: { initialNav?: string } = {}) {
  const { data: session, status } = useSession() as { data: Session | null; status: string };
  const router = useRouter();
  const identity = useUserIdentity();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ouvert, setOuvert] = useState<string | null>(null);

  const currentUserId = (session?.user as { id?: string })?.id ?? "";

  const load = useCallback(() => {
    fetchDedupe("/api/dashboard/site-manager-summary")
      .then((r) => (r.ok ? r.json() : null))
      .then(setSummary)
      .catch(() => setSummary(null));
  }, []);

  useEffect(load, [load]);
  useEffect(() => {
    if (status === "unauthenticated") router.push("/signin");
  }, [status, router]);

  if (status === "loading") {
    return (
      <div className="min-h-screen bg-[#F6F5FA] flex items-center justify-center">
        <div className="w-8 h-8 border-[3px] border-[#4C1D95] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (status === "unauthenticated") return null;

  const user: DashboardUser = identity
    ? { ...FALLBACK_USER, name: identity.name, initials: identity.initials, avatarUrl: identity.avatarUrl ?? null, id: identity.id }
    : { ...FALLBACK_USER, avatarUrl: null, id: currentUserId };

  const chantiers = summary?.chantiers ?? [];

  return (
    <DashboardLayout
      user={user}
      navItems={SITE_MANAGER_NAV}
      activeNav={initialNav}
      title="Mes chantiers"
    >
      {initialNav === "messages" ? (
        <Messagerie currentUserId={currentUserId} />
      ) : (
        <>
          <div className="mb-6">
            <h1 className="text-[22px] md:text-[26px] font-bold text-[#191224] tracking-tight">
              Bonjour {identity?.name ?? "Responsable"} 👷
            </h1>
            <p className="text-[13px] text-zinc-500 mt-1">
              Vous vérifiez les relevés de présence et les jalons ou tâches des missions où le client vous a
              désigné, puis vous les transmettez au client pour validation définitive.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4 mb-6">
            <StatCard label="Chantiers" value={String(chantiers.length)} sub="sous votre responsabilité" />
            <StatCard
              label="À vérifier"
              value={String((summary?.pendingCount ?? 0) + (summary?.toVerifyCount ?? 0))}
              sub="relevés, jalons et tâches"
              alert={(summary?.pendingCount ?? 0) + (summary?.toVerifyCount ?? 0) > 0}
            />
            <StatCard
              label="Financement bas"
              value={String(summary?.lowFundsCount ?? 0)}
              sub="chantiers à signaler"
              alert={(summary?.lowFundsCount ?? 0) > 0}
            />
          </div>

          {/* Jalons et tâches à vérifier — toutes missions confiées, au temps ou non. */}
          {(summary?.toVerify?.length ?? 0) > 0 && (
            <div className="bg-white rounded-[20px] border border-gray-100 overflow-hidden mb-4">
              <div className="px-5 py-3 border-b border-gray-50 font-semibold text-[14px] text-[#191224]">
                Jalons et tâches à vérifier
              </div>
              <ul className="divide-y divide-gray-50">
                {summary!.toVerify!.map((v) => (
                  <li key={`${v.missionId}:${v.jalonId ?? "mission"}`} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[#191224] truncate">{v.titre}</div>
                      <div className="text-[12px] text-zinc-500 truncate">
                        {v.missionTitre}
                        {v.montant != null && ` · ${v.montant.toLocaleString("fr-FR")} ${v.currency}`}
                      </div>
                    </div>
                    <Link
                      href={`/missions/${v.missionId}`}
                      className="h-8 px-3 inline-flex items-center rounded-full bg-[#191224] text-white text-[12px] font-semibold hover:bg-black"
                      style={{ textDecoration: "none" }}
                    >
                      Vérifier
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Transmis au client (2026-11-29) : la main est au client, qui autorise le paiement. */}
          {(summary?.awaitingClient?.length ?? 0) > 0 && (
            <div className="bg-white rounded-[20px] border border-gray-100 overflow-hidden mb-4">
              <div className="px-5 py-3 border-b border-gray-50 font-semibold text-[14px] text-[#191224]">
                Transmis — en attente du client
              </div>
              <ul className="divide-y divide-gray-50">
                {summary!.awaitingClient!.map((m) => (
                  <li key={m.missionId} className="px-5 py-3 flex items-center justify-between gap-3">
                    <span className="text-[13px] text-[#191224] truncate">{m.missionTitre}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFF6E3] text-[#92400E] text-[11.5px] font-bold">
                      En attente du client
                    </span>
                  </li>
                ))}
              </ul>
              <p className="px-5 py-2.5 border-t border-gray-50 text-[11.5px] text-zinc-400">
                Vos vérifications sont transmises : le client autorise maintenant le paiement du prestataire.
              </p>
            </div>
          )}

          {/* Missions confiées sans relevés (jalons/tâches) : accès direct à leur espace. */}
          {(summary?.missions?.length ?? 0) > 0 && (
            <div className="bg-white rounded-[20px] border border-gray-100 overflow-hidden mb-4">
              <div className="px-5 py-3 border-b border-gray-50 font-semibold text-[14px] text-[#191224]">Missions suivies</div>
              <ul className="divide-y divide-gray-50">
                {summary!.missions!.map((m) => (
                  <li key={m.missionId} className="px-5 py-3 flex items-center justify-between gap-3">
                    <span className="text-[13px] text-[#191224] truncate">{m.missionTitre}</span>
                    <Link href={`/missions/${m.missionId}`} className="text-[12.5px] text-zinc-500 hover:text-[#191224]" style={{ textDecoration: "none" }}>
                      Ouvrir →
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {chantiers.length === 0 && (summary?.missions?.length ?? 0) === 0 && (
            <div className="bg-white rounded-[20px] border border-gray-100 p-10 text-center">
              <p className="text-[14px] text-zinc-500">Aucun chantier ne vous est confié pour l&apos;instant.</p>
              <p className="text-[12.5px] text-zinc-400 mt-1.5">
                Un client doit vous désigner comme responsable chantier (vérification OPR) pour que vous
                puissiez vérifier ses relevés, jalons ou tâches.
              </p>
            </div>
          )}

          <div className="space-y-4">
            {chantiers.map((c) => (
              <div key={c.missionId} className="bg-white rounded-[20px] border border-gray-100 overflow-hidden">
                <div className="px-5 py-4 border-b border-gray-50 flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-[14px] text-[#191224]">{c.missionTitre}</h3>
                    <p className="text-[12px] text-zinc-500 mt-0.5">
                      {c.worker.name} · {c.terms.rate.toLocaleString("fr-FR")} {c.currency} /{" "}
                      {UNIT_LABEL[c.terms.rateUnit].one}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[12.5px] text-zinc-500">
                      {unite(c.consumedQuantity, c.terms.rateUnit)} / {unite(c.terms.maxQuantity, c.terms.rateUnit)}
                    </div>
                    {c.pending.length > 0 && (
                      <span className="inline-flex mt-1 px-2 py-0.5 rounded-full bg-[#FFF6E3] text-[#92400E] text-[10.5px] font-bold">
                        {c.pending.length} à vérifier
                      </span>
                    )}
                  </div>
                </div>

                {/* L'alerte du §19 à sa vraie place : c'est le responsable de chantier qui verra
                    l'équipe s'arrêter, donc à lui de la remonter au client avant l'arrêt. */}
                {c.funding.low && (
                  <div className="px-5 py-3 bg-[#FFF6E3] border-b border-[#FDE68A] flex items-start gap-2 text-[12.5px] text-[#92400E] leading-relaxed">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>Financement bientôt épuisé.</strong> Le séquestre ne couvre plus que{" "}
                      {unite(c.funding.remainingUnits, c.terms.rateUnit)} de présence. Prévenez le client
                      pour éviter l&apos;arrêt du chantier.
                    </span>
                  </div>
                )}

                <div className="px-5 py-4">
                  <button
                    onClick={() => setOuvert(ouvert === c.missionId ? null : c.missionId)}
                    className="h-9 px-4 rounded-full bg-[#191224] text-white text-[12.5px] font-semibold hover:bg-black transition-colors"
                  >
                    {ouvert === c.missionId ? "Masquer les relevés" : "Voir et vérifier les relevés"}
                  </button>
                  <Link
                    href={`/missions/${c.missionId}`}
                    className="ml-2 text-[12.5px] text-zinc-500 hover:text-[#191224]"
                    style={{ textDecoration: "none" }}
                  >
                    Détail de la mission →
                  </Link>

                  {ouvert === c.missionId && (
                    <AttendancePanel missionId={c.missionId} className="mt-4" onChanged={load} />
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </DashboardLayout>
  );
}
