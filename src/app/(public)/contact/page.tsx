import { frontendPageMetadata } from "@/lib/frontend-config";
import { PageHero } from "@/components/public/PageHero";

export function generateMetadata() {
  return frontendPageMetadata("/contact", "Contact — Jobkito");
}

// WhatsApp : numéro béninois à 10 chiffres (format 2024), lien wa.me sans « + » ni espaces.
const WHATSAPP_AFFICHE = "+229 01 96 15 86 16";
const WHATSAPP_LIEN = "https://wa.me/2290196158616";

const CANAUX = [
  { t: "WhatsApp", d: WHATSAPP_AFFICHE, icon: "💬", href: WHATSAPP_LIEN },
  { t: "Signalement", d: "Signaler un abus", icon: "🚩", href: "/signalement" },
];

export default function ContactPage() {
  return (
    <>
      <PageHero
        badge="Contact"
        title="Une question ? Parlons-en."
        subtitle="Pour un litige, passez par la médiation de votre mission."
      />

      <section className="page-shell [&>*]:max-w-3xl py-12 lg:py-16 space-y-6">
        <div className="grid sm:grid-cols-2 gap-4">
          {CANAUX.map((c) => (
            <div key={c.t} className="bg-white border border-[#E7E2F0] rounded-2xl p-5">
              <div className="text-2xl mb-2">{c.icon}</div>
              <h3 className="font-bold text-[#191224] text-sm">{c.t}</h3>
              {c.href ? (
                <a href={c.href} className="text-sm text-[#4C1D95] hover:underline mt-1 inline-block">{c.d}</a>
              ) : (
                <p className="text-sm text-[#6B6478] mt-1">{c.d}</p>
              )}
            </div>
          ))}
        </div>

        <div className="bg-white border border-[#E7E2F0] rounded-2xl p-6 lg:p-8">
          <h2 className="font-bold text-[#191224] mb-2">Écrivez-nous</h2>
          <p className="text-sm text-[#6B6478] mb-4">Nous répondons sur WhatsApp.</p>
          <a
            href={WHATSAPP_LIEN}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center h-11 px-6 rounded-full bg-[#4C1D95] text-white text-sm font-semibold hover:bg-[#3B1578] transition"
            style={{ textDecoration: "none" }}
          >
            Ouvrir WhatsApp
          </a>
        </div>
      </section>
    </>
  );
}
