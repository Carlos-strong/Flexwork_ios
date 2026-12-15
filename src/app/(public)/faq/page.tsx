import { frontendPageMetadata } from "@/lib/frontend-config";
import { PageHero } from "@/components/public/PageHero";

export function generateMetadata() {
  return frontendPageMetadata("/faq", "FAQ — Jobkito");
}

const FAQ = [
  {
    q: "Mon argent est-il en sécurité ?",
    a: "Oui. Il est bloqué chez un opérateur de paiement agréé, jamais chez nous. Il est versé au prestataire selon le contrat.",
  },
  {
    q: "L'identité est-elle vraiment vérifiée ?",
    a: "Oui. Pièce d'identité et selfie, avant de publier ou de répondre à une mission.",
  },
  {
    q: "Les compétences et assurances sont-elles vérifiées ?",
    a: "Non. Elles sont déclarées par le prestataire et affichées « non vérifiées ». Pour les travaux à risque, une vraie assurance est obligatoire.",
  },
  {
    q: "Et si le client ne répond pas après la livraison ?",
    a: "Sans réponse sous 7 jours, le travail est accepté et le prestataire est payé.",
  },
  {
    q: "Quels sont les délais ?",
    a: "Signature : 48 h pour chaque partie. Dépôt de l'argent : 72 h après les signatures. Validation du travail : 7 jours.",
  },
  {
    q: "Et en cas de litige ?",
    a: "L'argent reste bloqué et nous proposons une médiation. Sans accord, le litige va devant le tribunal.",
  },
  {
    q: "Y a-t-il un âge minimum ?",
    a: "Oui, 18 ans pour les métiers du chantier. Vérifié sur la pièce d'identité.",
  },
  {
    q: "Comment payer ?",
    a: "Par Mobile Money (MTN MoMo, Moov Money, Orange Money), en FCFA.",
  },
  {
    q: "Combien ça coûte ?",
    a: "Créer un compte et répondre aux missions est gratuit. Le détail est sur la page Tarifs.",
  },
];

export default function FaqPage() {
  return (
    <>
      <PageHero
        badge="FAQ"
        title="Questions fréquentes"
      />

      <section className="page-shell [&>*]:max-w-3xl py-12 lg:py-16 space-y-4">
        {FAQ.map((item) => (
          <details key={item.q} className="group bg-white border border-[#E7E2F0] rounded-2xl open:ring-1 open:ring-[#4C1D95]/20">
            <summary className="cursor-pointer list-none flex items-center justify-between gap-4 p-5 font-semibold text-[#191224]">
              {item.q}
              <span className="text-[#4C1D95] transition group-open:rotate-45">＋</span>
            </summary>
            <p className="px-5 pb-5 text-sm text-[#6B6478] leading-relaxed">{item.a}</p>
          </details>
        ))}
      </section>
    </>
  );
}
