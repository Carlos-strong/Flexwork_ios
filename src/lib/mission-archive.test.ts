import { describe, expect, it } from "vitest";
import { isArchived, isGroupArchived } from "@/lib/mission-archive";

describe("archivage des missions clôturées", () => {
  it("seule une mission clôturée est archivée", () => {
    expect(isArchived("cloturee")).toBe(true);
    for (const s of ["validee", "livrable_soumis", "mediation_ouverte", "remboursee", "annulee", null, undefined]) expect(isArchived(s)).toBe(false);
  });

  it("une mission sans engagement clôturée est archivée", () => {
    expect(isGroupArchived({ mission: { status: "cloturee" }, engagements: [] })).toBe(true);
  });

  it("une annonce fermée dont tous les retenus sont clôturés est archivée (désistements ignorés)", () => {
    expect(isGroupArchived({ mission: { status: "annonce_close" }, engagements: [{ status: "cloturee" }, { status: "annulee" }] })).toBe(true);
  });

  it("une annonce reste à l'écran tant qu'un retenu n'est pas clôturé, ou tant qu'elle est publiée", () => {
    expect(isGroupArchived({ mission: { status: "annonce_close" }, engagements: [{ status: "cloturee" }, { status: "en_cours" }] })).toBe(false);
    expect(isGroupArchived({ mission: { status: "publiee" }, engagements: [{ status: "cloturee" }] })).toBe(false);
    expect(isGroupArchived({ mission: { status: "annonce_close" }, engagements: [] })).toBe(false);
  });
});

describe("withoutArchived — une mission clôturée quitte toutes les listes", async () => {
  const { withoutArchived } = await import("@/lib/mission-archive");
  it("retire les missions clôturées et les annonces entièrement archivées, garde les annonces actives", () => {
    const list = [
      { id: "solo", status: "cloturee", parentMissionId: null },
      { id: "live", status: "en_cours", parentMissionId: null },
      { id: "a1", status: "annonce_close", parentMissionId: null },
      { id: "a1e1", status: "cloturee", parentMissionId: "a1" },
      { id: "a1e2", status: "annulee", parentMissionId: "a1" },
      { id: "a2", status: "publiee", parentMissionId: null },
      { id: "a2e1", status: "cloturee", parentMissionId: "a2" },
      { id: "a2e2", status: "en_cours", parentMissionId: "a2" },
    ];
    expect(withoutArchived(list).map((m) => m.id)).toEqual(["live", "a2", "a2e2"]);
  });
});
