import { frontendPageMetadata } from "@/lib/frontend-config";
import { PageHero } from "@/components/public/PageHero";

export function generateMetadata() {
  return frontendPageMetadata("/tarifs", "Tarifs — FlexWork");
}

const LIGNES = [
  { item: "Créer un compte", detail: "Client ou prestataire", prix: "Gratuit" },
  { item: "Répondre à une mission", detail: "Candidature ou devis", prix: "Gratuit" },
  { item: "Paiement sécurisé", detail: "Frais de l'opérateur Mobile Money", prix: "Selon l'opérateur" },
  { item: "Certifications obligatoires", detail: "Aucune commission", prix: "0 %" },
  { item: "Assurance travaux à risque", detail: "Électricité, hauteur, gros œuvre, engins", prix: "≈ 2 % du montant" },
  { item: "Commission sur les missions", detail: "Bientôt publiée ici", prix: "À définir" },
];

export default function TarifsPage() {
  return (
    <>
      <PageHero
        badge="Tarifs"
        title="Des tarifs clairs, sans frais cachés"
      />

      <section className="page-shell [&>*]:max-w-3xl py-12 lg:py-16 space-y-8">
        <div className="bg-white border border-[#E7E2F0] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#191224] text-white text-left">
                  <th className="px-5 py-3 font-semibold">Élément</th>
                  <th className="px-5 py-3 font-semibold hidden sm:table-cell">Détail</th>
                  <th className="px-5 py-3 font-semibold text-right">Prix</th>
                </tr>
              </thead>
              <tbody>
                {LIGNES.map((l, i) => (
                  <tr key={l.item} className={i % 2 ? "bg-[#F6F5FA]" : "bg-white"}>
                    <td className="px-5 py-3 font-medium text-[#191224]">{l.item}</td>
                    <td className="px-5 py-3 text-[#6B6478] hidden sm:table-cell">{l.detail}</td>
                    <td className="px-5 py-3 text-right font-semibold text-[#047857]">{l.prix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}
