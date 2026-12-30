#!/usr/bin/env python3
"""Traz para o catálogo o zip que os notebooks baixam (crawler-resultado.zip ou grafo-resultado.zip).

  python scripts/importar_resultado.py grafo-resultado.zip [outro.zip ...]

- crawler/  soma achados e estado em catalog/crawler/ (nada é apagado nem repetido);
- totais/   grava só os números em catalog/totais/ e atualiza a fonte da fundação;
- no fim regera catalogo.json, o mapa e notebooks/crawler.ipynb e mostra o que faltou.

O zip é tratado como dado de fora: nada dele é executado, e só os campos conhecidos são copiados.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import urllib.parse
import zipfile
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import crawler as cr  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
CATALOGO = ROOT / "catalog"
NUMEROS = ("pagamentos", "total", "favorecidos", "paginas")
DATA = re.compile(r"\d{4}-\d{2}-\d{2}")


def _numeros(d: dict) -> dict:
    saida = {k: d[k] for k in NUMEROS if isinstance(d.get(k), (int, float))}
    saida.update({k: d[k] for k in ("primeira_data", "ultima_data") if DATA.fullmatch(str(d.get(k) or ""))})
    return saida


def limpar_totais(bruto: dict) -> dict:
    """Copia só os campos de soma. Nome de pessoa não tem por onde entrar."""
    portal = str(bruto.get("portal") or "")
    host = urllib.parse.urlsplit(portal).hostname or ""
    if not portal.startswith("https://") or not cr.HOST_VALIDO.fullmatch(host) or "@" in portal:
        raise ValueError("totais sem endereço de portal válido")
    saida = {"portal": portal, "projeto": int(bruto["projeto"]), "ano_inicio": int(bruto["ano_inicio"]),
             "coletado_em": datetime.fromisoformat(bruto["coletado_em"]).isoformat(),
             "completo": bruto.get("completo") is True,
             "faltou": [cr.limpar_titulo(str(f)) for f in bruto.get("faltou") or []]}
    for k in ("valor_aprovado", "total_pago_lido", "pagamentos_lidos"):
        if isinstance(bruto.get(k), (int, float)):
            saida[k] = bruto[k]
    saida["bolsas"] = _numeros(bruto.get("bolsas") or {})
    saida["grupos"] = {}
    for nome, g in (bruto.get("grupos") or {}).items():
        if not re.fullmatch(r"[a-z_]{1,40}", nome):
            continue
        tipos = {t: _numeros(x) for t, x in (g.get("por_tipo") or {}).items() if str(t).startswith("Pagamento de ")}
        saida["grupos"][nome] = {**_numeros(g), "por_tipo": tipos}
    return saida


def reais(valor) -> str:
    return "?" if valor is None else "R$ " + f"{valor:,.2f}".replace(",", " ").replace(".", ",").replace(" ", ".")


def dia(iso: str | None) -> str:
    return "?" if not iso else f"{iso[8:10]}/{iso[5:7]}/{iso[:4]}"


def descrever(t: dict) -> str:
    grupos = t["grupos"].values()
    primeiro = min((g["primeira_data"] for g in grupos if "primeira_data" in g), default=None)
    ultimo = max((g["ultima_data"] for g in grupos if "ultima_data" in g), default=None)
    leitura = "leitura completa" if t["completo"] else "leitura INCOMPLETA, o total real é maior"
    bolsas = t["bolsas"]
    return (f"Lido no portal em {dia(t['coletado_em'])} ({leitura}). Aprovado na fundação: {reais(t.get('valor_aprovado'))}. "
            f"Pago: {reais(t.get('total_pago_lido'))} em {t.get('pagamentos_lidos', '?')} pagamentos, "
            f"de {dia(primeiro)} a {dia(ultimo)}. Do pago, bolsas: {reais(bolsas.get('total'))} em "
            f"{bolsas.get('pagamentos', '?')} pagamentos a {bolsas.get('favorecidos', '?')} favorecidos. "
            "Aprovado, pago e o valor pactuado no TED são medidas diferentes e não se somam. Sem nomes de pessoas.")


def atualizar_fonte(t: dict, dir_fontes: Path) -> str | None:
    """Recurso com os totais na fonte do mesmo portal. Título e perguntas editados à mão são mantidos."""
    host = urllib.parse.urlsplit(t["portal"]).hostname
    for arq in sorted(dir_fontes.glob("*.json")):
        fonte = json.loads(arq.read_text(encoding="utf-8"))
        if urllib.parse.urlsplit(fonte.get("url") or "").hostname != host:
            continue
        rid = f"totais-projeto-{t['projeto']}"
        recursos = fonte.setdefault("recursos", [])
        r = next((x for x in recursos if x.get("id") == rid), None)
        if r is None:
            r = {"id": rid, "titulo": f"Totais do projeto {t['projeto']}: aprovado, pago e bolsas", "url": t["portal"],
                 "formato": "html", "temas": ["pagamentos", "bolsas", "projetos"],
                 "perguntas": [f"Quanto foi pago no projeto {t['projeto']}?"],
                 "como_extrair": f"scripts/coletar_conveniar.py --ano {t['ano_inicio']} --projeto {t['projeto']}",
                 "licenca": "não declarada"}
            recursos.append(r)
        r["descricao"] = descrever(t)
        r["verificacao"] = {"data": t["coletado_em"][:10], "status": "verificado" if t["completo"] else "a_validar",
                            "metodo": "pagamentos lidos no portal por scripts/coletar_conveniar.py"}
        arq.write_text(json.dumps(fonte, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return f"{fonte['id']}/{rid}"
    return None


def importar(zips: list[Path], catalogo: Path = CATALOGO) -> list[str]:
    """Devolve o que faltou."""
    faltou = []
    for caminho in zips:
        try:
            r = cr.juntar(catalogo / "crawler", caminho)
            print(f"{caminho.name}: {r['achados_novos']} achados novos, {r['vistas']} páginas vistas, {r['fila']} na fila")
        except (ValueError, OSError, zipfile.BadZipFile) as exc:
            faltou.append(f"{caminho.name}: crawler não importado ({exc})")
        try:
            with zipfile.ZipFile(caminho) as z:
                nomes = z.namelist()
                if "crawler/relatorio.md" in nomes:
                    relatorio = cr.EMAIL.sub("[e-mail omitido]", cr.v.mascarar(z.read("crawler/relatorio.md").decode("utf-8", "replace")))
                    (catalogo / "crawler" / "relatorio.md").write_text(relatorio, encoding="utf-8")
                totais = [n for n in nomes if re.fullmatch(r"totais/totais-[\w.-]+\.json", n)]
                if not totais:
                    faltou.append(f"{caminho.name}: não traz totais")
                for n in totais:
                    try:
                        t = limpar_totais(json.loads(z.read(n)))
                    except (ValueError, KeyError, TypeError, AttributeError) as exc:
                        faltou.append(f"{caminho.name}/{n}: ignorado ({exc})")
                        continue
                    destino = catalogo / "totais" / f"{urllib.parse.urlsplit(t['portal']).hostname}-{t['projeto']}.json"
                    antigo = cr.v._ler(destino, {})
                    if antigo and (antigo["coletado_em"] > t["coletado_em"] or (antigo["completo"] and not t["completo"])):
                        faltou.append(f"{caminho.name}/{n}: mantida a soma que já estava (mais nova ou completa)")
                        continue
                    cr.v._gravar(destino, t)
                    if not t["completo"]:
                        faltou += [f"projeto {t['projeto']}: {f}" for f in t["faltou"] or ["soma incompleta"]]
                    if atualizar_fonte(t, catalogo / "fontes") is None:
                        faltou.append(f"projeto {t['projeto']}: nenhuma fonte do catálogo usa esse portal")
        except (OSError, zipfile.BadZipFile) as exc:
            faltou.append(f"{caminho.name}: não abriu ({exc})")
    return faltou


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("zips", type=Path, nargs="+", help="zips baixados pelos notebooks, do mais antigo ao mais novo")
    a = p.parse_args(argv)
    faltou = importar(a.zips)
    for passo in (["catalog.py", "validar"], ["catalog.py", "mapa"], ["catalog.py", "exportar"],
                  ["gerar_notebook_crawler.py"]):
        if subprocess.run([sys.executable, str(ROOT / "scripts" / passo[0]), *passo[1:]]).returncode:
            faltou.append(f"{' '.join(passo)} falhou")
            break
    print("\nO QUE FALTOU\n" + "\n".join(faltou or ["nada"]))
    return 1 if any("falhou" in f for f in faltou) else 0


if __name__ == "__main__":
    sys.exit(main())
