# Como atualizar o catálogo

Tudo é arquivo no repositório e entra por PR. Depois de qualquer mudança:

```bash
python scripts/catalog.py validar
python scripts/catalog.py mapa       # regenera docs/CATALOGO_FONTES_SC.md
python scripts/catalog.py exportar   # regenera catalogo.json
node scripts/gerar-catalogo.mjs      # regenera lib/catalogo/dados.ts (lido pelo servidor MCP e pela página)
python -m unittest discover -s tests
```

## Nova fonte

Crie `catalog/fontes/<id>.json` (o nome do arquivo é o id: minúsculas, dígitos e hífen). Campos obrigatórios: `id`, `nome`, `nivel` (municipal, estadual, federal), `mantenedor`, `tipo` (ckan, rest, arquivo, a_definir), `url`, `api_base`, `autenticacao`, `ao_vivo`, `temas`, `chaves`, `licenca`, `verificacao`. Para manter a ordem do mapa, acrescente o id em `ordem` no `catalog/meta.json` (fontes fora da lista vão para o fim, em ordem alfabética).

## Fonte de uma prefeitura

Cada prefeitura com dados conferidos ganha a própria fonte, `catalog/fontes/prefeitura-<nome>.json` (ex.: `prefeitura-joinville`), com `nivel: "municipal"`, `tipo: "arquivo"` e o campo `municipio`:

```json
"municipio": { "codigo_ibge": "4209102", "nome": "Joinville", "uf": "SC" }
```

O código IBGE (7 dígitos) é conferido na API de localidades do IBGE. Todo recurso da fonte leva o mesmo código em `codigo_ibge` (o `validar` cobra isso). O nome entra na lista de municípios do `catalogo.json`, então o filtro `municipio: "Joinville"` do MCP funciona mesmo antes da varredura rodar. Link que já é recurso curado não aparece de novo como "descoberto" da varredura.

Use `municipios-portais-proprios` só para recurso solto de prefeitura que ainda não tem fonte própria.

## Novo recurso (dado sem API)

Um recurso diz **onde está uma resposta**. Vai na lista `recursos` da fonte que publica o dado (para prefeituras sem fonte própria, use `municipios-portais-proprios`).

```json
{
  "id": "frota-abastecimento",
  "titulo": "Abastecimento da frota municipal (planilha mensal)",
  "url": "https://www.exemplo.sc.gov.br/transparencia/frota.xlsx",
  "formato": "xlsx",
  "perguntas": ["Quanto a prefeitura gastou com combustível por mês?", "Quais veículos mais abastecem?"],
  "descricao": "Uma aba por mês; colunas placa, data, litros, valor.",
  "periodo": { "inicio": "2023-01", "fim": "2025-12", "notas": "atualizado até o dia 10 do mês seguinte" },
  "codigo_ibge": ["4211900"],
  "cobertura": "Prefeitura de Palhoça, administração direta",
  "atualizacao": "mensal",
  "como_extrair": "Baixar o xlsx; cabeçalho na linha 3; valores com vírgula decimal.",
  "chaves": ["codigo_ibge_municipio"],
  "licenca": "não declarada",
  "temas": ["frota", "combustível"],
  "verificacao": { "data": "2026-12-25", "metodo": "arquivo aberto e conferido", "status": "verificado" }
}
```

Obrigatórios: `id`, `titulo`, `url` (https), `formato` (csv, xls, xlsx, ods, json, xml, pdf, zip, html, txt, shp, outro), `perguntas` (ao menos uma) e `verificacao`.

Regras do projeto valem aqui também: não marcar `verificado` sem abrir o arquivo; o que não foi conferido fica `a_validar`; não inventar links, números ou licenças; CPF nunca é chave de junção.

## Campos opcionais (fontes e recursos)

Só preencha o que foi conferido; o que faltar fica como "não informado". Os nomes seguem a ideia do DCAT.

| Campo | O que é | DCAT |
|---|---|---|
| `descricao` | Texto curto (fontes sem ele recebem um resumo dos temas) | `dct:description` |
| `publicador` | Quem publica, se diferente do mantenedor | `dct:publisher` |
| `palavras_chave` | Lista de termos | `dcat:keyword` |
| `categorias` | Lista de ids de `categorias` em `meta.json`; sem isso, saem dos temas | |
| `periodo` | `{inicio, fim, notas}` | `dct:temporal` |
| `frequencia` (nos recursos, `atualizacao`) | De quanto em quanto tempo muda | `dct:accrualPeriodicity` |
| `atualizado_em` | Última atualização vista na origem (AAAA-MM-DD) | `dct:modified` |
| `descoberto_em` | Quando o item foi achado (AAAA-MM-DD) | |
| `metodologia`, `limitacoes` | Textos | |
| `dicionario` | Lista de `{campo, tipo, descricao}` | |
| `relacoes` | Lista de `{com: id de fonte, tipo}` | |

`verificacao.status`: `verificado`, `parcial`, `a_validar` ou `indisponivel`. Achado automático entra como `descoberto`.

O `meta.json` tem `categorias` (nome e termos de cada uma) e `municipios` (códigos IBGE já conferidos, para reconhecer o nome numa pergunta).

## Achados da varredura

Os arquivos em `catalog/varredura/` são escritos pela varredura automática ([VARREDURA.md](VARREDURA.md)). Não edite à mão, com três exceções:

- `catalog/varredura/<uf>/portais.json`: corrige o portal de um município, `{"4205407": "https://www.pmf.sc.gov.br/"}`.
- `catalog/varredura/<uf>/excluir.json`: lista de hosts que pediram para não ser varridos, `["www.exemplo.sc.gov.br"]`.
- Promover um achado bom a recurso curado: copie o link para `recursos` da fonte, com `perguntas` e `verificacao`.
