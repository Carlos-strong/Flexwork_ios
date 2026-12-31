// Libellés d'affichage des notifications — source unique partagée par la cloche du navbar
// (src/components/notifications-bell.tsx) et par tout autre fil qui rend un `type`
// applicatif. Depuis 2026-09-09 la cloche porte TOUS les événements (compte, mission,
// messagerie), et non plus seulement le KYC : `Notification.type` est une chaîne libre
// (même convention que MissionNotification.type / Message.type), les libellés vivent donc
// ici plutôt que dans un enum de base.
const NOTIFICATION_LABELS: Record<string, string> = {
  // — Compte / KYC
  kyc_verifie: "Identité vérifiée",
  kyc_rejete: "KYC rejeté",
  kyc_document_decision: "Document KYC examiné",
  kyc_document_revoque: "Document KYC révoqué",
  kyc_decision_admin: "Décision KYC enregistrée",
  // — Badge « Vérifié » (2026-09-23). Sans ces libellés, les deux décisions s'affichaient
  // « Notification » dans la cloche : le type de l'événement était bien transmis, mais rien
  // ne le traduisait.
  badge_accorde: "Badge « Vérifié » accordé",
  badge_refuse: "Badge « Vérifié » refusé",
  // — KYC financier / compte de versement (2026-09-23)
  payout_verifie: "Compte de versement vérifié",
  payout_rejete: "Compte de versement rejeté",
  payout_decision_admin: "Décision de versement enregistrée",
  provider_active: "Espace prestataire ouvert",

  // — Cycle de vie des missions
  mission_publiee: "Mission publiée",
  mission_match: "Nouvelle mission dans votre domaine",
  candidature_recue: "Nouvelle candidature",
  candidature_acceptee: "Candidature acceptée",
  candidature_refusee: "Candidature non retenue",
  candidature_reserve: "En liste de réserve",
  engagement_annule: "Engagement annulé",
  devis_soumis: "Devis reçu",
  devis_revision_demandee: "Révision demandée",
  devis_valide: "Devis validé",
  devis_rejete: "Devis rejeté",
  offre_recue: "Offre reçue",
  contract_generated: "Contrat à signer",
  provider_signed: "Contrat signé par le prestataire",
  contract_locked: "Contrat engagé",
  contract_expired: "Contrat expiré",
  // — Échéances de signature et de financement (2026-11-27, src/lib/engagement-deadlines.ts)
  rappel_premiere_signature: "Rappel — contrat à signer",
  rappel_contre_signature: "Rappel — contrat à contre-signer",
  rappel_financement: "Rappel — fonds à déposer",
  engagement_annule_defaut: "Sélection annulée",
  depot_tardif_rembourse: "Dépôt remboursé",
  relance_proposee: "Relance proposée",
  relance_acceptee: "Relance acceptée",
  abandon_avertissement: "Abandon enregistré",
  abandon_annule: "Abandon retiré",

  // — Livrables, jalons, preuves
  deliverable_submitted: "Livrable soumis",
  deliverable_validated: "Livrable validé",
  mission_cloturee: "Mission clôturée — paiement confirmé",
  deliverable_rejected: "Livrable refusé",
  proof_rejected: "Preuve refusée",
  progress_checkpoint: "Point d'avancement",

  // — Litiges
  litige_ouvert: "Litige ouvert",
  mediation_proposition: "Résolution proposée",
  mediation_sans_accord: "Litige clos sans accord",

  // — Démarrage et réserve (2026-12-29)
  rappel_demarrage: "Démarrage attendu",
  demarrage_en_retard: "Démarrage en retard",
  demarrage_a_confirmer: "Démarrage à confirmer",
  demarrage_confirme: "Démarrage confirmé",
  non_demarrage_signale: "Non-démarrage signalé",
  non_demarrage_reponse: "Réponse au signalement",
  non_demarrage_echu: "Délai de réponse dépassé",
  non_demarrage_clos: "Signalement clos",
  non_demarrage_a_decider: "Non-démarrage à examiner",
  contrat_resilie_non_demarrage: "Contrat résilié — non-démarrage",
  reserve_prealerte: "Une mission pourrait se libérer",
  place_liberee: "Une place est libre",
  reserve_refusee: "Réserve — un candidat indisponible",

  // — Gigs (le prestataire publie, le client achète)
  gig_order_placed: "Commande à accepter",
  gig_order_locked: "Commande engagée",

  // — Messagerie
  message_recu: "Nouveau message",
  message_envoye: "Message envoyé",
};

export function notificationLabel(type: string): string {
  return NOTIFICATION_LABELS[type] ?? "Notification";
}
