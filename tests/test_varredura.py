import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import catalog  # noqa: E402
import varrer_portais as v  # noqa: E402

BASE = "https://www.palhoca.sc.gov.br"
PAGINAS = {
    "/robots.txt": (200, {"content-type": "text/plain"}, "User-agent: *\nDisallow: /privado\n"),
    "/": (200, {"content-type": "text/html; charset=utf-8", "etag": '"h1"'},
          '<title>Prefeitura</title><a href="/transparencia">Transparência</a> <a href="/privado/x">Restrito</a><a href="/privado/dados.csv">Planilha restrita</a>'
          '<a href="https://www.youtube.com/x">vídeo</a> <a href="/noticias">Notícias</a>'),
    "/transparencia": (200, {"content-type": "text/html"},
                       '<a href="/arq/frota-2025.csv">Frota 2025 (CSV)</a>'
                       '<a href="/arq/decreto-12.pdf">Decreto 12</a>'
                       '<a href="/arq/rreo-2025.pdf">RREO 2025</a>'
                       '<a href="/arq/servidor.xlsx">Folha 123.456.789-09</a>'
                       '<a href="/dados-abertos">Dados abertos do município</a>'
                       '<a href="https://transparencia.empresa.com.br/palhoca/receitas.csv">Receitas</a>'),
    "/dados-abertos": (200, {"content-type": "text/html"}, "<p>vazio</p>"),
    "/noticias": (200, {"content-type": "text/html"}, "<p>notícias</p>"),
    "/arq/frota-2025.csv": (200, {"content-type": "text/csv", "content-length": "1234", "last-modified": "Mon, 01 Dec 2025 10:00:00 GMT"}, ""),
    "/arq/rreo-2025.pdf": (200, {"content-type": "application/pdf", "content-length": "999"}, ""),
    "/arq/servidor.xlsx": (200, {"content-type": "application/octet-stream"}, ""),
}


class Site:
    def __init__(self, paginas=PAGINAS, base=BASE):
        self.paginas, self.base, self.log = paginas, base, []

    def __call__(self, url, metodo="GET", headers=None, limite=None):
        self.log.append((metodo, url, dict(headers or {})))
        if not url.startswith(self.base):
            raise OSError("host inexistente")
        caminho = url[len(self.base):] or "/"
        if caminho not in self.paginas:
            return v.Resposta(404, url, {})
        st, h, corpo = self.paginas[caminho]
        if headers and headers.get("If-None-Match") and headers["If-None-Match"] == h.get("etag"):
            return v.Resposta(304, url, h)
        return v.Resposta(st, url, h, corpo.encode() if metodo == "GET" else b"")


MUN = {"codigo_ibge": "4211900", "nome": "Palhoça", "uf": "SC", "candidatos": v.candidatos("Palhoça", "SC")}


def varredor(site, **kw):
    return v.Varredor(http_fn=site, dormir=lambda s: None, **kw)


