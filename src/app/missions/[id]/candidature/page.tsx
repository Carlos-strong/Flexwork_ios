"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowLeft } from "lucide-react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { isOpenForApplications } from "@/lib/mission-expiry";
import { ProposalApplyForm, type ApplyFormMission } from "@/components/mission/ProposalApplyForm";

type Mission = ApplyFormMission & {
  titre: string;
  status: string;
  dateExpiration: string | null;
  isOwner: boolean;
};

/**
 * `/missions/[id]/candidature` — mise à jour d'une candidature à prix fixe / au temps qui n'est
 * pas encore partie au client (retenue faute de KYC vérifié, 2026-12-10).
 *
 * La fiche mission n'en montre que le résumé et un lien « Mettre à jour ma candidature » vers
 * cette page : le formulaire complet n'y est plus redéployé, ce qui laissait croire qu'on pouvait
 * candidater une seconde fois. Le mode devis a sa propre page (`/missions/[id]/devis`).
 */
export default function UpdateCandidaturePage() {
  const params = useParams();
  const router = useRouter();
  const missionId = params.id as string;
  const { data: session, status: sessionStatus } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const missionHref = `/missions/${missionId}`;

  const [mission, setMission] = useState<Mission | null | undefined>(undefined);
  // Candidature déjà partie au client : il n'y a plus rien à mettre à jour ici.
  const [alreadySent, setAlreadySent] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    if (sessionStatus === "unauthenticated") {
      router.replace(`/signin?callbackUrl=${encodeURIComponent(`${missionHref}/candidature`)}`);
    }
  }, [sessionStatus, router, missionHref]);

  useEffect(() => {
    if (sessionStatus !== "authenticated") return;
    let alive = true;
    fetchDedupe(`/api/missions/${missionId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((m: Mission | null) => alive && setMission(m))
      .catch(() => alive && setMission(null));
    fetchDedupe(`/api/missions/${missionId}/my-proposal`)
      .then(async (r) => alive && setAlreadySent(r.ok && !!(await r.json())))
      .catch(() => alive && setAlreadySent(false));
    return () => {
      alive = false;
    };
  }, [sessionStatus, missionId]);

  // Mission sur devis : sa candidature se met à jour sur la page devis.
  useEffect(() => {
    if (mission?.budgetType === "QUOTE") router.replace(`${missionHref}/devis`);
  }, [mission, router, missionHref]);

  const loading = sessionStatus !== "authenticated" || mission === undefined || alreadySent === undefined;

  let notice: string | null = null;
  if (!loading) {
    if (!mission) notice = "Mission introuvable.";
    else if (mission.isOwner) notice = "Vous ne pouvez pas candidater à votre propre mission.";
    else if (alreadySent) notice = "Votre candidature a déjà été envoyée au client : elle ne se modifie plus ici.";
    else if (!isOpenForApplications(mission)) notice = "Cette mission n'est plus ouverte aux candidatures.";
  }

  return (
    <div className="min-h-screen bg-[#F6F5FA] text-[#191224]">
      <div className="mx-auto max-w-[720px] px-4 lg:px-6 pt-5 pb-10 space-y-4">
        <Link href={missionHref} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#4C1D95] hover:underline">
          <ArrowLeft aria-hidden className="w-4 h-4" /> Retour à la mission
        </Link>

        <div>
          <h1 className="text-[20px] font-bold">Mettre à jour ma candidature</h1>
          {mission && <p className="mt-1 text-[13px] text-[#6B6478]">Mission : {mission.titre}</p>}
        </div>

        <div className="bg-white border border-[#E7E2F0] rounded-xl p-4 lg:p-5">
          {loading || mission?.budgetType === "QUOTE" ? (
            <p className="text-[13px] text-[#6B6478]">Chargement de votre candidature...</p>
          ) : notice ? (
            <div className="space-y-3">
              <p className="text-[13px] text-[#4A4258]">{notice}</p>
              <Link href={missionHref} className="inline-flex h-10 px-5 rounded-full bg-[#4C1D95] text-white text-[13px] font-semibold items-center hover:bg-[#3B1578]" style={{ textDecoration: "none" }}>
                Voir la mission
              </Link>
            </div>
          ) : (
            <ProposalApplyForm mission={mission!} role={role} openInitially hideCancel heldRedirectHref={missionHref} />
          )}
        </div>
      </div>
    </div>
  );
}
