import { afterEach, describe, expect, it, vi } from "vitest";
import { searchMaterialPrices } from "@/lib/materials/priceSearch";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("online material price research", () => {
  it("uses Exa results and OpenCode analysis, retaining clickable original sources", async () => {
    vi.stubEnv("OPENCODE_API_KEY", "test-key");
    vi.stubEnv("EXA_API_KEY", "test-search-key");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [{ title: "Supplier", url: "https://supplier.example/item", highlights: ["Pack of 10: £10"] }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: "Pack of 10: £10 [1]. Check VAT." } }] }) }));
    const result = await searchMaterialPrices("roof tiles");
    expect(result.segments).toContainEqual({ text: "[1] Supplier", url: "https://supplier.example/item", title: "Supplier" });
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("https://api.exa.ai/search");
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))).toEqual({ query: "roof tiles current UK supplier price GBP", type: "auto", contents: { highlights: true, maxAgeHours: 0, livecrawlTimeout: 10000 } });
    expect(vi.mocked(fetch).mock.calls[1][0]).toBe("https://opencode.ai/inference/openai/v1/chat/completions");
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body)).model).toBe("glm-5.3-flash");
  });
  it("reports missing configuration rather than inventing a price", async () => {
    vi.stubEnv("OPENCODE_API_KEY", "");
    await expect(searchMaterialPrices("roof tiles")).rejects.toThrow("OPENCODE_API_KEY");
  });
  it("does not analyze or invent sources when search finds none", async () => {
    vi.stubEnv("OPENCODE_API_KEY", "test-key"); vi.stubEnv("EXA_API_KEY", "test-search-key");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchMaterialPrices("roof tiles")).rejects.toThrow("No supplier pages with readable current content");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("does not present search metadata without readable page content as price evidence", async () => {
    vi.stubEnv("OPENCODE_API_KEY", "test-key"); vi.stubEnv("EXA_API_KEY", "test-search-key");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [{ title: "Supplier", url: "https://supplier.example/item", highlights: [] }] }) });
    vi.stubGlobal("fetch", fetchMock);
    await expect(searchMaterialPrices("roof tiles")).rejects.toThrow("No supplier pages with readable current content");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
