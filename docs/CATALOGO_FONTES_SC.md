# Mapa de fontes de dados públicos de SC

> Gerado por `python scripts/catalog.py mapa` a partir de `catalog/fontes/`. Não edite à mão.

Atualizado em 2026-12-29. Escopo: Santa Catarina: municipal, estadual e federal com recorte SC; TEDs e fundações de apoio de universidades federais também de fora de SC (começando por Alagoas).

Status: **verificado** (testado ao vivo ou já usado em produção), **parcial** (página oficial lida, API não testada), **a_validar** (conhecida ou citada, falta conferir).

## Estadual

| Fonte | Tipo | API ao vivo | Auth | Chaves | Licença | Status |
|---|---|---|---|---|---|---|
| [Portal de Dados Abertos do Estado de Santa Catarina](https://dados.sc.gov.br) | ckan | sim | nenhuma para leitura | cnpj | não declarada no catálogo do APIs.io; conferir por dataset | parcial |
| [TCE-SC: APIs de dados abertos](https://www.tcesc.tc.br/apis-dados-abertos) | rest | sim | não informada | codigo_ibge_municipio, cnpj | não informada | parcial |
| [TCE-SC: Portal Transparência (dados abertos)](https://transparencia.tcesc.tc.br/) | a_definir | ? | a validar | codigo_ibge_municipio, cnpj | a validar | a_validar |
| [Portal da Transparência do Poder Executivo de SC](https://www.transparencia.sc.gov.br) | a_definir | ? | a validar | cnpj | a validar | a_validar |
| [SEF/SC: api-portal (documentos)](https://www.sef.sc.gov.br/api-portal/) | a_definir | ? | a validar | codigo_ibge_municipio | a validar | a_validar |
| [ALESC: dados legislativos](https://portalelegis.alesc.sc.gov.br) | a_definir | ? | a validar | - | a validar | a_validar |

- **sc-dados-abertos:** CKAN 2.8.3 (versão antiga), cerca de 112 datasets segundo o APIs.io (out/2026). O robots.txt bloqueou /api/3/action/status_show para o fetcher usado; tratar como restrição de robôs e confirmar com a CGE-SC antes de consultar em volume.
- **tcesc-apis:** Só dois endpoints publicados. Dados de despesas e licitações municipais ficam no Portal Transparência do TCE (transparencia.tcesc.tc.br, seção Dados abertos), ainda não mapeado. O mcp-brasil já cobre esses dois endpoints.
- **tcesc-transparencia:** Prioridade alta: é a fonte mais rica sobre gasto dos 295 municípios.
- **sc-transparencia:** Verificar se há API ou só exportação CSV.
- **sef-sc-api-portal:** O caminho api-portal/Documento/Ver sugere um serviço de documentos, não necessariamente API de dados.

## Municipal

| Fonte | Tipo | API ao vivo | Auth | Chaves | Licença | Status |
|---|---|---|---|---|---|---|
| [CIGA Dados (Consórcio de Informática na Gestão Pública Municipal)](https://dados.ciga.sc.gov.br) | ckan | sim | nenhuma para leitura (presumida, padrão CKAN) | codigo_ibge_municipio, cnpj | nenhuma declarada ("No License Provided") no recurso consultado | parcial |
| Portais municipais próprios (Florianópolis, Joinville, Blumenau e outros) | a_definir | ? | a validar | codigo_ibge_municipio | a validar | a_validar |
| [Prefeitura de Joinville: Joinville Cidade em Dados](https://www.joinville.sc.gov.br/) | arquivo | não (lote) | nenhuma | codigo_ibge_municipio | aviso no próprio caderno: reprodução permitida com crédito ("SDE: Joinville Cidade em Dados 2025" + fonte de cada elemento); uso comercial proibido | parcial |
| [Prefeitura de Blumenau: arquivos de orçamento (Secretaria de Gestão Governamental)](https://servicos.blumenau.sc.gov.br/) | arquivo | não (lote) | nenhuma | codigo_ibge_municipio | não declarada | a_validar |
| [Prefeitura de Chapecó: documentos e mapas publicados no site](https://chapeco.sc.gov.br/) | arquivo | não (lote) | nenhuma | codigo_ibge_municipio | não declarada | parcial |
| [Prefeitura de Balneário Camboriú: Controladoria Geral do Município](https://controladoria.bc.sc.gov.br/) | arquivo | não (lote) | nenhuma | codigo_ibge_municipio | não declarada | parcial |
| [Querido Diário (Open Knowledge Brasil)](https://queridodiario.ok.org.br) | rest | sim | nenhuma | codigo_ibge_municipio | a validar | a_validar |

- **ciga-dados:** CKAN 2.9.2, 598 datasets, 4 organizações (ex.: CINCATARINA). Publicações do DOM/SC em ZIP por janela de horário (ex.: 05/01/2026 12:00 a 15:59, 373 publicações). Sem DataStore visível: o MCP precisa baixar e indexar o ZIP. Licença ausente é risco para revenda.
- **municipios-portais-proprios:** Nenhum CKAN municipal próprio localizado nas buscas. A maioria publica via sistemas de transparência de fornecedores (sem API padrão). CIGA e TCE-SC são o atalho para cobrir os 295 municípios.
- **prefeitura-joinville:** Caderno anual publicado em PDF desde 2010/2011, dividido em capítulos desde 2018. Página da série atualizada em 19/12/2025; capítulo Desenvolvimento Social da edição 2025 substituído em 25/05/2026. Tabelas dentro do PDF: precisam de extração (sem CSV).
- **prefeitura-blumenau:** O host servicos.blumenau.sc.gov.br não respondeu ao navegador em 26/12/2026 (tempo esgotado). Conferir numa máquina no Brasil.
- **prefeitura-chapeco:** A página inicial também aponta um Observatório de Dados em Power BI, boletins epidemiológicos de dengue e influenza em pastas do Google Drive e o portal de transparência terceirizado (e-Pública). Esses não foram abertos e ficam para o próximo lote.
- **prefeitura-balneario-camboriu:** O site da Controladoria publica em wp-content/uploads relatórios de prestação de contas do prefeito (as buscas mostram arquivos de exercícios entre 2017 e 2023). A página inicial esconde o menu; os links vêm das buscas.
- **querido-diario:** Conferir se cobre o DOM/SC. Se não, o CIGA Dados é a fonte primária dos diários municipais de SC.

Recursos curados (dados sem API):

- **prefeitura-joinville/cidade-em-dados-serie** (html, verificado): [Joinville Cidade em Dados: todas as edições (2010/2011 a 2025)](https://www.joinville.sc.gov.br/publicacoes/joinville-cidade-em-dados/)
- **prefeitura-joinville/cidade-em-dados-2025-ambiente-construido** (pdf, parcial): [Joinville Cidade em Dados 2025: Ambiente Construído (território, mobilidade, infraestrutura, patrimônio)](https://www.joinville.sc.gov.br/wp-content/uploads/2025/12/Joinville-Cidade-em-Dados-2025-Ambiente-Construido.pdf)
- **prefeitura-joinville/cidade-em-dados-2025-ambiente-natural** (pdf, verificado): [Joinville Cidade em Dados 2025: Ambiente Natural (clima e unidades de conservação)](https://www.joinville.sc.gov.br/wp-content/uploads/2025/12/Joinville-Cidade-em-Dados-2025-–-Ambiente-Natural.pdf)
- **prefeitura-joinville/cidade-em-dados-2025-desenvolvimento-economico** (pdf, parcial): [Joinville Cidade em Dados 2025: Desenvolvimento Econômico (PIB, emprego, renda, empresas)](https://www.joinville.sc.gov.br/wp-content/uploads/2025/12/Joinville-Cidade-em-Dados-2025-–-Desenvolvimento-Economico.pdf)
- **prefeitura-joinville/cidade-em-dados-2025-desenvolvimento-social** (pdf, verificado): [Joinville Cidade em Dados 2025: Desenvolvimento Social (assistência, cultura, educação, esporte, saúde, segurança)](https://www.joinville.sc.gov.br/wp-content/uploads/2026/05/Joinville-Cidade-em-Dados-2025-Desenvolvimento-Social.pdf)
- **prefeitura-joinville/cidade-em-dados-2025-gestao-institucional** (pdf, verificado): [Joinville Cidade em Dados 2025: Gestão Institucional (eleições, servidores, receitas e despesas)](https://www.joinville.sc.gov.br/wp-content/uploads/2025/12/Joinville-Cidade-em-Dados-2025-–-Gestao-Institucional.pdf)
- **prefeitura-blumenau/loa-2025-audiencia** (pdf, a_validar): [LOA 2025 de Blumenau: apresentação da audiência pública (receita e despesa estimadas)](https://servicos.blumenau.sc.gov.br/downloads/segg/LOA2025.pdf)
- **prefeitura-chapeco/mapas-de-bairros** (pdf, parcial): [Mapas dos bairros de Chapecó (um PDF por bairro, mais o mapa geral)](https://web.chapeco.sc.gov.br/documentos/Bairros/)
- **prefeitura-balneario-camboriu/prestacao-contas-prefeito-2023** (pdf, verificado): [Prestação de Contas do Prefeito de Balneário Camboriú, exercício 2023 (relatório do TCE-SC)](https://controladoria.bc.sc.gov.br/wp-content/uploads/2025/02/Prestacao_de_Contas_de_Prefeito_2023.pdf)

## Federal

| Fonte | Tipo | API ao vivo | Auth | Chaves | Licença | Status |
|---|---|---|---|---|---|---|
| [Transferegov: API de dados abertos de TEDs](https://api-publica.transferegov.gestao.gov.br/ted/docs) | rest | sim | nenhuma | - | não declarada | verificado |
| [UFSC: TEDs e contratos com fundações de apoio](https://projetos.ufsc.br/) | arquivo | não (lote) | nenhuma | - | não declarada | verificado |
| [Ufal: transparência de TEDs, emendas e programas](https://ufal.br/transparencia) | arquivo | não (lote) | nenhuma | - | não declarada | verificado |
| [Fundepes (Alagoas): portal de transparência de projetos](https://fundepes.conveniar.com.br/portaltransparencia/Default.aspx) | arquivo | não (lote) | nenhuma | - | não declarada | verificado |
| [IBGE: API de serviço de dados (localidades, agregados/SIDRA)](https://servicodados.ibge.gov.br/api/docs) | rest | sim | nenhuma | codigo_ibge_municipio, codigo_ibge_uf | dados públicos do IBGE | a_validar |
| [Tesouro Nacional: API do SICONFI (RREO, RGF, DCA)](https://apidatalake.tesouro.gov.br/docs/siconfi/) | rest | sim | nenhuma | codigo_ibge_municipio, codigo_ibge_uf | dados abertos do Tesouro | a_validar |
| [PNCP: API de Consulta](https://pncp.gov.br/api/consulta/swagger-ui/index.html) | rest | sim | nenhuma | cnpj, codigo_ibge_municipio | dados abertos | verificado |
| [Compras.gov.br: API de Dados Abertos](https://dadosabertos.compras.gov.br/swagger-ui/index.html) | rest | sim | nenhuma | cnpj | dados abertos | parcial |
| [Portal Brasileiro de Dados Abertos (dados.gov.br)](https://dados.gov.br/swagger-ui/index.html) | rest | sim | a validar (o catálogo Conecta não informa) | - | varia por dataset | parcial |
| [Portal da Transparência do Governo Federal: API](https://portaldatransparencia.gov.br/api-de-dados) | rest | sim | chave gratuita (cabeçalho chave-api-dados), a confirmar | codigo_ibge_municipio, cnpj | dados abertos | a_validar |
| [Câmara dos Deputados: Dados Abertos v2](https://dadosabertos.camara.leg.br/swagger/api.html) | rest | sim | nenhuma | cnpj | dados abertos | a_validar |
| [TSE: Portal de Dados Abertos](https://dadosabertos.tse.jus.br) | ckan | não (lote) | nenhuma | codigo_ibge_municipio, cnpj | dados abertos | a_validar |
| [Banco Central: SGS e portal de dados abertos](https://dadosabertos.bcb.gov.br) | rest | sim | nenhuma | codigo_ibge_uf | dados abertos | a_validar |
| [OpenDataSUS](https://opendatasus.saude.gov.br) | ckan | não (lote) | nenhuma | codigo_ibge_municipio | dados abertos | a_validar |

- **transferegov-ted:** API aberta, sem chave. Cobre os TEDs do módulo TED do Transferegov; um TED do SIMEC (13914, FNDE/Ufal) não apareceu na consulta por valor.
- **fundepes-transparencia:** Lista pagamentos nominais (bolsas, pessoas físicas e jurídicas): o catálogo guarda só o link. O catálogo traz só totais, sem nomes.
- **ibge-servicodados:** Base da lista mestre dos 295 municípios de SC (mesma ideia do coletor do turismo.sc).
- **siconfi:** Melhor fonte padronizada de finanças dos 295 municípios.
- **pncp:** Hoje o coletor filtra esfera federal; para SC, filtrar por UF/município do órgão (inclui municípios e estado).
- **compras-gov:** Recorte SC: unidades federais sediadas em SC (UFSC, IFSC, IFC, UFFS etc.).
- **dados-gov-br:** API REST própria com Swagger; não é a Action API do CKAN padrão.
- **portal-transparencia-federal:** Chave seria segredo do Worker (nunca no repo). Sanções CEIS/CNEP cruzadas com fornecedores do PNCP em SC é caso de uso forte.
- **camara-deputados:** Filtro siglaUf=SC.
- **tse-dados:** Arquivos em lote (CSV/ZIP): ingestão prévia, não consulta ao vivo. Código de município do TSE difere do IBGE: precisa de tabela de equivalência.
- **bcb-sgs:** Útil para deflacionar valores de contratos e despesas.
- **opendatasus:** Código de município do SUS tem 6 dígitos (IBGE sem dígito verificador).

Recursos curados (dados sem API):

- **transferegov-ted/planos-acao-ufal** (json, verificado): [TEDs recebidos pela UFAL no Transferegov (planos de ação, com valor e vigência)](https://api-publica.transferegov.gestao.gov.br/ted/planos-acao?sigla_unidade_descentralizada=UFAL&tamanho_da_pagina=1000)
- **transferegov-ted/planos-acao-ufsc** (json, verificado): [TEDs recebidos pela UFSC no Transferegov (planos de ação, com valor e vigência)](https://api-publica.transferegov.gestao.gov.br/ted/planos-acao?sigla_unidade_descentralizada=UFSC&tamanho_da_pagina=1000)
- **transferegov-ted/planos-acao-uffs** (json, verificado): [TEDs recebidos pela UFFS no Transferegov (planos de ação, com valor e vigência)](https://api-publica.transferegov.gestao.gov.br/ted/planos-acao?sigla_unidade_descentralizada=UFFS&tamanho_da_pagina=1000)
- **ufsc-transparencia/ted-2019** (html, verificado): [UFSC: TEDs firmados em 2019, com valor, vigência e documentos assinados](https://contratos.ufsc.br/termos-de-execucao-descentralizada/ted-2019/)
- **ufsc-transparencia/contratos-feesc** (html, verificado): [UFSC: contratos fundacionais com a FEESC, por ano](https://projetos.ufsc.br/transparencia/contratos-fundacionais/feesc/)
- **ufsc-transparencia/fapeu-transparencia** (html, parcial): [FAPEU: portal de transparência (projetos e dados institucionais)](https://fapeu.org.br/projetostransparencia)
- **ufal-transparencia/teds-emendas-programas-xlsx** (xlsx, verificado): [Ufal: planilha de projetos de TED, emendas e programas (XLSX)](https://ufal.br/transparencia/parcerias/anexos-programas-e-projetos/ted/documentos/projetos-teds-e-programas.xlsx)
- **ufal-transparencia/painel-de-teds** (html, verificado): [Ufal: painel de TEDs, emendas e programas](https://ufal.br/transparencia/parcerias/termo-de-execucao-descentralizada/painel-de-teds)
- **fundepes-transparencia/projetos-por-ano** (html, verificado): [Fundepes: projetos por ano de início, com valor aprovado, financiador e vigência](https://fundepes.conveniar.com.br/portaltransparencia/Default.aspx?txtNomeProjeto=&txtNomePessoaResponsavel=&txtNomePessoaFinanciador=&txtDataAssinatura=2024&ddlCodStatusConvenio=-1&ddlFiltroTipoProjeto=0&ddlFiltroCategoriaProjeto=0&ddlFiltroInstrumentoJuridico=0&ddlFiltroEmendaParlamentar=Todos&pagina=projetos)
- **fundepes-transparencia/totais-projeto-167** (html, verificado): [Pé-de-Meia na Fundepes (projeto 167, TED 13914): aprovado, pago e bolsas](https://fundepes.conveniar.com.br/portaltransparencia/Default.aspx)

## Chaves de junção

- `codigo_ibge_municipio`: 7 dígitos; SC começa com 42. Chave mestra para cruzar fontes municipais.
- `codigo_ibge_uf`: 42 = Santa Catarina
- `cnpj`: Órgãos, fornecedores e entidades. Normalizar só dígitos (14).
- `cpf`: Dado pessoal. Não usar como chave de cruzamento no MCP (LGPD).
