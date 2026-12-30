// Ações das páginas de detalhes. Na página /item/ (achados e datasets), monta a ficha no navegador.
import { montarRegistros } from "./lib/registros.js";
import { ficha } from "./lib/paginas.js";
import { montarContexto } from "./lib/contexto.js";
import { abrirIa, copiar } from "./comum.js";

const MAX_BYTES = 65536;
const principal = document.getElementById("conteudo");
const catalogo = await fetch("/catalogo.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
const registros = catalogo ? montarRegistros(catalogo) : [];

if (principal.dataset.item !== undefined) {
  const id = new URLSearchParams(location.search).get("id");
  const r = registros.find((x) => x.id === id);
  if (r) {
    principal.innerHTML = ficha(r, { registros, fontes: catalogo.fontes });
    document.title = `${r.titulo}: MCP DadosBR`;
  } else {
    principal.innerHTML = '<h1 class="titulo-ficha">Item não encontrado</h1><p><a href="/catalogo/">Voltar ao catálogo</a></p>';
  }
}

async function visualizar(url, destino) {
  destino.hidden = false;
  destino.textContent = "Lendo o começo do arquivo…";
  try {
    const r = await fetch(url, { credentials: "omit" });
    if (!r.ok || !r.body) throw new Error("sem resposta");
    const leitor = r.body.getReader();
    const decodificador = new TextDecoder();
    let texto = "";
    let lidos = 0;
    while (lidos < MAX_BYTES) {
      const { done, value } = await leitor.read();
      if (done) break;
      lidos += value.byteLength;
      texto += decodificador.decode(value, { stream: true });
    }
    await leitor.cancel().catch(() => {});
    const linhas = texto.split(/\r?\n/).filter(Boolean).slice(0, 21);
    const sep = linhas[0]?.split(";").length > linhas[0]?.split(",").length ? ";" : ",";
    const tabela = document.createElement("table");
    linhas.forEach((linha, i) => {
      const tr = tabela.insertRow();
      for (const celula of linha.split(sep)) {
        const td = document.createElement(i ? "td" : "th");
        td.textContent = celula.replace(/^"|"$/g, "");
        tr.append(td);
      }
    });
    const nota = document.createElement("p");
    nota.className = "nota";
    nota.textContent = "Primeiras linhas, em leitura simples. Para o arquivo inteiro, acesse a fonte original.";
    destino.className = "previa tabela";
    destino.replaceChildren(tabela, nota);
  } catch {
    destino.textContent = "A fonte não permite a leitura direta pelo navegador. Use “Acessar fonte original”.";
  }
}

principal.addEventListener("click", async (e) => {
  const botao = e.target.closest("[data-acao]");
  if (!botao) return;
  const aviso = principal.querySelector(".aviso");
  const r = registros.find((x) => x.id === botao.dataset.id);
  if (botao.dataset.acao === "visualizar") return visualizar(botao.dataset.url, principal.querySelector(".previa"));
  if (botao.dataset.acao === "copiar-endereco") {
    aviso.textContent = (await copiar(botao.dataset.url)) ? "Endereço copiado." : "Não consegui copiar o endereço.";
  } else if (!r) {
    aviso.textContent = "Não consegui carregar o catálogo. Recarregue a página.";
  } else if (botao.dataset.acao === "copiar-contexto") {
    aviso.textContent = (await copiar(montarContexto({ registros: [r] }))) ? "Contexto copiado." : "Não consegui copiar o contexto.";
  } else {
    abrirIa({ registros: [r] });
  }
});
