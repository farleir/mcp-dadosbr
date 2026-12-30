// Biblioteca de prompts: copiar, abrir na IA, filtrar por categoria e procurar.
import { SERVICOS, linkDoServico } from "./lib/contexto.js";
import { copiar } from "./comum.js";

// Links antigos da busca (/?q=...) continuam valendo: a busca mudou para /catalogo/.
if (new URLSearchParams(location.search).has("q")) location.replace(`/catalogo/${location.search}`);

const cartoes = [...document.querySelectorAll(".prompt")];

for (const cartao of cartoes) {
  const texto = cartao.querySelector(".texto").textContent;
  const aviso = cartao.querySelector(".aviso");
  const botao = cartao.querySelector("[data-copiar]");
  botao.hidden = false;
  botao.addEventListener("click", async () => {
    const ok = await copiar(texto);
    botao.textContent = ok ? "Copiado ✓" : "Copiar prompt";
    aviso.textContent = ok
      ? "Prompt copiado. Cole na sua IA e troque o que estiver entre colchetes."
      : "Não consegui copiar: abra o prompt completo e copie o texto.";
    if (ok) setTimeout(() => (botao.textContent = "Copiar prompt"), 2500);
    else cartao.querySelector("details").open = true;
  });
  cartao.querySelector(".abrir").hidden = false;
  cartao.querySelectorAll("[data-servico]").forEach((a) => {
    const servico = SERVICOS.find((s) => s.id === a.dataset.servico);
    const { url, preenchido } = linkDoServico(servico, texto);
    a.href = url;
    a.addEventListener("click", async () => {
      const ok = await copiar(texto);
      const colar = ok ? "o prompt foi copiado: cole na conversa" : "copie o prompt completo e cole na conversa";
      aviso.textContent = preenchido ? `Abrimos o ${servico.nome}. Se o campo vier vazio, ${colar}.` : `Abrimos o ${servico.nome}; ${colar}.`;
    });
  });
}

const grupo = document.getElementById("categorias");
const procurar = document.getElementById("procurar");
const resumo = document.getElementById("resumo");
const semAcento = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
let categoria = "";

function filtrar() {
  const palavras = semAcento(procurar.value).split(/\s+/).filter(Boolean);
  let visiveis = 0;
  for (const c of cartoes) {
    // A procura olha o nome, a descrição e o exemplo, não as regras comuns a todos.
    const alvo = semAcento([...c.querySelectorAll("h3, h3 + p, .exemplo, .selos")].map((e) => e.textContent).join(" "));
    c.hidden = (categoria !== "" && c.dataset.categoria !== categoria) || !palavras.every((p) => alvo.includes(p));
    if (!c.hidden) visiveis += 1;
  }
  grupo.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.categoria === categoria)));
  resumo.textContent = categoria || palavras.length ? (visiveis ? `${visiveis} de ${cartoes.length} prompts.` : "Nenhum prompt com essa procura.") : "";
}

grupo.hidden = false;
procurar.parentElement.hidden = false;
grupo.addEventListener("click", (e) => {
  const botao = e.target.closest("button");
  if (!botao) return;
  categoria = botao.dataset.categoria;
  filtrar();
});
procurar.addEventListener("input", filtrar);
