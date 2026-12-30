import { frontendPageMetadata } from "@/lib/frontend-config";
import { PageHero } from "@/components/public/PageHero";

export function generateMetadata() {
  return frontendPageMetadata("/cgu", "Conditions générales — Jobkito");
}

const SECTIONS = [
  {
    t: "1. Nature du service",
    d: "Jobkito est une plateforme de mise en relation entre clients et prestataires. Elle ne réalise aucun travaux, ne garantit aucun résultat et n'est partie à aucun contrat de prestation conclu entre un client et un prestataire.",
  },
  {
    t: "2. Comptes et identité",
    d: "La création d'un compte est gratuite. Chaque compte est lié à un numéro de téléphone et une adresse e-mail uniques. La publication d'une mission (client) et la candidature (prestataire) sont conditionnées à la vérification de l'identité (KYC). Un seul compte par personne ; tout compte multiple ou frauduleux peut être suspendu.",
  },
  {
    t: "3. Déclarations des prestataires",
    d: "Assurance, qualifications, expérience et niveau sont déclarés par le prestataire. Jobkito ne les vérifie pas et les affiche comme non vérifiées. Le prestataire garantit l'exactitude de ses déclarations ; toute fausse déclaration engage sa responsabilité et peut entraîner la suspension du compte.",
  },
  {
    t: "4. Paiement séquestre",
    d: "Les fonds sont détenus par un prestataire de paiement agréé (Mobile Money) selon les conditions du contrat de prestation. La libération intervient sur validation du client, ou par acceptation tacite après le délai contractuel, ou par accord de médiation. Les fonds sont restitués au client si le contrat est résilié pour non-démarrage (article 6).",
  },
  {
    t: "5. Non-garantie du résultat",
    d: "Jobkito ne garantit pas l'exécution ni la qualité des travaux. La responsabilité de l'exécution incombe au prestataire ; celle de la description du besoin et de l'accès au site incombe au client.",
  },
  {
    t: "6. Litiges et médiation",
    d: "En cas de désaccord, une médiation facultative peut être proposée par la plateforme. Elle ne lie pas les parties et ne remplace pas la juridiction compétente. La plateforme n'a pas autorité pour trancher, à une exception près, prévue au contrat de prestation : lorsqu'un prestataire n'a pas commencé une mission dont les fonds sont déposés, le support peut, après lui avoir laissé un délai pour s'expliquer, constater le non-démarrage, mettre fin au contrat et faire restituer les fonds au client. Chaque partie peut saisir la juridiction compétente.",
  },
  {
    t: "7. Responsabilité de la plateforme",
    d: "Jobkito s'engage sur le fonctionnement du service et la fidélité de l'affichage des déclarations. Sa responsabilité est limitée dans les conditions prévues par la loi, et ne couvre pas les dommages résultant de l'exécution d'une mission.",
  },
  {
    t: "8. Résiliation et suspension",
    d: "Vous pouvez cesser d'utiliser le service à tout moment. Jobkito peut suspendre un compte en cas de violation des présentes conditions, de fraude avérée ou de comportement dangereux pour la communauté.",
  },
  {
    t: "9. Droit applicable",
    d: "Les présentes conditions sont régies par le droit béninois. En cas de litige non résolu par la médiation, les juridictions compétentes du Bénin sont seules compétentes.",
  },
];

export default function CguPage() {
  return (
    <>
      <PageHero
        badge="Conditions générales"
        title="Conditions générales d'utilisation"
        subtitle="Dernière mise à jour : 29 décembre 2026."
      />

      <section className="page-shell [&>*]:max-w-3xl py-12 lg:py-16 space-y-5">
        {SECTIONS.map((s) => (
          <div key={s.t} className="bg-white border border-[#E7E2F0] rounded-2xl p-6">
            <h2 className="font-bold text-[#191224] mb-2">{s.t}</h2>
            <p className="text-sm text-[#6B6478] leading-relaxed">{s.d}</p>
          </div>
        ))}
        {/* Texte toujours à faire valider par un avocat avant le lancement public. La note qui le
            disait était visible de tous : elle a été retirée de la page (audit 2026-12-15). */}
      </section>
    </>
  );
}
