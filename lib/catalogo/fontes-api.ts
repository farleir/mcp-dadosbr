/**
 * Fontes com API que este servidor já consulta. Entram na mesma busca das fontes sem API,
 * para a página e a ferramenta catalogo_buscar dizerem onde perguntar.
 */
export interface FonteApi {
  ferramenta: string;
  titulo: string;
  url: string;
  descricao: string;
  perguntas: string[];
  temas: string[];
  exigeChave?: boolean;
}

export const FONTES_API: FonteApi[] = [
  {
    ferramenta: "cnpj_lookup",
    titulo: "Cadastro de empresa por CNPJ",
    url: "https://opencnpj.org/",
    descricao: "Situação cadastral, atividade econômica e endereço de uma empresa.",
    perguntas: ["Qual a situação cadastral da empresa com este CNPJ?"],
    temas: ["cnpj", "empresa", "cadastro", "fornecedor"],
  },
  {
    ferramenta: "cep_lookup",
    titulo: "Endereço por CEP",
    url: "https://opencep.com/",
    descricao: "Rua, bairro, município e UF de um CEP.",
    perguntas: ["Qual o endereço deste CEP?"],
    temas: ["cep", "endereço", "rua", "bairro"],
  },
  {
    ferramenta: "ibge_localidades",
    titulo: "IBGE: municípios, estados e códigos",
    url: "https://servicodados.ibge.gov.br/api/v1/localidades",
    descricao: "Regiões, estados, municípios e seus códigos oficiais.",
    perguntas: ["Qual o código IBGE deste município?", "Quais são os municípios do estado?"],
    temas: ["ibge", "código", "região", "território"],
  },
  {
    ferramenta: "ibge_indicadores",
    titulo: "IBGE: população e PIB por município ou estado",
    url: "https://servicodados.ibge.gov.br/api/v3/agregados",
    descricao: "População estimada, PIB e PIB por habitante.",
    perguntas: ["Qual a população do município?", "Qual o PIB per capita?"],
    temas: ["população", "habitantes", "pib", "economia"],
  },
  {
    ferramenta: "bacen_taxas",
    titulo: "Banco Central: Selic, IPCA e câmbio",
    url: "https://api.bcb.gov.br/dados/serie/bcdata",
    descricao: "Séries oficiais de juros, inflação e câmbio.",
    perguntas: ["Qual a taxa Selic?", "Quanto foi a inflação (IPCA)?", "Qual o valor do dólar?"],
    temas: ["selic", "juros", "inflação", "ipca", "dólar", "euro", "câmbio"],
  },
  {
    ferramenta: "pncp_licitacoes",
    titulo: "PNCP: licitações e editais",
    url: "https://pncp.gov.br/app/editais",
    descricao: "Editais e contratações publicados no Portal Nacional de Contratações Públicas.",
    perguntas: ["Quais licitações estão abertas?", "O que o órgão está comprando?"],
    temas: ["licitação", "edital", "contratação", "compras"],
  },
  {
    ferramenta: "querido_diario",
    titulo: "Querido Diário: diários oficiais de municípios",
    url: "https://api.queridodiario.org.br",
    descricao: "Busca no texto dos diários oficiais municipais.",
    perguntas: ["O que saiu no diário oficial sobre este assunto?", "Há decreto ou nomeação no município?"],
    temas: ["diário oficial", "decreto", "portaria", "nomeação", "lei municipal"],
  },
  {
    ferramenta: "ceis_cnep_lookup",
    titulo: "Portal da Transparência: empresas sancionadas",
    url: "https://portaldatransparencia.gov.br/sancoes",
    descricao: "Cadastros CEIS, CNEP e CEPIM de empresas impedidas ou punidas.",
    perguntas: ["Esta empresa está impedida de contratar com o governo?"],
    temas: ["sanção", "impedida", "inidônea", "ceis", "cnep"],
  },
  {
    ferramenta: "transparencia_lookup",
    titulo: "Portal da Transparência federal: contratos e convênios",
    url: "https://api.portaldatransparencia.gov.br/api-de-dados",
    descricao: "Contratos, licitações e convênios do governo federal.",
    perguntas: ["Quais contratos o governo federal tem com este órgão?"],
    temas: ["transparência", "contrato", "convênio", "federal"],
    exigeChave: true,
  },
  {
    ferramenta: "cnes_saude",
    titulo: "CNES: estabelecimentos de saúde",
    url: "https://apidadosabertos.saude.gov.br/cnes",
    descricao: "Hospitais, postos e clínicas cadastrados no SUS.",
    perguntas: ["Quantas unidades de saúde há no município?"],
    temas: ["saúde", "hospital", "posto de saúde", "sus", "clínica"],
  },
  {
    ferramenta: "datajud_processos",
    titulo: "CNJ DataJud: processos judiciais",
    url: "https://api-publica.datajud.cnj.jus.br",
    descricao: "Metadados de processos nos tribunais.",
    perguntas: ["Qual o andamento deste processo judicial?"],
    temas: ["processo", "justiça", "tribunal", "ação judicial"],
    exigeChave: true,
  },
];
