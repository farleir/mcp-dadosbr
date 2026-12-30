// Normalização e busca textual em memória (sem dependências).

const PARADAS = new Set(
  ("a o as os de da do das dos e em no na nos nas um uma uns umas para por com sem que qual quais " +
    "onde como quando quanto quantos quantas ao aos se sua seu suas seus ou the of").split(" "),
);

/** Minúsculas, sem acento, só letras e dígitos separados por espaço. */
export function normalizar(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Radical simples para português: junta singular e plural mais comuns. */
export function radical(t) {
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

export function termos(s) {
  return normalizar(s)
    .split(" ")
    .filter((t) => t && !PARADAS.has(t))
    .map(radical);
}

/**
 * Índice BM25 com pesos por campo. Cada documento: { id, campos: {nome: texto}, ... }.
 * `pesos` dá a importância de cada campo.
 */
export function criarIndice(documentos, pesos) {
  const k1 = 1.2;
  const b = 0.6;
  const docs = documentos.map((d) => {
    const tf = new Map();
    let len = 0;
    for (const [campo, texto] of Object.entries(d.campos)) {
      const w = pesos[campo] ?? 1;
      for (const t of termos(texto)) {
        tf.set(t, (tf.get(t) ?? 0) + w);
        len += w;
      }
    }
    return { d, tf, len };
  });
  const n = docs.length || 1;
  const media = docs.reduce((s, x) => s + x.len, 0) / n || 1;
  const df = new Map();
  for (const x of docs) for (const t of x.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const vocab = [...df.keys()];
  const idf = (t) => Math.log(1 + (n - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));

  /** Expande cada termo da consulta para os termos do vocabulário que começam com ele (>= 4 letras). */
  function expandir(t) {
    const out = [[t, 1]];
    if (t.length >= 4) for (const v of vocab) if (v !== t && v.startsWith(t)) out.push([v, 0.6]);
    return out;
  }

  function buscar(consulta, filtro = () => true, limite = 10) {
    const qs = [...new Set(termos(consulta))];
    if (!qs.length) return [];
    const expandidos = qs.map(expandir);
    const res = [];
    for (const x of docs) {
      if (!filtro(x.d)) continue;
      let score = 0;
      let cobertos = 0;
      for (const grupo of expandidos) {
        let melhor = 0;
        for (const [t, fator] of grupo) {
          const f = x.tf.get(t);
          if (!f) continue;
          const s = fator * idf(t) * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * x.len) / media)));
          if (s > melhor) melhor = s;
        }
        if (melhor > 0) cobertos++;
        score += melhor;
      }
      if (score > 0) res.push({ d: x.d, score: score * (cobertos / qs.length) });
    }
    res.sort((a, b2) => b2.score - a.score || String(a.d.id).localeCompare(String(b2.d.id)));
    return res.slice(0, limite);
  }

  return { buscar, tamanho: docs.length };
}

export const PESO_ACHADO = 0.5;

/**
 * Índice com os achados automáticos à parte. Eles são centenas e não conferidos: não podem mudar a
 * pontuação dos itens curados (frequência dos termos, tamanho médio) e valem metade na ordenação.
 */
export function criarIndiceComAchados(documentos, pesos, achado) {
  const curados = criarIndice(documentos.filter((d) => !achado(d)), pesos);
  const achados = criarIndice(documentos.filter(achado), pesos);
  function buscar(consulta, filtro = () => true, limite = 10) {
    return [
      ...curados.buscar(consulta, filtro, limite),
      ...achados.buscar(consulta, filtro, limite).map((x) => ({ d: x.d, score: x.score * PESO_ACHADO })),
    ]
      .sort((a, b) => b.score - a.score || String(a.d.id).localeCompare(String(b.d.id)))
      .slice(0, limite);
  }
  return { buscar, tamanho: documentos.length };
}
