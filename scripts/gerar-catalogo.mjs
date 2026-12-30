// Gera lib/catalogo/dados.ts a partir do catalogo.json, para o catálogo viajar dentro do Worker e do pacote.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const raiz = new URL("../", import.meta.url);
const json = readFileSync(new URL("catalogo.json", raiz), "utf8").trim();
const catalogo = JSON.parse(json);
const { fontes, descobertos } = catalogo;
// O Worker monta o índice a cada início e o plano gratuito tem pouco tempo de CPU: vão só os primeiros
// achados de cada município ou, na falta dele, de cada site. O catalogo.json (e o portal) guarda todos.
const POR_GRUPO = 8;
const vistos = new Map();
const achados = descobertos.filter((a) => {
  const grupo = a.codigo_ibge ?? new URL(a.url).host;
  vistos.set(grupo, (vistos.get(grupo) ?? 0) + 1);
  return vistos.get(grupo) <= POR_GRUPO;
});
const dados = JSON.stringify({ ...catalogo, descobertos: achados });

const destino = fileURLToPath(new URL("lib/catalogo/dados.ts", raiz));
writeFileSync(
  destino,
  `// Gerado por scripts/gerar-catalogo.mjs a partir do catalogo.json. Não editar à mão.
// Sem tipo de propósito: quem lê é lib/portal/catalogo.js.
export const CATALOGO: Record<string, unknown> = JSON.parse(${JSON.stringify(dados)});
`,
);
console.log(`lib/catalogo/dados.ts: ${fontes.length} fontes, ${achados.length} de ${descobertos.length} achados`);
