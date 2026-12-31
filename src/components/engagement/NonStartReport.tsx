"use client";

// Signalement de non-démarrage (2026-12-29, src/lib/non-start-rules.ts), vu par les deux parties :
// le client signale, retire, accepte ou refuse une nouvelle date ; le prestataire répond.
import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Paperclip } from "lucide-react";
import { MAX_MEDIATION_PIECES } from "@/lib/mediation-opening";
import { MAX_RESCHEDULE_DAYS, type NonStartResponse } from "@/lib/non-start-rules";

type PartyFile = { text: string; pieces: { name: string; url: string }[] } | null;
export type NonStartReportView = {
  open: boolean;
  responseDueAt: string | null;
  response: NonStartResponse | null;
  proposedStartAt: string | null;
  dateDeclined: boolean;
  canProposeDate: boolean;
  clause: boolean;
  clientFile: PartyFile;
  providerFile: PartyFile;
  decisionReason: string | null;
  resolutionProposed: boolean;
  annonceId: string | null;
};

const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const BTN = "inline-flex items-center rounded-full bg-[#4C1D95] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#3B1578] disabled:opacity-50";
const BTN_2 = "inline-flex items-center rounded-full border border-[#C9BFDB] bg-white px-4 py-2 text-[14px] font-semibold text-[#3F3850] hover:bg-[#F6F5FA] disabled:opacity-50";
const FIELD = "w-full rounded-lg border border-[#C9BFDB] bg-white px-3 py-2 text-[14px] text-[#191224] focus:border-[#4C1D95] focus:outline-none focus:ring-2 focus:ring-[#4C1D95]/20";
const MIN = 20;

/** Envoi d'un geste ; renvoie vrai s'il est enregistré. */
function useNonStartAction(missionId: string, onDone: () => void | Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(payload: object, files: File[] = []) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set("payload", JSON.stringify(payload));
      for (const f of files) body.append("pieces", f);
      const r = await fetch(`/api/missions/${missionId}/non-start`, { method: "POST", body });
      if (r.ok) await onDone();
      else setError((await r.json().catch(() => ({}))).message ?? "L'action n'a pas abouti. Réessayez.");
    } catch {
      setError("Connexion perdue. Réessayez.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, send };
}

function Explain({ id, label, value, onChange, files, onFiles }: { id: string; label: string; value: string; onChange: (v: string) => void; files: File[]; onFiles: (f: File[]) => void }) {
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block font-medium">{label}</label>
      <textarea id={id} rows={3} maxLength={4000} value={value} onChange={(e) => onChange(e.target.value)} className={FIELD} />
      {value.trim().length > 0 && value.trim().length < MIN && <p className="text-[13px]">{MIN} caractères au moins.</p>}
      {files.length > 0 && (
        <ul className="space-y-1 text-[13px]">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2">
              <span className="truncate">{f.name}</span>
              <button type="button" className="underline" onClick={() => onFiles(files.filter((_, j) => j !== i))}>Retirer</button>
            </li>
          ))}
        </ul>
      )}
      {files.length < MAX_MEDIATION_PIECES && (
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[14px] font-semibold underline focus-within:outline focus-within:outline-2">
          <Paperclip className="h-3.5 w-3.5" aria-hidden /> Joindre une photo, une vidéo ou un PDF
          <input
            type="file" multiple accept="image/*,video/*,application/pdf" className="sr-only"
            onChange={(e) => {
              onFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, MAX_MEDIATION_PIECES));
              e.target.value = "";
            }}
          />
        </label>
      )}
    </div>
  );
}

