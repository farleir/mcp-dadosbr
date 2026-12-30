// Biblioteca de prompts (prompts/biblioteca.json): monta o texto completo, valida e desenha os cartões.
import { escapar } from "./paginas.js";

/** O texto que vai para a IA: pergunta a preencher, tarefa, regras comuns e o que entregar. */
export function textoCompleto(prompt, biblioteca) {
  return [
    `Quero a sua ajuda com dados públicos. Tarefa: ${prompt.nome.toLowerCase()}. ${prompt.descricao}`,
    "",
    "Minha pergunta (se houver colchetes, são o que eu preciso trocar):",
    prompt.pergunta,
    "",
    "O que fazer:",
    ...prompt.tarefa.map((t, i) => `${i + 1}. ${t}`),
    "",
    biblioteca.regras,
    "",
    `O que entregar: ${prompt.resultado}`,
  ].join("\n");
}

export function validarBiblioteca(b) {
  const erros = [];
  const categorias = new Set((b.categorias ?? []).map((c) => c.id));
  const vistos = new Set();
  if (!String(b.regras ?? "").trim()) erros.push("faltam as regras comuns");
  for (const p of b.prompts ?? []) {
    const ref = p.id ?? "(sem id)";
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id ?? "")) erros.push(`${ref}: id só com minúsculas, dígitos e hífen`);
    if (vistos.has(p.id)) erros.push(`${ref}: id repetido`);
    vistos.add(p.id);
    if (!categorias.has(p.categoria)) erros.push(`${ref}: categoria desconhecida '${p.categoria}'`);
    for (const k of ["nome", "descricao", "exemplo", "pergunta", "resultado"]) {
      if (!String(p[k] ?? "").trim()) erros.push(`${ref}: falta '${k}'`);
    }
    if (!Array.isArray(p.tarefa) || !p.tarefa.length) erros.push(`${ref}: 'tarefa' precisa de ao menos um passo`);
  }
  for (const c of categorias) {
    if (!(b.prompts ?? []).some((p) => p.categoria === c)) erros.push(`categoria '${c}' sem nenhum prompt`);
  }
  return erros;
}

export function cartaoPrompt(p, biblioteca) {
  const categoria = biblioteca.categorias.find((c) => c.id === p.categoria);
  return `<article class="card prompt" id="${escapar(p.id)}" data-categoria="${escapar(p.categoria)}">
  <div class="selos"><span>${escapar(categoria.nome)}</span></div>
  <h3>${escapar(p.nome)}</h3>
  <p>${escapar(p.descricao)}</p>
  <p class="exemplo"><span>Exemplo</span> ${escapar(p.exemplo)}</p>
  <details>
    <summary>Ver o prompt completo</summary>
    <pre class="texto">${escapar(textoCompleto(p, biblioteca))}</pre>
    <p class="nota"><strong>Resultado esperado:</strong> ${escapar(p.resultado)}</p>
  </details>
  ${p.recomendado ? `<p class="nota">${escapar(p.recomendado)}</p>` : ""}
  <div class="pe">
    <button type="button" class="pill principal" data-copiar hidden>Copiar prompt</button>
    <span class="abrir" hidden>Copiar e abrir: <a data-servico="chatgpt" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPT</a> <a data-servico="gemini" href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">Gemini</a> <a data-servico="claude" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Claude</a></span>
  </div>
  <p class="aviso" role="status"></p>
</article>`;
}
