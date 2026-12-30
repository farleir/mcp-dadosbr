import base64
import gzip
import io
import json
import shutil
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import catalog  # noqa: E402
import coletar_conveniar as cc  # noqa: E402
import crawler as cr  # noqa: E402
import gerar_notebook_crawler  # noqa: E402
import importar_resultado as imp  # noqa: E402
import varrer_portais as v  # noqa: E402

BASE = "https://ufx.br"
HTML = {"content-type": "text/html; charset=utf-8"}


def pagina(corpo, titulo="Universidade"):
    return (200, HTML, f"<title>{titulo}</title>{corpo}")


SITE = {
    f"{BASE}/transparencia": pagina(
        '<a href="/teds">Termos de Execução Descentralizada</a> <a href="/arq/teds-2026.xlsx">Planilha de TEDs</a>'
        '<a href="https://fundacao.conveniar.com.br/portaltransparencia/Default.aspx">Portal da Transparência da fundação</a>'
        '<a href="https://loja.example.com/">Loja</a> <a href="javascript:void(0)">x</a> <a href="/instavel">Convênios</a>'),
    f"{BASE}/teds": pagina('<a href="/arq/ted-123.456.789-09.pdf">TED</a> <a href="/arq/ted-5.pdf">TED 5 fulano@ufx.br</a>', "TEDs"),
    "https://fundacao.conveniar.com.br/portaltransparencia/Default.aspx": pagina("<p>projetos</p>", "Portal da Transparência"),
}


class Web:
    def __init__(self, paginas):
        self.paginas, self.pedidos, self.instavel = paginas, [], 0

    def __call__(self, url, metodo="GET", headers=None, limite=None):
        self.pedidos.append(url)
        if url.endswith("/robots.txt"):
            return v.Resposta(404, url, {})
        if url.endswith("/instavel"):
            self.instavel += 1
            return v.Resposta(429, url, {"retry-after": "7"})
        if url not in self.paginas:
            raise OSError("fora do ar")
        st, h, corpo = self.paginas[url]
        return v.Resposta(st, url, h, corpo.encode())


class CrawlerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.pasta = Path(self.tmp.name) / "crawler"
        v._gravar(self.pasta / "sementes.json", {"incluir_fontes_do_catalogo": False, "sementes": [{"url": f"{BASE}/transparencia"}]})
        self.web, self.esperas = Web(SITE), []

    def tearDown(self):
        self.tmp.cleanup()

    def rodar(self):
        c = cr.Crawler(pasta=self.pasta, dir_fontes=self.pasta / "nada", http_fn=self.web,
                       dormir=self.esperas.append, eco=lambda s: None)
        return c, c.rodar()

    def test_segue_links_acha_arquivos_e_descobre_site(self):
        _, r = self.rodar()
        ufx = json.loads((self.pasta / "achados" / "ufx.br.json").read_text())["achados"]
        urls = {a["url"]: a for a in ufx}
        self.assertEqual(urls[f"{BASE}/arq/teds-2026.xlsx"]["formato"], "xlsx")
        self.assertEqual(urls[f"{BASE}/arq/ted-5.pdf"]["titulo"], "TED 5 [e-mail omitido]")
        self.assertFalse(any("456.789" in u for u in urls), "URL com CPF não entra")
        self.assertIn("fundacao.conveniar.com.br", r["sites_novos"])
        self.assertFalse(any("example.com" in u for u in self.web.pedidos))

    def test_429_repete_com_retry_after_e_registra_o_que_faltou(self):
        _, r = self.rodar()
        self.assertEqual(self.web.instavel, cr.TENTATIVAS)
        self.assertIn(7, self.esperas)
        relatorio = (self.pasta / "relatorio.md").read_text()
        self.assertIn("muitos pedidos (429)", relatorio)
        self.assertIn(f"{BASE}/instavel", relatorio)

    def test_falha_passageira_no_robots_nao_descarta_o_site(self):
        web, falhou = self.web, []

        def http(url, *a, **k):
            if url.endswith("ufx.br/robots.txt") and not falhou:
                falhou.append(url)
                raise OSError("caiu")
            return web(url, *a, **k)

        self.web = http
        _, r = self.rodar()
        self.assertEqual(falhou, [f"{BASE}/robots.txt"])
        self.assertNotIn("ufx.br", r["suspensos"])
        self.assertTrue((self.pasta / "achados" / "ufx.br.json").exists())

    def test_segunda_execucao_continua_sem_repetir_paginas(self):
        self.rodar()
        antes = len([u for u in self.web.pedidos if u == f"{BASE}/teds"])
        self.rodar()
        self.assertEqual(len([u for u in self.web.pedidos if u == f"{BASE}/teds"]), antes)

    def test_achados_entram_no_pacote_do_mcp_como_descobertos(self):
        self.rodar()
        regs = catalog.carregar_crawler(self.pasta / "achados")
        self.assertEqual(catalog.validar_crawler(regs), [])
        p = catalog.pacote(catalog.carregar(), crawler=regs)
        self.assertIn(f"{BASE}/arq/teds-2026.xlsx", [d["url"] for d in p["descobertos"]])


