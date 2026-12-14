import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>() }));
vi.mock("@/lib/firebase/admin", () => {
  const ref = (path: string) => ({ path, delete: async () => { state.docs.delete(path); } });
  return { adminDb: {
    collection(name: string) { return {
      doc(id = "new-id") { return ref(`${name}/${id}`); },
      async get() { return { docs: [...state.docs.entries()].filter(([key]) => key.startsWith(`${name}/`)).map(([key, value]) => ({ id: key.slice(name.length + 1), get: (field: string) => value[field] })) }; },
    }; },
    async runTransaction(fn: (tx: unknown) => Promise<void>) {
      return fn({
        get: async (r: { path: string }) => ({ exists: state.docs.has(r.path) }),
        create: (r: { path: string }, data: Record<string, unknown>) => { if (state.docs.has(r.path)) throw new Error("already exists"); state.docs.set(r.path, data); },
        update: (r: { path: string }, data: Record<string, unknown>) => { state.docs.set(r.path, { ...state.docs.get(r.path), ...data }); },
      });
    },
  } };
});
import { deleteStayTemplate, listStayTemplates, saveStayTemplate } from "@/lib/stay/template-store";
import { offeringSchema } from "@/lib/stay/contracts";

describe("shared extra templates", () => {
  beforeEach(() => state.docs.clear());
  it("initializes existing templates once and does not restore deleted templates", async () => {
    const templates = await listStayTemplates();
    expect(templates).toHaveLength(15);
    for (const t of templates) {
      const result = offeringSchema.safeParse({ kind: "item", travelerCategories: [], roomTypeIds: [], bookingModes: ["overnight", "hourly"], unitPricePaise: 0, maxQuantity: 1, advanceNoticeMinutes: 0, confirmation: "approval", variants: [], status: "active", formType: "quantity", pricingUnit: "item", ...t.draft });
      expect(result.success, `${t.id}: ${result.success ? "" : JSON.stringify(result.error.issues)}`).toBe(true);
    }
    expect(templates.some(t => t.id === "pillow")).toBe(true);
    await deleteStayTemplate("pillow");
    expect((await listStayTemplates()).some(t => t.id === "pillow")).toBe(false);
  });
  it("saves an independent template and replaces its defaults on edit", async () => {
    const initial = (await listStayTemplates()).find(t => t.id === "pillow")!;
    await saveStayTemplate("admin", { id: "pillow", keywords: "sleep", draft: { ...initial.draft, name: "Custom pillow" } });
    const updated = (await listStayTemplates()).find(t => t.id === "pillow")!;
    expect(updated.draft.name).toBe("Custom pillow");
    expect(updated.keywords).toBe("sleep");
    await expect(saveStayTemplate("admin", { keywords: "", draft: { ...initial.draft, roomTypeIds: ["room-1"] } })).rejects.toThrow();
  });
});
