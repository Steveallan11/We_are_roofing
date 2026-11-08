import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ jobs: [] as any[], materials: [] as any[] }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ from: (table: string) => {
  const filters: Array<[string, unknown]> = [];
  let operation = "select";
  let payload: any;
  const rows = () => (table === "jobs" ? state.jobs : state.materials).filter((row) => filters.every(([key, value]) => row[key] === value));
  const query: any = {
    select: () => query, eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
    order: async () => ({ data: rows(), error: null }),
    update: (value: unknown) => { operation = "update"; payload = value; return query; },
    insert: (value: unknown) => { operation = "insert"; payload = value; return query; },
    delete: () => { operation = "delete"; return query; },
    maybeSingle: async () => {
      const row = rows()[0];
      if (operation === "update" && row) Object.assign(row, payload);
      return { data: row ?? null, error: null };
    },
    single: async () => {
      if (operation === "insert") { const row = { ...payload, id: "00000000-0000-4000-8000-000000000002", updated_at: "2026-11-02T12:00:00Z" }; state.materials.push(row); return { data: row, error: null }; }
      return { data: rows()[0] ?? null, error: null };
    }
  };
  return query;
} }) }));

import { executeMaterialTool } from "@/lib/materials/service";

const context = { pathname: "/mcp", businessId: "business-a" };
const id = "00000000-0000-4000-8000-000000000001";
const timestamp = "2026-11-02T12:00:00Z";
beforeEach(() => {
  state.jobs = [{ id: "job-a", job_ref: "WR-J-1", business_id: "business-a" }, { id: "job-b", job_ref: "WR-J-2", business_id: "business-b" }];
  state.materials = [{ id, job_id: "job-a", item_name: "Tile", quantity: 2, unit: "pack", unit_cost: 10, total_cost: 20, updated_at: timestamp, price_source_url: "https://supplier.example/tile", price_checked_at: timestamp, price_basis: "10 tiles per pack", origin: "survey_generated" }];
});

describe("job materials tools", () => {
  it("scopes jobs and materials to the authenticated workspace", async () => {
    await expect(executeMaterialTool("get_job_materials", { job_ref: "WR-J-2" }, context)).rejects.toThrow("not found");
    const result = await executeMaterialTool("get_job_materials", { job_ref: "WR-J-1" }, context);
    expect((result.data as any).materials).toHaveLength(1);
  });
  it("adds without replacing and calculates the line total", async () => {
    await executeMaterialTool("add_job_material", { job_ref: "WR-J-1", material: { item_name: "Battens", quantity: 3, unit_cost: 12 } }, context);
    expect(state.materials).toHaveLength(2);
    expect(state.materials[1].total_cost).toBe(36);
  });
  it("rejects stale edits and recalculates while preserving price evidence on quantity changes", async () => {
    await expect(executeMaterialTool("update_job_material", { job_ref: "WR-J-1", material_id: id, expected_updated_at: "2026-11-01T12:00:00Z", changes: { quantity: 5 } }, context)).rejects.toThrow("changed");
    await executeMaterialTool("update_job_material", { job_ref: "WR-J-1", material_id: id, expected_updated_at: timestamp, changes: { quantity: 5 } }, context);
    expect(state.materials[0]).toMatchObject({ total_cost: 50, price_source_url: "https://supplier.example/tile", origin: "manual" });
  });
  it("clears outdated evidence when a price changes and rejects incomplete sourced prices", async () => {
    await expect(executeMaterialTool("update_job_material", { job_ref: "WR-J-1", material_id: id, expected_updated_at: timestamp, changes: { unit_cost: 20, price_source_url: "https://supplier.example/new", price_checked_at: timestamp, price_basis: "" } }, context)).rejects.toThrow("basis");
    await executeMaterialTool("update_job_material", { job_ref: "WR-J-1", material_id: id, expected_updated_at: timestamp, changes: { unit_cost: 20 } }, context);
    expect(state.materials[0]).toMatchObject({ total_cost: 40, price_source_url: null, price_checked_at: null });
  });
});
