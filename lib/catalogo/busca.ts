/**
 * Busca no catálogo: entende uma pergunta em linguagem comum e diz onde está o dado.
 * Sem IA e sem rede: radical do português, sinônimos fixos, nomes de municípios e BM25.
 * Portado do projeto mcp.farleir.com.
 */
import { FONTES_API } from "./fontes-api.js";
import type { Catalogo, Municipio } from "./tipos.js";

export interface Item {
  id: string;
  tipo: "fonte" | "recurso" | "achado" | "api";
  titulo: string;
  url: string;
  formato?: string;
  verificacao: string;
  verificado_em?: string;
  mantenedor?: string;
  descricao?: string;
  como_extrair?: string;
  cobertura?: string;
  licenca?: string;
  periodo?: string;
  perguntas: string[];
  /** Ferramenta deste servidor que consulta a fonte (só nas fontes com API). */
  ferramenta?: string;
  codigos_ibge: string[];
}

export interface Resultado {
  municipios: Municipio[];
  itens: Item[];
}

const VAZIAS = new Set(
  ("quais qual sao existe existem ha tem temos onde encontrar encontro acho achar possui possuem disponibiliza disponibilizam " +
    "publica publicam quero gostaria saber ver preciso pode posso comparar comparacao sobre dado dados informacao informacoes " +
    "base bases fonte fontes conjunto mais menos cada entre ser esta este essa esse foi meu minha a o as os de da do das dos e " +
    "em no na nos nas um uma uns umas para por com sem que como quando quanto quanta quantos quantas ao aos se sua seu suas seus ou").split(" "),
);
const ESCOPO = /\b(santa catarina|catarinenses?|sc)\b/g;
const GRUPOS = [
  ["municipio", "municipios", "municipal", "municipais", "prefeitura", "cidade"],
  ["gasto", "gastos", "gastou", "gastar", "despesa", "despesas", "custo"],
  ["receita", "receitas", "arrecadacao", "arrecadou"],
  ["orcamento", "orcamentaria", "orcamentario", "financas", "financeiro", "financeiros"],
  ["agua", "saneamento", "esgoto"],
  ["universidade", "universidades", "universitario"],
  ["pesquisa", "cientifico", "cientificos"],
  ["licitacao", "licitacoes", "contratacao", "contratacoes", "compras"],
  ["escola", "escolas", "educacao", "ensino"],
  ["servidor", "servidores", "funcionario", "funcionarios"],
  ["emprego", "empregos", "trabalho", "caged"],
  ["lixo", "residuo", "residuos"],
  ["transito", "acidente", "acidentes"],
  ["saude", "sus"],
];

export function normalizar(s: unknown): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Radical simples: junta singular e plural mais comuns. */
function radical(t: string): string {
  if (t.length <= 3 || /^\d+$/.test(t)) return t;
  if (t.endsWith("coes")) return t.slice(0, -4) + "cao";
  if (t.endsWith("oes") || t.endsWith("aes")) return t.slice(0, -3) + "ao";
  if (t.endsWith("ais")) return t.slice(0, -3) + "al";
  if (t.endsWith("eis")) return t.slice(0, -3) + "el";
  if (t.endsWith("ns")) return t.slice(0, -2) + "m";
  if (t.endsWith("res") || t.endsWith("zes")) return t.slice(0, -2);
  if (t.endsWith("s")) return t.slice(0, -1);
  return t;
}

const termos = (s: string): string[] => normalizar(s).split(" ").filter((t) => t && !VAZIAS.has(t)).map(radical);
const GRUPO_DE = new Map(GRUPOS.flatMap((g) => g.map((p): [string, string[]] => [radical(p), g])));

interface Documento {
  item: Item;
  campos: [texto: string, peso: number][];
}

