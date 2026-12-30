#!/usr/bin/env python3
"""Gera notebooks/crawler.ipynb (Google Colab): crawler de fontes + totais de portais Conveniar.

O notebook embute os scripts e as sementes, então roda sem clonar o repositório. Também embute o
estado e os achados já no catálogo, para o crawler continuar de onde parou. Regere depois de mudar
scripts/crawler.py, scripts/coletar_conveniar.py, scripts/varrer_portais.py, as sementes, as fontes
do catálogo ou importar um resultado (scripts/importar_resultado.py já regera):
  python scripts/gerar_notebook_crawler.py
"""
from __future__ import annotations

import base64
import gzip
import json
from pathlib import Path

from crawler import PASTA, carregar_sementes

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ("varrer_portais.py", "crawler.py", "coletar_conveniar.py")
SAIDA = ROOT / "notebooks" / "crawler.ipynb"



def _md(texto: str) -> dict:
    return {"cell_type": "markdown", "metadata": {}, "source": texto.strip("\n").splitlines(keepends=True)}


def _code(texto: str) -> dict:
    return {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [],
            "source": texto.strip("\n").splitlines(keepends=True)}

def estado_anterior(pasta: Path = PASTA) -> str:
    """estado.json e achados/ do catálogo, compactados, para o notebook continuar de onde parou."""
    arquivos = [p for p in [pasta / "estado.json", *sorted((pasta / "achados").glob("*.json"))] if p.exists()]
    textos = {p.relative_to(pasta).as_posix(): p.read_text(encoding="utf-8") for p in arquivos}
    blob = base64.b64encode(gzip.compress(json.dumps(textos, sort_keys=True).encode(), 9, mtime=0)).decode()
    return "\n".join(blob[i:i + 100] for i in range(0, len(blob), 100))


def gerar() -> str:
    s = carregar_sementes()
    sementes = {"incluir_fontes_do_catalogo": False, "sufixos": list(s["sufixos"]),
                "excluir_hosts": sorted(s["excluir"]), "sementes": [{"url": u} for u in s["urls"]]}
    fontes = {nome: (ROOT / "scripts" / nome).read_text(encoding="utf-8") for nome in SCRIPTS}
    cells = [
        _md("""
# Crawler de fontes de dados públicos (MCP DadosBR)

Gerado por `scripts/gerar_notebook_crawler.py`. Não edite à mão.

Use **Ambiente de execução > Executar tudo**. Não faz perguntas. No fim baixa `crawler-resultado.zip`
(com o que foi achado, os totais e o que faltou). Um zip parcial fica em `/content` a cada 30 minutos.

1. Soma os pagamentos dos projetos listados no portal da fundação (só totais, sem nomes).
2. Percorre as fontes, segue links e descobre sites novos, até o prazo acabar.

O crawler continua de onde parou: parte do que já está no catálogo (embutido aqui) e, se houver um
`crawler-resultado*.zip` ou `grafo-resultado*.zip` em `/content`, soma também o que está nele.
"""),
        _code("""
HORAS = 3                  # tempo máximo do crawler
PROJETOS = [(2024, 167)]   # (ano de início, número do projeto) no portal da Fundepes; 167 = Pé-de-Meia
"""),
        _md("## Scripts e sementes (embutidos do repositório)"),
        _code(f"""
from pathlib import Path
import json, subprocess, sys
BASE = Path('/content') if Path('/content').exists() else Path.cwd()
CODIGO, SAIDA = BASE / 'codigo' / 'scripts', BASE / 'saida'
CODIGO.mkdir(parents=True, exist_ok=True)
(SAIDA / 'crawler').mkdir(parents=True, exist_ok=True)
for nome, texto in {fontes!r}.items():
    (CODIGO / nome).write_text(texto, encoding='utf-8')
(SAIDA / 'crawler' / 'sementes.json').write_text(json.dumps({sementes!r}, ensure_ascii=False, indent=1), encoding='utf-8')
ZIP = BASE / 'crawler-resultado.zip'
"""),
        _md("## De onde o crawler continua"),
        _code(f"""
import base64, gzip
ESTADO = \"\"\"
{estado_anterior()}
\"\"\"
ANTERIOR = BASE / 'anterior'
for nome, texto in json.loads(gzip.decompress(base64.b64decode(ESTADO))).items():
    destino = ANTERIOR / nome
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(texto, encoding='utf-8')
ORIGENS = [ANTERIOR] + sorted(BASE.glob('crawler-resultado*.zip')) + sorted(BASE.glob('grafo-resultado*.zip'))
"""),
        _md("## 1. Totais do portal da fundação"),
        _code("""
for ano, projeto in PROJETOS:
    subprocess.run([sys.executable, str(CODIGO / 'coletar_conveniar.py'), '--ano', str(ano), '--projeto', str(projeto),
                    '--saida', str(SAIDA / 'totais')], check=False)
"""),
        _md("## 2. Crawler"),
        _code("""
continuar = [x for origem in ORIGENS for x in ('--continuar-de', str(origem))]
subprocess.run([sys.executable, str(CODIGO / 'crawler.py'), '--horas', str(HORAS),
                '--pasta', str(SAIDA / 'crawler'), '--zip', str(ZIP), *continuar], check=False)
"""),
        _md("## Resultado e o que faltou"),
        _code("""
import zipfile
with zipfile.ZipFile(ZIP, 'w', zipfile.ZIP_DEFLATED) as z:
    for p in sorted(SAIDA.rglob('*')):
        if p.is_file():
            z.write(p, p.relative_to(SAIDA))
for p in sorted((SAIDA / 'totais').glob('*.json')):
    r = json.loads(p.read_text(encoding='utf-8'))
    print(p.name, '| total pago lido:', r.get('total_pago_lido'), '| bolsas:', r.get('bolsas'), '| completo:', r.get('completo'))
    print('faltou:', r.get('faltou') or 'nada')
relatorio = SAIDA / 'crawler' / 'relatorio.md'
print(relatorio.read_text(encoding='utf-8') if relatorio.exists() else 'o crawler não chegou a gravar relatório')
try:
    from google.colab import files
    files.download(str(ZIP))
except ImportError:
    print('zip em', ZIP)
"""),
    ]
    nb = {"cells": cells, "metadata": {"colab": {"provenance": []}, "kernelspec": {"name": "python3", "display_name": "Python 3"},
                                       "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 0}
    return json.dumps(nb, ensure_ascii=False, indent=1) + "\n"


if __name__ == "__main__":
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(gerar(), encoding="utf-8")
    print("escrito", SAIDA.relative_to(ROOT))
