import { frontendPageMetadata } from "@/lib/frontend-config";
import { PageHero } from "@/components/public/PageHero";
import { Delais } from "@/components/public/Delais";

export function generateMetadata() {
  return frontendPageMetadata("/confiance", "Confiance & sécurité — Jobkito");
}

const PILIERS = [
  { t: "Identité vérifiée", d: "Pièce d'identité et selfie pour chaque compte." },
  { t: "Argent protégé", d: "Bloqué chez un opérateur de paiement agréé, jamais chez nous." },
  { t: "Infos honnêtes", d: "Assurances et diplômes déclarés sont signalés « non vérifiés »." },
  { t: "Assurance sur les travaux à risque", d: "Obligatoire pour l'électricité, la hauteur, le gros œuvre et les engins." },
  { t: "18 ans minimum sur les chantiers", d: "Vérifié sur la pièce d'identité." },
  { t: "Tout est tracé", d: "Contrats et actions enregistrés, impossibles à modifier en douce." },
];

export default function ConfiancePage() {
  return (
    <>
      <PageHero
        badge="Confiance & sécurité"
        title="Des personnes vérifiées, un argent protégé"
      />

      <section className="page-shell py-12 lg:py-16">
        <div className="grid sm:grid-cols-2 gap-4">
          {PILIERS.map((p) => (
            <div key={p.t} className="bg-white border border-[#E7E2F0] rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-2">
                <span className="h-2 w-2 rounded-full bg-[#4C1D95]" />
                <h3 className="font-bold text-[#191224]">{p.t}</h3>
              </div>
              <p className="text-sm text-[#6B6478] leading-relaxed">{p.d}</p>
            </div>
          ))}
        </div>

        <div className="mt-10">
          <Delais />
        </div>

        <div className="mt-10 bg-[#191224] text-white rounded-2xl p-6 lg:p-8">
          <h2 className="text-lg font-bold mb-3">Ce que nous ne faisons pas</h2>
          <ul className="space-y-2 text-sm text-white/80">
            <li>• Certifier les compétences.</li>
            <li>• Garantir le résultat d&apos;une mission.</li>
            <li>• Juger les litiges (nous proposons une médiation).</li>
            <li>• Garder votre argent.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
