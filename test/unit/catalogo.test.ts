import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../lib/tools/index.js";
import { resolveApiConfig } from "../../lib/config/index.js";
import { executeRegisteredTool } from "../../lib/core/registry.js";
import { TOOL_DEFINITIONS } from "../../lib/core/tools.js";
import { FERRAMENTAS_INFO } from "../../lib/portal/ferramentas-info.js";
import worker from "../../lib/workers/worker.js";

const chamar = async (nome: string, args: unknown) => {
  const r = await executeRegisteredTool(nome, args, resolveApiConfig());
  expect(r.ok, r.error).toBe(true);
  return r.data as any;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ferramentas do catálogo", () => {
  it("registra todas as ferramentas que o portal anuncia", () => {
    const nomes = TOOL_DEFINITIONS.map((t) => t.name);
    for (const [nome] of FERRAMENTAS_INFO) expect(nomes).toContain(nome);
  });

  it("busca, detalha, lista e cruza sem acessar a rede", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const busca = await chamar("buscar_catalogo", { q: "licitações contratos", limite: 3 });
    expect(busca.itens.length).toBeGreaterThan(0);
    expect((await chamar("descrever_item", { id: busca.itens[0].id })).url).toMatch(/^https?:/);
    const fontes = await chamar("listar_fontes", {});
    expect(fontes.total).toBeGreaterThan(0);
    await chamar("sugerir_cruzamentos", { fonte_id: fontes.fontes[0].id });
    const mun = await chamar("resolver_municipio", { municipio: "Joinville" });
    expect(mun.municipios[0].codigo_ibge).toBe("4209102");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("soma os TEDs devolvidos pela API", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
      Response.json(
        String(url).includes("programas")
          ? { data: [] }
          : { total_pages: 1, data: [{ vl_total_plano_acao: 100.5 }, { vl_total_plano_acao: 200 }] },
      ),
    );
    const teds = await chamar("buscar_teds", { sigla: "ufsc" });
    expect(teds.total_planos).toBe(2);
    expect(teds.soma_valor_planos).toBe(300.5);
  });

  it("devolve erro legível quando o item não existe", async () => {
    const r = await executeRegisteredTool("descrever_item", { id: "fonte:nao-existe" }, resolveApiConfig());
    expect(r).toMatchObject({ ok: false });
    expect(r.error).toContain("buscar_catalogo");
  });
});

describe("portal", () => {
  const ler = (caminho: string) => readFileSync(resolve(process.cwd(), "portal/dist", caminho), "utf8");

  it("monta as páginas com crédito ao autor original e a licença", () => {
    execFileSync("node", ["portal/montar.mjs"], { cwd: process.cwd() });
    for (const pagina of ["index.html", "catalogo/index.html", "ia/index.html", "creditos/index.html"]) {
      expect(ler(pagina)).toContain("Cristiano Arêdes");
      expect(ler(pagina)).toContain("AGPL");
    }
    expect(ler("index.html")).toContain('action="/catalogo/"');
  });

  it("entrega o portal ao navegador e o JSON aos demais clientes", async () => {
    const ASSETS = { fetch: vi.fn(async () => new Response("portal", { headers: { "Content-Type": "text/html" } })) };
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} };
    const pagina = await worker.fetch(new Request("https://x.example/", { headers: { Accept: "text/html" } }), { ASSETS }, ctx);
    expect(await pagina.text()).toBe("portal");
    const info = await worker.fetch(new Request("https://x.example/"), { ASSETS }, ctx);
    expect(((await info.json()) as any).tools).toContain("buscar_catalogo");
    expect(ASSETS.fetch).toHaveBeenCalledTimes(1);
  });
});
