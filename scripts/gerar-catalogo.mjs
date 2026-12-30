// Gera lib/catalogo/dados.ts a partir do catalogo.json, para o catálogo viajar dentro do Worker e do pacote.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const raiz = new URL("../", import.meta.url);
const json = readFileSync(new URL("catalogo.json", raiz), "utf8").trim();
const { formato, atualizado_em, escopo, fontes, descobertos, municipios } = JSON.parse(json);
const dados = JSON.stringify({ formato, atualizado_em, escopo, fontes, descobertos, municipios });

const destino = fileURLToPath(new URL("lib/catalogo/dados.ts", raiz));
writeFileSync(
  destino,
  `// Gerado por scripts/gerar-catalogo.mjs a partir do catalogo.json. Não editar à mão.
import type { Catalogo } from "./tipos.js";

export const CATALOGO = JSON.parse(${JSON.stringify(dados)}) as Catalogo;
`,
);
console.log(`lib/catalogo/dados.ts: ${fontes.length} fontes, ${descobertos.length} achados`);
