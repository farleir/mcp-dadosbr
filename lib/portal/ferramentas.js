// Lógica das ferramentas do MCP (os schemas e o registro ficam em servidor.js). As de catálogo funcionam sem rede; as "ao vivo" consultam a fonte
// a partir da máquina de quem usa (sem servidor do projeto no meio, sem custo para o projeto).
import { normalizar } from "./texto.js";
import { cruzamentosDe } from "./cruzamentos.js";

const UA = "mcp-dadosbr/0.7 (catalogo de dados publicos)";
const IBGE_UF = (uf) => `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`;
const TIMEOUT_MS = 15000;
const TIMEOUT_TED_MS = 60000; // a API de TEDs devolve até 1000 planos por página, com textos longos
const PAGINAS_TED = 5;
const ESPERA_429_MAX_S = 30;
const AMOSTRA_BYTES = 65536;

export const TIPOS_ITEM = ["fonte", "recurso", "descoberto", "dataset_ckan"];

export class ErroFerramenta extends Error {}

/** https com nome de domínio: nada de IP, localhost ou nome interno (o MCP remoto lê de um servidor). */
export function urlPublica(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  return u.protocol === "https:" && h.includes(".") && !h.startsWith("[") && !/^[\d.]+$/.test(h) && !/(^|\.)(localhost|local|internal)$/.test(h);
}

/** Lê só os primeiros `max` bytes e cancela o resto, mesmo se o servidor ignorar o Range. */
async function lerInicio(resposta, max) {
  if (!resposta.body) return (await resposta.text()).slice(0, max);
  const leitor = resposta.body.getReader();
  const partes = [];
  let total = 0;
  while (total < max) {
    const { done, value } = await leitor.read();
    if (done) break;
    partes.push(value);
    total += value.byteLength;
  }
  await leitor.cancel().catch(() => {});
  const junto = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    junto.set(p, pos);
    pos += p.byteLength;
  }
  return new TextDecoder().decode(junto.subarray(0, max));
}

const agora = () => new Date().toISOString();
const mascararCpf = (s) => String(s ?? "").replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF omitido]");
const centavos = (v) => Math.round(v * 100) / 100;

function resumo(i, score) {
  const b = i.bruto;
  const out = { id: i.id, tipo: i.tipo, titulo: i.titulo, url: i.url, formato: i.formato, status: i.status };
  if (i.codigos_ibge.length) out.codigos_ibge = i.codigos_ibge;
  if (i.tipo === "recurso") {
    out.fonte = b.fonte?.id;
    out.perguntas = b.perguntas;
    if (b.periodo) out.periodo = b.periodo;
  } else if (i.tipo === "descoberto") {
    Object.assign(out, { municipio: b.municipio, uf: b.uf, pagina: b.pagina, visto_ultimo_em: b.visto_ultimo_em });
  } else if (i.tipo === "dataset_ckan") {
    Object.assign(out, { organizacao: b.organizacao, atualizado_em: b.atualizado_em, datastore: b.datastore });
  } else {
    Object.assign(out, { nivel: i.nivel, fonte: b.id });
  }
  if (score !== undefined) out.relevancia = Math.round(score * 100) / 100;
  return out;
}

