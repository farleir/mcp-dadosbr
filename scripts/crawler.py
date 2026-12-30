#!/usr/bin/env python3
"""Crawler de fontes de dados públicos: parte das sementes, segue os links que interessam e
descobre sites novos (.gov.br, .edu.br e portais Conveniar de fundações).

Guarda só metadados (link, formato, título do link, página onde apareceu). Não baixa arquivos.
Respeita robots.txt, faz uma requisição por vez com pausa por site, repete com espera quando o
site devolve 429/5xx ou a rede falha, e grava no fim um log do que faltou.

Cada execução continua de onde a anterior parou (catalog/crawler/estado.json). Roda sem perguntas:

  python scripts/crawler.py --horas 2
  python scripts/crawler.py --continuar-de crawler-resultado.zip   # aproveita o resultado de outra máquina

Saída em catalog/crawler/:
  sementes.json          entrada: endereços iniciais, sufixos aceitos e hosts excluídos (editável)
  achados/<host>.json    links achados, um arquivo por site
  estado.json            fila e páginas já vistas
  relatorio.md           resumo da última execução, incluindo o que faltou
  crawler.log            registro linha a linha (não versionado)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.parse
import zipfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import varrer_portais as v  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
PASTA = ROOT / "catalog" / "crawler"
FONTES = ROOT / "catalog" / "fontes"

PROFUNDIDADE_MAX = 4
PAGINAS_POR_HOST = 60        # por execução, para um site grande não tomar o tempo todo
ACHADOS_POR_HOST = 300
VISTAS_MAX = 60_000
FILA_MAX = 20_000
TENTATIVAS = 3
ESPERAS_S = (5, 20, 60)
ESPERA_MAX_S = 120
FALHAS_PARA_SUSPENDER = 3    # endereços seguidos que falharam: o host fica para a próxima execução
PONTOS_PARA_SITE_NOVO = 5    # link para host fora das sementes precisa ter cara clara de fonte
SUFIXOS = (".gov.br", ".edu.br", ".conveniar.com.br")
UNIVERSIDADE = re.compile(r"(^|\.)(uf[a-z]{1,5}|if[a-z]{1,4}|unb)\.br$")  # domínios que não são .edu.br
REVISITA_DIAS = 30           # página vista há mais tempo que isso volta para a fila

PISTAS = (
    (r"termos? de execucao descentralizada|\bteds?\b", 8),
    (r"descentralizad", 4),
    (r"fundac(ao|oes) de apoio|portal ?da ?transparencia|portaltransparencia", 6),
    (r"transparencia", 3),
    (r"dados[- ]?abertos|planilha", 5),
    (r"convenio|repasse|emenda|prestacao de contas", 3),
    (r"transferencia|orcamento|painel|bolsas?\b|fundacao|\bapi\b", 2),
    (r"projetos?\b|contratos?\b|relatorio", 1),
)
EMAIL = re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+")
HOST_VALIDO = re.compile(r"[a-z0-9-]+(\.[a-z0-9-]+)+")
FORMATO_VALIDO = re.compile(r"[a-z0-9]{2,8}")
TAMANHO_MAX = 20_000_000     # arquivo maior que isso num resultado anterior é ignorado


def pontuar(texto: str) -> int:
    t = v.sem_acento(urllib.parse.unquote(texto)).replace("_", " ")
    return sum(p for padrao, p in PISTAS if re.search(padrao, t))


def limpar_titulo(texto: str) -> str | None:
    return EMAIL.sub("[e-mail omitido]", v.mascarar(texto))[:200] or None


def normalizar_url(url: str) -> str | None:
    p = urllib.parse.urlsplit(url.strip())
    if p.scheme not in ("http", "https") or not p.hostname or "@" in p.netloc or len(url) > 600:
        return None
    if v.CPF.search(urllib.parse.unquote(url)):
        return None
    caminho = urllib.parse.quote(p.path or "/", safe="/%:@!$&'()*+,;=-._~")
    consulta = urllib.parse.quote(p.query, safe="=&%:@!$'()*+,;/?-._~")
    return urllib.parse.urlunsplit((p.scheme, p.netloc.lower(), caminho, consulta, ""))


def host_de(url: str) -> str:
    return (urllib.parse.urlsplit(url).hostname or "").lower()


def carregar_sementes(pasta: Path = PASTA, dir_fontes: Path = FONTES) -> dict:
    """sementes.json mais todos os endereços já curados no catálogo (fontes e recursos)."""
    base = v._ler(pasta / "sementes.json", {})
    urls = [s["url"] for s in base.get("sementes", [])]
    if base.get("incluir_fontes_do_catalogo", True) and dir_fontes.exists():
        for arq in sorted(dir_fontes.glob("*.json")):
            f = json.loads(arq.read_text(encoding="utf-8"))
            urls += [f.get("url")] + [r.get("url") for r in f.get("recursos", [])]
    limpas = [u for u in (normalizar_url(u) for u in urls if u) if u]
    return {
        "urls": list(dict.fromkeys(limpas)),
        "sufixos": tuple(base.get("sufixos") or SUFIXOS),
        "excluir": {h.lower() for h in base.get("excluir_hosts", [])},
    }


class Crawler:
    """`http_fn`, `dormir` e `relogio` são injetáveis para teste sem rede."""

    def __init__(self, pasta: Path = PASTA, dir_fontes: Path = FONTES, http_fn=v.http, dormir=time.sleep,
                 relogio=time.monotonic, minutos: float = 60, max_paginas: int = 3000,
                 zip_parcial: Path | None = None, eco=print):
        self.pasta, self.dormir, self.relogio, self.eco = pasta, dormir, relogio, eco
        self.prazo = relogio() + minutos * 60
        self.max_paginas, self.zip_parcial = max_paginas, zip_parcial
        self.base = v.Varredor(http_fn=http_fn, dormir=dormir, relogio=relogio)
        self.sementes = carregar_sementes(pasta, dir_fontes)
        self.hosts_semente = {host_de(u) for u in self.sementes["urls"]}
        estado = v._ler(pasta / "estado.json", {})
        self.vistas: dict[str, dict] = estado.get("vistas", {})
        self.fila: dict[str, list] = {u: [p, d] for p, d, u in estado.get("fila", [])}
        self.achados: dict[str, dict[str, dict]] = {}
        self.sujos: set[str] = set()
        self.por_host: Counter = Counter()
        self.falhas_seguidas: Counter = Counter()
        self.suspensos: set[str] = set()
        self.novos_hosts: set[str] = set()
        self.faltou: list[tuple[str, str]] = []
        self.feitas = 0
        self.linhas: list[str] = []
        self.ultimo_zip = relogio()

    # ---------- registro ----------
    def log(self, texto: str):
        linha = f"{v.agora()} {texto}"
        self.linhas.append(linha)
        self.eco(linha)

    def falta(self, url: str, motivo: str):
        self.faltou.append((url, motivo))
        self.log(f"FALTOU {motivo}: {url}")

    # ---------- rede ----------
    def aceito(self, url: str, pontos: int) -> bool:
        h = host_de(url)
        if h in self.sementes["excluir"]:
            return False
        if h in self.hosts_semente:
            return True
        if h.endswith(".org.br"):
            return pontos >= 6 or h in self.achados or h in self.novos_hosts
        if not (h.endswith(self.sementes["sufixos"]) or UNIVERSIDADE.search(h)):
            return False
        return pontos >= PONTOS_PARA_SITE_NOVO or h in self.achados or h in self.novos_hosts

    def pedir(self, url: str, cond: dict):
        """Uma página com novas tentativas. Devolve Resposta ou None (e registra o motivo)."""
        host = host_de(url)
        partes = urllib.parse.urlsplit(url)
        chave = f"{partes.scheme}://{partes.netloc}"
        for i in range(TENTATIVAS):
            ok, atraso = self.base.permitido(url)
            if self.base.robots.get(chave) is not None:
                break
            if i + 1 == TENTATIVAS or self.relogio() + ESPERAS_S[i] >= self.prazo:
                self.falta(url, "robots.txt ilegível (site fora do ar ou bloqueado)")
                self.suspensos.add(host)
                return None
            del self.base.robots[chave]  # falha de rede não vale para a execução toda
            self.dormir(ESPERAS_S[i])
        if not ok or atraso > v.CRAWL_DELAY_MAX_S:
            self.falta(url, "robots.txt não permite")
            return None
        motivo = ""
        for i in range(TENTATIVAS):
            self.base._esperar(urllib.parse.urlsplit(url).netloc, atraso)
            try:
                r = self.base.http(url, "GET", cond)
            except Exception as exc:  # noqa: BLE001 - rede instável não derruba a execução
                motivo, espera = f"erro de rede ({type(exc).__name__})", ESPERAS_S[i]
            else:
                if r.status != 429 and r.status < 500:
                    self.falhas_seguidas[host] = 0
                    return r
                pedido = r.headers.get("retry-after", "")
                motivo = "muitos pedidos (429)" if r.status == 429 else f"erro do site (HTTP {r.status})"
                espera = int(pedido) if pedido.isdigit() else ESPERAS_S[i]
            if i + 1 < TENTATIVAS:
                if espera > ESPERA_MAX_S or self.relogio() + espera >= self.prazo:
                    break
                self.log(f"tentando de novo em {espera}s ({motivo}): {url}")
                self.dormir(espera)
        self.falta(url, motivo)
        self.falhas_seguidas[host] += 1
        if self.falhas_seguidas[host] >= FALHAS_PARA_SUSPENDER:
            self.suspensos.add(host)
            self.log(f"site suspenso nesta execução após {FALHAS_PARA_SUSPENDER} falhas seguidas: {host}")
        return None

    # ---------- achados ----------
    def do_host(self, host: str) -> dict[str, dict]:
        if host not in self.achados:
            salvos = v._ler(self.pasta / "achados" / f"{host}.json", {}).get("achados", [])
            self.achados[host] = {a["url"]: a for a in salvos}
        return self.achados[host]

    def anotar(self, url: str, formato: str, titulo: str | None, pagina: str, pontos: int):
        h = host_de(url)
        d = self.do_host(h)
        a = d.get(url) or {"url": url, "formato": formato, "visto_primeiro_em": v.agora()}
        a.update(titulo=titulo or a.get("titulo"), pagina=pagina, visto_ultimo_em=v.agora(),
                 relevancia=max(pontos, a.get("relevancia") or 0))
        d[url] = a
        self.sujos.add(h)

    def enfileirar(self, url: str, pontos: int, prof: int):
        if url in self.vistas or prof > PROFUNDIDADE_MAX:
            return
        atual = self.fila.get(url)
        if atual is None or pontos > atual[0]:
            self.fila[url] = [pontos, prof]

    # ---------- uma página ----------
    def visitar(self, url: str, prof: int, revisita: dict | None = None):
        antes = revisita or {}
        cond = {k: antes[c] for k, c in (("If-None-Match", "etag"), ("If-Modified-Since", "lm")) if antes.get(c)}
        r = self.pedir(url, cond)
        if r is None:
            return
        self.vistas[url] = {"em": v.agora(), "status": r.status, "etag": r.headers.get("etag"),
                            "lm": r.headers.get("last-modified")}
        if r.status == 304:
            return
        if r.status >= 400:
            self.falta(url, f"HTTP {r.status}")
            return
        final = normalizar_url(r.url) or url
        if "html" not in r.headers.get("content-type", "html"):
            return
        leitor = v.Links()
        try:
            leitor.feed(r.corpo.decode(v._charset(r.headers.get("content-type")), "replace"))
        except Exception:  # noqa: BLE001 - HTML quebrado: fica o que deu para ler
            pass
        titulo = " ".join(leitor.titulo.split())
        pontos_pagina = pontuar(f"{titulo} {urllib.parse.urlsplit(final).path}")
        if pontos_pagina >= PONTOS_PARA_SITE_NOVO:
            self.anotar(final, "html", limpar_titulo(titulo), final, pontos_pagina)
        for href, texto in leitor.links:
            if href.strip().lower().startswith(("javascript:", "mailto:", "tel:", "#")):
                continue
            alvo = normalizar_url(urllib.parse.urljoin(r.url, href.strip()))
            if not alvo or alvo == url:
                continue
            pontos = pontuar(f"{texto} {urllib.parse.urlsplit(alvo).path} {host_de(alvo)}")
            if not self.aceito(alvo, pontos):
                continue
            h = host_de(alvo)
            if h not in self.hosts_semente and h not in self.novos_hosts and not (self.pasta / "achados" / f"{h}.json").exists():
                self.novos_hosts.add(h)
                self.log(f"site novo: {h} (link em {final})")
            fmt = v.formato_por_url(alvo)
            if fmt:
                total = pontos or pontos_pagina // 2
                if total:
                    self.anotar(alvo, fmt, limpar_titulo(texto), final, total)
                continue
            if pontos >= PONTOS_PARA_SITE_NOVO:
                self.anotar(alvo, "html", limpar_titulo(texto), final, pontos)
            if pontos or prof == 0:
                self.enfileirar(alvo, pontos, prof + 1)

    # ---------- laço ----------
    def proxima(self) -> tuple[str, int] | None:
        livres = [(p, -d, u) for u, (p, d) in self.fila.items()
                  if host_de(u) not in self.suspensos and self.por_host[host_de(u)] < PAGINAS_POR_HOST]
        if not livres:
            return None
        _, d, u = max(livres)
        del self.fila[u]
        return u, -d

    def rodar(self) -> dict:
        for u in self.sementes["urls"]:
            self.vistas.pop(u, None)  # semente é sempre lida inteira de novo, para achar links novos
        limite = (datetime.now(timezone.utc) - timedelta(days=REVISITA_DIAS)).isoformat()
        revisitar = {u: info for u, info in self.vistas.items() if info["em"] < limite}
        for u in revisitar:
            del self.vistas[u]
            self.enfileirar(u, pontuar(u), 1)
        for u in self.sementes["urls"]:
            if v.formato_por_url(u) is None:
                self.enfileirar(u, 100, 0)
        self.log(f"início: {len(self.sementes['urls'])} sementes, {len(self.fila)} na fila, {len(self.vistas)} já vistas")
        while self.feitas < self.max_paginas and self.relogio() < self.prazo:
            item = self.proxima()
            if item is None:
                break
            url, prof = item
            self.por_host[host_de(url)] += 1
            self.feitas += 1
            try:
                self.visitar(url, prof, revisitar.get(url))
            except Exception as exc:  # noqa: BLE001 - uma página ruim não derruba a execução
                self.falta(url, f"erro ao ler ({type(exc).__name__})")
            if self.feitas % 25 == 0:
                self.salvar()
        self.log(f"fim: {self.feitas} páginas, {len(self.fila)} ainda na fila")
        return self.salvar()

    # ---------- gravação ----------
    def salvar(self) -> dict:
        for h in sorted(self.sujos):
            lista = sorted(self.achados[h].values(), key=lambda a: (-(a.get("relevancia") or 0), a["url"]))[:ACHADOS_POR_HOST]
            v._gravar(self.pasta / "achados" / f"{h}.json", {"host": h, "atualizado_em": v.agora(), "achados": lista})
        self.sujos.clear()
        vistas = dict(sorted(self.vistas.items(), key=lambda x: x[1]["em"])[-VISTAS_MAX:])
        fila = sorted(([p, d, u] for u, (p, d) in self.fila.items()), key=lambda x: (-x[0], x[1], x[2]))[:FILA_MAX]
        v._gravar(self.pasta / "estado.json", {"atualizado_em": v.agora(), "fila": fila, "vistas": vistas})
        resumo = self.resumo()
        (self.pasta / "relatorio.md").write_text(self.relatorio(resumo), encoding="utf-8")
        (self.pasta / "crawler.log").write_text("\n".join(self.linhas) + "\n", encoding="utf-8")
        if self.zip_parcial and self.relogio() - self.ultimo_zip >= 1800:
            compactar(self.pasta, self.zip_parcial)
            self.ultimo_zip = self.relogio()
        return resumo

    def resumo(self) -> dict:
        return {
            "paginas": self.feitas, "na_fila": len(self.fila), "sites_novos": sorted(self.novos_hosts),
            "achados": sum(len(d) for d in self.achados.values()), "suspensos": sorted(self.suspensos),
            "faltou": len(self.faltou),
        }

    def relatorio(self, r: dict) -> str:
        linhas = [
            "# Crawler: última execução", "", f"Gerado em {v.agora()}.", "",
            f"- Páginas pedidas: {r['paginas']}", f"- Achados nos sites tocados: {r['achados']}",
            f"- Sites novos descobertos: {len(r['sites_novos'])}", f"- Ainda na fila: {r['na_fila']}",
            f"- Endereços que faltaram: {r['faltou']}", "",
        ]
        if r["sites_novos"]:
            linhas += ["## Sites novos", ""] + [f"- {h}" for h in r["sites_novos"]] + [""]
        if self.faltou:
            linhas += ["## O que faltou", ""]
            for motivo, n in Counter(m for _, m in self.faltou).most_common():
                linhas.append(f"### {motivo} ({n})")
                linhas += [f"- {u}" for u, m in self.faltou if m == motivo][:50]
                linhas.append("")
        if r["na_fila"]:
            linhas.append("A fila restante fica em `estado.json`: rode de novo para continuar.")
        return "\n".join(linhas) + "\n"


# ---------- continuar de outro resultado ----------
def ler_resultado(origem: Path) -> tuple[dict, dict[str, dict]]:
    """(estado, {host: arquivo de achados}) de uma pasta do crawler ou de um zip de resultado.

    Aceita os arquivos na raiz ou dentro de crawler/. Levanta ValueError se não houver estado.json.
    """
    if origem.is_dir():
        base = origem if (origem / "estado.json").exists() else origem / "crawler"
        textos = {f"achados/{p.name}": p.read_bytes() for p in sorted((base / "achados").glob("*.json"))}
        if (base / "estado.json").exists():
            textos["estado.json"] = (base / "estado.json").read_bytes()
    else:
        with zipfile.ZipFile(origem) as z:
            nomes = {i.filename: i for i in z.infolist() if i.file_size <= TAMANHO_MAX}
            prefixo = next((p for p in ("crawler/", "") if p + "estado.json" in nomes), None)
            textos = {} if prefixo is None else {
                n[len(prefixo):]: z.read(n) for n in nomes
                if n == prefixo + "estado.json"
                or (n.startswith(prefixo + "achados/") and n.endswith(".json"))}
    if "estado.json" not in textos:
        raise ValueError("não há estado.json do crawler")
    achados = {n[len("achados/"):-len(".json")]: json.loads(t) for n, t in textos.items() if n != "estado.json"}
    return json.loads(textos["estado.json"]), achados


def _achado(bruto: dict, host: str) -> dict | None:
    """Um achado de fora passa pelos mesmos filtros de um achado novo."""
    url = normalizar_url(str(bruto.get("url") or ""))
    if not url or host_de(url) != host or not FORMATO_VALIDO.fullmatch(str(bruto.get("formato") or "")):
        return None
    pagina = normalizar_url(str(bruto.get("pagina") or ""))
    return {"url": url, "formato": bruto["formato"], "titulo": limpar_titulo(str(bruto.get("titulo") or "")),
            "pagina": pagina, "visto_primeiro_em": str(bruto.get("visto_primeiro_em") or ""),
            "visto_ultimo_em": str(bruto.get("visto_ultimo_em") or ""),
            "relevancia": int(bruto.get("relevancia") or 0)}


def _juntar_achado(a: dict, b: dict) -> dict:
    velho, novo = sorted((a, b), key=lambda x: x.get("visto_ultimo_em") or "")
    junto = {**velho, **{k: val for k, val in novo.items() if val not in (None, "")}}
    datas = [x["visto_primeiro_em"] for x in (a, b) if x.get("visto_primeiro_em")]
    junto["visto_primeiro_em"] = min(datas, default="")
    junto["relevancia"] = max(a.get("relevancia") or 0, b.get("relevancia") or 0)
    return junto


def juntar(destino: Path, origem: Path) -> dict:
    """Soma o estado e os achados de `origem` aos de `destino`, sem perder nem repetir nada."""
    estado_o, achados_o = ler_resultado(origem)
    estado_d = v._ler(destino / "estado.json", {})
    excluir = {h.lower() for h in v._ler(destino / "sementes.json", {}).get("excluir_hosts", [])}

    def serve(url) -> bool:
        return isinstance(url, str) and normalizar_url(url) == url and host_de(url) not in excluir

    vistas: dict[str, dict] = {}
    for estado in (estado_d, estado_o):
        for url, info in estado.get("vistas", {}).items():
            if serve(url) and isinstance(info, dict) and isinstance(info.get("em"), str):
                if url not in vistas or info["em"] > vistas[url]["em"]:
                    vistas[url] = info
    fila: dict[str, list] = {}
    for estado in (estado_d, estado_o):
        for pontos, prof, url in estado.get("fila", []):
            if serve(url) and url not in vistas and (url not in fila or pontos > fila[url][0]):
                fila[url] = [pontos, prof]

    novos = 0
    for host, arquivo in sorted(achados_o.items()):
        if not HOST_VALIDO.fullmatch(host) or host in excluir:
            continue
        caminho = destino / "achados" / f"{host}.json"
        atual = v._ler(caminho, {})
        por_url = {a["url"]: a for a in atual.get("achados", [])}
        antes = len(por_url)
        for bruto in arquivo.get("achados", []):
            a = _achado(bruto, host)
            if a:
                por_url[a["url"]] = _juntar_achado(por_url[a["url"]], a) if a["url"] in por_url else a
        if not por_url:
            continue
        novos += len(por_url) - antes
        lista = sorted(por_url.values(), key=lambda a: (-(a.get("relevancia") or 0), a["url"]))[:ACHADOS_POR_HOST]
        data = max(str(atual.get("atualizado_em") or ""), str(arquivo.get("atualizado_em") or ""))
        v._gravar(caminho, {"host": host, "atualizado_em": data, "achados": lista})

    data = max(str(estado_d.get("atualizado_em") or ""), str(estado_o.get("atualizado_em") or ""))
    ordenada = sorted(([p, d, u] for u, (p, d) in fila.items()), key=lambda x: (-x[0], x[1], x[2]))[:FILA_MAX]
    v._gravar(destino / "estado.json", {"atualizado_em": data, "fila": ordenada, "vistas": vistas})
    return {"vistas": len(vistas), "fila": len(ordenada), "achados_novos": novos}


def compactar(pasta: Path, destino: Path):
    destino.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destino, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(pasta.rglob("*")):
            if p.is_file() and p != destino:
                z.write(p, p.relative_to(pasta.parent))


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--horas", type=float, default=1.0, help="tempo máximo da execução")
    p.add_argument("--paginas", type=int, default=3000, help="máximo de páginas por execução")
    p.add_argument("--pasta", type=Path, default=PASTA, help="onde ficam sementes, estado e achados")
    p.add_argument("--zip", type=Path, help="zip com o resultado (parcial a cada 30 min e no fim)")
    p.add_argument("--continuar-de", type=Path, action="append", default=[],
                   help="pasta ou zip de uma execução anterior, para continuar dela (pode repetir)")
    a = p.parse_args(argv)
    for origem in a.continuar_de:
        try:
            r = juntar(a.pasta, origem)
            print(f"continuando de {origem.name}: {r['vistas']} páginas já vistas, {r['fila']} na fila")
        except Exception as exc:  # noqa: BLE001 - um resultado anterior ruim não impede a execução
            print(f"não deu para aproveitar {origem.name}: {exc}")
    c = Crawler(pasta=a.pasta, minutos=a.horas * 60, max_paginas=a.paginas, zip_parcial=a.zip)
    try:
        r = c.rodar()
    except KeyboardInterrupt:
        r = c.salvar()
    if a.zip:
        compactar(a.pasta, a.zip)
    print(json.dumps(r, ensure_ascii=False, indent=1))
    print(c.relatorio(r))
    return 0


if __name__ == "__main__":
    sys.exit(main())
