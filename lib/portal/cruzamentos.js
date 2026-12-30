// Cruzamentos entre fontes por chave de junção comum. Usado pela ferramenta sugerir_cruzamentos e pelas fichas do site.
export const IDEIAS = {
  codigo_ibge_municipio:
    "comparar ou somar indicadores por município (ex.: gasto do SICONFI por habitante do IBGE, contratos do PNCP por município, atos do DOM/SC por cidade)",
  codigo_ibge_uf: "contextualizar séries estaduais (ex.: deflacionar valores pelo IPCA do BCB)",
  cnpj: "seguir um órgão ou fornecedor entre fontes (ex.: contratos no PNCP x sanções no Portal da Transparência x menções no DOM/SC)",
};

export function cruzamentosDe(fontes, f) {
  return fontes
    .filter((o) => o.id !== f.id)
    .map((o) => ({ o, comuns: (o.chaves ?? []).filter((k) => (f.chaves ?? []).includes(k)) }))
    .filter((x) => x.comuns.length)
    .map(({ o, comuns }) => ({
      com: o.id, nome: o.nome, nivel: o.nivel, por: comuns,
      ideias: comuns.map((k) => IDEIAS[k]).filter(Boolean),
      status_da_outra_fonte: o.verificacao?.status,
    }));
}
