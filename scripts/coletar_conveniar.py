#!/usr/bin/env python3
"""Soma os pagamentos de um projeto num portal de transparência Conveniar (ex.: Fundepes).

O portal lista os pagamentos um a um, sem total. Este coletor percorre a paginação (formulário
ASP.NET) e grava só totais: valor pago, quantidade de pagamentos, bolsas, bolsistas e datas.
Nomes e documentos são lidos apenas em memória, para contar pessoas diferentes, e nunca gravados.

  python scripts/coletar_conveniar.py --ano 2024 --projeto 167

Uma requisição por vez com pausa, respeita robots.txt, repete em 429/5xx ou falha de rede e
registra no fim o que faltou (o resultado sai marcado como incompleto).
"""
from __future__ import annotations

import argparse
import datetime as dt
import http.cookiejar
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path

PORTAL = "https://fundepes.conveniar.com.br/portaltransparencia/Default.aspx"
UA = "mcp-dadosbr-coletor/0.1 (totais de transparencia publica; respeita robots.txt)"
PAUSA_S = 1.5
ESPERAS_S = (5, 20, 60)
PAGINAS_MAX = 600
GRADES = {
    "pessoa_juridica": "gvPagamentoPessoaJuridica",
    "pessoa_fisica": "gvPagamentoPessoaFisica",
    "servidores": "gvPagamentoPessoaFisicaServidor",
}
POSTBACK = re.compile(r"""(?:__doPostBack\(|WebForm_PostBackOptions\()\s*["']([^"']+)["']\s*,\s*["']([^"']*)["']""")


class Falha(Exception):
    pass


class Pagina(HTMLParser):
    """Lê o formulário (campos a devolver no postback) e as tabelas, cada uma com as próprias linhas."""

    def __init__(self, html: str, url: str):
        super().__init__(convert_charrefs=True)
        self.url, self.acao = url, url
        self.campos: dict[str, str] = {}
        self.tabelas: list[dict] = []
        self._pilha: list[dict] = []
        self._select: str | None = None
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag == "form" and a.get("action"):
            self.acao = urllib.parse.urljoin(self.url, a["action"])
        elif tag == "input" and a.get("name"):
            tipo = a.get("type", "text").lower()
            if tipo in ("hidden", "text", "") or (tipo in ("checkbox", "radio") and "checked" in a):
                self.campos[a["name"]] = a.get("value", "")
        elif tag == "select":
            self._select = a.get("name")
        elif tag == "option" and self._select:
            if "selected" in a or self._select not in self.campos:
                self.campos[self._select] = a.get("value", "")
        elif tag == "table":
            t = {"id": a.get("id", ""), "linhas": []}
            self.tabelas.append(t)
            self._pilha.append(t)
        elif self._pilha:
            t = self._pilha[-1]
            if tag == "tr":
                t["linhas"].append({"celulas": [], "links": [], "aberta": False})
            elif tag in ("td", "th") and t["linhas"]:
                t["linhas"][-1]["celulas"].append("")
                t["linhas"][-1]["aberta"] = True
            elif tag == "a" and t["linhas"]:
                m = POSTBACK.search(a.get("href", ""))
                if m:
                    t["linhas"][-1]["links"].append((m.group(1), m.group(2)))

    def handle_endtag(self, tag):
        if tag == "select":
            self._select = None
        elif tag == "table" and self._pilha:
            self._pilha.pop()
        elif tag in ("td", "th") and self._pilha and self._pilha[-1]["linhas"]:
            self._pilha[-1]["linhas"][-1]["aberta"] = False

    def handle_data(self, data):
        if self._pilha and self._pilha[-1]["linhas"]:
            linha = self._pilha[-1]["linhas"][-1]
            if linha["aberta"] and linha["celulas"]:
                linha["celulas"][-1] += data

    def grade(self, nome: str) -> dict | None:
        return next((t for t in self.tabelas if t["id"].endswith("_" + nome) or t["id"] == nome), None)

    def link_de_pagina(self, nome: str, numero: int) -> tuple[str, str] | None:
        """Link de paginação da grade (fica numa tabela aninhada dentro dela)."""
        for t in self.tabelas:
            for linha in t["linhas"]:
                for alvo, arg in linha["links"]:
                    if alvo.endswith("$" + nome) and arg == f"Page${numero}":
                        return alvo, arg
        return None


