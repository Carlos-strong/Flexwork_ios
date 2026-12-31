import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { requireAnyAdminRole } from "@/lib/adminGuard";
import type { VirtualPspAction } from "@/lib/psp-virtual";

// Qui peut agir sur la PSP virtuelle (2026-12-31). En développement, la console reste ouverte. En
// ligne : l'administration (superviseur, médiation), et le client du contrat pour son seul dépôt.

type Refusal = { error: string; status: 401 | 403 | 404 };

/** `null` : accès accordé. `action` absente : lecture. */
export async function virtualPspRefusal(pspReference: string | null, action?: VirtualPspAction): Promise<Refusal | null> {
  if (process.env.NODE_ENV !== "production") return null;
  const session = await auth();
  if (!session?.user) return { error: "unauthenticated", status: 401 };
  if (!("error" in (await requireAnyAdminRole(["superviseur", "mediation"])))) return null;
  if (!pspReference) return { error: "forbidden", status: 403 };

  const op = await prisma.pspEscrowOperation.findUnique({
    where: { pspReference },
    select: { instructionType: true, contract: { select: { clientId: true } } },
  });
  const userId = (session.user as typeof session.user & { id: string }).id;
  // Même réponse pour une référence inconnue et pour celle d'un autre : rien à énumérer.
  if (!op || op.contract?.clientId !== userId) return { error: "operation_not_found", status: 404 };
  if (op.instructionType !== "hold" || (action && action !== "authorize" && action !== "fail")) {
    return { error: "forbidden", status: 403 };
  }
  return null;
}
