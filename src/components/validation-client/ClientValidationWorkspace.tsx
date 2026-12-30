"use client";

/**
 * Workspace « Validation Client » dans le chrome par défaut de l'app (sidebar + navbar
 * client, DashboardLayout), rendu épuré (2026-09-03) — SANS le bandeau d'étapes ni la barre
 * d'onglets de la maquette VJR. Composant partagé (règle R03), réutilisé par :
 * Réutilisé par missions/[id]/page.tsx pour le CLIENT PROPRIÉTAIRE d'une mission engagée
 * (la page mission du client affiche directement la vue de validation au lieu du détail
 * générique — correspondance du pattern prestataire missions/[id]/deliverable). L'ancienne
 * route missions/[id]/validation-client redirige désormais vers /missions/[id].
 * Contenu = ValidationClientView (composant AUTONOME qui charge ses propres données) :
 * cette vue ne fournit que le chrome et le conteneur de contenu.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import DashboardLayout, { CLIENT_NAV, type DashboardUser } from "@/components/dashboard/DashboardLayout";
import { useUserIdentity } from "@/components/user-identity";
import { ValidationClientView } from "@/components/validation-client/ValidationClientView";
import MissionTracker from "@/components/mission-tracker";
import { MessageBubble } from "@/components/chat/MessageBubble";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { SITE_MANAGER_NAV } from "@/components/dashboard/SiteManagerDashboard";
import { AttendancePanel } from "@/components/spot-time/attendance-panel";
import { SiteManagerCard } from "@/components/validation-client/SiteManagerCard";
import { personFullName } from "@/lib/person-name";
import { EngagementDeadlinePanel } from "@/components/engagement/EngagementDeadlinePanel";
import { StartPanel } from "@/components/engagement/StartPanel";

const FALLBACK_USER: DashboardUser = {
  initials: "CL",
  name: "Client",
  role: "Cliente",
  avatarGradient: "from-[#6D28D9] to-[#B42318]",
};

type Interlocutor = { id: string; name: string; avatarPath: string | null };

// `role` (2026-10-01) : en mode de vérification OPR, le responsable de chantier désigné ouvre la
// mission dans ce même espace, avec sa propre navigation et la vue en mode « vérification ».
export default function ClientValidationWorkspace({
  missionId,
  role = "client",
}: {
  missionId: string;
  role?: "client" | "site_manager";
}) {
  const estResponsable = role === "site_manager";
  // Identité réelle partagée — chargée UNE fois au niveau racine (UserIdentityProvider), pas
  // à chaque montage ; photo via /api/users/me (avatarUrl null si absente → initiales).
  const identity = useUserIdentity();
  const user: DashboardUser = identity
    ? { ...FALLBACK_USER, name: identity.name, initials: identity.initials, avatarUrl: identity.avatarUrl ?? null, id: identity.id }
    : { ...FALLBACK_USER, avatarUrl: null };

  // Interlocuteur de la bulle de messagerie : le prestataire du contrat de CETTE mission —
  // non ambigu (contrat déjà généré, un seul prestataire engagé), contrairement au détail
  // générique pré-engagement (missions/[id]/page.tsx) qui doit deviner via les candidatures.
  // Absente jusqu'ici de ce workspace (signalé 2026-09-04) : le client n'avait aucun moyen de
  // discuter avec le prestataire pendant les phases de validation (financement, livrable à
  // valider…) sans quitter la page pour la messagerie complète.
  const [interlocutor, setInterlocutor] = useState<Interlocutor | null>(null);
  useEffect(() => {
    fetchDedupe(`/api/missions/${missionId}/contract`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        // Messagerie client ↔ prestataire : le responsable de chantier n'y prend pas part.
        if (!c?.provider || estResponsable) return;
        const name = personFullName(c.provider) || "Prestataire";
        setInterlocutor({ id: c.provider.id, name, avatarPath: c.provider.avatarPath ?? null });
      })
      .catch(() => {});
  }, [missionId, estResponsable]);

  return (
    <DashboardLayout
      user={user}
      navItems={estResponsable ? SITE_MANAGER_NAV : CLIENT_NAV}
      activeNav={estResponsable ? "dashboard" : "missions"}
      title={estResponsable ? "Vérification OPR" : "Validation des livrables"}
    >
      {/* Pendant de /missions/[id]/deliverable côté prestataire (2026-11-24) : colonne élargie
          (1040 px) pour le tableau d'historique, et en-tête de mission compact — sans message
          d'étape ni barre des phases ; les accès contrat / médiation / avis restent sur une
          ligne discrète (ils n'existent nulle part ailleurs pour le client). */}
      <div className="fluid-doc [--fw:1040px] mx-auto space-y-4 text-[#191224]">
        <MissionTracker missionId={missionId} compact compactActions />
        {/* Échéance de financement, ou annulation pour défaut et relance (2026-11-27). */}
        {!estResponsable && <EngagementDeadlinePanel missionId={missionId} isClient isProvider={false} />}
        {!estResponsable && <StartPanel missionId={missionId} />}
        {/* Client en OPR : désigner, remplacer ou retirer le responsable, là où il valide. */}
        {!estResponsable && <SiteManagerCard missionId={missionId} />}
        <ValidationClientView missionId={missionId} viewerRole={role} />
        {/* Contrat au temps : le responsable vérifie aussi les relevés de présence ici (le
            panneau ne s'affiche pas hors contrat au temps). */}
        {estResponsable && <AttendancePanel missionId={missionId} />}
        {/* Même pied que la page « Gestion des livrables » du prestataire. */}
        {!estResponsable && (
          <Link href="/client/missions" className="inline-block text-[#6B6478] text-[14px]" style={{ textDecoration: "none" }}>
            ← Retour à mes missions
          </Link>
        )}
      </div>
      {interlocutor && identity?.id && (
        <MessageBubble
          missionId={missionId}
          currentUserId={identity.id}
          interlocutorId={interlocutor.id}
          interlocutorName={interlocutor.name}
          interlocutorAvatarPath={interlocutor.avatarPath}
        />
      )}
    </DashboardLayout>
  );
}
