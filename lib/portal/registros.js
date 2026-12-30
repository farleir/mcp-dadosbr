// Visão de catálogo para o site: transforma o catalogo.json (o mesmo que o MCP lê) em registros uniformes.
// Nada é preenchido por suposição: o que o catálogo não diz aparece como "não informado".
import { montarItens } from "./catalogo.js";
import { normalizar, termos } from "./texto.js";

export const VERIFICACAO = {
  verificado: "Verificado",
  parcial: "Parcialmente verificado",
  descoberto: "Descoberto automaticamente",
  a_validar: "A validar",
  indisponivel: "Indisponível",
};
export const NIVEIS = { municipal: "Municipal", estadual: "Estadual", federal: "Federal" };
export const TIPOS = { fonte: "Fonte", recurso: "Conjunto de dados", descoberto: "Arquivo achado", dataset_ckan: "Dataset de portal" };
export const API = { sim: "Com API", nao: "Sem API", a_confirmar: "API a confirmar" };

export const urlSegura = (u) => (/^https?:\/\/[^\s"<>]+$/i.test(String(u ?? "")) ? String(u) : null);

export function dataBR(iso) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(String(iso ?? ""));
  return m ? [m[3], m[2], m[1]].filter(Boolean).join("/") : null;
}

export function nivelVerificacao(status) {
  if (status === "nao_validado" || status === "metadado_do_portal") return "descoberto";
  return Object.hasOwn(VERIFICACAO, status) ? status : "a_validar";
}

/** Endereço da página de detalhes no site. */
export function paginaDe(item) {
  if (item.tipo === "fonte") return `/fonte/${item.fonte_id}/`;
  if (item.tipo === "recurso") return `/dados/${item.fonte_id}/${item.bruto.id}/`;
  return `/item/?id=${encodeURIComponent(item.id)}`;
}

/** Categorias cujos termos aparecem nos textos dados. */
export function categoriasDe(textos, categorias) {
  const alvo = textos.filter(Boolean).map((t) => ` ${termos(t).join(" ")} `);
  return categorias
    .filter((c) => c.termos.some((t) => {
      const q = termos(t).join(" ");
      return q && alvo.some((a) => a.includes(` ${q} `));
    }))
    .map((c) => c.id);
}

const nomeInstituicao = (s) => String(s ?? "").replace(/\s*\(.*?\)/g, "").split(",")[0].trim() || null;
const unicos = (l) => [...new Set(l.filter(Boolean))];

function abrangencia(nivel, municipios, cobertura) {
  if (cobertura) return cobertura;
  if (municipios.length) return municipios.map((m) => (m.nome ? `${m.nome} (${m.uf ?? "SC"})` : `município ${m.codigo}`)).join(", ");
  if (nivel === "federal") return "Brasil";
  if (nivel === "estadual") return "Santa Catarina";
  if (nivel === "municipal") return "Municípios de Santa Catarina";
  return null;
}

function descricaoDaFonte(f) {
  const tipo = { ckan: "Portal de dados abertos (CKAN)", rest: "Fonte com API", arquivo: "Página com arquivos publicados" }[f.tipo] ?? "Fonte de dados públicos";
  return `${tipo}. Temas: ${(f.temas ?? []).join(", ") || "não informados"}.`;
}

function acessoDaFonte(f) {
  if (f.tipo === "ckan" && f.api_base) return `API CKAN em ${f.api_base} (por exemplo, package_search?q=palavra). Autenticação: ${f.autenticacao ?? "não informada"}.`;
  if (f.api_base) {
    const rotas = f.endpoints?.length ? ` Endpoints conhecidos: ${f.endpoints.join(", ")}.` : "";
    return `API em ${f.api_base}. Autenticação: ${f.autenticacao ?? "não informada"}.${rotas}`;
  }
  if (f.tipo === "arquivo") return "Abrir a página oficial e baixar os arquivos; os conjuntos de dados desta fonte dizem o caminho de cada um.";
  return "Forma de acesso ainda não conferida: abra o endereço original.";
}

function limitacoesDe(nivel, propria, notas) {
  const out = [];
  if (propria) out.push(propria);
  if (notas) out.push(notas);
  if (nivel === "a_validar") out.push("Ainda não foi testada: confira o endereço e o conteúdo antes de usar.");
  if (nivel === "parcial") out.push("Conferida só em parte: confirme o conteúdo na fonte original.");
  if (nivel === "descoberto") out.push("Achado automático (só o link e o metadado): ninguém conferiu o conteúdo.");
  if (nivel === "indisponivel") out.push("Estava fora do ar na última conferência.");
  return out;
}

/** Todos os registros do catálogo, na ordem: fontes e conjuntos de dados como no arquivo, depois os achados. */
export function montarRegistros(c) {
  const categorias = c.categorias ?? [];
  const municipiosPorCodigo = new Map((c.municipios ?? []).map((m) => [String(m.codigo_ibge), m]));
  const fontes = new Map(c.fontes.map((f) => [f.id, f]));
  return montarItens(c).map((item) => {
    const b = item.bruto;
    const f = fontes.get(item.fonte_id);
    const municipios = item.codigos_ibge.map((codigo) => ({
      codigo,
      nome: municipiosPorCodigo.get(codigo)?.nome ?? b.municipio ?? null,
      uf: municipiosPorCodigo.get(codigo)?.uf ?? b.uf ?? null,
    }));
    const verificacao = nivelVerificacao(item.status);
    const r = {
      id: item.id,
      tipo: item.tipo,
      fonte_id: item.fonte_id,
      titulo: item.titulo,
      url: urlSegura(item.url),
      pagina: paginaDe(item),
      nivel: item.nivel,
      municipios,
      verificacao,
      conferido_em: b.verificacao?.data ?? b.visto_ultimo_em?.slice(0, 10) ?? null,
      metodo_verificacao: b.verificacao?.metodo ?? null,
      atualizado_em: (b.atualizado_em ?? b.modificado_em)?.slice(0, 10) ?? null,
      descoberto_em: b.descoberto_em ?? null,
      publicador: b.publicador ?? null,
      chaves: b.chaves ?? f?.chaves ?? [],
      palavras_chave: b.palavras_chave ?? [],
      perguntas: b.perguntas ?? [],
      periodo: b.periodo ?? null,
      frequencia: b.frequencia ?? b.atualizacao ?? null,
      metodologia: b.metodologia ?? null,
      dicionario: b.dicionario ?? [],
      relacoes: b.relacoes ?? [],
      procedencia: (item.tipo === "fonte" ? b.fontes_da_informacao : f?.fontes_da_informacao) ?? [],
    };
    if (item.tipo === "fonte") {
      const formatos = b.tipo === "ckan" ? ["API CKAN"] : b.tipo === "rest" ? ["API REST"] : unicos((b.recursos ?? []).map((x) => x.formato?.toUpperCase()));
      Object.assign(r, {
        descricao: b.descricao ?? descricaoDaFonte(b),
        instituicao: b.instituicao_generica ? null : nomeInstituicao(b.mantenedor),
        responsavel: b.mantenedor ?? null,
        temas: b.temas ?? [],
        formatos,
        api: b.api_base || b.tipo === "ckan" || b.tipo === "rest" ? "sim" : b.tipo === "arquivo" ? "nao" : "a_confirmar",
        api_base: urlSegura(b.api_base),
        abrangencia: abrangencia(item.nivel, municipios, b.cobertura),
        como_acessar: acessoDaFonte(b),
        licenca: b.licenca ?? null,
        limitacoes: limitacoesDe(verificacao, b.limitacoes, b.verificacao?.notas),
        categorias: b.categorias ?? categoriasDe([...(b.temas ?? []), b.nome, ...(b.palavras_chave ?? [])], categorias),
      });
    } else {
      const proprias = b.categorias ?? categoriasDe([...(b.temas ?? []), item.titulo, ...(b.perguntas ?? []), ...(b.palavras_chave ?? []), b.descricao], categorias);
      Object.assign(r, {
        descricao: b.descricao ?? (item.tipo === "descoberto" ? `Arquivo achado em ${b.municipio ?? b.portal ?? "portal público"}.` : null),
        instituicao: f?.instituicao_generica ? null : nomeInstituicao(f?.mantenedor ?? b.organizacao),
        responsavel: f?.mantenedor ?? b.organizacao ?? null,
        temas: unicos([...(b.temas ?? []), ...(b.tags ?? [])]),
        formatos: unicos(String(item.formato ?? "").split(",").map((x) => x.trim().toUpperCase())),
        api: item.tipo === "dataset_ckan" || (f?.api_base && String(item.url).startsWith(f.api_base)) ? "sim" : "nao",
        api_base: null,
        abrangencia: abrangencia(item.nivel, municipios, b.cobertura),
        como_acessar: b.como_extrair ?? null,
        licenca: b.licenca ?? f?.licenca ?? null,
        limitacoes: limitacoesDe(verificacao, b.limitacoes, b.verificacao?.notas),
        categorias: proprias.length || !f ? proprias : categoriasDe(f.temas ?? [], categorias),
      });
    }
    return r;
  });
}

/** Números do catálogo, contados dos registros. */
export function estatisticas(registros) {
  const fontes = registros.filter((r) => r.tipo === "fonte");
  return {
    fontes: fontes.length,
    // Achados do crawler não foram conferidos: não entram na contagem de conjuntos.
    conjuntos: registros.filter((r) => r.tipo !== "fonte" && r.tipo !== "descoberto").length,
    instituicoes: new Set(registros.map((r) => r.instituicao && normalizar(r.instituicao)).filter(Boolean)).size,
    municipios: new Set(registros.flatMap((r) => r.municipios.map((m) => m.codigo))).size,
    com_api: fontes.filter((r) => r.api === "sim").length,
    sem_api: fontes.filter((r) => r.api === "nao").length,
    api_a_confirmar: fontes.filter((r) => r.api === "a_confirmar").length,
    verificados: registros.filter((r) => r.verificacao === "verificado").length,
    fontes_verificadas: fontes.filter((r) => r.verificacao === "verificado").length,
    parciais: registros.filter((r) => r.verificacao === "parcial").length,
  };
}