export function NonStartForm({ missionId, onCancel, onDone }: { missionId: string; onCancel: () => void; onDone: () => void | Promise<void> }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const { busy, error, send } = useNonStartAction(missionId, onDone);
  return (
    <form
      className="mt-4 space-y-3 border-t border-current/20 pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        void send({ action: "signaler", message: text }, files);
      }}
    >
      <p className="leading-relaxed">Vous demandez la fin du contrat et votre remboursement. Les fonds sont gelés le temps que le prestataire réponde.</p>
      <Explain id="non-start-report" label="Que s'est-il passé ?" value={text} onChange={setText} files={files} onFiles={setFiles} />
      {error && <p role="alert" className="text-[#B42318]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || text.trim().length < MIN} className={BTN}>Envoyer le signalement</button>
        <button type="button" onClick={onCancel} disabled={busy} className={BTN_2}>Annuler</button>
      </div>
    </form>
  );
}

function FileBlock({ title, file }: { title: string; file: PartyFile }) {
  if (!file) return null;
  return (
    <div className="rounded-lg border border-[#E7E2F0] bg-white p-3 text-[#3F3850]">
      <p className="font-semibold">{title}</p>
      <p className="mt-0.5 whitespace-pre-line break-words">{file.text}</p>
      {file.pieces.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {file.pieces.map((p) => (
            <li key={p.url} className="truncate"><a href={p.url} target="_blank" rel="noreferrer" className="text-[#4C1D95] underline">{p.name}</a></li>
          ))}
        </ul>
      )}
    </div>
  );
}

const CHOICES: { value: NonStartResponse; label: string }[] = [
  { value: "nouvelle_date", label: "Je propose une nouvelle date" },
  { value: "contestation", label: "J'ai démarré, ou un motif m'en a empêché" },
  { value: "desistement", label: "Je ne ferai pas cette mission" },
];

function AnswerForm({ missionId, canProposeDate, onDone }: { missionId: string; canProposeDate: boolean; onDone: () => void | Promise<void> }) {
  const [choice, setChoice] = useState<NonStartResponse | null>(null);
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const { busy, error, send } = useNonStartAction(missionId, onDone);
  const ready = choice === "desistement" || (!!choice && text.trim().length >= MIN && (choice !== "nouvelle_date" || !!date));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send(
          {
            action: "repondre", response: choice,
            ...(choice !== "desistement" ? { message: text } : {}),
            ...(choice === "nouvelle_date" ? { newStartAt: new Date(date).toISOString() } : {}),
          },
          choice === "desistement" ? [] : files,
        );
      }}
    >
      <fieldset className="space-y-2">
        <legend className="mb-1 font-semibold">Votre réponse</legend>
        {CHOICES.filter((c) => c.value !== "nouvelle_date" || canProposeDate).map((c) => (
          <label key={c.value} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E7E2F0] bg-white px-3 py-2.5 text-[#3F3850]">
            <input type="radio" name="non-start-answer" checked={choice === c.value} onChange={() => setChoice(c.value)} className="h-4 w-4 accent-[#4C1D95]" />
            {c.label}
          </label>
        ))}
      </fieldset>
      {choice === "nouvelle_date" && (
        <div>
          <label htmlFor="non-start-date" className="mb-1 block font-medium">Démarrage avant le</label>
          <input id="non-start-date" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />
          <p className="mt-1 text-[13px]">Dans les {MAX_RESCHEDULE_DAYS} prochains jours. Une fois acceptée, cette date ne pourra plus être repoussée.</p>
        </div>
      )}
      {choice && choice !== "desistement" && <Explain id="non-start-answer-text" label="Expliquez votre situation" value={text} onChange={setText} files={files} onFiles={setFiles} />}
      {choice === "desistement" && <p className="leading-relaxed">Le contrat sera résilié tout de suite et les fonds rendus au client. Ce choix est définitif.</p>}
      {error && <p role="alert" className="text-[#B42318]">{error}</p>}
      {choice && (
        <button type="submit" disabled={busy || !ready} className={BTN}>
          {choice === "desistement" ? "Confirmer mon désistement" : "Envoyer ma réponse"}
        </button>
      )}
    </form>
  );
}

