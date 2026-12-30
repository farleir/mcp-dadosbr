// Busca, filtros, categorias e seleção de fontes na página do catálogo. Tudo roda no navegador sobre /catalogo.json.
import { montarRegistros, API, NIVEIS, TIPOS, VERIFICACAO } from "./lib/registros.js";
import { criarBusca, filtrar } from "./lib/pergunta.js";
import { cartao } from "./lib/paginas.js";
import { abrirIa } from "./comum.js";

const PAGINA = 24;
const SUGERIDAS = 3;
const campo = document.getElementById("q");
const grade = document.getElementById("resultados");
const resumo = document.getElementById("resumo");
const alerta = document.getElementById("alerta");
const botaoMais = document.getElementById("mais");
const formFiltros = document.getElementById("filtros");
const categorias = document.querySelectorAll("[data-categoria]");

const catalogo = await fetch("/catalogo.json").then((r) => {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}).catch(() => null);

if (!catalogo) {
  alerta.textContent = "Não consegui carregar o catálogo para a busca. Recarregue a página.";
  alerta.hidden = false;
} else {
  iniciar(catalogo);
}

function iniciar(c) {
  const registros = montarRegistros(c);
  const porId = new Map(registros.map((r) => [r.id, r]));
  const buscar = criarBusca(registros, c.municipios ?? [], c.categorias ?? []);
  const selecao = new Set();
  let categoria = "";
  let pergunta = "";
  let mostrar = PAGINA;
  let achados = [];

  const filtros = () => ({ ...Object.fromEntries(new FormData(formFiltros)), categoria });

  function atualizarBarra() {
    document.getElementById("barra").hidden = !selecao.size;
    document.getElementById("barra-texto").textContent =
      selecao.size === 1 ? "1 fonte marcada para a sua IA" : `${selecao.size} fontes marcadas para a sua IA`;
  }

  function desenhar() {
    grade.innerHTML = achados.slice(0, mostrar).map((r) => cartao(r)).join("\n");
    grade.querySelectorAll("input[type=checkbox]").forEach((x) => (x.checked = selecao.has(x.value)));
    botaoMais.hidden = achados.length <= mostrar;
  }

  function aplicar({ sugerir = false } = {}) {
    const { resultados, semCorrespondencia, municipios } = buscar(pergunta);
    const f = filtros();
    achados = resultados.map((x) => x.r).filter((r) => filtrar(r, f));
    mostrar = PAGINA;
    if (sugerir) {
      selecao.clear();
      if (pergunta) achados.slice(0, SUGERIDAS).forEach((r) => selecao.add(r.id));
    }
    const notas = [];
    for (const m of municipios) {
      if (!registros.some((r) => r.municipios.some((x) => x.codigo === m.codigo))) {
        notas.push(`Ainda não há conjunto de dados próprio de ${m.nome} no catálogo; abaixo, fontes que podem cobrir o município.`);
      }
    }
    if (semCorrespondencia.length) notas.push(`O catálogo não tem nada sobre: ${semCorrespondencia.join(", ")}.`);
    if (!achados.length) notas.push("Nenhum item com essa busca e esses filtros. Isso não prova que o dado não exista.");
    alerta.textContent = notas.join(" ");
    alerta.hidden = !notas.length;
    resumo.textContent = pergunta
      ? `${achados.length} de ${registros.length} itens para “${pergunta}”, os mais relevantes primeiro. As fontes marcadas são sugestão: marque as que quiser.`
      : `${achados.length} de ${registros.length} itens no catálogo.`;
    categorias.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.categoria === categoria)));
    const url = new URL(location.href);
    url.search = new URLSearchParams(Object.entries({ q: pergunta, ...f }).filter(([, v]) => v)).toString();
    history.replaceState(null, "", url);
    desenhar();
    atualizarBarra();
  }

  function perguntar(texto, rolar = true) {
    pergunta = texto.trim();
    campo.value = pergunta;
    aplicar({ sugerir: true });
    if (rolar && pergunta) document.getElementById("catalogo").scrollIntoView();
  }

  campo.form.addEventListener("submit", (e) => {
    e.preventDefault();
    perguntar(campo.value);
  });
  campo.addEventListener("search", () => { if (!campo.value) perguntar(""); });
  document.querySelectorAll(".exemplos button").forEach((b) => b.addEventListener("click", () => perguntar(b.textContent)));
  categorias.forEach((b) =>
    b.addEventListener("click", () => {
      categoria = categoria === b.dataset.categoria ? "" : b.dataset.categoria;
      aplicar();
    }),
  );
  formFiltros.addEventListener("change", () => aplicar());
  formFiltros.addEventListener("reset", () => setTimeout(() => { categoria = ""; aplicar(); }));
  botaoMais.addEventListener("click", () => { mostrar += PAGINA; desenhar(); });
  grade.addEventListener("change", (e) => {
    if (e.target.type !== "checkbox") return;
    if (e.target.checked) selecao.add(e.target.value);
    else selecao.delete(e.target.value);
    atualizarBarra();
  });
  document.getElementById("limpar-selecao").addEventListener("click", () => { selecao.clear(); desenhar(); atualizarBarra(); });
  document.getElementById("abrir-ia").addEventListener("click", () =>
    abrirIa({ pergunta, registros: [...selecao].map((id) => porId.get(id)).filter(Boolean) }));

  // Estado vindo do endereço (links compartilháveis).
  const inicial = new URLSearchParams(location.search);
  categoria = inicial.get("categoria") ?? "";
  for (const select of formFiltros.querySelectorAll("select")) {
    const v = inicial.get(select.name);
    if (v && [...select.options].some((o) => o.value === v)) select.value = v;
  }
  if (inicial.size) {
    pergunta = (inicial.get("q") ?? "").trim();
    campo.value = pergunta;
    aplicar({ sugerir: true });
  } else {
    achados = registros;
    desenhar();
  }
}
