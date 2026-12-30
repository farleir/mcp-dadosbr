import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { criarBusca } from "../../lib/catalogo/busca.js";
import { CATALOGO } from "../../lib/catalogo/dados.js";
import { resolveApiConfig } from "../../lib/config/index.js";
import { executeTool } from "../../lib/core/tools.js";
import worker from "../../lib/workers/worker.js";

const ROOT = resolve(import.meta.dirname, "../..");
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const pagina = (url: string) =>
  worker.fetch(new Request(url, { headers: { Accept: "text/html" } }), { MCP_DISABLE_RATE_LIMIT: "true" }, ctx);

describe("catálogo de fontes sem API", () => {
  const busca = criarBusca(CATALOGO);

  it("está em dia com o catalogo.json", () => {
    const json = JSON.parse(readFileSync(resolve(ROOT, "catalogo.json"), "utf8"));
    expect(CATALOGO.fontes).toEqual(json.fontes);
    // Do catalogo.json vão no máximo 8 achados por município (ver scripts/gerar-catalogo.mjs).
    const vistos = new Map<unknown, number>();
    const recorte = (json.descobertos as { codigo_ibge?: unknown }[]).filter((a) => {
      if (!a.codigo_ibge) return true;
      vistos.set(a.codigo_ibge, (vistos.get(a.codigo_ibge) ?? 0) + 1);
      return vistos.get(a.codigo_ibge)! <= 8;
    });
    expect(CATALOGO.descobertos).toEqual(recorte);
    expect(CATALOGO.municipios).toEqual(json.municipios);
  });

  it("acha a fonte sem API de uma pergunta e reconhece o município", () => {
    expect(busca.buscar("Quanto o projeto Pé-de-Meia pagou em bolsas?").itens[0]?.id).toBe(
      "recurso:fundepes-transparencia/totais-projeto-167",
    );
    const bc = busca.buscar("prestação de contas de Balneário Camboriú");
    expect(bc.municipios.map((m) => m.nome)).toEqual(["Balneário Camboriú"]);
    expect(bc.itens.some((i) => i.id.startsWith("recurso:prefeitura-balneario-camboriu/"))).toBe(true);
    expect(busca.buscar("qual a taxa selic").itens[0]?.ferramenta).toBe("bacen_taxas");
    expect(busca.buscar("xyzzy").itens).toEqual([]);
  });

  it("expõe catalogo_buscar e catalogo_detalhar como ferramentas", async () => {
    const config = resolveApiConfig();
    const achou = await executeTool("catalogo_buscar", { pergunta: "TEDs da UFSC", limite: 3 }, config);
    expect(achou.ok).toBe(true);
    const id = (achou.data as { resultados: { id: string }[] }).resultados[0]!.id;
    const detalhe = await executeTool("catalogo_detalhar", { id }, config);
    expect(detalhe.ok).toBe(true);
    expect((await executeTool("catalogo_detalhar", { id: "fonte:nao-existe" }, config)).ok).toBe(false);
  });

  it("serve a página de perguntas ao navegador, com a pergunta escapada", async () => {
    const vazia = await pagina("https://worker.example/");
    expect(vazia.headers.get("Content-Type")).toContain("text/html");
    const resposta = await pagina(`https://worker.example/?q=${encodeURIComponent("<script>x</script> Pé-de-Meia")}`);
    const html = await resposta.text();
    expect(html).toContain("Seu prompt");
    expect(html).not.toContain("<script>x");
  });
});
