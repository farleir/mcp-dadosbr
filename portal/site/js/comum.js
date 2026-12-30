// Presente em todas as páginas: tema, botões de copiar e o diálogo "Pesquisar com minha IA".
import { SERVICOS, linkDoServico, montarContexto } from "./lib/contexto.js";

const botoesTema = document.querySelectorAll("[data-tema]");
const marcarTema = () =>
  botoesTema.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tema === document.documentElement.dataset.theme)));
botoesTema.forEach((b) =>
  b.addEventListener("click", () => {
    document.documentElement.dataset.theme = b.dataset.tema;
    try { localStorage.setItem("user-theme", b.dataset.tema); } catch {}
    marcarTema();
  }),
);
marcarTema();

export async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const campo = document.createElement("textarea");
    campo.value = texto;
    (document.querySelector("dialog[open]") ?? document.body).append(campo);
    campo.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch {}
    campo.remove();
    return ok;
  }
}

document.querySelectorAll(".codigo .copiar").forEach((botao) => {
  botao.hidden = false;
  botao.addEventListener("click", async () => {
    if (await copiar(botao.parentElement.querySelector("code").textContent)) {
      botao.textContent = "Copiado";
      setTimeout(() => (botao.textContent = "Copiar"), 2000);
    }
  });
});

const dialogo = document.getElementById("dialogo-ia");
const campoPergunta = document.getElementById("ia-pergunta");
const campoTexto = document.getElementById("ia-texto");
const aviso = document.getElementById("ia-aviso");
const links = dialogo.querySelectorAll("[data-servico]");
let escolhidos = [];

function atualizarLinks() {
  links.forEach((a) => {
    a.href = linkDoServico(SERVICOS.find((s) => s.id === a.dataset.servico), campoTexto.value).url;
  });
}
function montar() {
  campoTexto.value = montarContexto({ pergunta: campoPergunta.value, registros: escolhidos });
  atualizarLinks();
}
campoPergunta.addEventListener("input", montar);
campoTexto.addEventListener("input", atualizarLinks);

links.forEach((a) =>
  a.addEventListener("click", () => {
    // Copia antes de o navegador abrir a outra aba; o texto fica na área de transferência como reserva.
    const servico = SERVICOS.find((s) => s.id === a.dataset.servico);
    const { preenchido } = linkDoServico(servico, campoTexto.value);
    copiar(campoTexto.value).then((ok) => {
      const colar = ok ? "o contexto foi copiado: cole na conversa" : "copie o texto acima e cole na conversa";
      aviso.textContent = preenchido
        ? `Abrimos o ${servico.nome} com o texto preenchido. Se o campo vier vazio, ${colar}.`
        : `Abrimos o ${servico.nome}; ${colar}.`;
    });
  }),
);
document.getElementById("ia-copiar").addEventListener("click", async () => {
  aviso.textContent = (await copiar(campoTexto.value)) ? "Contexto copiado." : "Não consegui copiar: selecione o texto e copie.";
});
document.getElementById("ia-fechar").addEventListener("click", () => dialogo.close());

export function abrirIa({ pergunta = "", registros }) {
  escolhidos = registros;
  campoPergunta.value = pergunta;
  document.getElementById("ia-fontes").textContent =
    registros.length === 1 ? `Fonte escolhida: ${registros[0].titulo}` : `${registros.length} fontes escolhidas.`;
  aviso.textContent = "";
  montar();
  dialogo.showModal();
}
