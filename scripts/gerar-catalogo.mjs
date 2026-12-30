// Gera lib/catalogo/dados.ts a partir do catalogo.json, para o catálogo viajar dentro do Worker e do pacote.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const raiz = new URL("../", import.meta.url);
const json = readFileSync(new URL("catalogo.json", raiz), "utf8").trim();
const { formato, atualizado_em, escopo, fontes, descobertos, municipios } = JSON.parse(json);
// O Worker monta o índice a cada início e o plano gratuito tem pouco tempo de CPU: vão só os achados
// mais relevantes de cada município (a ordem já vem do catalog.py). O catalogo.json guarda todos.
const POR_MUNICIPIO = 8;
const vistos = new Map();
const achados = descobertos.filter((a) => {
  if (!a.codigo_ibge) return true;
  vistos.set(a.codigo_ibge, (vistos.get(a.codigo_ibge) ?? 0) + 1);
  return vistos.get(a.codigo_ibge) <= POR_MUNICIPIO;
});
const dados = JSON.stringify({ formato, atualizado_em, escopo, fontes, descobertos: achados, municipios });

const destino = fileURLToPath(new URL("lib/catalogo/dados.ts", raiz));
writeFileSync(
  destino,
  `// Gerado por scripts/gerar-catalogo.mjs a partir do catalogo.json. Não editar à mão.
import type { Catalogo } from "./tipos.js";

export const CATALOGO = JSON.parse(${JSON.stringify(dados)}) as Catalogo;
`,
);
console.log(`lib/catalogo/dados.ts: ${fontes.length} fontes, ${achados.length} de ${descobertos.length} achados`);
