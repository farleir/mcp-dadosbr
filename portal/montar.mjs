// Monta o portal estático em portal/dist/ a partir do catálogo: biblioteca de prompts (página inicial),
// o catálogo com cartões e números, uma página por fonte e por conjunto de dados, a documentação, os
// créditos, cópias do catálogo e dos prompts e a versão DCAT. `npm run build:portal`.
// Portado do projeto mcp.farleir.com.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { API, NIVEIS, TIPOS, VERIFICACAO, dataBR, estatisticas, montarRegistros } from "../lib/portal/registros.js";
import { cartao, escapar, ficha } from "../lib/portal/paginas.js";
import { opcoesDeFiltro } from "../lib/portal/pergunta.js";
import { FERRAMENTAS_INFO } from "../lib/portal/ferramentas-info.js";
import { cartaoPrompt, validarBiblioteca } from "../lib/portal/prompts.js";
import { dcat } from "./dcat.mjs";

const raiz = fileURLToPath(new URL("..", import.meta.url));
const dist = `${raiz}portal/dist`;
const SITE = "https://mcp.ifsc.forum";
const NOMES_FILTRO = {
  nivel: ["Localização (nível)", (v) => NIVEIS[v] ?? v],
  municipio: ["Município", null],
  instituicao: ["Instituição", (v) => v],
  tipo: ["Tipo de fonte", (v) => TIPOS[v] ?? v],
  formato: ["Formato", (v) => v],
  api: ["API", (v) => API[v] ?? v],
  verificacao: ["Verificação", (v) => VERIFICACAO[v] ?? v],
  atualizacao: ["Última atualização", (v) => (v === "sem-data" ? "Não informada" : v)],
};
// Arquivos de lib/portal/ que o navegador importa.
const NO_NAVEGADOR = ["catalogo", "sha1", "texto", "registros", "pergunta", "contexto", "paginas", "cruzamentos"];

/** Troca {{MARCADORES}} numa passada só: texto vindo do catálogo nunca é lido como marcador. */
export function preencher(modelo, valores) {
  return modelo.replace(/\{\{([A-Z_]+)\}\}/g, (marcador, chave) => {
    if (!Object.hasOwn(valores, chave)) throw new Error(`marcador sem valor no modelo do site: ${marcador}`);
    return valores[chave];
  });
}

const escrever = (caminho, conteudo) => {
  mkdirSync(dirname(`${dist}/${caminho}`), { recursive: true });
  writeFileSync(`${dist}/${caminho}`, conteudo);
};
const ler = (caminho) => readFileSync(`${raiz}${caminho}`, "utf8");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
for (const pasta of ["css", "js"]) cpSync(`${raiz}portal/site/${pasta}`, `${dist}/${pasta}`, { recursive: true });
cpSync(`${raiz}portal/site/_headers`, `${dist}/_headers`);
for (const nome of NO_NAVEGADOR) cpSync(`${raiz}lib/portal/${nome}.js`, `${dist}/js/lib/${nome}.js`);
cpSync(`${raiz}catalogo.json`, `${dist}/catalogo.json`);
cpSync(`${raiz}catalog/meta.json`, `${dist}/catalog/meta.json`);
cpSync(`${raiz}catalog/fontes`, `${dist}/catalog/fontes`, { recursive: true });

const catalogo = JSON.parse(ler("catalogo.json"));
const registros = montarRegistros(catalogo);
const moldura = ler("portal/site/moldura.html");
const caminhos = [];

function pagina(arquivo, { caminho, titulo, descricao, conteudo, script = "comum", classe = "", item = false }) {
  if (caminho) caminhos.push(caminho);
  let html = preencher(moldura, {
    TITULO: escapar(titulo),
    DESCRICAO: escapar(descricao.slice(0, 200)),
    CAMINHO: escapar(caminho ?? "/"),
    CLASSE: classe,
    ATUAL_PROMPTS: caminho === "/" ? 'aria-current="page"' : "",
    ATUAL_CATALOGO: caminho === "/catalogo/" ? 'aria-current="page"' : "",
    ATUAL_IA: caminho === "/ia/" ? 'aria-current="page"' : "",
    ATUAL_CREDITOS: caminho === "/creditos/" ? 'aria-current="page"' : "",
    CONTEUDO: conteudo,
    SCRIPTS: `<script type="module" src="/js/${script}.js"></script>`,
  });
  if (item) html = html.replace('id="conteudo"', 'id="conteudo" data-item');
  escrever(arquivo, html);
}

const n = estatisticas(registros);
const opcoes = opcoesDeFiltro(registros);
const select = ([nome, [rotulo, formatar]]) => {
  const itens = opcoes[nome].map((v) => (Array.isArray(v) ? v : [v, formatar(v)]));
  return `      <label>${rotulo}<select name="${nome}"><option value="">Todos</option>${itens
    .map(([v, t]) => `<option value="${escapar(v)}">${escapar(t)}</option>`)
    .join("")}</select></label>`;
};

const biblioteca = JSON.parse(ler("portal/prompts/biblioteca.json"));
const errosDaBiblioteca = validarBiblioteca(biblioteca);
if (errosDaBiblioteca.length) throw new Error(`prompts/biblioteca.json: ${errosDaBiblioteca.join("; ")}`);
cpSync(`${raiz}portal/prompts/biblioteca.json`, `${dist}/prompts.json`);