class VarreduraTest(unittest.TestCase):
    def test_candidatos_e_slug(self):
        self.assertEqual(v.candidatos("Balneário Camboriú", "SC")[0], "https://www.balneariocamboriu.sc.gov.br/")
        self.assertEqual(v.slug("São José do Cedro"), "saojosedocedro")

    def test_varre_respeitando_robots_e_so_metadados(self):
        site = Site()
        r = varredor(site).varrer(MUN)
        self.assertEqual(r["portal"]["status"], "ok")
        urls = {a["url"]: a for a in r["achados"]}
        self.assertIn(BASE + "/arq/frota-2025.csv", urls)
        self.assertIn(BASE + "/arq/rreo-2025.pdf", urls)  # PDF com cara de dado entra
        self.assertNotIn(BASE + "/arq/decreto-12.pdf", urls)  # ato administrativo fica fora
        self.assertNotIn(BASE + "/privado/dados.csv", urls)  # robots.txt fecha: nem o link entra
        self.assertIn(BASE + "/dados-abertos", urls)  # página de dados entra como html
        self.assertIn("https://transparencia.empresa.com.br/palhoca/receitas.csv", urls)  # link externo só registrado
        csv = urls[BASE + "/arq/frota-2025.csv"]
        self.assertEqual(csv["tamanho_bytes"], 1234)
        self.assertEqual(csv["formato"], "csv")
        self.assertIn("[CPF omitido]", urls[BASE + "/arq/servidor.xlsx"]["titulo"])
        visitados = [(m, u) for m, u, _ in site.log]
        self.assertFalse(any("/privado" in u for _, u in visitados), "robots.txt proíbe /privado")
        self.assertFalse(any("youtube" in u or "empresa.com.br" in u for _, u in visitados), "não sai do site")
        self.assertTrue(all(m == "HEAD" for m, u in visitados if "/arq/" in u), "arquivo só recebe HEAD")

    def test_pagina_sem_mudanca_usa_etag(self):
        site = Site()
        primeira = varredor(site).varrer(MUN)
        site.log.clear()
        segunda = varredor(site).varrer(MUN, primeira)
        cond = [h for m, u, h in site.log if u == BASE + "/" and m == "GET"]
        self.assertEqual(cond[0].get("If-None-Match"), '"h1"')
        self.assertEqual({a["url"] for a in segunda["achados"]}, {a["url"] for a in primeira["achados"]})

    def test_robots_que_bloqueia_tudo(self):
        paginas = {**PAGINAS, "/robots.txt": (200, {}, "User-agent: *\nDisallow: /\n")}
        r = varredor(Site(paginas)).varrer(MUN)
        self.assertEqual(r["portal"]["status"], "nao_encontrado")
        self.assertEqual(r["achados"], [])

    def test_portal_inexistente(self):
        r = varredor(Site(base="https://outro.gov.br")).varrer(MUN)
        self.assertEqual(r["portal"]["status"], "nao_encontrado")
        self.assertEqual(len(r["portal"]["tentativas"]), 2)

    def test_prazo_esgotado_para_a_varredura(self):
        relogio = iter([0, 0, 0] + [999] * 100)
        vv = v.Varredor(http_fn=Site(), dormir=lambda s: None, relogio=lambda: next(relogio), prazo=10)
        r = vv.varrer(MUN)
        self.assertLess(r.get("paginas_visitadas_nesta_execucao", 0), 3)

    def test_lote_em_rodizio_com_exclusao_e_semente(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            ibge = [{"id": 4211900, "nome": "Palhoça", "microrregiao": {"nome": "Florianópolis", "mesorregiao": {"UF": {"sigla": "SC"}}}},
                    {"id": 4202305, "nome": "Biguaçu", "microrregiao": {"nome": "Florianópolis", "mesorregiao": {"UF": {"sigla": "SC"}}}}]
            sem = v.semear("SC", get_json=lambda url: ibge, dir_base=base)
            self.assertEqual([m["codigo_ibge"] for m in sem["municipios"]], ["4202305", "4211900"])
            (base / "sc" / "excluir.json").write_text(json.dumps(["www.biguacu.sc.gov.br"]))
            r = v.varrer_lote("SC", 5, 10, varredor=varredor(Site()), dir_base=base)
            self.assertEqual([m["portal"] for m in r["municipios"]], ["excluido_a_pedido", "ok"])
            self.assertEqual(r["estado"]["cursor"], 2)
            self.assertEqual(r["estado"]["voltas"], 1)
            regs = catalog.carregar_varredura(base)
            self.assertEqual(catalog.validar_varredura(regs), [])
            p = catalog.pacote({"fontes": [], "versao": 1}, regs, [], catalog._municipios_semente(base))
            self.assertTrue(any(d["codigo_ibge"] == "4211900" and d["formato"] == "csv" for d in p["descobertos"]))
            self.assertEqual(len(p["municipios"]), 2)


class CatalogoArquivosTest(unittest.TestCase):
    def test_recurso_valido_e_invalido(self):
        bom = {"id": "frota", "titulo": "Frota", "url": "https://x.sc.gov.br/f.csv", "formato": "csv",
               "perguntas": ["Quanto gastou?"], "verificacao": {"data": "2026-12-25", "status": "a_validar"}}
        self.assertEqual(catalog.validar_recursos("f", [bom], {"cnpj"}), [])
        ruim = {**bom, "formato": "doc", "perguntas": [], "url": "http://x", "chaves": ["cpf"]}
        erros = " ".join(catalog.validar_recursos("f", [ruim], {"cnpj", "cpf"}))
        for trecho in ("formato inválido", "perguntas", "https", "LGPD"):
            self.assertIn(trecho, erros)

    def test_pacote_do_mcp_em_dia(self):
        cat = catalog.carregar()
        self.assertEqual(catalog.EXPORT_PACOTE.read_text(encoding="utf-8"), catalog.pacote_texto(cat))

    def test_nome_do_arquivo_bate_com_id(self):
        cat = catalog.carregar()
        cat["fontes"][0]["_arquivo"] = "outro.json"
        self.assertTrue(any("deve se chamar" in e for e in catalog.validar(cat)))


if __name__ == "__main__":
    unittest.main()