function criarIndice(documentos: Documento[]) {
  const k1 = 1.2;
  const b = 0.6;
  const docs = documentos.map((d) => {
    const tf = new Map<string, number>();
    let len = 0;
    for (const [texto, peso] of d.campos) {
      for (const t of termos(texto)) {
        tf.set(t, (tf.get(t) ?? 0) + peso);
        len += peso;
      }
    }
    return { item: d.item, tf, len };
  });
  const n = docs.length || 1;
  const media = docs.reduce((s, x) => s + x.len, 0) / n || 1;
  const df = new Map<string, number>();
  for (const x of docs) for (const t of x.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const vocabulario = [...df.keys()];
  const idf = (t: string) => Math.log(1 + (n - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));

  /** Pontua uma palavra; termos do vocabulário que começam com ela (4+ letras) valem um pouco menos. */
  return function pontuar(palavra: string): Map<Item, number> {
    const saida = new Map<Item, number>();
    for (const q of termos(palavra)) {
      const variantes: [string, number][] = [[q, 1]];
      if (q.length >= 4) for (const v of vocabulario) if (v !== q && v.startsWith(q)) variantes.push([v, 0.6]);
      for (const x of docs) {
        let melhor = 0;
        for (const [t, fator] of variantes) {
          const f = x.tf.get(t);
          if (!f) continue;
          const s = fator * idf(t) * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * x.len) / media)));
          if (s > melhor) melhor = s;
        }
        if (melhor > (saida.get(x.item) ?? 0)) saida.set(x.item, melhor);
      }
    }
    return saida;
  };
}

