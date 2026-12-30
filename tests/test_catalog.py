import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import catalog  # noqa: E402


class CatalogoTest(unittest.TestCase):
    def setUp(self):
        self.cat = catalog.carregar()

    def test_catalogo_real_valido(self):
        self.assertEqual(catalog.validar(self.cat), [])

    def test_mapa_em_dia(self):
        self.assertEqual(catalog.MAPA.read_text(encoding="utf-8"), catalog.gerar_mapa(self.cat))

    def test_rejeita_cpf_como_chave(self):
        cat = copy.deepcopy(self.cat)
        cat["fontes"][0]["chaves"] = ["cpf"]
        self.assertTrue(any("LGPD" in e for e in catalog.validar(cat)))

    def test_rejeita_ckan_sem_action_api(self):
        cat = copy.deepcopy(self.cat)
        ckan = next(f for f in cat["fontes"] if f["tipo"] == "ckan")
        ckan["api_base"] = "https://exemplo.gov.br/"
        self.assertTrue(any("api/3/action" in e for e in catalog.validar(cat)))

    def test_rejeita_id_repetido(self):
        cat = copy.deepcopy(self.cat)
        cat["fontes"].append(copy.deepcopy(cat["fontes"][0]))
        self.assertTrue(any("repetido" in e for e in catalog.validar(cat)))

    def test_lote_prefeituras_sc(self):
        fontes = {f["id"]: f for f in self.cat["fontes"]}
        for i in ("prefeitura-joinville", "prefeitura-chapeco", "prefeitura-balneario-camboriu", "prefeitura-blumenau"):
            f = fontes[i]
            self.assertTrue(str(f["municipio"]["codigo_ibge"]).startswith("42"), i)
            self.assertTrue(f.get("recursos"), i)
            for r in f["recursos"]:
                self.assertTrue(r["url"].startswith("https://"), r["id"])
                self.assertIn(str(f["municipio"]["codigo_ibge"]), r["codigo_ibge"], r["id"])

    def test_rejeita_municipio_mal_formado(self):
        cat = copy.deepcopy(self.cat)
        f = next(x for x in cat["fontes"] if x.get("municipio"))
        f["municipio"] = {"codigo_ibge": "420910", "nome": "", "uf": "sc"}
        erros = catalog.validar(cat)
        self.assertTrue(any("7 dígitos" in e for e in erros))
        self.assertTrue(any("municipio.nome" in e for e in erros))
        self.assertTrue(any("municipio.uf" in e for e in erros))

    def test_rejeita_recurso_de_outro_municipio(self):
        cat = copy.deepcopy(self.cat)
        f = next(x for x in cat["fontes"] if x.get("municipio") and x.get("recursos"))
        for valor in (["4205407"], [], None):
            f["recursos"][0]["codigo_ibge"] = valor
            self.assertTrue(any("inclui o município da fonte" in e for e in catalog.validar(cat)), valor)
        del f["recursos"][0]["codigo_ibge"]
        self.assertTrue(any("inclui o município da fonte" in e for e in catalog.validar(cat)))

    def test_pacote_inclui_municipios_das_fontes_sem_semente(self):
        p = catalog.pacote(self.cat)
        nomes = {m["nome"] for m in p["municipios"]}
        self.assertTrue({"Joinville", "Chapecó", "Balneário Camboriú", "Blumenau"} <= nomes)

    def test_pacote_nao_duplica_semente(self):
        semente = [{"codigo_ibge": "4209102", "nome": "Joinville", "uf": "SC", "microrregiao": "Joinville"}]
        p = catalog.pacote(self.cat, municipios=semente)
        joinville = [m for m in p["municipios"] if m["codigo_ibge"] == "4209102"]
        self.assertEqual(len(joinville), 1)
        self.assertEqual(joinville[0].get("microrregiao"), "Joinville")

    def test_pacote_esconde_descoberto_ja_curado(self):
        curado = next(r for f in self.cat["fontes"] for r in f.get("recursos", []) if f.get("municipio"))
        varredura = [{"municipio": {"codigo_ibge": "4209102", "nome": "Joinville", "uf": "SC"}, "achados": [
            {"url": curado["url"], "formato": "pdf", "relevancia": 9},
            {"url": "https://www.joinville.sc.gov.br/outro.csv", "formato": "csv", "relevancia": 1},
        ]}]
        urls = [d["url"] for d in catalog.pacote(self.cat, varredura)["descobertos"]]
        self.assertEqual(urls, ["https://www.joinville.sc.gov.br/outro.csv"])

    def test_sondar_ckan_com_stub(self):
        respostas = {
            "status_show": {"result": {"ckan_version": "2.9.2", "extensions": ["datastore"]}},
            "package_search?rows=0": {"result": {"count": 598}},
            "organization_list": {"result": ["ciga", "cincatarina"]},
        }

        def stub(url):
            return respostas[url.rsplit("/", 1)[1]]

        r = catalog.sondar_ckan("https://x.sc.gov.br/api/3/action/", get_json=stub)
        self.assertEqual(r["ckan_version"], "2.9.2")
        self.assertTrue(r["datastore"])
        self.assertEqual(r["datasets"], 598)
        self.assertEqual(r["organizacoes"], ["ciga", "cincatarina"])

    def test_sondar_ckan_tolera_falha(self):
        def falha(url):
            raise TimeoutError("sem rede")

        r = catalog.sondar_ckan("https://x.sc.gov.br/api/3/action/", get_json=falha)
        self.assertIn("erro_status", r)
        self.assertIn("erro_busca", r)


if __name__ == "__main__":
    unittest.main()
