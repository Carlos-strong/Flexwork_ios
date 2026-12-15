import { frontendPageMetadata } from "@/lib/frontend-config";
import { PageHero } from "@/components/public/PageHero";
import { Delais } from "@/components/public/Delais";

export function generateMetadata() {
  return frontendPageMetadata("/comment-ca-marche", "Comment ça marche — Jobkito");
}

const ETAPES_CLIENT = [
  { n: "1", t: "Publiez une mission", d: "Votre besoin, votre budget, votre délai." },
  { n: "2", t: "Comparez les offres", d: "Des prestataires vérifiés vous répondent." },
  { n: "3", t: "Signez et payez en sécurité", d: "Vous signez le contrat et versez l'argent sur un compte bloqué (Mobile Money)." },
  { n: "4", t: "Validez le travail", d: "L'argent est versé au prestataire quand vous validez." },
];

const ETAPES_PRESTATAIRE = [
  { n: "1", t: "Créez votre profil", d: "Métier, tarifs, zone de travail." },
  { n: "2", t: "Répondez aux missions", d: "Prix fixe ou devis détaillé." },
  { n: "3", t: "Signez et commencez", d: "L'argent du client est déjà bloqué pour vous." },
  { n: "4", t: "Livrez et soyez payé", d: "Le client valide, vous recevez le paiement." },
];

export default function CommentCaMarchePage() {
  return (
    <>
      <PageHero
        badge="Comment ça marche"
        title="De la mission au paiement, en 4 étapes"
      />

      <section className="page-shell py-12 lg:py-16 space-y-12">
        <div>
          <h2 className="text-xl lg:text-2xl font-bold text-[#191224] mb-6">Côté client</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {ETAPES_CLIENT.map((e) => (
              <div key={e.n} className="flex gap-4 bg-white border border-[#E7E2F0] rounded-2xl p-5">
                <span className="h-10 w-10 shrink-0 rounded-full bg-[#4C1D95] text-white grid place-items-center font-extrabold">{e.n}</span>
                <div>
                  <h3 className="font-bold text-[#191224]">{e.t}</h3>
                  <p className="text-sm text-[#6B6478] mt-1 leading-relaxed">{e.d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 className="text-xl lg:text-2xl font-bold text-[#191224] mb-6">Côté prestataire</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {ETAPES_PRESTATAIRE.map((e) => (
              <div key={e.n} className="flex gap-4 bg-white border border-[#E7E2F0] rounded-2xl p-5">
                <span className="h-10 w-10 shrink-0 rounded-full bg-[#191224] text-white grid place-items-center font-extrabold">{e.n}</span>
                <div>
                  <h3 className="font-bold text-[#191224]">{e.t}</h3>
                  <p className="text-sm text-[#6B6478] mt-1 leading-relaxed">{e.d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <Delais />

        <div className="bg-[#4C1D95]/5 border border-[#4C1D95]/20 rounded-2xl p-6">
          <h2 className="font-bold text-[#191224] mb-2">En cas de désaccord ?</h2>
          <p className="text-sm text-[#4A4258] leading-relaxed">
            L&apos;argent reste bloqué et nous proposons une médiation. Sans accord, le litige va devant le tribunal.
          </p>
        </div>
      </section>
    </>
  );
}
