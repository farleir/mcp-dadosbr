// Busca do site: entende uma pergunta em linguagem comum e acha registros pelos metadados do catálogo.
// Sem IA e sem rede: radical do português, sinônimos fixos, nomes de municípios do catálogo e BM25.
import { criarIndiceComAchados, normalizar, radical } from "./texto.js";

// Palavras de pergunta que não dizem o assunto.
const VAZIAS = new Set(
  ("quais sao existe existem ha tem temos onde encontrar encontro acho achar possui possuem disponibiliza disponibilizam " +
    "publica publicam quero gostaria saber ver preciso pode posso comparar comparacao sobre dado dados informacao informacoes " +
    "base bases fonte fontes conjunto consumo mais menos cada entre ser foi meu minha a o as os de da do das dos e em no na nos nas " +
    "um uma uns umas para por com sem que qual como quando quanto quanta quantos quantas ao aos se sua seu suas seus ou").split(" "),
);
// O catálogo inteiro é sobre SC: dizer isso não muda a busca.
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
const GRUPO_DE = new Map(GRUPOS.flatMap((g) => g.map((p) => [radical(p), g])));

/** Separa a pergunta em municípios citados e grupos de palavras do assunto. */
export function entender(pergunta, municipios = []) {
  let texto = ` ${normalizar(pergunta)} `;
  const achados = [];
  for (const m of [...municipios].sort((a, b) => b.nome.length - a.nome.length)) {
    const nome = ` ${normalizar(m.nome)} `;
    if (texto.includes(nome)) {
      achados.push({ codigo: String(m.codigo_ibge), nome: m.nome });
      texto = texto.replace(nome, " ");
    }
  }
  texto = texto.replace(ESCOPO, " ");
  const grupos = new Map();
  for (const palavra of texto.split(" ").filter((p) => p && !VAZIAS.has(p))) {
    const g = GRUPO_DE.get(radical(palavra)) ?? [palavra];
    const chave = g.join("|");
    if (!grupos.has(chave)) grupos.set(chave, { palavra, sinonimos: g });
  }
  return { municipios: achados, grupos: [...grupos.values()] };
}

const PESOS = { titulo: 3, perguntas: 3, temas: 2, lugar: 2, descricao: 1, formato: 1 };

export function criarBusca(registros, municipios = [], categorias = []) {
  const nomeCategoria = new Map(categorias.map((c) => [c.id, c.nome]));
  const indice = criarIndiceComAchados(
    registros.map((r) => ({
      id: r.id,
      r,
      campos: {
        titulo: r.titulo,
        perguntas: r.perguntas.join(" "),
        temas: [...r.temas, ...r.palavras_chave, ...r.categorias.map((c) => nomeCategoria.get(c))].join(" "),
        descricao: [r.descricao, r.responsavel, r.como_acessar].join(" "),
        lugar: [r.nivel, ...r.municipios.map((m) => m.nome)].join(" "),
        formato: r.formatos.join(" "),
      },
    })),
    PESOS,
    (d) => d.r.tipo === "descoberto",
  );

  /** Devolve os registros em ordem de relevância e as palavras que não acharam nada. */
  return function buscar(pergunta) {
    const { municipios: citados, grupos } = entender(pergunta, municipios);
    const codigos = new Set(citados.map((m) => m.codigo));
    const serve = (r) => !codigos.size || !r.municipios.length || r.municipios.some((m) => codigos.has(m.codigo));
    const doMunicipio = (r) => r.municipios.some((m) => codigos.has(m.codigo));
    if (!grupos.length) {
      const lista = registros.filter(serve);
      if (codigos.size) lista.sort((a, b) => doMunicipio(b) - doMunicipio(a));
      return { resultados: lista.map((r) => ({ r, score: 0 })), semCorrespondencia: [], municipios: citados };
    }
    const soma = new Map();
    const semCorrespondencia = [];
    for (const g of grupos) {
      const melhor = new Map();
      for (const palavra of g.sinonimos) {
        for (const { d, score } of indice.buscar(palavra, (d) => serve(d.r), Infinity)) {
          const peso = palavra === g.palavra ? score : score * 0.8;
          if (peso > (melhor.get(d.r) ?? 0)) melhor.set(d.r, peso);
        }
      }
      if (!melhor.size) semCorrespondencia.push(g.palavra);
      for (const [r, s] of melhor) {
        const x = soma.get(r) ?? { score: 0, cobertos: 0 };
        x.score += s;
        x.cobertos += 1;
        soma.set(r, x);
      }
    }
    const resultados = [...soma]
      .map(([r, x]) => ({ r, score: x.score * (x.cobertos / grupos.length) ** 2 * (doMunicipio(r) ? 2 : 1) }))
      .sort((a, b) => b.score - a.score || a.r.id.localeCompare(b.r.id));
    return { resultados, semCorrespondencia, municipios: citados };
  };
}

/** Filtros da tela. Campo vazio não filtra. */
export function filtrar(r, f) {
  return (
    (!f.categoria || r.categorias.includes(f.categoria)) &&
    (!f.nivel || r.nivel === f.nivel) &&
    (!f.municipio || r.municipios.some((m) => m.codigo === f.municipio)) &&
    (!f.instituicao || r.instituicao === f.instituicao) &&
    (!f.tipo || r.tipo === f.tipo) &&
    (!f.formato || r.formatos.includes(f.formato)) &&
    (!f.api || r.api === f.api) &&
    (!f.verificacao || r.verificacao === f.verificacao) &&
    (!f.atualizacao || (r.atualizado_em?.slice(0, 4) ?? "sem-data") === f.atualizacao)
  );
}

/** Opções de cada filtro, só com valores que existem no catálogo. */
export function opcoesDeFiltro(registros) {
  const distintos = (valores) => [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const municipios = new Map(registros.flatMap((r) => r.municipios.map((m) => [m.codigo, m.nome ?? m.codigo])));
  return {
    nivel: distintos(registros.map((r) => r.nivel)),
    municipio: [...municipios].sort((a, b) => a[1].localeCompare(b[1], "pt-BR")),
    instituicao: distintos(registros.map((r) => r.instituicao)),
    tipo: distintos(registros.map((r) => r.tipo)),
    formato: distintos(registros.flatMap((r) => r.formatos)),
    api: distintos(registros.map((r) => r.api)),
    verificacao: distintos(registros.map((r) => r.verificacao)),
    atualizacao: distintos(registros.map((r) => r.atualizado_em?.slice(0, 4) ?? "sem-data")),
  };
}