class Cliente:
    def __init__(self, dormir=time.sleep, abrir=None, eco=print):
        self.dormir, self.eco = dormir, eco
        self.abrir = abrir or urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())).open
        self.requisicoes = 0

    def permitido(self, url: str) -> bool:
        p = urllib.parse.urlsplit(url)
        req = urllib.request.Request(f"{p.scheme}://{p.netloc}/robots.txt", headers={"User-Agent": UA})
        try:
            with self.abrir(req, timeout=30) as r:
                linhas = r.read(500_000).decode("utf-8", "replace").splitlines()
        except urllib.error.HTTPError as e:
            return e.code not in (401, 403) and e.code < 500
        except OSError as e:
            raise Falha(f"não consegui chegar em {p.netloc}: {e}") from e
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(linhas)
        return rp.can_fetch(UA, url)

    def pagina(self, url: str, dados: dict | None = None) -> Pagina:
        corpo = urllib.parse.urlencode(dados).encode() if dados is not None else None
        erro = ""
        for i in range(len(ESPERAS_S) + 1):
            self.dormir(PAUSA_S)
            self.requisicoes += 1
            espera = ESPERAS_S[min(i, len(ESPERAS_S) - 1)]
            try:
                req = urllib.request.Request(url, data=corpo, headers={"User-Agent": UA})
                with self.abrir(req, timeout=60) as r:
                    return Pagina(r.read().decode("utf-8", "replace"), r.geturl())
            except urllib.error.HTTPError as e:
                if e.code != 429 and e.code < 500:
                    raise Falha(f"HTTP {e.code} em {url}") from e
                pedido = (e.headers or {}).get("Retry-After", "")
                erro, espera = f"HTTP {e.code}", min(int(pedido), 120) if pedido.isdigit() else espera
            except OSError as e:
                erro = f"rede: {e}"
            if i < len(ESPERAS_S):
                self.eco(f"tentando de novo em {espera}s ({erro})")
                self.dormir(espera)
        raise Falha(f"desisti depois de {len(ESPERAS_S) + 1} tentativas ({erro}) em {url}")

    def postback(self, pag: Pagina, alvo: str, argumento: str = "") -> Pagina:
        return self.pagina(pag.acao, {**pag.campos, "__EVENTTARGET": alvo, "__EVENTARGUMENT": argumento})


def url_busca(portal: str, ano: int) -> str:
    q = {"txtNomeProjeto": "", "txtNomePessoaResponsavel": "", "txtNomePessoaFinanciador": "", "txtDataAssinatura": ano,
         "ddlCodStatusConvenio": -1, "ddlFiltroTipoProjeto": 0, "ddlFiltroCategoriaProjeto": 0,
         "ddlFiltroInstrumentoJuridico": 0, "ddlFiltroEmendaParlamentar": "Todos", "pagina": "projetos"}
    return f"{portal}?{urllib.parse.urlencode(q)}"


def reais(texto: str) -> Decimal | None:
    t = texto.replace("R$", "").strip()
    return Decimal(t.replace(".", "").replace(",", ".")) if re.fullmatch(r"-?\d{1,3}(\.\d{3})*,\d{2}|-?\d+,\d{2}", t) else None


def data_br(texto: str) -> dt.date | None:
    try:
        return dt.datetime.strptime(texto.strip(), "%d/%m/%Y").date()
    except ValueError:
        return None


def linhas_de_pagamento(tabela: dict) -> list[dict]:
    """Linhas de dados da grade, pelo nome das colunas; cabeçalho e rodapé de páginas ficam de fora."""
    linhas = [[c.strip() for c in linha["celulas"]] for linha in tabela["linhas"]]
    cab = next((c for c in linhas if "Valor" in c and "Data de pagamento" in c), None)
    if not cab:
        return []
    saida = []
    for celulas in linhas:
        if len(celulas) != len(cab):
            continue
        d = dict(zip(cab, celulas))
        valor, data = reais(d["Valor"]), data_br(d["Data de pagamento"])
        if valor is None or data is None:
            continue
        saida.append({"valor": valor, "data": data, "tipo": d.get("Tipo de pagamento", ""),
                      "quem": (d.get("CPF") or d.get("CNPJ") or "", d.get("Nome do Favorecido", ""))})
    return saida


def totais(pagamentos: list[dict]) -> dict:
    datas = [p["data"] for p in pagamentos]
    return {
        "pagamentos": len(pagamentos),
        "total": float(sum((p["valor"] for p in pagamentos), Decimal(0))),
        "favorecidos": len({p["quem"] for p in pagamentos}),
        "primeira_data": min(datas).isoformat() if datas else None,
        "ultima_data": max(datas).isoformat() if datas else None,
    }


