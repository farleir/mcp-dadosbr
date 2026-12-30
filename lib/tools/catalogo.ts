/**
 * Catálogo de fontes sem API (planilhas, PDFs, páginas de transparência): diz onde o dado está.
 */
import type { z } from "zod";
import { criarBusca } from "../catalogo/busca.js";
import { CATALOGO } from "../catalogo/dados.js";
import { registerTool } from "../core/registry.js";
import { CatalogoBuscarSchema, CatalogoDetalharSchema } from "../core/tool-schemas.js";

let busca: ReturnType<typeof criarBusca> | undefined;
const catalogo = () => (busca ??= criarBusca(CATALOGO));

export function registerCatalogoTools(): void {
  registerTool({
    name: "catalogo_buscar",
    description:
      "Onde está um dado público, inclusive o que não tem API (planilhas, CSV, PDFs, páginas de transparência, TEDs e fundações de apoio), " +
      "com foco em Santa Catarina. Recebe a pergunta em português e devolve fontes com link e situação da verificação. Não consulta os dados.",
    inputSchema: {
      type: "object",
      properties: {
        pergunta: { type: "string", description: "Pergunta ou assunto, em português. Cite o município se houver." },
        limite: { type: "number", description: "Máximo de resultados (1 a 15; padrão 5)." },
      },
      required: ["pergunta"],
    },
    zodSchema: CatalogoBuscarSchema,
    execute: async (args) => {
      const { pergunta, limite = 5 } = args as z.infer<typeof CatalogoBuscarSchema>;
      const { municipios, itens } = catalogo().buscar(pergunta, limite);
      return {
        ok: true,
        data: {
          municipios,
          resultados: itens.map(({ id, tipo, titulo, url, formato, verificacao, ferramenta }) => ({
            id,
            tipo,
            titulo,
            url,
            formato,
            verificacao,
            ferramenta,
          })),
          ...(itens.length ? {} : { aviso: "Nada no catálogo. Tente outras palavras." }),
        },
      };
    },
  });

  registerTool({
    name: "catalogo_detalhar",
    description:
      "Detalhes de um item devolvido por catalogo_buscar: período, cobertura, como extrair, licença e data da verificação.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Campo id de um resultado de catalogo_buscar." } },
      required: ["id"],
    },
    zodSchema: CatalogoDetalharSchema,
    execute: async (args) => {
      const item = catalogo().detalhar((args as z.infer<typeof CatalogoDetalharSchema>).id);
      return item
        ? { ok: true, data: item }
        : { ok: false, error: "Item não encontrado. Use o id devolvido por catalogo_buscar." };
    },
  });
}
