// HTML dos cartões e das fichas. Usado no build (páginas prontas) e no navegador (resultados e achados).
import { API, NIVEIS, TIPOS, VERIFICACAO, dataBR, urlSegura } from "./registros.js";
import { cruzamentosDe } from "./cruzamentos.js";

export const escapar = (texto) =>
  String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const NAO_INFORMADO = '<span class="vazio">Não informado no catálogo</span>';
const texto = (v) => (v ? escapar(v) : NAO_INFORMADO);
const lista = (itens) => (itens.length ? `<ul>${itens.map((i) => `<li>${i}</li>`).join("")}</ul>` : NAO_INFORMADO);
const linkExterno = (url, rotulo = url) =>
  urlSegura(url) ? `<a href="${escapar(url)}" target="_blank" rel="noopener noreferrer">${escapar(rotulo)}</a>` : texto(url);
const selo = (r) => `<span class="status status-${r.verificacao}">${VERIFICACAO[r.verificacao]}</span>`;

export function cartao(r) {
  const meta = [
    ["Instituição", r.instituicao],
    ["Abrangência", r.abrangencia],
    ["Formatos", r.formatos.join(", ")],
    ["Atualização", dataBR(r.atualizado_em)],
  ];
  const desc = r.descricao ?? r.perguntas[0] ?? "";
  return `<article class="card ${escapar(r.tipo)}" data-id="${escapar(r.id)}">
  <div class="selos"><span>${TIPOS[r.tipo]}${r.nivel ? ` · ${NIVEIS[r.nivel]}` : ""}</span>${selo(r)}</div>
  <h3><a href="${escapar(r.pagina)}">${escapar(r.titulo)}</a></h3>
  <p class="desc">${escapar(desc.length > 170 ? `${desc.slice(0, 169)}…` : desc)}</p>
  <dl class="meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${v ? escapar(v) : "não informada"}</dd></div>`).join("")}</dl>
  <div class="pe"><span class="selo-api">${API[r.api]}</span><label class="usar"><input type="checkbox" value="${escapar(r.id)}"> Usar com minha IA</label></div>
