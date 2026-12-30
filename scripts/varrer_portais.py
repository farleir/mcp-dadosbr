#!/usr/bin/env python3
"""Varredura de portais de prefeituras atrás de dados sem API (planilhas, CSV, PDFs).

Guarda só metadados (onde está, formato, título do link, data e tamanho informados pelo
servidor). Nunca baixa o conteúdo dos arquivos: arquivos recebem só HEAD.

Boas práticas:
- respeita robots.txt (inclusive Crawl-delay) e a lista de exclusão em catalog/varredura/<uf>/excluir.json;
- uma requisição por vez, com pausa entre elas, limite de páginas por município e de tempo por execução;
- requisições condicionais (ETag / Last-Modified): página que não mudou não é relida;
- user-agent do projeto, sem dados pessoais (VARREDURA_CONTATO acrescenta uma URL de contato);
- dados pessoais: CPF em texto de link é mascarado; nada de nomes de pessoas como chave.

Comandos:
  semear   lista os municípios da UF pela API do IBGE e monta os portais candidatos
  varrer   varre o próximo lote de municípios (rodízio contínuo, guardado em estado.json)

Uso:
  python scripts/varrer_portais.py semear --uf SC
  python scripts/varrer_portais.py varrer --uf SC --municipios 30 --minutos 40

Saída (uma pasta por UF, para expandir ao Brasil):
  catalog/varredura/<uf>/municipios.json            semente: municípios e portais candidatos
  catalog/varredura/<uf>/portais.json               correções manuais {codigo_ibge: url} (opcional, por PR)
  catalog/varredura/<uf>/excluir.json               hosts que pediram para não ser varridos (opcional)
  catalog/varredura/<uf>/estado.json                cursor do rodízio
  catalog/varredura/<uf>/municipios/<ibge>.json     achados de cada município
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIR_VARREDURA = ROOT / "catalog" / "varredura"
VERSAO = "0.1"
IBGE_MUNICIPIOS = "https://servicodados.ibge.gov.br/api/v1/localidades/estados/{uf}/municipios"

PAUSA_S = 1.5             # entre requisições (o Crawl-delay do site vale se for maior)
CRAWL_DELAY_MAX_S = 30.0  # site que pede mais que isso fica para depois
TIMEOUT_S = 20
MAX_PAGINAS = 25          # páginas HTML por município, por execução
MAX_HEAD = 40             # HEAD em arquivos por município, por execução
MAX_ACHADOS = 400         # achados guardados por município
MAX_HTML_BYTES = 2_000_000

EXTENSOES = {
    "csv": "csv", "tsv": "csv", "xls": "xls", "xlsx": "xlsx", "ods": "ods", "json": "json",
    "xml": "xml", "pdf": "pdf", "zip": "zip", "shp": "shp",
}
TIPOS_MIME = {
    "text/csv": "csv", "application/vnd.ms-excel": "xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.oasis.opendocument.spreadsheet": "ods", "application/json": "json",
    "application/pdf": "pdf", "application/zip": "zip",
}
# Palavras que indicam dados e que guiam a ordem da visita (sem acento, minúsculas).
PISTAS = {
    "dados abertos": 5, "dadosabertos": 5, "dados": 2, "planilha": 4, "estatistica": 4, "indicador": 3,
    "transparencia": 3, "relatorio": 2, "orcamento": 2, "receita": 2, "despesa": 2, "balanco": 2,
    "rreo": 3, "rgf": 3, "loa": 1, "ldo": 1, "ppa": 1, "boletim": 2, "censo": 2, "download": 2,
    "arquivo": 1, "documento": 1, "publicac": 1, "licitac": 1, "contrato": 1, "saude": 1, "educac": 1,
    "frota": 1, "servidores": 1, "diarias": 1, "obras": 1, "convenio": 1, "csv": 3, "xls": 3,
}
# PDF só entra se o link tiver cara de dado (relatório, balanço etc.), não de ato administrativo.
PISTAS_PDF = ("relatorio", "balanco", "rreo", "rgf", "orcamento", "loa", "ldo", "ppa", "estatistic",
              "indicador", "boletim", "censo", "dados", "planilha", "prestacao de contas", "demonstrativo")
CPF = re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b")


def agora() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def sem_acento(s: str) -> str:
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower()


def slug(nome: str) -> str:
    return "".join(ch for ch in sem_acento(nome) if ch.isalnum())


def user_agent() -> str:
    ua = f"mcp-dadosbr-varredura/{VERSAO} (catalogo de metadados de dados publicos; respeita robots.txt)"
    contato = os.environ.get("VARREDURA_CONTATO", "").strip()
    return f"{ua} +{contato}" if contato.startswith("https://") else ua


def candidatos(nome: str, uf: str) -> list[str]:
    """Portais prováveis de uma prefeitura, pelo padrão de domínio mais comum (<nome>.<uf>.gov.br)."""
    s, u = slug(nome), uf.lower()
    return [f"https://www.{s}.{u}.gov.br/", f"https://{s}.{u}.gov.br/"]


def mascarar(texto: str) -> str:
    return CPF.sub("[CPF omitido]", texto)


def pontuar(texto: str) -> int:
    t = sem_acento(texto)
    return sum(p for k, p in PISTAS.items() if k in t)


def formato_por_url(url: str) -> str | None:
    caminho = urllib.parse.urlsplit(url).path.lower()
    ext = caminho.rsplit(".", 1)[-1] if "." in caminho.rsplit("/", 1)[-1] else ""
    return EXTENSOES.get(ext)


def formato_por_mime(ctype: str | None) -> str | None:
    return TIPOS_MIME.get((ctype or "").split(";")[0].strip().lower())


def mesmo_site(host: str, base: str) -> bool:
    """O host é o do portal ou um subdomínio do domínio base da prefeitura."""
    host, base = host.lower(), base.lower().removeprefix("www.")
    return host == base or host.endswith("." + base)


def eh_gov(host: str) -> bool:
    return host.lower().endswith(".gov.br")


class Links(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links: list[tuple[str, str]] = []
        self.titulo = ""
        self._a: list[str] | None = None
        self._href = ""
        self._em_title = False

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self._href = dict(attrs).get("href") or ""
            self._a = []
        elif tag == "title":
            self._em_title = True

    def handle_endtag(self, tag):
        if tag == "a" and self._a is not None:
            self.links.append((self._href, " ".join("".join(self._a).split())))
            self._a = None
        elif tag == "title":
            self._em_title = False

    def handle_data(self, data):
        if self._a is not None:
            self._a.append(data)
        if self._em_title:
            self.titulo += data


class Resposta:
    def __init__(self, status: int, url: str, headers: dict, corpo: bytes = b""):
        self.status, self.url, self.headers, self.corpo = status, url, {k.lower(): v for k, v in headers.items()}, corpo


def http(url: str, metodo: str = "GET", headers: dict | None = None, limite: int = MAX_HTML_BYTES) -> Resposta:
    """Uma requisição. Erros HTTP viram Resposta com o status; falha de rede levanta exceção."""
    req = urllib.request.Request(url, method=metodo, headers={"User-Agent": user_agent(), **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            corpo = r.read(limite) if metodo == "GET" else b""
            return Resposta(r.status, r.geturl(), dict(r.headers), corpo)
    except urllib.error.HTTPError as e:
        return Resposta(e.code, url, dict(e.headers or {}))


class Varredor:
    """Varre um município. `http_fn` e `dormir` são injetáveis para teste sem rede."""

    def __init__(self, http_fn=http, dormir=time.sleep, relogio=time.monotonic, prazo: float | None = None,
                 max_paginas: int = MAX_PAGINAS, max_head: int = MAX_HEAD):
        self.http, self.dormir, self.relogio, self.prazo = http_fn, dormir, relogio, prazo
        self.max_paginas, self.max_head = max_paginas, max_head
        self.robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self.ultima: dict[str, float] = {}
        self.requisicoes = 0

    def sem_tempo(self) -> bool:
        return self.prazo is not None and self.relogio() >= self.prazo

    def _esperar(self, host: str, atraso: float):
        if host in self.ultima:
            falta = self.ultima[host] + atraso - self.relogio()
            if falta > 0:
                self.dormir(falta)
        self.ultima[host] = self.relogio()

    def _robots(self, url: str) -> urllib.robotparser.RobotFileParser | None:
        p = urllib.parse.urlsplit(url)
        chave = f"{p.scheme}://{p.netloc}"
        if chave not in self.robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                self._esperar(p.netloc, PAUSA_S)
                self.requisicoes += 1
                r = self.http(chave + "/robots.txt", "GET", None, 500_000)
                if r.status in (401, 403):
                    rp.disallow_all = True
                elif r.status >= 400:
                    rp.allow_all = True
                else:
                    rp.parse(r.corpo.decode("utf-8", "replace").splitlines())
            except Exception:  # noqa: BLE001 - sem robots legível, não arrisca
                rp = None
            self.robots[chave] = rp
        return self.robots[chave]

    def permitido(self, url: str) -> tuple[bool, float]:
        rp = self._robots(url)
        if rp is None:
            return False, PAUSA_S
        ua = user_agent()
        atraso = rp.crawl_delay(ua) or rp.crawl_delay("*") or 0
        return rp.can_fetch(ua, url), max(PAUSA_S, float(atraso))

    def pedir(self, url: str, metodo: str = "GET", headers: dict | None = None) -> Resposta | None:
        ok, atraso = self.permitido(url)
        if not ok or atraso > CRAWL_DELAY_MAX_S:
            return None
        self._esperar(urllib.parse.urlsplit(url).netloc, atraso)
        self.requisicoes += 1
        return self.http(url, metodo, headers)

    def achar_portal(self, municipio: dict) -> dict:
        """Primeiro candidato que responde 2xx e continua num domínio .gov.br."""
        tentativas = []
        for url in municipio.get("candidatos", []):
            if self.sem_tempo():
                break
            try:
                ok, _ = self.permitido(url)
                if not ok:
                    tentativas.append({"url": url, "resultado": "robots_bloqueia_ou_sem_robots_legivel"})
                    continue
                r = self.pedir(url)
            except Exception as exc:  # noqa: BLE001
                tentativas.append({"url": url, "resultado": f"erro: {type(exc).__name__}"})
                continue
            if r is None:
                tentativas.append({"url": url, "resultado": "robots_bloqueia"})
            elif 200 <= r.status < 300 and eh_gov(urllib.parse.urlsplit(r.url).netloc):
                return {"url": r.url, "status": "ok", "tentativas": tentativas}
            else:
                tentativas.append({"url": url, "resultado": f"http {r.status}" if r.status >= 300 else "saiu_de_gov_br"})
        return {"url": None, "status": "nao_encontrado", "tentativas": tentativas}

    def varrer(self, municipio: dict, anterior: dict | None = None, portal_manual: str | None = None) -> dict:
        anterior = anterior or {}
        cache = {p["url"]: p for p in anterior.get("paginas", [])}
        achados = {a["url"]: a for a in anterior.get("achados", [])}
        quando = agora()
        if portal_manual:
            portal = {"url": portal_manual, "status": "ok", "origem": "manual"}
        elif (anterior.get("portal") or {}).get("status") == "ok":
            portal = {**anterior["portal"]}
        else:
            portal = {**self.achar_portal(municipio), "origem": "padrao_de_dominio"}
        saida = {
            "municipio": {k: municipio.get(k) for k in ("codigo_ibge", "nome", "uf")},
            "portal": portal, "varrido_em": quando, "coletor": f"varrer_portais.py {VERSAO}",
            "paginas": list(cache.values()), "achados": list(achados.values()),
        }
        if portal.get("status") != "ok":
            return saida
        base = urllib.parse.urlsplit(portal["url"]).netloc
        fila: list[tuple[int, str]] = [(100, portal["url"])]
        vistas: set[str] = set()
        heads = 0
        while fila and len(vistas) < self.max_paginas and not self.sem_tempo():
            fila.sort(key=lambda x: -x[0])
            _, url = fila.pop(0)
            if url in vistas:
                continue
            vistas.add(url)
            antes = cache.get(url, {})
            cond = {}
            if antes.get("etag"):
                cond["If-None-Match"] = antes["etag"]
            if antes.get("modificado_em"):
                cond["If-Modified-Since"] = antes["modificado_em"]
            try:
                r = self.pedir(url, "GET", cond)
            except Exception as exc:  # noqa: BLE001 - site lento não derruba o lote
                cache[url] = {**antes, "url": url, "visitada_em": quando, "erro": type(exc).__name__}
                continue
            if r is None:
                cache[url] = {"url": url, "visitada_em": quando, "robots": "bloqueia"}
                continue
            if r.status == 304:
                cache[url] = {**antes, "visitada_em": quando, "status": 304}
                for link in antes.get("links_internos", []):
                    fila.append((pontuar(link), link))
                continue
            if r.status >= 400 or "html" not in r.headers.get("content-type", "html"):
                cache[url] = {"url": url, "visitada_em": quando, "status": r.status}
                continue
            parser = Links()
            try:
                parser.feed(r.corpo.decode(_charset(r.headers.get("content-type")), "replace"))
            except Exception:  # noqa: BLE001 - HTML quebrado: fica o que deu para ler
                pass
            internos = []
            for href, texto in parser.links:
                alvo = urllib.parse.urljoin(r.url, href.strip()).split("#")[0]
                p = urllib.parse.urlsplit(alvo)
                if p.scheme not in ("http", "https") or not p.netloc:
                    continue
                fmt = formato_por_url(alvo)
                titulo = mascarar(texto)[:200] or None
                if fmt:
                    if fmt == "pdf" and not any(k in sem_acento(f"{texto} {alvo}") for k in PISTAS_PDF):
                        continue
                    if mesmo_site(p.netloc, base) and not self.permitido(alvo)[0]:
                        continue  # caminho que o robots.txt fecha não entra nem como link
                    a = achados.get(alvo, {"url": alvo, "formato": fmt, "visto_primeiro_em": quando})
                    a.update(titulo=titulo or a.get("titulo"), pagina=r.url, visto_ultimo_em=quando,
                             relevancia=pontuar(f"{texto} {alvo}") + (3 if fmt != "pdf" else 0),
                             host=p.netloc)
                    achados[alvo] = a
                elif mesmo_site(p.netloc, base):
                    pontos = pontuar(f"{texto} {p.path}")
                    internos.append(alvo)
                    if pontos or len(vistas) < 3:
                        fila.append((pontos, alvo))
                    if pontos >= 5 and "dados" in sem_acento(texto):
                        a = achados.get(alvo, {"url": alvo, "formato": "html", "visto_primeiro_em": quando})
                        a.update(titulo=titulo, pagina=r.url, visto_ultimo_em=quando, relevancia=pontos, host=p.netloc)
                        achados[alvo] = a
            cache[url] = {
                "url": url, "visitada_em": quando, "status": r.status, "titulo": " ".join(parser.titulo.split())[:200] or None,
                "etag": r.headers.get("etag"), "modificado_em": r.headers.get("last-modified"),
                "links_internos": sorted(set(internos))[:200],
            }
        # HEAD só nos arquivos do próprio site ainda sem tamanho/data, mais relevantes primeiro.
        for a in sorted(achados.values(), key=lambda x: -(x.get("relevancia") or 0)):
            if heads >= self.max_head or self.sem_tempo():
                break
            if a["formato"] == "html" or "tamanho_bytes" in a or not mesmo_site(a.get("host", ""), base):
                continue
            heads += 1
            try:
                r = self.pedir(a["url"], "HEAD")
            except Exception:  # noqa: BLE001
                continue
            if r is None:
                continue
            a["status_http"] = r.status
            if r.status < 400:
                tam = r.headers.get("content-length")
                a["tamanho_bytes"] = int(tam) if tam and tam.isdigit() else None
                a["modificado_em"] = r.headers.get("last-modified")
                a["formato"] = formato_por_mime(r.headers.get("content-type")) or a["formato"]
        lista = sorted(achados.values(), key=lambda x: (-(x.get("relevancia") or 0), x["url"]))[:MAX_ACHADOS]
        saida.update(paginas=sorted(cache.values(), key=lambda x: x["url"]), achados=lista,
                     paginas_visitadas_nesta_execucao=len(vistas), requisicoes=self.requisicoes)
        return saida


def _charset(ctype: str | None) -> str:
    m = re.search(r"charset=([\w-]+)", ctype or "", re.I)
    return m.group(1) if m else "utf-8"


def _ler(p: Path, padrao):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else padrao


def _gravar(p: Path, dados) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(dados, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def semear(uf: str, get_json=None, dir_base: Path = DIR_VARREDURA) -> dict:
    def _get(url):
        return json.loads(http(url, "GET", {"Accept": "application/json"}, 10_000_000).corpo)

    lista = (get_json or _get)(IBGE_MUNICIPIOS.format(uf=uf.upper()))
    municipios = []
    for m in sorted(lista, key=lambda x: x["id"]):
        sigla = (((m.get("microrregiao") or {}).get("mesorregiao") or {}).get("UF") or {}).get("sigla") or uf.upper()
        municipios.append({
            "codigo_ibge": str(m["id"]), "nome": m["nome"], "uf": sigla,
            "microrregiao": (m.get("microrregiao") or {}).get("nome"),
            "regiao_imediata": (m.get("regiao-imediata") or {}).get("nome"),
            "candidatos": candidatos(m["nome"], sigla),
        })
    dados = {
        "uf": uf.upper(), "gerado_em": agora(), "fonte": IBGE_MUNICIPIOS.format(uf=uf.upper()),
        "nota": "Candidatos seguem o padrão <nome>.<uf>.gov.br e são conferidos na varredura. Corrija em portais.json.",
        "municipios": municipios,
    }
    _gravar(dir_base / uf.lower() / "municipios.json", dados)
    return dados


def varrer_lote(uf: str, n: int, minutos: float, varredor: Varredor | None = None,
                dir_base: Path = DIR_VARREDURA, relogio=time.monotonic) -> dict:
    pasta = dir_base / uf.lower()
    semente = _ler(pasta / "municipios.json", None)
    if not semente:
        raise SystemExit(f"Sem semente em {pasta}/municipios.json: rode `semear --uf {uf}` antes.")
    manuais = _ler(pasta / "portais.json", {})
    excluir = {h.lower() for h in _ler(pasta / "excluir.json", [])}
    estado = _ler(pasta / "estado.json", {"cursor": 0, "voltas": 0})
    v = varredor or Varredor(prazo=relogio() + minutos * 60)
    municipios = semente["municipios"]
    feitos = []
    for _ in range(min(n, len(municipios))):
        if v.sem_tempo():
            break
        m = municipios[estado["cursor"] % len(municipios)]
        arq = pasta / "municipios" / f"{m['codigo_ibge']}.json"
        manual = manuais.get(m["codigo_ibge"])
        hosts = {urllib.parse.urlsplit(u).netloc.lower() for u in [manual, *m.get("candidatos", [])] if u}
        if hosts & excluir:
            resultado = {**_ler(arq, {}), "municipio": {k: m.get(k) for k in ("codigo_ibge", "nome", "uf")},
                         "portal": {"url": None, "status": "excluido_a_pedido"}, "varrido_em": agora(),
                         "paginas": [], "achados": []}
        else:
            resultado = v.varrer(m, _ler(arq, None), manual)
        _gravar(arq, resultado)
        feitos.append({"codigo_ibge": m["codigo_ibge"], "portal": resultado["portal"].get("status"),
                       "achados": len(resultado.get("achados", []))})
        estado["cursor"] += 1
        if estado["cursor"] % len(municipios) == 0:
            estado["voltas"] += 1
    estado["ultima_execucao"] = agora()
    _gravar(pasta / "estado.json", estado)
    return {"uf": uf.upper(), "municipios": feitos, "requisicoes": v.requisicoes, "estado": estado}


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("semear")
    s.add_argument("--uf", default="SC")
    v = sub.add_parser("varrer")
    v.add_argument("--uf", default="SC")
    v.add_argument("--municipios", type=int, default=30, help="municípios por execução")
    v.add_argument("--minutos", type=float, default=40, help="tempo máximo da execução")
    a = p.parse_args(argv)
    if a.cmd == "semear":
        d = semear(a.uf)
        print(f"{len(d['municipios'])} municípios de {d['uf']} em catalog/varredura/{a.uf.lower()}/municipios.json")
        return 0
    if a.cmd == "varrer":
        r = varrer_lote(a.uf, a.municipios, a.minutos)
        print(json.dumps(r, ensure_ascii=False, indent=1))
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())