/** Identificador curto e estável de um link (FNV-1a). */
function resumoDe(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

function periodoDe(p?: { inicio?: string; fim?: string; notas?: string }): string | undefined {
  if (!p) return undefined;
  return [[p.inicio, p.fim].filter(Boolean).join(" a "), p.notas].filter(Boolean).join("; ") || undefined;
}

export function criarBusca(catalogo: Catalogo) {
  const municipios = catalogo.municipios ?? [];
  const nomeDe = new Map(municipios.map((m) => [String(m.codigo_ibge), m.nome]));
  const curados: Documento[] = [];
  const achados: Documento[] = [];

  for (const f of catalogo.fontes) {
    const codigos = f.municipio ? [String(f.municipio.codigo_ibge)] : [];
    const temas = (f.temas ?? []).join(" ");
    curados.push({
      item: {
        id: `fonte:${f.id}`,
        tipo: "fonte",
        titulo: f.nome,
        url: f.url,
        formato: f.tipo,
        verificacao: f.verificacao?.status ?? "a_validar",
        verificado_em: f.verificacao?.data,
        mantenedor: f.mantenedor,
        licenca: f.licenca,
        perguntas: [],
        codigos_ibge: codigos,
      },
      campos: [[f.nome, 3], [temas, 2], [`${f.mantenedor ?? ""} ${f.verificacao?.notas ?? ""}`, 1]],
    });
    for (const r of f.recursos ?? []) {
      const cods = (r.codigo_ibge ?? []).map(String);
      curados.push({
        item: {
          id: `recurso:${f.id}/${r.id}`,
          tipo: "recurso",
          titulo: r.titulo,
          url: r.url,
          formato: r.formato,
          verificacao: r.verificacao?.status ?? "a_validar",
          verificado_em: r.verificacao?.data,
          mantenedor: f.mantenedor,
          descricao: r.descricao,
          como_extrair: r.como_extrair,
          cobertura: r.cobertura,
          licenca: r.licenca,
          periodo: periodoDe(r.periodo),
          perguntas: r.perguntas ?? [],
          codigos_ibge: cods,
        },
        campos: [
          [r.titulo, 3],
          [(r.perguntas ?? []).join(" "), 3],
          [`${(r.temas ?? []).join(" ")} ${temas}`, 2],
          [cods.map((c) => nomeDe.get(c) ?? "").join(" "), 2],
          [`${r.descricao ?? ""} ${r.cobertura ?? ""} ${r.como_extrair ?? ""} ${r.formato ?? ""}`, 1],
        ],
      });
    }
  }
  for (const a of FONTES_API) {
    curados.push({
      item: {
        id: `api:${a.ferramenta}`,
        tipo: "api",
        titulo: a.titulo,
        url: a.url,
        formato: "api",
        verificacao: "api",
        descricao: a.exigeChave ? `${a.descricao} Exige chave de acesso configurada no servidor.` : a.descricao,
        perguntas: a.perguntas,
        ferramenta: a.ferramenta,
        codigos_ibge: [],
      },
      campos: [[a.titulo, 3], [a.perguntas.join(" "), 3], [a.temas.join(" "), 3], [a.descricao, 1]],
    });
  }
  for (const a of catalogo.descobertos ?? []) {
    let endereco = a.url;
    try {
      endereco = decodeURIComponent(a.url);
    } catch {
      // endereço com escape inválido: usa como está
    }
    const titulo = a.titulo || a.url.split("/").pop() || a.url;
    achados.push({
      item: {
        id: `achado:${resumoDe(a.url)}`,
        tipo: "achado",
        titulo,
        url: a.url,
        formato: a.formato,
        verificacao: "nao_validado",
        verificado_em: a.visto_ultimo_em?.slice(0, 10),
        perguntas: [],
        codigos_ibge: a.codigo_ibge ? [String(a.codigo_ibge)] : [],
      },
      campos: [
        [titulo, 3],
        [`${a.municipio ?? ""} ${a.uf ?? ""}`, 2],
        [endereco.replace(/[_\-/.]+/g, " ").slice(0, 400), 1],
      ],
    });
  }

  const itens = [...curados, ...achados].map((d) => d.item);
  const porId = new Map(itens.map((i) => [i.id, i]));
  // Achados são muitos e não conferidos: índice à parte e metade do peso na ordenação.
  const indices: [ReturnType<typeof criarIndice>, number][] = [
    [criarIndice(curados), 1],
    [criarIndice(achados), 0.5],
  ];

  /** Separa os municípios citados do assunto da pergunta. */
  function entender(pergunta: string) {
    let texto = ` ${normalizar(pergunta)} `;
    const citados: Municipio[] = [];
    for (const m of [...municipios].sort((a, b) => b.nome.length - a.nome.length)) {
      const nome = ` ${normalizar(m.nome)} `;
      if (texto.includes(nome)) {
        citados.push(m);
        texto = texto.replace(nome, " ");
      }
    }
    const grupos = new Map<string, { palavra: string; sinonimos: string[] }>();
    for (const palavra of texto.replace(ESCOPO, " ").split(" ").filter((p) => p && !VAZIAS.has(p))) {
      const g = GRUPO_DE.get(radical(palavra)) ?? [palavra];
      if (!grupos.has(g.join("|"))) grupos.set(g.join("|"), { palavra, sinonimos: g });
    }
    return { citados, grupos: [...grupos.values()] };
  }

  function buscar(pergunta: string, limite = 5): Resultado {
    const { citados, grupos } = entender(pergunta);
    const codigos = new Set(citados.map((m) => String(m.codigo_ibge)));
    const serve = (i: Item) => !codigos.size || !i.codigos_ibge.length || i.codigos_ibge.some((c) => codigos.has(c));
    const doMunicipio = (i: Item) => i.codigos_ibge.some((c) => codigos.has(c));
    if (!grupos.length) {
      return { municipios: citados, itens: citados.length ? itens.filter(doMunicipio).slice(0, limite) : [] };
    }
    const soma = new Map<Item, { score: number; cobertos: number; peso: number }>();
    for (const g of grupos) {
      for (const [pontuar, peso] of indices) {
        const melhor = new Map<Item, number>();
        for (const palavra of g.sinonimos) {
          for (const [item, score] of pontuar(palavra)) {
            const s = palavra === g.palavra ? score : score * 0.8;
            if (serve(item) && s > (melhor.get(item) ?? 0)) melhor.set(item, s);
          }
        }
        for (const [item, s] of melhor) {
          const x = soma.get(item) ?? { score: 0, cobertos: 0, peso };
          x.score += s;
          x.cobertos += 1;
          soma.set(item, x);
        }
      }
    }
    // Achado não conferido precisa bater com mais da metade do assunto, senão só faz ruído.
    const ordenados = [...soma]
      .filter(([, x]) => x.peso === 1 || grupos.length === 1 || x.cobertos / grupos.length > 0.5)
      .map(([item, x]) => ({
        item,
        score: x.score * x.peso * (x.cobertos / grupos.length) ** 2 * (doMunicipio(item) ? 2 : 1),
      }))
      .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
    return { municipios: citados, itens: ordenados.slice(0, limite).map((x) => x.item) };
  }

  return { buscar, detalhar: (id: string) => porId.get(id), total: itens.length };
}