</article>`;
}

function periodo(p) {
  if (!p) return NAO_INFORMADO;
  const faixa = [p.inicio, p.fim].filter(Boolean).join(" a ");
  return escapar([faixa, p.notas].filter(Boolean).join(". "));
}

function relacionados(r, registros, fontes) {
  const mesmos = registros.filter((o) => o.id !== r.id && r.fonte_id && o.fonte_id === r.fonte_id && (o.tipo === "recurso" || o.tipo === "fonte"));
  const declaradas = r.relacoes.map((x) => ({ o: registros.find((y) => y.id === `fonte:${x.com}`), tipo: x.tipo })).filter((x) => x.o);
  const fonte = fontes.find((f) => f.id === r.fonte_id);
  const cruzamentos = fonte ? cruzamentosDe(fontes, fonte) : [];
  const blocos = [];
  if (mesmos.length) blocos.push(`<h3>Da mesma fonte</h3>${lista(mesmos.map((o) => `<a href="${escapar(o.pagina)}">${escapar(o.titulo)}</a>`))}`);
  if (declaradas.length) blocos.push(`<h3>Ligações registradas</h3>${lista(declaradas.map((x) => `<a href="${escapar(x.o.pagina)}">${escapar(x.o.titulo)}</a> (${escapar(x.tipo)})`))}`);
  if (cruzamentos.length) {
    blocos.push(`<h3>Possibilidades de cruzamento</h3>${lista(cruzamentos.map((c) =>
      `<a href="/fonte/${escapar(c.com)}/">${escapar(c.nome)}</a>, por ${escapar(c.por.join(", "))}`))}
      <p class="nota">Sugestão pela chave em comum; confira cobertura e período das duas antes de cruzar.</p>`);
  }
  return blocos.join("") || NAO_INFORMADO;
}

/** Ficha completa de um registro, nas seções fixas do catálogo. */
export function ficha(r, { registros, fontes }) {
  const secoes = [
    ["Identificação", `<dl class="linhas"><div><dt>Identificador</dt><dd><code>${escapar(r.id)}</code></dd></div><div><dt>Tipo</dt><dd>${TIPOS[r.tipo]}</dd></div><div><dt>Nível</dt><dd>${r.nivel ? NIVEIS[r.nivel] : NAO_INFORMADO}</dd></div><div><dt>Temas</dt><dd>${texto(r.temas.join(", "))}</dd></div></dl>`],
    ["Descrição", `<p>${texto(r.descricao)}</p>`],
    ["Instituição responsável", `<p>${texto(r.responsavel)}</p>${r.publicador ? `<p>Publicador: ${escapar(r.publicador)}</p>` : ""}`],
    ["Abrangência geográfica", `<p>${texto(r.abrangencia)}</p>${r.municipios.length ? `<p>Código IBGE: ${r.municipios.map((m) => escapar(m.codigo)).join(", ")}</p>` : ""}`],
    ["Período disponível", `<p>${periodo(r.periodo)}</p>`],
    ["Frequência de atualização", `<p>${texto(r.frequencia)}</p><p>Última atualização conhecida: ${texto(dataBR(r.atualizado_em))}</p>`],
    ["Formatos", `<p>${texto(r.formatos.join(", "))} · ${API[r.api]}</p>`],
    ["Endereço original", `<p class="quebra">${r.url ? linkExterno(r.url) : NAO_INFORMADO}</p>${r.api_base ? `<p class="quebra">API: <code>${escapar(r.api_base)}</code></p>` : ""}`],
    ["Instruções de acesso e extração", `<p>${texto(r.como_acessar)}</p>`],
    ["Licença e condições de uso", `<p>${texto(r.licenca)}</p>`],
    ["Metodologia e limitações", `${r.metodologia ? `<p>${escapar(r.metodologia)}</p>` : ""}${lista(r.limitacoes.map(escapar))}`],
    ["Dicionário de dados", r.dicionario.length
      ? `<div class="tabela"><table><thead><tr><th>Campo</th><th>Tipo</th><th>Descrição</th></tr></thead><tbody>${r.dicionario.map((d) => `<tr><td><code>${escapar(d.campo)}</code></td><td>${escapar(d.tipo)}</td><td>${escapar(d.descricao)}</td></tr>`).join("")}</tbody></table></div>`
      : '<p><span class="vazio">Ainda não há dicionário de dados para este item.</span></p>'],
    ["Perguntas que pode responder", lista(r.perguntas.map(escapar))],
    ["Verificação", `<p>${selo(r)}</p><p>Última conferência: ${texto(dataBR(r.conferido_em))}</p>${r.metodo_verificacao ? `<p>Como foi conferido: ${escapar(r.metodo_verificacao)}</p>` : ""}${r.procedencia.length ? `<p>Procedência da informação:</p>${lista(r.procedencia.map((u) => linkExterno(u)))}` : ""}`],
    ["Fontes relacionadas e cruzamentos", relacionados(r, registros, fontes)],
  ];
  const formato = r.formatos[0];
  const acoes = [
    r.url ? `<a class="pill principal" href="${escapar(r.url)}" target="_blank" rel="noopener noreferrer">Acessar fonte original</a>` : "",
    r.url && (formato === "PDF" || formato === "HTML") ? `<a class="pill" href="${escapar(r.url)}" target="_blank" rel="noopener noreferrer">Visualizar ${formato === "PDF" ? "o PDF" : "a página"}</a>` : "",
    r.url && formato === "CSV" ? `<button type="button" class="pill" data-acao="visualizar" data-url="${escapar(r.url)}">Visualizar dados</button>` : "",
    r.url ? `<button type="button" class="pill" data-acao="copiar-endereco" data-url="${escapar(r.url)}">Copiar endereço</button>` : "",
    `<button type="button" class="pill" data-acao="copiar-contexto" data-id="${escapar(r.id)}">Copiar contexto</button>`,
    `<button type="button" class="pill" data-acao="ia" data-id="${escapar(r.id)}">Pesquisar com minha IA</button>`,
  ].join("");
  return `<nav class="trilha" aria-label="Você está em"><a href="/catalogo/">Catálogo</a> <span aria-hidden="true">/</span> ${TIPOS[r.tipo]}</nav>
<div class="selos"><span>${TIPOS[r.tipo]}${r.nivel ? ` · ${NIVEIS[r.nivel]}` : ""}</span>${selo(r)}</div>
<h1 class="titulo-ficha">${escapar(r.titulo)}</h1>
<div class="acoes">${acoes}</div>
<p class="aviso" role="status"></p>
<div class="previa" hidden></div>
${secoes.map(([titulo, corpo], i) => `<section class="secao" id="s${i + 1}"><h2>${titulo}</h2>${corpo}</section>`).join("\n")}`;
}
