/**
 * Página inicial: a pessoa escreve a pergunta e recebe onde procurar e um prompt pronto.
 * Renderizada no Worker; o único script do navegador é o botão de copiar.
 */
import { criarBusca, type Item } from "./busca.js";
import { CATALOGO } from "./dados.js";
import { montarPrompt, VERIFICACAO } from "./prompt.js";

const CODIGO_FONTE = "https://github.com/farleir/mcp-dadosbr";
const EXEMPLOS = [
  "Quanto o projeto Pé-de-Meia pagou em bolsas?",
  "Onde vejo a prestação de contas de Balneário Camboriú?",
  "Quais TEDs a UFSC recebeu?",
  "Quais licitações estão abertas?",
];

let busca: ReturnType<typeof criarBusca> | undefined;

const escapar = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const linkSeguro = (u: string) => (/^https?:\/\/[^\s"<>]+$/i.test(u) ? escapar(u) : "#");

function cartao(i: Item): string {
  return `<li><a href="${linkSeguro(i.url)}" target="_blank" rel="noopener noreferrer">${escapar(i.titulo)}</a>
<span>${escapar([i.formato, VERIFICACAO[i.verificacao] ?? i.verificacao].filter(Boolean).join(" · "))}</span></li>`;
}

function resposta(pergunta: string): string {
  busca ??= criarBusca(CATALOGO);
  const resultado = busca.buscar(pergunta);
  const prompt = montarPrompt(pergunta, resultado);
  const q = encodeURIComponent(prompt);
  // O ChatGPT e o Claude aceitam o texto no endereço quando ele é curto; o Gemini não.
  const comTexto = (base: string) => (q.length < 6000 ? `${base}?q=${q}` : base);
  return `<h2>Onde perguntar</h2>
${resultado.itens.length ? `<ol>${resultado.itens.map(cartao).join("")}</ol>` : "<p>Nenhuma fonte do catálogo bate com essa pergunta. O prompt abaixo pede para procurar em portais oficiais.</p>"}
<h2>Seu prompt</h2>
<textarea id="prompt" rows="14" readonly>${escapar(prompt)}</textarea>
<p class="acoes"><button type="button" id="copiar">Copiar prompt</button>
<a href="${escapar(comTexto("https://chatgpt.com/"))}" target="_blank" rel="noopener noreferrer">ChatGPT</a>
<a href="${escapar(comTexto("https://claude.ai/new"))}" target="_blank" rel="noopener noreferrer">Claude</a>
<a href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">Gemini</a></p>`;
}

const ESTILO = `:root{color-scheme:light dark}
body{font:16px/1.5 system-ui,sans-serif;max-width:44rem;margin:0 auto;padding:1.5rem 1rem}
h1{font-size:1.5rem;margin:0}h2{font-size:1.1rem;margin-top:1.5rem}
form{display:flex;gap:.5rem;flex-wrap:wrap}input{flex:1;min-width:12rem}
input,textarea,button{font:inherit;padding:.6rem;border-radius:.4rem;border:1px solid #8886}
textarea{width:100%;box-sizing:border-box;font-size:.85rem}button{cursor:pointer}
li{margin-bottom:.5rem}li span{display:block;font-size:.85rem;opacity:.7}
.acoes a{margin-left:1rem}footer{margin-top:2.5rem;font-size:.85rem;opacity:.7}`;

function html(pergunta: string, nonce: string): string {
  const q = pergunta.trim().slice(0, 500);
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>MCP DadosBR: onde perguntar</title><style>${ESTILO}</style></head>
<body><h1>Onde está esse dado público?</h1>
<p>Escreva a pergunta. A página indica a fonte e monta o prompt para a sua IA.</p>
<form method="get" action="/"><input name="q" type="search" required maxlength="500" value="${escapar(q)}" placeholder="Ex.: quanto Joinville gastou com saúde?" aria-label="Sua pergunta"><button>Buscar</button></form>
${q ? resposta(q) : `<h2>Exemplos</h2><ul>${EXEMPLOS.map((e) => `<li><a href="/?q=${escapar(encodeURIComponent(e))}">${escapar(e)}</a></li>`).join("")}</ul>`}
<footer>Metadados: dizem onde o dado está, não trazem os dados. MCP neste servidor: <code>/mcp</code>.
<br><a href="${CODIGO_FONTE}">Código-fonte</a> (AGPL-3.0), baseado no MCP DadosBR by Orqo.</footer>
<script nonce="${nonce}">const b=document.getElementById("copiar");if(b)b.onclick=async()=>{const t=document.getElementById("prompt");try{await navigator.clipboard.writeText(t.value);b.textContent="Copiado"}catch{t.select()}}</script>
</body></html>`;
}

/** Só navegadores pedem HTML; clientes de API continuam recebendo o JSON da raiz. */
export const querPagina = (request: Request): boolean =>
  request.method === "GET" && (request.headers.get("Accept") ?? "").includes("text/html");

export function paginaInicial(request: Request): Response {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const pergunta = new URL(request.url).searchParams.get("q") ?? "";
  return new Response(html(pergunta, nonce), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}
