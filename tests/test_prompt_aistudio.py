import json
import sys
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "scripts"))

import gerar_prompt_aistudio as gp  # noqa: E402


class TestPromptAIStudio(unittest.TestCase):
    def setUp(self):
        self.catalogo = json.loads((RAIZ / "catalogo.json").read_text(encoding="utf-8"))
        self.texto = gp.montar(self.catalogo)

    def test_leva_todas_as_fontes_e_urls_dos_recursos(self):
        for f in self.catalogo["fontes"]:
            self.assertIn(f"fonte:{f['id']}", self.texto)
            for r in f.get("recursos", []):
                self.assertIn(r["url"], self.texto)

    def test_nao_leva_notas_internas(self):
        dados = gp.compactar(self.catalogo)
        self.assertNotIn("notas", dados["fontes"][0])
        self.assertNotIn('"verificacao"', self.texto)

    def test_status_sem_verificacao_vira_a_validar(self):
        self.assertEqual(gp._status(None), "a_validar")


if __name__ == "__main__":
    unittest.main()