class ResultadoAnteriorTest(unittest.TestCase):
    """O zip baixado no Colab volta para o catálogo e para a execução seguinte."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def zip_resultado(self, nome="r.zip", vista="2026-12-29T10:00:00+00:00", totais=None):
        caminho = self.tmp / nome
        achado = {"url": f"{BASE}/a.pdf", "formato": "pdf", "titulo": "TED fulano@ufx.br", "relevancia": 9,
                  "visto_primeiro_em": vista, "visto_ultimo_em": vista, "nome": "Pessoa A"}
        with zipfile.ZipFile(caminho, "w") as z:
            z.writestr("crawler/estado.json", json.dumps({
                "atualizado_em": vista, "vistas": {f"{BASE}/teds": {"em": vista, "status": 200}},
                "fila": [[5, 1, f"{BASE}/fila"], [5, 1, f"{BASE}/teds"], [9, 1, "file:///etc/passwd"]]}))
            z.writestr("crawler/achados/ufx.br.json", json.dumps({"host": "ufx.br", "atualizado_em": vista, "achados": [
                achado, {"url": "https://outro.gov.br/x", "formato": "html"}]}))
            z.writestr("crawler/achados/../../fora.json", json.dumps({"achados": [achado]}))
            if totais:
                z.writestr("totais/totais-fundepes.conveniar.com.br-167.json", json.dumps(totais))
        return caminho

    def test_junta_sem_repetir_sem_dado_pessoal_e_sem_sair_da_pasta(self):
        pasta = self.tmp / "crawler"
        r1 = cr.juntar(pasta, self.zip_resultado())
        r2 = cr.juntar(pasta, self.zip_resultado())
        self.assertEqual((r1["achados_novos"], r2["achados_novos"], r2["vistas"], r2["fila"]), (1, 0, 1, 1))
        self.assertFalse((self.tmp / "fora.json").exists())
        self.assertEqual([p.name for p in (pasta / "achados").iterdir()], ["ufx.br.json"])
        texto = (pasta / "achados" / "ufx.br.json").read_text(encoding="utf-8")
        self.assertNotIn("fulano@", texto)
        self.assertNotIn("Pessoa A", texto)

    def test_importa_so_os_numeros_e_atualiza_a_fonte(self):
        cat = self.tmp / "catalog"
        (cat / "fontes").mkdir(parents=True)
        fonte = cat / "fontes" / "f.json"
        fonte.write_text(json.dumps({"id": "f", "url": cc.PORTAL, "recursos": []}))
        totais = {"portal": cc.PORTAL, "projeto": 167, "ano_inicio": 2024, "coletado_em": "2026-12-29T15:00:00+00:00",
                  "completo": True, "faltou": [], "valor_aprovado": 100.0, "total_pago_lido": 40.0, "pagamentos_lidos": 2,
                  "nomes": ["Pessoa A"], "bolsas": {"total": 30.0, "pagamentos": 1, "favorecidos": 1, "nome": "Pessoa A"},
                  "grupos": {"pessoa_fisica": {"total": 40.0, "primeira_data": "2026-01-02", "ultima_data": "2026-02-03"}}}
        faltou = imp.importar([self.zip_resultado(totais=totais)], cat)
        self.assertEqual(faltou, [])
        gravado = (cat / "totais" / "fundepes.conveniar.com.br-167.json").read_text() + fonte.read_text(encoding="utf-8")
        self.assertNotIn("Pessoa A", gravado)
        recurso = json.loads(fonte.read_text(encoding="utf-8"))["recursos"][0]
        self.assertIn("Pago: R$ 40,00 em 2 pagamentos, de 02/01/2026 a 03/02/2026", recurso["descricao"])
        # uma leitura incompleta não apaga a completa
        faltou = imp.importar([self.zip_resultado("p.zip", totais={**totais, "completo": False, "total_pago_lido": 1.0})], cat)
        self.assertTrue(any("mantida a soma" in f for f in faltou), faltou)

    def test_zip_sem_crawler_vira_item_do_que_faltou(self):
        vazio = self.tmp / "v.zip"
        with zipfile.ZipFile(vazio, "w") as z:
            z.writestr("leia.txt", "nada")
        faltou = imp.importar([vazio], self.tmp / "catalog")
        self.assertTrue(any("crawler não importado" in f for f in faltou), faltou)

    def test_notebook_leva_o_estado_do_catalogo(self):
        cr.juntar(self.tmp / "crawler", self.zip_resultado())
        blob = base64.b64decode(gerar_notebook_crawler.estado_anterior(self.tmp / "crawler"))
        textos = json.loads(gzip.decompress(blob))
        self.assertEqual(sorted(textos), ["achados/ufx.br.json", "estado.json"])
        celulas = ["".join(c["source"]) for c in json.loads(gerar_notebook_crawler.SAIDA.read_text(encoding="utf-8"))["cells"]]
        self.assertTrue(any("for x in ('--continuar-de', str(origem))" in c for c in celulas))


GRADE = "ctl00$C$InformacoesProjetoUserControl$"
ID = "ctl00_C_InformacoesProjetoUserControl_"


def grade(nome, linhas, proxima=None):
    pager = ""
    if proxima:
        pager = (f'<tr><td colspan="5"><table><tr><td><span>1</span></td><td>'
                 f'<a href="javascript:__doPostBack(&#39;{GRADE}{nome}&#39;,&#39;Page${proxima}&#39;)">{proxima}</a></td></tr></table></td></tr>')
    corpo = "".join("<tr>" + "".join(f"<td>{c}</td>" for c in linha) + "</tr>" for linha in linhas)
    cab = "".join(f"<th>{c}</th>" for c in ("CPF", "Nome do Favorecido", "Tipo de pagamento", "Data de pagamento", "Valor"))
    return f'<table id="{ID}{nome}"><tr>{cab}</tr>{corpo}{pager}</table>'


def form(corpo, estado):
    return (f'<form action="./Default.aspx?x=1"><input type="hidden" name="__VIEWSTATE" value="{estado}">'
            f'<input type="text" name="ano" value="2024"><input type="submit" name="btn" value="ok">{corpo}</form>')


class Resposta(io.BytesIO):
    def __init__(self, url, texto):
        super().__init__(texto.encode())
        self.url = url

    def geturl(self):
        return self.url


class Portal:
    """Imita o fluxo do Conveniar: busca, detalhe por postback e paginação de uma grade."""

    def __init__(self, falhar_pagina_2=False):
        self.posts, self.falhar = [], falhar_pagina_2

    def __call__(self, req, timeout=None):
        url = req.full_url
        if url.endswith("/robots.txt"):
            raise urllib.error.HTTPError(url, 404, "nao", {}, None)
        dados = dict(urllib.parse.parse_qsl(req.data.decode())) if req.data else None
        if dados is None:
            link = ('<a href=\'javascript:WebForm_DoPostBackWithOptions(new WebForm_PostBackOptions('
                    '"ctl00$C$gvProjetos$ctl02$lbtVisualizar", "", true, "", "", false, true))\'>ver</a>')
            return Resposta(url, form(f'<table id="ctl00_C_gvProjetos"><tr><th></th><th>Ref</th><th>Valor</th></tr>'
                                      f'<tr><td>{link}</td><td>167 - 2063 - Projeto</td><td>31.579.080,00</td></tr></table>', "busca"))
        self.posts.append(dados)
        alvo = dados["__EVENTTARGET"]
        a = ["***.111.111-**", "Pessoa A", "Pagamento de Bolsa Pesquisa", "30/04/2026", "4.000,00"]
        b = ["***.222.222-**", "Pessoa B", "Diárias", "02/05/2026", "1.234,56"]
        if alvo.endswith("lbtVisualizar"):
            return Resposta(url, form(grade("gvPagamentoPessoaFisica", [a, b], proxima=2), "detalhe1"))
        if self.falhar:
            raise OSError("caiu")
        assert dados["__VIEWSTATE"] == "detalhe1" and dados["__EVENTARGUMENT"] == "Page$2" and "btn" not in dados
        c = ["***.111.111-**", "Pessoa A", "Pagamento de Bolsa Pesquisa", "29/05/2026", "4.000,00"]
        return Resposta(url, form(grade("gvPagamentoPessoaFisica", [c]), "detalhe2"))


class ConveniarTest(unittest.TestCase):
    def coletar(self, portal):
        cli = cc.Cliente(dormir=lambda s: None, abrir=portal, eco=lambda s: None)
        return cc.coletar(cli, cc.PORTAL, 2024, 167)

    def test_soma_totais_percorrendo_paginas_sem_guardar_nomes(self):
        r = self.coletar(Portal())
        pf = r["grupos"]["pessoa_fisica"]
        self.assertEqual((pf["paginas"], pf["pagamentos"], pf["total"], pf["favorecidos"]), (2, 3, 9234.56, 2))
        self.assertEqual((r["bolsas"]["total"], r["bolsas"]["pagamentos"], r["bolsas"]["favorecidos"]), (8000.0, 2, 1))
        self.assertEqual(r["bolsas"]["ultima_data"], "2026-05-29")
        self.assertEqual(r["valor_aprovado"], 31579080.0)
        texto = json.dumps(r, ensure_ascii=False)
        self.assertNotIn("Pessoa A", texto)
        self.assertNotIn("111.111", texto)
        # as duas grades que o projeto falso não tem ficam registradas como falta
        self.assertFalse(r["completo"])
        self.assertEqual(len(r["faltou"]), 2)

    def test_queda_no_meio_marca_incompleto_e_guarda_o_parcial(self):
        r = self.coletar(Portal(falhar_pagina_2=True))
        self.assertFalse(r["completo"])
        self.assertEqual(r["total_pago_lido"], 5234.56)
        self.assertTrue(any("parou na página 1" in f for f in r["faltou"]), r["faltou"])


if __name__ == "__main__":
    unittest.main()
