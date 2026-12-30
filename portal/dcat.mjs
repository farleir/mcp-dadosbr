// O catálogo no vocabulário DCAT (W3C), para quem agrega catálogos. Só o que o registro informa.
const limpar = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && !v.length)));

export function dcat(registros, catalogo, site) {
  const item = (r, tipo) =>
    limpar({
      "@type": tipo,
      "@id": `${site}${r.pagina}`,
      "dct:identifier": r.id,
      "dct:title": r.titulo,
      "dct:description": r.descricao,
      "dct:publisher": r.instituicao ? { "@type": "foaf:Agent", "foaf:name": r.instituicao } : null,
      "dcat:keyword": [...r.temas, ...r.palavras_chave],
      "dct:spatial": r.abrangencia,
      "dct:temporal": r.periodo?.inicio || r.periodo?.fim
        ? limpar({ "@type": "dct:PeriodOfTime", "dcat:startDate": r.periodo.inicio ?? null, "dcat:endDate": r.periodo.fim ?? null })
        : null,
      "dct:accrualPeriodicity": r.frequencia,
      "dct:modified": r.atualizado_em,
      "dct:license": r.licenca,
      "dcat:landingPage": r.url ? { "@id": r.url } : null,
    });
  return {
    "@context": {
      dcat: "http://www.w3.org/ns/dcat#",
      dct: "http://purl.org/dc/terms/",
      foaf: "http://xmlns.com/foaf/0.1/",
    },
    "@type": "dcat:Catalog",
    "@id": `${site}/dcat.jsonld`,
    "dct:title": "MCP DadosBR: catálogo de dados públicos",
    "dct:modified": catalogo.atualizado_em,
    "dct:language": "pt-BR",
    "dcat:dataset": registros.filter((r) => r.tipo !== "fonte" && r.url).map((r) => ({
      ...item(r, "dcat:Dataset"),
      "dcat:distribution": [limpar({ "@type": "dcat:Distribution", "dcat:accessURL": { "@id": r.url }, "dct:format": r.formatos[0] ?? null })],
    })),
    "dcat:service": registros.filter((r) => r.tipo === "fonte" && r.api_base).map((r) => ({
      ...item(r, "dcat:DataService"),
      "dcat:endpointURL": { "@id": r.api_base },
    })),
  };
}
