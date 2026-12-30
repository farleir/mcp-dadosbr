// Monta os itens pesquisáveis a partir do catálogo. Sem APIs do Node: o mesmo código serve o MCP
// local, o MCP remoto (Cloudflare) e o navegador. A leitura do arquivo fica em carregar.js.
import { criarIndiceComAchados, normalizar } from "./texto.js";
import { sha1 } from "./sha1.js";

export const FORMATO = "mcp.farleir.com/catalogo@1";

const decodificar = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const hash = (s) => sha1(s).slice(0, 10);
const hostDe = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};

/** Transforma o catálogo em itens uniformes (fonte, recurso, descoberto, dataset_ckan). */
export function montarItens(c) {
  const itens = [];
  const munNome = new Map((c.municipios ?? []).map((m) => [String(m.codigo_ibge), m.nome]));
  for (const f of c.fontes) {
    itens.push({
      id: `fonte:${f.id}`,
      tipo: "fonte",
      titulo: f.nome,
      url: f.url,
      formato: f.tipo,
      nivel: f.nivel,
      status: f.verificacao?.status ?? "a_validar",
      fonte_id: f.id,
      codigos_ibge: f.municipio?.codigo_ibge ? [String(f.municipio.codigo_ibge)] : [],
      campos: {
        titulo: f.nome,
        temas: (f.temas ?? []).join(" "),
        descricao: `${f.mantenedor ?? ""} ${f.tipo ?? ""} ${f.verificacao?.notas ?? ""}`,
      },
      bruto: f,
    });
    for (const r of f.recursos ?? []) {
      const cods = (r.codigo_ibge ?? []).map(String);
      itens.push({
        id: `recurso:${f.id}/${r.id}`,
        tipo: "recurso",
        titulo: r.titulo,
        url: r.url,
        formato: r.formato,
        nivel: f.nivel,
        status: r.verificacao?.status ?? "a_validar",
        fonte_id: f.id,
        codigos_ibge: cods,
        campos: {
          titulo: r.titulo,
          perguntas: (r.perguntas ?? []).join(" "),
          temas: [...(r.temas ?? []), ...(f.temas ?? [])].join(" "),
          descricao: `${r.descricao ?? ""} ${r.cobertura ?? ""} ${r.como_extrair ?? ""}`,
          lugar: cods.map((k) => munNome.get(k) ?? "").join(" "),
          formato: r.formato,
        },
        bruto: { ...r, fonte: { id: f.id, nome: f.nome, nivel: f.nivel } },
      });
    }
  }
  for (const a of c.descobertos ?? []) {
    itens.push({
      id: `descoberto:${a.codigo_ibge ?? "web"}:${hash(a.url)}`,
      tipo: "descoberto",
      titulo: a.titulo || a.url.split("/").pop(),
      url: a.url,
      formato: a.formato,
      nivel: a.codigo_ibge ? "municipal" : null,
      status: "nao_validado",
      fonte_id: a.codigo_ibge ? "municipios-portais-proprios" : null,
      codigos_ibge: a.codigo_ibge ? [String(a.codigo_ibge)] : [],
      campos: {
        titulo: a.titulo ?? "",
        descricao: decodificar(a.url).replace(/[_\-/.]+/g, " ").slice(0, 400),
        lugar: `${a.municipio ?? ""} ${a.uf ?? ""}`,
        formato: a.formato,
      },
      bruto: a,
    });
  }
  for (const d of c.datasets_ckan ?? []) {
    itens.push({
      id: `ckan:${hostDe(d.portal)}/${d.name}`,
      tipo: "dataset_ckan",
      titulo: d.titulo || d.name,
      url: d.url,
      formato: (d.formatos ?? []).join(",").toLowerCase() || null,
      nivel: null,
      status: "metadado_do_portal",
      fonte_id: null,
      codigos_ibge: [],
      campos: {
        titulo: d.titulo ?? "",
        temas: (d.tags ?? []).join(" "),
        descricao: `${d.organizacao ?? ""} ${d.descricao ?? ""}`,
        formato: (d.formatos ?? []).join(" "),
      },
      bruto: d,
    });
  }
  return itens;
}

export const PESOS = { titulo: 3, perguntas: 3, temas: 2, lugar: 2, descricao: 1, formato: 1 };

/** Catálogo pronto para consulta: itens, índice de busca e municípios. */
export function prepararCatalogo(c, origem = "embutido") {
  const itens = montarItens(c);
  const porId = new Map(itens.map((i) => [i.id, i]));
  const indice = criarIndiceComAchados(itens, PESOS, (i) => i.tipo === "descoberto");
  const municipios = (c.municipios ?? []).map((m) => ({ ...m, codigo_ibge: String(m.codigo_ibge), _n: normalizar(m.nome) }));
  const contagem = itens.reduce((acc, i) => ((acc[i.tipo] = (acc[i.tipo] ?? 0) + 1), acc), {});
  return { c, origem, itens, porId, indice, municipios, contagem };
}