/** Cria os handlers sobre um catálogo preparado (prepararCatalogo). */
export function criarFerramentas(cat, { fetchImpl = fetch, aoVivo = true, dormir = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  const fontes = new Map(cat.c.fontes.map((f) => [f.id, f]));

  async function getJson(url, timeout = TIMEOUT_MS) {
    let r;
    for (let tentativa = 0; ; tentativa++) {
      r = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(timeout) });
      if (r.status !== 429 || tentativa === 2) break;
      const pedido = Number(r.headers.get("retry-after")) || 2 ** (tentativa + 1);
      await dormir(Math.min(pedido, ESPERA_429_MAX_S) * 1000);
    }
    if (!r.ok) throw new ErroFerramenta(`A fonte respondeu HTTP ${r.status} em ${url}`);
    return r.json();
  }

  function portalCkan(id) {
    const f = typeof id === "string" ? fontes.get(id.replace(/^fonte:/, "")) : undefined;
    if (!f || f.tipo !== "ckan" || !f.api_base) {
      const validos = cat.c.fontes.filter((x) => x.tipo === "ckan").map((x) => x.id).join(", ");
      throw new ErroFerramenta(`Portal CKAN desconhecido. Use um destes: ${validos}`);
    }
    return f;
  }

  // Nome exato (ou código) resolve; trecho de nome só vira sugestão, porque a lista local pode estar
  // incompleta (ex.: sem a semente do IBGE, "Camboriú" casaria com "Balneário Camboriú").
  function municipioLocal(alvo) {
    const digitos = alvo.replace(/\D/g, "");
    if (digitos.length >= 6) return { exatos: cat.municipios.filter((m) => m.codigo_ibge.startsWith(digitos.slice(0, 6))), parecidos: [] };
    const n = normalizar(alvo);
    const exatos = cat.municipios.filter((m) => m._n === n);
    const parecidos = exatos.length ? [] : cat.municipios.filter((m) => m._n.includes(n)).slice(0, 10);
    return { exatos, parecidos };
  }

  async function amostraCsv(url, limite) {
    if (!urlPublica(url)) throw new ErroFerramenta("Só leio arquivos em https, num endereço público com nome de domínio.");
    const r = await fetchImpl(url, { headers: { "User-Agent": UA, Range: `bytes=0-${AMOSTRA_BYTES - 1}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok && r.status !== 206) throw new ErroFerramenta(`O arquivo respondeu HTTP ${r.status}`);
    const texto = await lerInicio(r, AMOSTRA_BYTES);
    const brutas = texto.split(/\r?\n/).filter(Boolean);
    const completas = brutas.length > 1 ? brutas.slice(0, -1) : brutas; // a última pode vir cortada
    const primeira = completas[0] ?? "";
    const sep = primeira.split(";").length > primeira.split(",").length ? ";" : ",";
    const limpar = (s) => s.replace(/^"|"$/g, "").trim();
    const cab = primeira.split(sep).map(limpar);
    const linhas = completas.slice(1, limite + 1).map((l) => {
      const v = l.split(sep).map(limpar);
      return Object.fromEntries(cab.map((c, k) => [c || `col${k + 1}`, v[k] ?? null]));
    });
    return {
      modo: "csv_amostra", separador: sep, campos: cab, linhas, url_arquivo: url, coletado_em: agora(),
      limitacoes: "Amostra dos primeiros 64 KB, leitura simples (aspas com separador dentro não são tratadas). Para o arquivo inteiro, use o link.",
    };
  }

  const handlers = {
    async buscar_catalogo(a) {
      const q = String(a.q ?? "").trim();
      if (q.length < 2) throw new ErroFerramenta("Informe palavras-chave em q.");
      const limite = Math.min(Math.max(Number(a.limite) || 10, 1), 50);
      let cods = null;
      if (a.municipio) {
        const { exatos: ms, parecidos } = municipioLocal(String(a.municipio));
        if (!ms.length && !/^\d{7}$/.test(String(a.municipio))) {
          const dica = parecidos.length ? ` Nomes parecidos: ${parecidos.map((m) => `${m.nome} (${m.codigo_ibge})`).join(", ")}.` : "";
          throw new ErroFerramenta(`Município não encontrado pelo nome completo na lista do catálogo.${dica} Use o nome completo, o código IBGE de 7 dígitos ou resolver_municipio.`);
        }
        cods = new Set(ms.length ? ms.map((m) => m.codigo_ibge) : [String(a.municipio)]);
      }
      const formato = a.formato ? normalizar(a.formato) : null;
      const incluir = a.incluir_nao_validados !== false;
      const filtro = (i) =>
        (!a.tipo || i.tipo === a.tipo) &&
        (incluir || i.tipo !== "descoberto") &&
        (!formato || normalizar(i.formato ?? "").split(" ").includes(formato)) &&
        (!cods || i.codigos_ibge.some((k) => cods.has(k)));
      const achados = cat.indice.buscar(q, filtro, limite);
      const temDescoberto = achados.some((x) => x.d.tipo === "descoberto");
      return {
        consulta: q,
        total: achados.length,
        itens: achados.map((x) => resumo(x.d, x.score)),
        catalogo: { origem: cat.origem, atualizado_em: cat.c.atualizado_em, varredura_ate: cat.c.varredura_ate, itens: cat.contagem },
        limitacoes:
          (temDescoberto
            ? "Itens 'descoberto' vêm da varredura automática de portais e não foram conferidos: confira o link e a data antes de concluir. "
            : "") + "Ausência de resultado não prova ausência de dado; tente outras palavras ou buscar_ckan_ao_vivo.",
      };
    },

    async descrever_item(a) {
      const i = cat.porId.get(String(a.id ?? "").trim());
      if (!i) throw new ErroFerramenta("id não está no catálogo. Use buscar_catalogo ou listar_fontes para achar ids válidos.");
      const out = { id: i.id, tipo: i.tipo, status: i.status, ...i.bruto };
      if (i.tipo === "fonte") {
        out.recursos = (i.bruto.recursos ?? []).map((r) => ({ id: `recurso:${i.fonte_id}/${r.id}`, titulo: r.titulo, formato: r.formato }));
      }
      if (i.tipo === "descoberto") {
        out.limitacoes = "Achado automático da varredura (só metadados do link). Ninguém conferiu se o arquivo responde à pergunta.";
      }
      return out;
    },

    async listar_fontes(a) {
      const tema = typeof a.tema === "string" ? normalizar(a.tema) : "";
      const lista = cat.c.fontes
        .filter((f) => !a.nivel || f.nivel === a.nivel)
        .filter((f) => !tema || (f.temas ?? []).some((t) => normalizar(t).includes(tema)) || normalizar(f.nome).includes(tema))
        .map((f) => ({
          id: `fonte:${f.id}`, nome: f.nome, nivel: f.nivel, tipo: f.tipo, url: f.url, ao_vivo: f.ao_vivo,
          chaves: f.chaves, licenca: f.licenca, status: f.verificacao?.status, temas: f.temas,
          recursos_curados: (f.recursos ?? []).length,
        }));
      return { catalogo_atualizado_em: cat.c.atualizado_em, total: lista.length, fontes: lista };
    },

    async sugerir_cruzamentos(a) {
      const f = typeof a.fonte_id === "string" ? fontes.get(a.fonte_id.replace(/^fonte:/, "")) : undefined;
      if (!f) throw new ErroFerramenta("fonte_id não está no catálogo. Use listar_fontes.");
      const cruzamentos = cruzamentosDe(cat.c.fontes, f);
      return {
        fonte: f.id, chaves: f.chaves, total: cruzamentos.length, cruzamentos,
        limitacoes: "Sugestões por chave de junção comum; confira cobertura e período de cada fonte antes de concluir. CPF nunca é usado como chave (LGPD).",
      };
    },

    async resolver_municipio(a) {
      const alvo = String(a.municipio ?? "").trim();
      if (alvo.length < 2) throw new ErroFerramenta("Informe o nome ou o código do município.");
      const uf = String(a.uf || "SC").toUpperCase();
      const formatar = (m, fonte) => ({
        nome: m.nome, uf: m.uf ?? uf, codigo_ibge: String(m.codigo_ibge), codigo_sus: String(m.codigo_ibge).slice(0, 6),
        microrregiao: m.microrregiao ?? null, regiao_imediata: m.regiao_imediata ?? null, fonte,
      });
      const daUf = (m) => !m.uf || m.uf === uf;
      const { exatos, parecidos } = municipioLocal(alvo);
      const locais = exatos.filter(daUf);
      if (locais.length) return { consulta: alvo, municipios: locais.map((m) => formatar(m, "lista do catálogo (IBGE)")) };
      if (!aoVivo) {
        return {
          consulta: alvo, municipios: [],
          sugestoes: parecidos.filter(daUf).map((m) => formatar(m, "lista do catálogo, por trecho do nome")),
          limitacoes: "Nenhum nome exato na lista do catálogo e a consulta ao vivo está desligada. Sugestões por trecho do nome podem ser outro município: confira antes de usar.",
        };
      }
      const lista = await getJson(IBGE_UF(uf));
      const digitos = alvo.replace(/\D/g, "");
      const n = normalizar(alvo);
      const achados = digitos.length >= 6 ? lista.filter((m) => String(m.id).startsWith(digitos.slice(0, 6))) : lista.filter((m) => normalizar(m.nome) === n);
      const parecidosIbge = !achados.length && !digitos ? lista.filter((m) => normalizar(m.nome).includes(n)).slice(0, 10) : [];
      const doIbge = (m, fonte) =>
        formatar({ nome: m.nome, codigo_ibge: m.id, microrregiao: m.microrregiao?.nome, regiao_imediata: m["regiao-imediata"]?.nome }, fonte);
      return {
        consulta: alvo,
        municipios: achados.map((m) => doIbge(m, "IBGE, API de localidades (ao vivo)")),
        ...(parecidosIbge.length
          ? {
              sugestoes: parecidosIbge.map((m) => doIbge(m, "IBGE, API de localidades (ao vivo), por trecho do nome")),
              limitacoes: "Nenhum município com esse nome exato. Sugestões por trecho do nome: confira antes de usar.",
            }
          : {}),
        url: IBGE_UF(uf), coletado_em: agora(),
      };
    },

    async buscar_teds(a) {
      const api = fontes.get("transferegov-ted")?.api_base;
      if (!api) throw new ErroFerramenta("O catálogo não tem a fonte transferegov-ted.");
      const sigla = String(a.sigla ?? "").trim().toUpperCase();
      if (sigla.length < 2) throw new ErroFerramenta("Informe a sigla de quem recebe o TED, ex.: 'UFSC'.");
      const params = new URLSearchParams({ sigla_unidade_descentralizada: sigla, tamanho_da_pagina: "1000" });
      if (a.ano) params.set("aa_ano_plano_acao", String(a.ano));
      const url = `${api}planos-acao?${params}`;
      const primeira = await getJson(url, TIMEOUT_TED_MS);
      let planos = primeira.data ?? [];
      const paginas = Math.min(primeira.total_pages ?? 1, PAGINAS_TED);
      for (let pagina = 2; pagina <= paginas; pagina++) {
        planos = planos.concat((await getJson(`${url}&pagina=${pagina}`, TIMEOUT_TED_MS)).data ?? []);
      }
      const lidos = planos.length;
      const termosObjeto = normalizar(a.q ?? "").split(" ").filter(Boolean);
      if (termosObjeto.length) {
        planos = planos.filter((p) => {
          const objeto = normalizar(p.tx_objeto_plano_acao);
          return termosObjeto.every((t) => objeto.includes(t));
        });
      }
      planos.sort((x, y) => (y.vl_total_plano_acao ?? 0) - (x.vl_total_plano_acao ?? 0));
      const limite = Math.min(Math.max(Number(a.limite) || 10, 1), 30);
      const maiores = planos.slice(0, limite);
      const programas = new Map();
      for (const id of new Set(maiores.map((p) => p.id_programa).filter(Boolean))) {
        try {
          const d = (await getJson(`${api}programas?id_programa=${id}`)).data?.[0];
          if (d) programas.set(id, d);
        } catch {
          // sem o programa, o plano sai sem o órgão repassador
        }
      }
      const porSituacao = {};
      for (const p of planos) {
        const s = p.tx_situacao_plano_acao ?? "sem situação";
        porSituacao[s] ??= { planos: 0, valor: 0 };
        porSituacao[s].planos += 1;
        porSituacao[s].valor = centavos(porSituacao[s].valor + (p.vl_total_plano_acao ?? 0));
      }
      return {
        sigla, ano: a.ano ?? null, total_planos: planos.length,
        soma_valor_planos: centavos(planos.reduce((s, p) => s + (p.vl_total_plano_acao ?? 0), 0)),
        por_situacao: porSituacao,
        planos: maiores.map((p) => {
          const prog = programas.get(p.id_programa);
          return {
            codigo: p.codigo_plano_acao, instrumento: p.sq_instrumento, ano: p.aa_ano_plano_acao,
            valor: p.vl_total_plano_acao, inicio: p.dt_inicio_vigencia, fim: p.dt_fim_vigencia, situacao: p.tx_situacao_plano_acao,
            repassador: prog ? `${prog.sigla_unidade_descentralizadora ?? ""} ${prog.unidade_descentralizadora ?? ""}`.trim() : null,
            objeto: mascararCpf(p.tx_objeto_plano_acao).slice(0, 300),
            url: `${api}planos-acao?id_plano_acao=${p.id_plano_acao}`,
          };
        }),
        url, coletado_em: agora(),
        limitacoes:
          "Valores são dos planos de ação, não do que já foi repassado ou gasto, e a soma inclui todas as situações (veja por_situacao). " +
          "TEDs registrados só no SIMEC (parte dos do MEC e do FNDE) não aparecem; para a Ufal há também a planilha da universidade. " +
          (lidos >= paginas * 1000 ? "Há mais planos do que os lidos: filtre por ano. " : "") +
          "Zero resultados pode ser sigla diferente da usada no Transferegov.",
      };
    },

    async buscar_ckan_ao_vivo(a) {
      const q = String(a.q ?? "").trim();
      if (q.length < 2) throw new ErroFerramenta("Informe palavras-chave em q.");
      const limite = Math.min(Math.max(Number(a.limite) || 10, 1), 30);
      const ids = typeof a.portais === "string" && a.portais.trim() ? a.portais.split(",").map((s) => s.trim()) : null;
      const alvos = ids ? ids.map(portalCkan) : cat.c.fontes.filter((f) => f.tipo === "ckan" && f.ao_vivo && f.api_base);
      const porPortal = Math.max(3, Math.ceil(limite / Math.max(alvos.length, 1)) + 2);
      const respostas = await Promise.allSettled(
        alvos.map(async (p) => {
          const r = (await getJson(`${p.api_base}package_search?${new URLSearchParams({ q, rows: String(porPortal) })}`)).result;
          const base = (p.url ?? "").replace(/\/$/, "");
          return (r.results ?? []).map((d) => ({
            portal: p.id, name: d.name, titulo: d.title, organizacao: d.organization?.title ?? null,
            formatos: [...new Set((d.resources ?? []).map((x) => String(x.format || "").toUpperCase()).filter(Boolean))],
            datastore: (d.resources ?? []).some((x) => x.datastore_active), licenca: d.license_title ?? null,
            atualizado_em: d.metadata_modified, url: `${base}/dataset/${d.name}`,
          }));
        }),
      );
      const datasets = respostas.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).slice(0, limite);
      const falhas = respostas
        .map((r, k) => (r.status === "rejected" ? { portal: alvos[k].id, erro: String(r.reason?.message ?? r.reason) } : null))
        .filter(Boolean);
      return {
        total: datasets.length, datasets, portais_consultados: alvos.map((p) => p.id), falhas, coletado_em: agora(),
        limitacoes: "Busca ao vivo; portais lentos ou fora do ar aparecem em falhas. Ausência de resultado não prova ausência de dado.",
      };
    },

    async descrever_dataset_ckan(a) {
      const p = portalCkan(a.portal);
      const id = String(a.dataset ?? "").trim();
      if (!id) throw new ErroFerramenta("Informe o dataset.");
      const url = `${p.api_base}package_show?${new URLSearchParams({ id })}`;
      const d = (await getJson(url)).result;
      return {
        portal: p.id, name: d.name, titulo: d.title, descricao: String(d.notes ?? "").slice(0, 2000),
        organizacao: d.organization?.title ?? null, licenca: d.license_title ?? null, atualizado_em: d.metadata_modified,
        tags: (d.tags ?? []).map((x) => x.name),
        recursos: (d.resources ?? []).slice(0, 50).map((r) => ({
          resource_id: r.id, nome: r.name, formato: r.format, url: r.url, atualizado_em: r.last_modified ?? r.created, datastore: Boolean(r.datastore_active),
        })),
        fonte: p.nome, url, coletado_em: agora(),
      };
    },

    async ler_amostra(a) {
      const limite = Math.min(Math.max(Number(a.limite) || 20, 1), 100);
      if (a.item_id) {
        const i = cat.porId.get(String(a.item_id));
        if (!i) throw new ErroFerramenta("item_id não está no catálogo. Use buscar_catalogo.");
        if (i.formato !== "csv") {
          return { modo: "link", formato: i.formato, url_arquivo: i.url, limitacoes: "Só leio amostra de CSV. Para este formato, passe o link ao usuário." };
        }
        return amostraCsv(String(i.url), limite);
      }
      const p = portalCkan(a.portal);
      const rid = String(a.resource_id ?? "").trim();
      if (!rid) throw new ErroFerramenta("Informe item_id, ou portal e resource_id (veja descrever_dataset_ckan).");
      const rec = (await getJson(`${p.api_base}resource_show?${new URLSearchParams({ id: rid })}`)).result;
      if (rec.datastore_active) {
        const params = { resource_id: rid, limit: String(limite) };
        if (typeof a.q === "string" && a.q.trim()) params.q = a.q.trim();
        const url = `${p.api_base}datastore_search?${new URLSearchParams(params)}`;
        const r = (await getJson(url)).result;
        return { modo: "datastore", total: r.total, campos: (r.fields ?? []).map((f) => ({ nome: f.id, tipo: f.type })), linhas: r.records, fonte: p.nome, url, coletado_em: agora() };
      }
      const urlArq = String(rec.url ?? "");
      const formato = String(rec.format ?? "").toUpperCase();
      if (!(formato === "CSV" || /\.csv($|\?)/i.test(urlArq))) {
        return { modo: "link", formato, url_arquivo: urlArq, coletado_em: agora(), limitacoes: "Recurso sem datastore e fora do formato CSV: baixe pelo link para analisar." };
      }
      return amostraCsv(urlArq, limite);
    },
  };

  return handlers;
}
