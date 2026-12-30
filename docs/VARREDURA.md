# Varredura de portais de prefeituras

`scripts/varrer_portais.py` visita os sites das prefeituras atrás de dados sem API (planilhas, CSV, PDFs de relatório, páginas de dados abertos) e grava **só metadados** em `catalog/varredura/<uf>/municipios/<codigo_ibge>.json`. O workflow `.github/workflows/varredura-prefeituras.yml` roda isso em rodízio contínuo e propõe a atualização num PR.

## Quando roda

- Agendado a cada 6 horas, **só com o repositório público** (Actions grátis em runners padrão). Com o repo privado o job é pulado antes de pegar um runner e não gasta minutos.
- Manual: Actions > Varredura de portais de prefeituras > Run workflow (UF, municípios por lote, minutos).
- Local: `python scripts/varrer_portais.py semear --uf SC` e depois `python scripts/varrer_portais.py varrer --uf SC --municipios 5 --minutos 10`.

Com 30 municípios por lote e 4 lotes por dia, SC (295 municípios) é coberto em cerca de 2,5 dias; depois o rodízio recomeça e só relê o que mudou.

## Como funciona

1. **Semente:** a lista de municípios vem da API de localidades do IBGE (`semear`). O portal candidato segue o padrão `<nome>.<uf>.gov.br` (com e sem `www`). Correções vão em `portais.json`.
2. **Portal:** o primeiro candidato que responde e continua num domínio `.gov.br` vira o portal.
3. **Páginas:** visita até 25 páginas por município, do mesmo site, em ordem de pistas (transparência, dados abertos, planilha, relatório, orçamento...).
4. **Arquivos:** links para csv, xls, xlsx, ods, json, xml, zip, shp e PDFs com cara de dado (relatório, balanço, RREO, RGF, LOA...) viram achados. Arquivos do próprio site recebem só `HEAD` (tamanho, data, tipo). Atos administrativos em PDF ficam de fora.
5. **Saída:** o arquivo do município guarda o portal, as páginas visitadas (com ETag e Last-Modified) e até 400 achados. O `catalogo.json` leva os 150 mais relevantes por município; o Worker e a página, os 8 primeiros.

## Boas práticas

- Respeita `robots.txt`, inclusive `Crawl-delay` (site que pede mais de 30 s fica para depois). Link para caminho fechado no robots nem entra no catálogo. Sem robots legível (erro de rede, 401, 403), o site não é varrido.
- Uma requisição por vez, pausa de 1,5 s, limite de páginas e de `HEAD` por município, limite de tempo por execução.
- Requisições condicionais: página que não mudou responde 304 e não é relida.
- Nunca baixa o conteúdo dos arquivos.
- User-agent do projeto (`mcp-dadosbr-varredura/0.1`), com a URL do repositório como contato quando roda no Actions. Sem dados pessoais.
- CPF em texto de link é mascarado. Nenhum nome de pessoa é usado como chave.
- Opt-out: host listado em `excluir.json` não é mais visitado.
- Termos de uso de cada site não são lidos automaticamente. Se um município pedir para sair, inclua em `excluir.json` e apague o arquivo dele.

## Relação com o catálogo curado

- Os achados da varredura entram no `catalogo.json` como `descoberto` (não validado). Quando alguém confere um achado e o promove a recurso numa fonte de prefeitura (`catalog/fontes/prefeitura-<nome>.json`), o mesmo link deixa de aparecer como `descoberto`.
- A semente do IBGE (`municipios.json`) completa a lista de municípios que o MCP usa no filtro por nome; antes dela existir, essa lista vem das fontes de prefeituras.

## Cota gratuita e limites do GitHub

- Repositório público: runners padrão do GitHub Actions não cobram minutos. Privado: o job é pulado pela guarda `!github.event.repository.private` (o evento agendado traz os dados do repositório desde 2022).
- O GitHub desliga workflows agendados de repositório público depois de 60 dias sem atividade no repositório. Fazer merge do PR da varredura de tempos em tempos mantém o repositório ativo; se desligar, reative em Actions.
- Agendamentos só rodam na branch padrão (`main`).
- Os runners do GitHub não rodam necessariamente no Brasil. Em 26/12/2026, `www.pmf.sc.gov.br` e `servicos.blumenau.sc.gov.br` esgotaram o tempo a partir de um navegador na nuvem, então alguns portais podem aparecer como `nao_encontrado` só por isso. Se acontecer com muitos, uma alternativa sem custo é um runner próprio (self-hosted) numa máquina no Brasil; isso é decisão do mantenedor.

## Expandir para o Brasil

Tudo é por UF: `--uf PR` cria `catalog/varredura/pr/`. O workflow aceita a UF no disparo manual; para agendar outra UF, duplique o passo de varredura ou faça uma matriz.

## Limites conhecidos

- O padrão de domínio não acerta todas as prefeituras (ex.: Florianópolis usa `pmf.sc.gov.br`). Os que não forem achados aparecem com `status: nao_encontrado` e as tentativas, para corrigir em `portais.json`.
- Portais de transparência terceirizados (outros domínios) são registrados como link, mas não varridos.
- Página montada só com JavaScript não mostra os links ao coletor.
