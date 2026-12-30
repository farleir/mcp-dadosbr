# Biblioteca de prompts

A página inicial é montada no build a partir de `prompts/biblioteca.json`. Para acrescentar um prompt, edite só esse arquivo e abra um PR.

```json
{
  "id": "meu-prompt",
  "categoria": "descobrir",
  "nome": "Nome curto",
  "descricao": "Uma frase sobre o que ele faz.",
  "exemplo": "Uma pergunta de exemplo, real.",
  "pergunta": "A pergunta com o que a pessoa troca entre [colchetes].",
  "tarefa": ["Passo 1 para a IA.", "Passo 2."],
  "resultado": "O formato da entrega.",
  "recomendado": "Opcional: só quando o prompt exige algo da IA."
}
```

- `id` único, em minúsculas e hífen; `categoria` é o `id` de uma das `categorias` do arquivo.
- `regras` (no topo do arquivo) entram em todo prompt: não inventar, separar o que foi achado do que foi lido, dar link, período, unidade e metodologia, e declarar "evidência suficiente" ou "insuficiente".
- Só cite ferramentas MCP que existem. Os testes conferem isso, os campos e as categorias.
- O prompt tem de servir sem o MCP conectado, sem prometer o que a IA não tem.

O arquivo publicado fica em `/prompts.json`.
