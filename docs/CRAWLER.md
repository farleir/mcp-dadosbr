# Crawler de fontes

`scripts/crawler.py` parte das sementes (`catalog/crawler/sementes.json` e todos os endereços já curados no catálogo), segue os links que têm cara de fonte (TED, transparência, fundação de apoio, dados abertos, planilhas, convênios, emendas) e descobre sites novos. Grava **só metadados** em `catalog/crawler/achados/<site>.json`; o `catalog.py exportar` leva os 60 mais relevantes de cada site para o MCP como `descoberto` (não validado).

## Como rodar

- **Colab (hoje):** abra `notebooks/crawler.ipynb` e use *Executar tudo*. Não faz perguntas, grava zip parcial a cada 30 min e baixa `crawler-resultado.zip` no fim. Para entrar no catálogo: `python scripts/importar_resultado.py crawler-resultado.zip` (vale também para o `grafo-resultado.zip`) e PR.
- **Local:** `python scripts/crawler.py --horas 2`.
- **Actions:** `.github/workflows/crawler.yml`, 4 vezes por dia, **só com o repositório público**.

Cada execução continua de `estado.json`. Página vista há mais de 30 dias volta para a fila e é pedida com `If-None-Match` / `If-Modified-Since`. No Colab a máquina é apagada depois do uso, então o notebook leva o estado do catálogo embutido e soma, se houver, os zips de resultado que estiverem em `/content`. `--continuar-de <pasta|zip>` faz o mesmo na linha de comando.

Na busca, os achados do crawler são pontuados à parte e valem metade: não passam à frente do que foi conferido.

## Limites e boas práticas

- robots.txt (inclusive `Crawl-delay`), uma requisição por vez, pausa de 1,5 s por site, 60 páginas por site e profundidade 4 por execução.
- 429, erro 5xx ou queda de rede: até 3 tentativas com espera (`Retry-After` quando vier). Três falhas seguidas suspendem o site até a próxima execução.
- O que faltou fica em `relatorio.md`, por motivo.
- Sites novos: `.gov.br`, `.edu.br`, `*.conveniar.com.br`, universidades `uf*.br` / `if*.br` e, com link claro de fundação, `.org.br`. Para tirar um site, use `excluir_hosts`.
- Não baixa arquivos de dados. CPF e e-mail em título de link são omitidos; link com CPF no endereço não entra.
- Página montada só com JavaScript não mostra os links ao crawler.

## Totais de portais Conveniar

`scripts/coletar_conveniar.py --ano 2024 --projeto 167` percorre os pagamentos de um projeto num portal Conveniar (padrão: Fundepes) e grava em `saida/` **só totais**: valor pago lido, quantidade de pagamentos, bolsas, bolsistas e datas, por grupo e tipo. Nomes e documentos são usados só em memória, para contar pessoas diferentes. Se algo faltar, o resultado sai com `completo: false` e a lista do que faltou. Rodou contra o portal real em 29/12/2026 (projeto 167, leitura completa); os totais ficam em `catalog/totais/`.
