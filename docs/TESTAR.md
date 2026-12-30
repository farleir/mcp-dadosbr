# Como testar este fork

## 1. O portal (navegador)

Abra <https://mcp.ifsc.forum> e entre pelo Cloudflare Access.

1. Na caixa do topo, pergunte "Quais TEDs a UFSC recebeu?" ou "Quanto Joinville gastou com saúde?".
2. No catálogo, marque as fontes e use "Pesquisar com minha IA".
3. Na página inicial, escolha um prompt pronto e copie.
4. Em **Créditos**, confira a atribuição ao projeto original e a licença.

## 2. O MCP na sua máquina (Claude Code ou Claude Desktop)

O Access impede que clientes de IA conectem no `/mcp` do domínio. Para testar as ferramentas, rode localmente (Node 22.12 ou mais novo):

```bash
git clone https://github.com/farleir/mcp-dadosbr
cd mcp-dadosbr
npm ci && npm run build
claude mcp add dadosbr-fork -- node "$PWD/build/lib/adapters/cli.js"
```

No Claude Desktop, em `claude_desktop_config.json`:

```json
{ "mcpServers": { "dadosbr-fork": { "command": "node", "args": ["/caminho/mcp-dadosbr/build/lib/adapters/cli.js"] } } }
```

Depois pergunte: "use o buscar_teds para somar os TEDs da UFSC em 2025".

## 3. Os testes automáticos

```bash
python scripts/catalog.py validar
python -m unittest discover -s tests
npm test
```

## 4. Publicar

O Cloudflare Workers Builds compila, roda os testes e publica em `mcp.ifsc.forum` a cada push na `main` (configuração no `wrangler.toml`). O domínio só pode receber publicação com o aplicativo do Access criado.

## 5. Varredura de mais cidades (GitHub Actions)

Em um fork os workflows vêm desligados. Ligue em **Actions**, marque **Settings > Actions > General > Allow GitHub Actions to create and approve pull requests** e rode "Varredura de portais de prefeituras" (Run workflow). Ela também roda sozinha a cada 6 horas e abre um PR para você revisar. O "Crawler de fontes de dados" só roda por comando.
