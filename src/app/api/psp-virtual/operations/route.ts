import { NextResponse } from "next/server";
import { virtualPspRefusal } from "@/lib/psp-virtual-access";
import { getVirtualPspSnapshot, isVirtualPspEnabled } from "@/lib/psp-virtual";

// GET /api/psp-virtual/operations — état de la PSP virtuelle (console de développement) :
// soldes séquestrés par contrat + opérations récentes. Accepte un paramètre `?ref=` pour
// renvoyer le détail d'UNE opération (page de paiement Mobile Money simulée).
// En production : 404 hors simulation ; sinon la liste est réservée à l'administration, et le
// détail d'un dépôt à son client (src/lib/psp-virtual-access.ts).
export async function GET(req: Request) {
  if (!isVirtualPspEnabled()) {
    return NextResponse.json({ error: "psp_virtual_disabled" }, { status: 404 });
  }
  const ref = new URL(req.url).searchParams.get("ref");
  const refusal = await virtualPspRefusal(ref);
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

  const snapshot = await getVirtualPspSnapshot();
  if (ref) {
    const op = snapshot.operations.find((o) => o.pspReference === ref);
    if (!op) {
      return NextResponse.json({ error: "operation_not_found" }, { status: 404 });
    }
    return NextResponse.json({ operation: op, mode: snapshot.mode, pspName: snapshot.pspName });
  }

  return NextResponse.json(snapshot);
}