function statusText(r: NonStartReportView, provider: boolean): string {
  const expired = !!r.responseDueAt && new Date(r.responseDueAt).getTime() <= Date.now();
  if (r.response === "contestation" || r.dateDeclined) return "Le support examine le dossier. Les fonds restent gelés jusqu'à sa décision.";
  if (r.response === "nouvelle_date" && r.proposedStartAt) {
    return provider
      ? `Vous proposez de démarrer avant le ${fmt(r.proposedStartAt)}. Le client doit accepter cette date.`
      : `Le prestataire propose de démarrer avant le ${fmt(r.proposedStartAt)}.`;
  }
  if (expired) {
    return provider
      ? "Votre délai de réponse est dépassé. Vous pouvez encore répondre tant que le support n'a pas décidé."
      : "Le prestataire n'a pas répondu dans le délai. Le support examine le dossier.";
  }
  const until = r.responseDueAt ? ` avant le ${fmt(r.responseDueAt)}` : "";
  if (!provider) return `Les fonds sont gelés. Le prestataire doit répondre${until}.`;
  return `Le client signale que vous n'avez pas démarré. Les fonds sont gelés. Répondez${until}. ${
    r.clause ? "Sans réponse, le support pourra mettre fin au contrat et rembourser le client." : "Sans réponse, le support proposera une solution."
  }`;
}

export function NonStartCard({ missionId, role, report: r, onDone }: { missionId: string; role: "client" | "provider"; report: NonStartReportView; onDone: () => void | Promise<void> }) {
  const { busy, error, send } = useNonStartAction(missionId, onDone);
  const provider = role === "provider";

  if (!r.open) {
    return (
      <div role="status" className="space-y-3 rounded-xl border border-[#E7E2F0] bg-white p-4 text-[14px] text-[#3F3850]">
        <div>
          <p className="font-semibold text-[#191224]">Contrat résilié pour non-démarrage</p>
          <p className="mt-0.5 leading-relaxed">{provider ? "Les fonds sont rendus au client." : "Les fonds vous sont rendus."}{r.decisionReason ? ` Motif : ${r.decisionReason}` : ""}</p>
        </div>
        {r.annonceId && <Link href={`/client/favoris?mission=${r.annonceId}`} className={BTN} style={{ textDecoration: "none" }}>Choisir un remplaçant</Link>}
      </div>
    );
  }

  const dateToAccept = !provider && r.response === "nouvelle_date" && !r.dateDeclined;
  return (
    <div className="space-y-3 rounded-xl border border-[#FECACA] bg-[#FEECEB] p-4 text-[14px] text-[#991B1B]">
      <div role="status" className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div>
          <p className="font-semibold">Non-démarrage signalé</p>
          <p className="mt-0.5 leading-relaxed">{statusText(r, provider)}</p>
        </div>
      </div>
      <FileBlock title={provider ? "Le client explique" : "Votre signalement"} file={r.clientFile} />
      <FileBlock title={provider ? "Votre réponse" : "Le prestataire répond"} file={r.providerFile} />
      {r.resolutionProposed && <Link href={`/missions/${missionId}/mediation`} className="inline-block font-semibold underline">Voir la résolution proposée par le support</Link>}
      {provider && !r.response && <AnswerForm missionId={missionId} canProposeDate={r.canProposeDate} onDone={onDone} />}
      {error && <p role="alert" className="text-[#B42318]">{error}</p>}
      {!provider && (
        <div className="flex flex-wrap gap-2">
          {dateToAccept && (
            <>
              <button type="button" disabled={busy} onClick={() => send({ action: "date", accept: true })} className={BTN}>Accepter cette date</button>
              <button type="button" disabled={busy} onClick={() => send({ action: "date", accept: false })} className={BTN_2}>Refuser</button>
            </>
          )}
          <button type="button" disabled={busy} onClick={() => send({ action: "retirer" })} className={BTN_2}>Il a démarré : retirer le signalement</button>
        </div>
      )}
    </div>
  );
}
