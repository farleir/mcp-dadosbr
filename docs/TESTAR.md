# Como testar este fork

## 1. A página (navegador)

Abra <https://mcp.ifsc.forum> e entre pelo Cloudflare Access. Perguntas para testar:

- Quanto o projeto Pé-de-Meia pagou em bolsas?
- Onde vejo a prestação de contas de Balneário Camboriú?
- Quais TEDs a UFSC recebeu?
- Quanto Joinville gastou com saúde?

Confira se a primeira fonte é a esperada, abra o link e use "Copiar prompt" na sua IA.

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

Depois pergunte: "use o catalogo_buscar para achar onde estão os TEDs da UFSC".

## 3. Os testes automáticos

```bash
python scripts/catalog.py validar
python -m unittest discover -s tests
npm test
```

## 4. Publicar

O Cloudflare Workers Builds compila, roda os testes e publica em `mcp.ifsc.forum` a cada push no branch `feat/bases-sem-api` (configuração no `wrangler.toml`). Depois do merge, o gatilho passa para a `main`. O domínio só pode receber publicação com o aplicativo do Access criado.

## 5. Varredura de mais cidades (GitHub Actions)

Em um fork os workflows vêm desligados. Ligue em **Actions**, marque **Settings > Actions > General > Allow GitHub Actions to create and approve pull requests** e rode "Varredura de portais de prefeituras" (Run workflow). Depois do merge na `main`, ela também roda sozinha a cada 6 horas e abre um PR para você revisar.