pagina("index.html", {
  caminho: "/",
  titulo: "MCP DadosBR: ache dados públicos e use com sua IA",
  descricao: "Prompts prontos e ferramentas para sua IA descobrir, consultar e analisar dados públicos com fontes verificáveis.",
  script: "prompts",
  conteudo: preencher(ler("portal/site/index.html"), {
    TOTAL_PROMPTS: biblioteca.prompts.length,
    RECOMENDADO: escapar(biblioteca.recomendado),
    CATEGORIAS: biblioteca.categorias
      .map((c) => `    <button type="button" data-categoria="${escapar(c.id)}" aria-pressed="false">${escapar(c.nome)}</button>`)
      .join("\n"),
    PROMPTS: biblioteca.categorias
      .flatMap((c) => biblioteca.prompts.filter((p) => p.categoria === c.id))
      .map((p) => cartaoPrompt(p, biblioteca))
      .join("\n"),
  }),
});

pagina("catalogo/index.html", {
  caminho: "/catalogo/",
  titulo: "MCP DadosBR: encontre dados públicos",
  descricao: "Catálogo inteligente para descobrir, compreender e utilizar dados abertos de governos, universidades e instituições, começando por Santa Catarina.",
  script: "catalogo",
  conteudo: preencher(ler("portal/site/catalogo.html"), {
    CATEGORIAS: (catalogo.categorias ?? []).map((c) => {
      const total = registros.filter((r) => r.categorias.includes(c.id)).length;
      return `    <button type="button" data-categoria="${escapar(c.id)}" aria-pressed="false">${escapar(c.nome)}<small>${total} ${total === 1 ? "item" : "itens"}</small></button>`;
    }).join("\n"),
    FILTROS: Object.entries(NOMES_FILTRO).map(select).join("\n"),
    CARTOES: registros.filter((r) => r.tipo === "fonte" || r.tipo === "recurso").map(cartao).join("\n"),
    TOTAL_ITENS: registros.length,
    N_FONTES: n.fontes,
    N_CONJUNTOS: n.conjuntos,
    N_INSTITUICOES: n.instituicoes,
    N_MUNICIPIOS: n.municipios,
    N_COM_API: n.com_api,
    N_SEM_API: n.sem_api,
    N_API_A_CONFIRMAR: n.api_a_confirmar,
    N_VERIFICADOS: n.verificados,
    N_PARCIAIS: n.parciais,
    ATUALIZADO_EM: escapar(dataBR(catalogo.atualizado_em)),
  }),
});

pagina("ia/index.html", {
  caminho: "/ia/",
  titulo: "Documentação: usar com a sua IA · MCP DadosBR",
  descricao: "Como levar o catálogo MCP DadosBR para ChatGPT, Gemini e Claude: contexto pronto, MCP remoto ou MCP local.",
  classe: "estreito",
  conteudo: preencher(ler("portal/site/ia.html"), {
    N_FERRAMENTAS: FERRAMENTAS_INFO.length,
    FERRAMENTAS: FERRAMENTAS_INFO.map(([nome, texto]) => `    <div class="card"><h3><code>${nome}</code></h3><p>${escapar(texto)}</p></div>`).join("\n"),
  }),
});

pagina("creditos/index.html", {
  caminho: "/creditos/",
  titulo: "Créditos e licença: MCP DadosBR",
  descricao: "MCP DadosBR by Orqo, de Cristiano Arêdes, sob AGPL-3.0, e o que este fork acrescenta.",
  classe: "estreito",
  conteudo: ler("portal/site/creditos.html"),
});

for (const r of registros.filter((x) => x.tipo === "fonte" || x.tipo === "recurso")) {
  pagina(`${r.pagina.slice(1)}index.html`, {
    caminho: r.pagina,
    titulo: `${r.titulo}: MCP DadosBR`,
    descricao: r.descricao ?? r.perguntas.join(" "),
    classe: "estreito",
    script: "ficha",
    conteudo: ficha(r, { registros, fontes: catalogo.fontes }),
  });
}

pagina("item/index.html", {
  titulo: "Item do catálogo: MCP DadosBR",
  descricao: "Ficha de um item do catálogo.",
  classe: "estreito",
  script: "ficha",
  item: true,
  conteudo: '<p>Carregando a ficha…</p><noscript><p>Esta ficha precisa de JavaScript.</p></noscript>',
});
pagina("404.html", {
  titulo: "Página não encontrada: MCP DadosBR",
  descricao: "Página não encontrada.",
  classe: "estreito",
  conteudo: '<h1 class="titulo-ficha">Página não encontrada</h1><p><a href="/catalogo/">Voltar ao catálogo</a></p>',
});

escrever("dcat.jsonld", `${JSON.stringify(dcat(registros, catalogo, SITE), null, 2)}\n`);
escrever("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
escrever("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${caminhos
  .map((c) => `  <url><loc>${escapar(SITE + c)}</loc></url>`).join("\n")}\n</urlset>\n`);
console.log(`portal montado em portal/dist/ (${caminhos.length} páginas)`);
