import { frontendPageMetadata } from "@/lib/frontend-config";
import { PageHero } from "@/components/public/PageHero";

export function generateMetadata() {
  return frontendPageMetadata("/a-propos", "À propos — FlexWork");
}

const PROFILS = [
  { nom: "Client", desc: "Publie une mission et paie en sécurité." },
  { nom: "Prestataire indépendant", desc: "Web, design, data, marketing, conseil…" },
  { nom: "Entreprise", desc: "Études, suivi de chantier, travaux en équipe." },
  { nom: "Artisan", desc: "Plomberie, électricité, maçonnerie, menuiserie…" },
  { nom: "Manœuvre", desc: "Manutention et préparation de chantier." },
];

export default function AProposPage() {
  return (
    <>
      <PageHero
        badge="À propos"
        title="Des talents vérifiés en Afrique de l'Ouest"
        subtitle="Nous mettons en relation clients et prestataires. Nous vérifions les identités et protégeons les paiements."
      />

      <section className="page-shell py-12 lg:py-16 space-y-10">
        <div className="bg-white border border-[#E7E2F0] rounded-2xl p-6 lg:p-8">
          <h2 className="text-xl lg:text-2xl font-bold text-[#191224] mb-3">Notre rôle</h2>
          <p className="text-[15px] text-[#4A4258] leading-relaxed">
            Nous mettons en relation. Nous ne réalisons pas les travaux et ne garantissons pas le résultat.
          </p>
          <ul className="mt-4 space-y-3">
            {[
              ["Identité vérifiée", "pour chaque utilisateur."],
              ["Argent protégé", "chez un opérateur agréé, jamais chez nous."],
              ["Infos honnêtes", "ce qui n'est pas vérifié est signalé."],
              ["Médiation", "proposée en cas de désaccord."],
            ].map(([t, d]) => (
              <li key={t} className="flex gap-3">
                <span className="mt-1.5 h-2 w-2 rounded-full bg-[#4C1D95] shrink-0" />
                <span className="text-[15px] text-[#4A4258]"><strong className="text-[#191224]">{t}</strong> : {d}</span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="text-xl lg:text-2xl font-bold text-[#191224] mb-5">Pour qui ?</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {PROFILS.map((p) => (
              <div key={p.nom} className="bg-white border border-[#E7E2F0] rounded-2xl p-5">
                <h3 className="font-bold text-[#191224] mb-1">{p.nom}</h3>
                <p className="text-sm text-[#6B6478] leading-relaxed">{p.desc}</p>
              </div>
            ))}
            <div className="bg-[#4C1D95] border border-[#4C1D95] rounded-2xl p-5 text-white">
              <h3 className="font-bold mb-1">Et vous ?</h3>
              <p className="text-sm text-white/90 leading-relaxed">
                Créez votre compte gratuit.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
