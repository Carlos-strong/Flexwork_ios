"use client";

// Rubrique « Favoris » du client (2026-12-31) : les candidats non retenus, mission par mission. Une
// place se libère → « Repêcher » ouvre l'offre du candidat, où l'accepter le retient.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Star } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { countryFlag } from "@/lib/country-flag";
import { fetchDedupe } from "@/lib/fetch-dedupe";

type Candidate = {
  id: string;
  position: number;
  provider: { id: string; name: string; country: string | null; hasAvatar: boolean };
  montant: number | null;
  delai: string | null;
  rating: number | null;
};
type FavoriteMission = {
  id: string;
  titre: string;
  currency: string;
  open: boolean;
  placesLeft: number;
  retained: { engagementId: string; name: string; status: string }[];
  candidates: Candidate[];
};

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

export default function FavorisSection() {
  const wanted = useSearchParams().get("mission");
  const [missions, setMissions] = useState<FavoriteMission[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(wanted ?? "");

  useEffect(() => {
    fetchDedupe("/api/dashboard/client-favoris")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => setMissions(d.missions))
      .catch(() => setFailed(true));
  }, []);

  // Mission demandée sans candidat (lien ancien) : on montre toutes les autres plutôt qu'un vide.
  const current = missions?.some((m) => m.id === selected) ? selected : "";
  const shown = (missions ?? []).filter((m) => !current || m.id === current);

  return (
    <div className="page-width space-y-5">
      <div>
        <h1 className="text-[28px] font-extrabold leading-none tracking-tight text-[#191224]">Favoris</h1>
        <p className="mt-2 text-[14px] text-[#6B6478]">
          Vos candidats non retenus, mission par mission. Si un prestataire se désiste ou doit être remplacé, repêchez-en un ici.
        </p>
      </div>

      {failed ? (
        <p role="alert" className="rounded-2xl bg-[#FEECEB] px-4 py-3 text-[14px] text-[#B42318]">Vos favoris n&apos;ont pas pu être chargés. Rechargez la page.</p>
      ) : missions === null ? (
        <p className="rounded-2xl bg-white p-10 text-center text-[14px] text-[#6B6478]">Chargement…</p>
      ) : missions.length === 0 ? (
        <p className="rounded-2xl border border-[#E7E2F0] bg-white p-10 text-center text-[14px] text-[#6B6478]">
          Aucun candidat en favori. Les candidats non retenus s&apos;ajoutent ici dès que toutes les places d&apos;une mission sont pourvues.
        </p>
      ) : (
        <>
          <div className="max-w-[520px]">
            <label htmlFor="favoris-mission" className="text-[14px] font-semibold text-[#191224]">Mission</label>
            <select
              id="favoris-mission"
              value={current}
              onChange={(e) => setSelected(e.target.value)}
              className="mt-1.5 block h-11 w-full rounded-xl border border-[#E7E2F0] bg-white px-3 text-[14px] text-[#191224]"
            >
              <option value="">Toutes les missions ({missions.length})</option>
              {missions.map((m) => (
                <option key={m.id} value={m.id}>{m.titre} ({m.candidates.length})</option>
              ))}
            </select>
          </div>
          {shown.map((m) => <MissionBlock key={m.id} m={m} />)}
        </>
      )}
    </div>
  );
}

function MissionBlock({ m }: { m: FavoriteMission }) {
  const canRecall = !m.open && m.placesLeft > 0;
  return (
    <section aria-label={m.titre} className="overflow-hidden rounded-2xl border border-[#E7E2F0] bg-white">
      <header className="space-y-2 p-4 lg:px-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="min-w-0 flex-1 basis-[240px] font-display text-[17px] font-extrabold leading-snug text-[#191224] break-words">{m.titre}</h2>
          <span className={`rounded-full px-2.5 py-1 text-[13px] font-semibold ${canRecall ? "bg-[#FFF6E3] text-[#92400E]" : "bg-[#F0EAFF] text-[#4C1D95]"}`}>
            {canRecall ? `${plural(m.placesLeft, "place")} à pourvoir` : m.open ? "Annonce ouverte" : "Places pourvues"}
          </span>
        </div>
        {m.retained.length > 0 && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-[#4A4258]">
            {m.retained.map((r) => (
              <span key={r.engagementId}>
                Retenu : <Link href={`/missions/${r.engagementId}`} className="font-semibold text-[#4C1D95] hover:underline">{r.name}</Link> · {r.status}
              </span>
            ))}
          </p>
        )}
        <p className="text-[13px] text-[#6B6478]">
          {canRecall
            ? "Repêchez un candidat : vous relisez son offre avant de l'accepter."
            : m.open
              ? "Vos candidats favoris. L'annonce reçoit encore des candidatures."
              : "Un candidat pourra être repêché en cas de désistement, de non-démarrage, d'annulation ou de remboursement."}
        </p>
      </header>
      <ul className="border-t border-[#EFEAF8]">
        {m.candidates.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-[#EFEAF8] px-4 py-3 last:border-b-0 lg:px-5">
            <span title={`N°${c.position} dans votre ordre de préférence`} className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-[#F0EAFF] px-1.5 text-[12px] font-bold text-[#4C1D95]">{c.position}</span>
            <Avatar src={c.provider.hasAvatar ? `/api/users/${c.provider.id}/avatar` : null} initials={c.provider.name.charAt(0)} size={36} gradient="from-[#8B5CF6] to-[#6D28D9]" />
            <div className="min-w-0 flex-1 basis-[150px]">
              <Link href={`/profil/${c.provider.id}?missionId=${m.id}`} className="font-bold text-[#191224] hover:underline break-words">{c.provider.name}</Link>{" "}
              <span aria-hidden>{countryFlag(c.provider.country)}</span>
              <span className="flex items-center gap-1 text-[13px] text-[#6B6478]">
                {c.rating !== null ? <><Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B]" aria-hidden /> {c.rating.toFixed(1)} / 5</> : "Pas encore noté"}
              </span>
            </div>
            <div className="shrink-0 lg:w-[150px] lg:text-right">
              <span className="block whitespace-nowrap font-bold text-[#047857]">{c.montant !== null ? `${c.montant.toLocaleString("fr-FR")} ${m.currency}` : "—"}</span>
              {c.delai && <span className="block text-[13px] text-[#6B6478]">{c.delai}</span>}
            </div>
            <Link
              href={`/missions/${m.id}/proposals?filtre=favoris&offre=${c.id}`}
              aria-label={`${canRecall ? "Repêcher" : "Voir l'offre de"} ${c.provider.name}`}
              className={`ml-auto inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-[#4C1D95] px-4 text-[14px] font-bold lg:w-[124px] ${canRecall ? "bg-[#4C1D95] text-white hover:bg-[#3B1578]" : "bg-white text-[#4C1D95] hover:bg-[#F0EAFF]"}`}
              style={{ textDecoration: "none" }}
            >
              {canRecall ? "Repêcher" : "Voir l'offre"}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