def achar_projeto(cli: Cliente, portal: str, ano: int, projeto: int) -> tuple[Pagina, str, str]:
    pag = cli.pagina(url_busca(portal, ano))
    for numero in range(2, PAGINAS_MAX):
        grade = pag.grade("gvProjetos")
        if not grade:
            raise Falha("a busca não devolveu a tabela de projetos (o portal mudou?)")
        for linha in grade["linhas"]:
            alvo = next((a for a, _ in linha["links"] if a.endswith("lbtVisualizar")), None)
            if alvo and any(re.match(rf"\s*{projeto}\s*-", c) for c in linha["celulas"]):
                return pag, alvo, linha["celulas"][-1].strip()
        prox = pag.link_de_pagina("gvProjetos", numero)
        if not prox:
            break
        pag = cli.postback(pag, *prox)
    raise Falha(f"projeto {projeto} não está na busca do ano {ano}")


def coletar(cli: Cliente, portal: str, ano: int, projeto: int, gravar=lambda r: None) -> dict:
    resultado = {"portal": portal, "projeto": projeto, "ano_inicio": ano,
                 "coletado_em": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
                 "completo": False, "faltou": [], "grupos": {}}
    todos: list[dict] = []
    try:
        if not cli.permitido(url_busca(portal, ano)):
            raise Falha("o robots.txt do portal não permite esta consulta")
        pag, alvo, aprovado = achar_projeto(cli, portal, ano, projeto)
        valor = reais(aprovado)
        resultado["valor_aprovado"] = float(valor) if valor is not None else None
        detalhe = cli.postback(pag, alvo)
        for grupo, nome in GRADES.items():
            pagamentos: list[dict] = []
            numero, anterior = 1, None
            try:
                while True:
                    grade = detalhe.grade(nome)
                    if not grade:
                        if numero == 1:
                            resultado["faltou"].append(f"{grupo}: tabela não apareceu (projeto sem esse tipo de pagamento ou portal mudou)")
                        break
                    linhas = linhas_de_pagamento(grade)
                    assinatura = [(x["quem"], x["data"], x["valor"], x["tipo"]) for x in linhas]
                    if not linhas or assinatura == anterior:
                        raise Falha(f"página {numero} veio vazia ou repetida")
                    anterior = assinatura
                    pagamentos += linhas
                    cli.eco(f"{grupo}: página {numero}, {len(pagamentos)} pagamentos")
                    prox = detalhe.link_de_pagina(nome, numero + 1)
                    if not prox:
                        break
                    if numero >= PAGINAS_MAX:
                        raise Falha(f"mais de {PAGINAS_MAX} páginas")
                    detalhe = cli.postback(detalhe, *prox)
                    numero += 1
            except Falha as e:
                resultado["faltou"].append(f"{grupo}: parou na página {numero}: {e}")
            resultado["grupos"][grupo] = {
                **totais(pagamentos), "paginas": numero,
                "por_tipo": {t: totais([p for p in pagamentos if p["tipo"] == t]) for t in sorted({p["tipo"] for p in pagamentos}) if t},
            }
            todos += pagamentos
            resultado["total_pago_lido"] = totais(todos)["total"]
            gravar(resultado)
        resultado["completo"] = not resultado["faltou"]
    except Falha as e:
        resultado["faltou"].append(str(e))
    bolsas = [p for p in todos if "bolsa" in p["tipo"].lower()]
    resultado["total_pago_lido"] = totais(todos)["total"]
    resultado["pagamentos_lidos"] = len(todos)
    resultado["bolsas"] = totais(bolsas)
    resultado["requisicoes"] = cli.requisicoes
    gravar(resultado)
    return resultado


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--portal", default=PORTAL, help="endereço do Default.aspx do portal Conveniar")
    p.add_argument("--ano", type=int, default=2024, help="ano de início do projeto")
    p.add_argument("--projeto", type=int, default=167, help="número do projeto no portal (o 167 é o Pé-de-Meia)")
    p.add_argument("--saida", type=Path, default=Path("saida"), help="pasta do resultado")
    a = p.parse_args(argv)
    host = urllib.parse.urlsplit(a.portal).hostname
    arquivo = a.saida / f"totais-{host}-{a.projeto}.json"
    a.saida.mkdir(parents=True, exist_ok=True)

    def gravar(r):
        arquivo.write_text(json.dumps(r, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    r = coletar(Cliente(), a.portal, a.ano, a.projeto, gravar)
    print(json.dumps(r, ensure_ascii=False, indent=2))
    print("\n--- O que faltou ---")
    print("\n".join(r["faltou"]) or "nada")
    print("escrito", arquivo)
    return 0 if r["completo"] else 1


if __name__ == "__main__":
    sys.exit(main())
