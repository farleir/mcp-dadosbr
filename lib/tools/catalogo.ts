/**
 * Catálogo de dados públicos, com foco no que não tem API (planilhas, PDFs, páginas de transparência).
 * A lógica vem do projeto mcp.farleir.com (lib/portal/ferramentas.js); aqui ficam os nomes, os
 * schemas e o registro no servidor MCP DadosBR.
 */
import { CATALOGO } from "../catalogo/dados.js";
import { registerTool } from "../core/registry.js";
import {
  CATALOGO_SCHEMAS,
  CATALOGO_NIVEIS,
  CATALOGO_TIPOS,
} from "../core/tool-schemas.js";
import { prepararCatalogo } from "../portal/catalogo.js";
import { criarFerramentas } from "../portal/ferramentas.js";

const ORIGEM = "embutido no servidor, com até 8 achados de varredura por município ou site (lista completa na página /catalogo/)";

let handlers: ReturnType<typeof criarFerramentas> | undefined;
// Montado só no primeiro uso, para não gastar CPU em pedidos que não consultam o catálogo.
const ferramentas = () =>
  (handlers ??= criarFerramentas(prepararCatalogo(CATALOGO, ORIGEM), {
    fetchImpl: ((url: string, init?: RequestInit) => fetch(url, init)) as typeof fetch,
  }));

type Nome = keyof typeof CATALOGO_SCHEMAS;

const texto = (description: string) => ({ type: "string", description });
const numero = (description: string) => ({ type: "number", description });
const objeto = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
});

const DEFINICOES: Array<[Nome, string, Record<string, unknown>]> = [
  [
    "buscar_catalogo",
    "Onde está um dado público, inclusive o que não tem API (planilhas, CSV, PDFs, transparência, TEDs e fundações de apoio), " +
      "com foco em Santa Catarina. Busca por palavras-chave no catálogo, sem internet. Devolve fontes com link e situação da verificação.",
    objeto(
      {
        q: texto("Palavras-chave em português (ex.: 'leitos SUS', 'bolsas Pé-de-Meia')."),
        municipio: texto("Nome completo ou código IBGE, para filtrar."),
        tipo: { type: "string", enum: [...CATALOGO_TIPOS], description: "Tipo de item." },
        formato: texto("csv, xlsx, pdf, ckan..."),
        incluir_nao_validados: { type: "boolean", description: "Incluir achados da varredura automática (padrão: sim)." },
        limite: numero("Máximo de resultados (1 a 50; padrão 10)."),
      },
      ["q"],
    ),
  ],
  [
    "descrever_item",
    "Detalhes de um item do catálogo: período, cobertura, como extrair, licença e verificação.",
    objeto({ id: texto("id devolvido por buscar_catalogo ou listar_fontes (ex.: 'fonte:pncp').") }, ["id"]),
  ],
  [
    "listar_fontes",
    "Fontes do catálogo, por nível e tema.",
    objeto({
      nivel: { type: "string", enum: [...CATALOGO_NIVEIS] },
      tema: texto("Trecho do tema (ex.: 'saude')."),
    }),
  ],
  [
    "sugerir_cruzamentos",
    "Com quais fontes cruzar uma fonte, e por qual chave (código IBGE, CNPJ).",
    objeto({ fonte_id: texto("id de listar_fontes (ex.: 'fonte:pncp').") }, ["fonte_id"]),
  ],
  [
    "resolver_municipio",
    "Código IBGE e SUS de um município, pelo nome ou código.",
    objeto({ municipio: texto("Nome completo ou código IBGE."), uf: texto("Sigla da UF (padrão SC).") }, ["municipio"]),
  ],
  [
    "buscar_teds",
    "Quanto o governo federal descentraliza por TED (Termo de Execução Descentralizada) para uma universidade ou órgão. Consulta o Transferegov ao vivo.",
    objeto(
      {
        sigla: texto("Sigla de quem recebe (ex.: 'UFSC')."),
        ano: numero("Ano do plano de ação."),
        q: texto("Palavras que o objeto do TED precisa ter."),
        limite: numero("Planos detalhados (1 a 30; padrão 10)."),
      },
      ["sigla"],
    ),
  ],
  [
    "buscar_ckan_ao_vivo",
    "Busca ao vivo nos portais CKAN do catálogo, para achar o que foi publicado depois da última atualização.",
    objeto(
      { q: texto("Palavras-chave."), portais: texto("ids separados por vírgula (padrão: todos)."), limite: numero("1 a 30; padrão 10.") },
      ["q"],
    ),
  ],
  [
    "descrever_dataset_ckan",
    "Arquivos, formatos e resource_id de um dataset de um portal CKAN do catálogo.",
    objeto({ portal: texto("id do portal (fonte CKAN)."), dataset: texto("Nome do dataset.") }, ["portal", "dataset"]),
  ],
  [
    "ler_amostra",
    "Primeiras linhas de um CSV do catálogo ou de um recurso CKAN. Informe item_id, ou portal e resource_id.",
    objeto({
      item_id: texto("id de um item do catálogo."),
      portal: texto("id do portal CKAN."),
      resource_id: texto("resource_id de descrever_dataset_ckan."),
      q: texto("Filtro de texto, quando o portal tem datastore."),
      limite: numero("Linhas (1 a 100; padrão 20)."),
    }),
  ],
];

export function registerCatalogoTools(): void {
  for (const [name, description, inputSchema] of DEFINICOES) {
    registerTool({
      name,
      description,
      inputSchema,
      zodSchema: CATALOGO_SCHEMAS[name],
      execute: async (args) => {
        try {
          return { ok: true, data: await ferramentas()[name](args) };
        } catch (erro) {
          return { ok: false, error: erro instanceof Error ? erro.message : String(erro) };
        }
      },
    });
  }
}
