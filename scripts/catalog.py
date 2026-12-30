#!/usr/bin/env python3
"""Catálogo estático de dados públicos (fonte da verdade do MCP local).

O catálogo é feito de arquivos versionados no GitHub e atualizados por PR:
  catalog/meta.json               versão, escopo, chaves de junção e ordem das fontes
  catalog/fontes/<id>.json        uma fonte por arquivo, com `recursos` opcionais (dados sem API)
  catalog/varredura/<uf>/...      achados da varredura automática de portais (não validados)
  catalog/indice/ckan/*.jsonl     metadados de datasets CKAN coletados por harvest_ckan.py

Comandos:
  validar   confere a estrutura de todos os arquivos do catálogo
  mapa      gera docs/CATALOGO_FONTES_SC.md a partir do catálogo
  exportar  gera catalogo.json na raiz (o pacote que o servidor MCP local lê)
  sondar    consulta portais CKAN ao vivo (status, nº de datasets, organizações)

Roda localmente. Nada aqui chama servidor pago nem banco de dados.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIR = ROOT / "catalog"
META = DIR / "meta.json"
FONTES = DIR / "fontes"
VARREDURA = DIR / "varredura"
INDICE_CKAN = DIR / "indice" / "ckan"
MAPA = ROOT / "docs" / "CATALOGO_FONTES_SC.md"
EXPORT_PACOTE = ROOT / "catalogo.json"  # lido pelo servidor MCP local (src/catalogo.js)
MAX_ACHADOS_POR_MUNICIPIO = 150  # limite no pacote do MCP; o arquivo da varredura guarda tudo
CRAWLER = DIR / "crawler" / "achados"
MAX_ACHADOS_POR_SITE = 60  # idem, para os sites achados pelo crawler
USER_AGENT = "PesquisaIAGov-Catalogo/0.1 (pesquisa academica; dados abertos SC)"

NIVEIS = {"municipal", "estadual", "federal"}
TIPOS = {"ckan", "rest", "arquivo", "a_definir"}
STATUS = {"verificado", "parcial", "a_validar", "indisponivel"}
# Campos opcionais do modelo (fontes e recursos). Ausente = "não informado" no site; nada é preenchido por suposição.
CAMPOS_TEXTO = ("descricao", "publicador", "frequencia", "metodologia", "limitacoes")
CAMPOS_LISTA = ("palavras_chave", "categorias")
CAMPOS_DATA = ("atualizado_em", "descoberto_em")
DATA_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")
CAMPOS = ("id", "nome", "nivel", "mantenedor", "tipo", "url", "api_base",
          "autenticacao", "ao_vivo", "temas", "chaves", "licenca", "verificacao")
# Recurso = onde está uma resposta que não tem API (planilha, CSV solto, PDF, página).
FORMATOS = {"csv", "xls", "xlsx", "ods", "json", "xml", "pdf", "zip", "html", "txt", "shp", "outro"}
CAMPOS_RECURSO = ("id", "titulo", "url", "formato", "perguntas", "verificacao")
ID_VALIDO = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def _ler(caminho: Path):
    return json.loads(caminho.read_text(encoding="utf-8"))


def carregar(dir_catalogo: Path = DIR) -> dict:
    """Monta o catálogo a partir dos arquivos (meta + uma fonte por arquivo)."""
    meta = _ler(dir_catalogo / "meta.json")
    ordem = meta.get("ordem", [])
    arquivos = {p.stem: p for p in sorted((dir_catalogo / "fontes").glob("*.json"))}
    ids = [i for i in ordem if i in arquivos] + [i for i in arquivos if i not in ordem]
    fontes = []
    for i in ids:
        f = _ler(arquivos[i])
        f["_arquivo"] = arquivos[i].name
        fontes.append(f)
    cat = {k: v for k, v in meta.items() if k != "ordem"}
    cat["fontes"] = fontes
    cat["_ordem_faltando"] = [i for i in ordem if i not in arquivos]
    return cat


def sem_internos(f: dict) -> dict:
    return {k: v for k, v in f.items() if not k.startswith("_")}


def validar(catalogo: dict) -> list[str]:
    erros: list[str] = []
    chaves_validas = set(catalogo.get("chaves_de_juncao", {}))
    vistos: set[str] = set()
    categorias = {c.get("id") for c in catalogo.get("categorias", [])}
    ids_fontes = {f.get("id") for f in catalogo.get("fontes", [])}
    for i in catalogo.get("_ordem_faltando", []):
        erros.append(f"meta.json: 'ordem' cita '{i}', mas não há catalog/fontes/{i}.json")
    for i, f in enumerate(catalogo.get("fontes", [])):
        ref = f.get("id") or f"#{i}"
        if f.get("_arquivo") and f.get("_arquivo") != f"{f.get('id')}.json":
            erros.append(f"{ref}: o arquivo deve se chamar {f.get('id')}.json (está {f['_arquivo']})")
        if f.get("id") and not ID_VALIDO.match(str(f["id"])):
            erros.append(f"{ref}: id só com minúsculas, dígitos e hífen")
        for campo in CAMPOS:
            if campo not in f:
                erros.append(f"{ref}: falta o campo '{campo}'")
        if ref in vistos:
            erros.append(f"{ref}: id repetido")
        vistos.add(ref)
        if f.get("nivel") not in NIVEIS:
            erros.append(f"{ref}: nivel inválido '{f.get('nivel')}'")
        if f.get("tipo") not in TIPOS:
            erros.append(f"{ref}: tipo inválido '{f.get('tipo')}'")
        if f.get("tipo") == "ckan" and not str(f.get("api_base") or "").endswith("/api/3/action/"):
            erros.append(f"{ref}: CKAN precisa de api_base terminando em /api/3/action/")
        for k in f.get("chaves", []):
            if k not in chaves_validas:
                erros.append(f"{ref}: chave de junção desconhecida '{k}'")
        if "cpf" in f.get("chaves", []):
            erros.append(f"{ref}: CPF não pode ser chave de junção (LGPD)")
        v = f.get("verificacao") or {}
        if v.get("status") not in STATUS:
            erros.append(f"{ref}: verificacao.status inválido '{v.get('status')}'")
        if not v.get("data"):
            erros.append(f"{ref}: verificacao.data obrigatória")
        erros += validar_municipio(ref, f)
        erros += validar_opcionais(ref, f, categorias, ids_fontes)
        for url in [f.get("url"), f.get("api_base"), *f.get("fontes_da_informacao", [])]:
            if url and not str(url).startswith("https://"):
                erros.append(f"{ref}: URL sem https: {url}")
        erros += validar_recursos(ref, f.get("recursos", []), chaves_validas)
        for r in f.get("recursos", []) if isinstance(f.get("recursos", []), list) else []:
            erros += validar_opcionais(f"{ref}/{r.get('id')}", r, categorias, ids_fontes)
    return erros


def validar_opcionais(ref: str, item: dict, categorias: set, ids_fontes: set) -> list[str]:
    erros = []
    for k in CAMPOS_TEXTO:
        if k in item and not (isinstance(item[k], str) and item[k].strip()):
            erros.append(f"{ref}: '{k}' deve ser um texto")
    for k in CAMPOS_LISTA:
        if k in item and not (isinstance(item[k], list) and all(isinstance(x, str) and x for x in item[k])):
            erros.append(f"{ref}: '{k}' deve ser uma lista de textos")
    for k in CAMPOS_DATA:
        if k in item and not DATA_ISO.match(str(item[k])):
            erros.append(f"{ref}: '{k}' deve ser uma data AAAA-MM-DD")
    for c in item.get("categorias", []) if isinstance(item.get("categorias"), list) else []:
        if c not in categorias:
            erros.append(f"{ref}: categoria desconhecida '{c}' (veja categorias em meta.json)")
    dicionario = item.get("dicionario")
    if dicionario is not None and not (isinstance(dicionario, list) and all(isinstance(d, dict) and d.get("campo") for d in dicionario)):
        erros.append(f"{ref}: 'dicionario' deve ser uma lista de {{campo, tipo, descricao}}")
    for rel in item.get("relacoes", []):
        if not (isinstance(rel, dict) and rel.get("com") in ids_fontes):
            erros.append(f"{ref}: 'relacoes' deve ser uma lista de {{com: id de fonte, tipo}}")
    return erros


def validar_municipio(ref: str, f: dict) -> list[str]:
    """Fonte de uma prefeitura: `municipio` = {codigo_ibge, nome, uf}; os recursos apontam para o mesmo código."""
    m = f.get("municipio")
    if m is None:
        return []
    if not isinstance(m, dict):
        return [f"{ref}: 'municipio' deve ser {{codigo_ibge, nome, uf}}"]
    erros = []
    cod = str(m.get("codigo_ibge") or "")
    if not re.fullmatch(r"\d{7}", cod):
        erros.append(f"{ref}: municipio.codigo_ibge deve ter 7 dígitos")
    if not str(m.get("nome") or "").strip():
        erros.append(f"{ref}: municipio.nome obrigatório")
    if not re.fullmatch(r"[A-Z]{2}", str(m.get("uf") or "")):
        erros.append(f"{ref}: municipio.uf deve ser a sigla da UF em maiúsculas")
    if f.get("nivel") != "municipal":
        erros.append(f"{ref}: só fonte municipal tem 'municipio'")
    for r in f.get("recursos", []):
        cods = r.get("codigo_ibge")
        if not isinstance(cods, list) or cod not in [str(c) for c in cods]:
            erros.append(f"{ref}/{r.get('id')}: codigo_ibge do recurso deve ser uma lista que inclui o município da fonte ({cod})")
    return erros


def validar_recursos(ref: str, recursos, chaves_validas: set[str]) -> list[str]:
    erros: list[str] = []
    if not isinstance(recursos, list):
        return [f"{ref}: 'recursos' deve ser uma lista"]
    vistos: set[str] = set()
    for j, r in enumerate(recursos):
        rref = f"{ref}/{r.get('id') or '#' + str(j)}"
        for campo in CAMPOS_RECURSO:
            if campo not in r:
                erros.append(f"{rref}: falta o campo '{campo}'")
        if r.get("id") in vistos:
            erros.append(f"{rref}: id de recurso repetido")
        vistos.add(r.get("id"))
        if r.get("id") and not ID_VALIDO.match(str(r["id"])):
            erros.append(f"{rref}: id só com minúsculas, dígitos e hífen")
        if r.get("url") and not str(r["url"]).startswith("https://"):
            erros.append(f"{rref}: URL sem https: {r['url']}")
        if r.get("formato") not in FORMATOS:
            erros.append(f"{rref}: formato inválido '{r.get('formato')}' (use {', '.join(sorted(FORMATOS))})")
        if not isinstance(r.get("perguntas"), list) or not r.get("perguntas"):
            erros.append(f"{rref}: 'perguntas' deve listar ao menos uma pergunta que o recurso responde")
        for k in r.get("chaves", []):
            if k not in chaves_validas:
                erros.append(f"{rref}: chave de junção desconhecida '{k}'")
        if "cpf" in r.get("chaves", []):
            erros.append(f"{rref}: CPF não pode ser chave de junção (LGPD)")
        per = r.get("periodo")
        if per is not None and not (isinstance(per, dict) and set(per) <= {"inicio", "fim", "notas"}):
            erros.append(f"{rref}: 'periodo' deve ser {{inicio, fim, notas}}")
        v = r.get("verificacao") or {}
        if v.get("status") not in STATUS:
            erros.append(f"{rref}: verificacao.status inválido '{v.get('status')}'")
        if not v.get("data"):
            erros.append(f"{rref}: verificacao.data obrigatória")
    return erros


def carregar_varredura(dir_varredura: Path = VARREDURA) -> list[dict]:
    """Arquivos por município gerados por scripts/varrer_portais.py (todas as UFs)."""
    if not dir_varredura.exists():
        return []
    return [_ler(p) for p in sorted(dir_varredura.glob("*/municipios/*.json"))]


def validar_varredura(registros: list[dict]) -> list[str]:
    erros = []
    for r in registros:
        cod = str((r.get("municipio") or {}).get("codigo_ibge") or "?")
        if not re.fullmatch(r"\d{7}", cod):
            erros.append(f"varredura {cod}: codigo_ibge deve ter 7 dígitos")
        for a in r.get("achados", []):
            if not str(a.get("url", "")).startswith(("https://", "http://")):
                erros.append(f"varredura {cod}: achado sem URL válida")
            if a.get("formato") not in FORMATOS:
                erros.append(f"varredura {cod}: formato inválido '{a.get('formato')}'")
    return erros


def carregar_crawler(dir_achados: Path = CRAWLER) -> list[dict]:
    """Arquivos por site gerados por scripts/crawler.py."""
    if not dir_achados.exists():
        return []
    return [_ler(p) for p in sorted(dir_achados.glob("*.json"))]


def validar_crawler(registros: list[dict]) -> list[str]:
    erros = []
    for r in registros:
        for a in r.get("achados", []):
            if not str(a.get("url", "")).startswith(("https://", "http://")):
                erros.append(f"crawler {r.get('host')}: achado sem URL válida")
            if a.get("formato") not in FORMATOS:
                erros.append(f"crawler {r.get('host')}: formato inválido '{a.get('formato')}'")
    return erros


def carregar_indice_ckan(dir_indice: Path = INDICE_CKAN) -> list[dict]:
    if not dir_indice.exists():
        return []
    regs = []
    for p in sorted(dir_indice.glob("*.jsonl")):
        regs += [json.loads(x) for x in p.read_text(encoding="utf-8").splitlines() if x.strip()]
    return regs


def _celula(valor) -> str:
    if valor is None:
        return "?"
    if isinstance(valor, bool):
        return "sim" if valor else "não (lote)"
    if isinstance(valor, list):
        return ", ".join(valor) or "-"
    return str(valor).replace("|", "/")


def gerar_mapa(catalogo: dict) -> str:
    linhas = [
        "# Mapa de fontes de dados públicos de SC",
        "",
        "> Gerado por `python scripts/catalog.py mapa` a partir de `catalog/fontes/`. Não edite à mão.",
        "",
        f"Atualizado em {catalogo.get('atualizado_em')}. Escopo: {catalogo.get('escopo')}.",
        "",
        "Status: **verificado** (testado ao vivo ou já usado em produção), **parcial** (página oficial lida, API não testada), **a_validar** (conhecida ou citada, falta conferir).",
        "",
    ]
    for nivel in ("estadual", "municipal", "federal"):
        fontes = [f for f in catalogo["fontes"] if f["nivel"] == nivel]
        if not fontes:
            continue
        linhas += [f"## {nivel.capitalize()}", "",
                   "| Fonte | Tipo | API ao vivo | Auth | Chaves | Licença | Status |",
                   "|---|---|---|---|---|---|---|"]
        for f in fontes:
            nome = f"[{f['nome']}]({f['url']})" if f.get("url") else f["nome"]
            linhas.append("| " + " | ".join([
                nome, f["tipo"], _celula(f["ao_vivo"]), _celula(f["autenticacao"]),
                _celula(f["chaves"]), _celula(f["licenca"]), f["verificacao"]["status"],
            ]) + " |")
        linhas.append("")
        for f in fontes:
            notas = f["verificacao"].get("notas")
            if notas:
                linhas.append(f"- **{f['id']}:** {notas}")
        linhas.append("")
        recursos = [(f, r) for f in fontes for r in f.get("recursos", [])]
        if recursos:
            linhas += ["Recursos curados (dados sem API):", ""]
            for f, r in recursos:
                linhas.append(f"- **{f['id']}/{r['id']}** ({r['formato']}, {r['verificacao']['status']}): "
                              f"[{r['titulo']}]({r['url']})")
            linhas.append("")
    linhas += ["## Chaves de junção", ""]
    for k, desc in catalogo.get("chaves_de_juncao", {}).items():
        linhas.append(f"- `{k}`: {desc}")
    return "\n".join(linhas) + "\n"


def _municipios_semente(dir_varredura: Path = VARREDURA) -> list[dict]:
    out = []
    for p in sorted(dir_varredura.glob("*/municipios.json")) if dir_varredura.exists() else []:
        for m in _ler(p).get("municipios", []):
            out.append({k: m.get(k) for k in ("codigo_ibge", "nome", "uf", "microrregiao", "regiao_imediata")})
    return out


def municipios_das_fontes(catalogo: dict, semente: list[dict] | None = None) -> list[dict]:
    """Semente do IBGE (varredura) mais os municípios das fontes de prefeituras que ainda não estão nela.

    Sem isso, enquanto a varredura não roda, o MCP não reconhece o nome do município no filtro de busca.
    """
    out = list(semente or [])
    vistos = {str(m.get("codigo_ibge")) for m in out}
    for m in catalogo.get("municipios", []):  # códigos conferidos, em meta.json
        if str(m.get("codigo_ibge")) not in vistos:
            out.append(dict(m))
            vistos.add(str(m["codigo_ibge"]))
    for f in catalogo.get("fontes", []):
        m = f.get("municipio")
        if m and str(m.get("codigo_ibge")) not in vistos:
            out.append({"codigo_ibge": str(m["codigo_ibge"]), "nome": m.get("nome"), "uf": m.get("uf")})
            vistos.add(str(m["codigo_ibge"]))
    return sorted(out, key=lambda m: str(m.get("codigo_ibge")))


def pacote(catalogo: dict, varredura: list[dict] | None = None, indice_ckan: list[dict] | None = None,
           municipios: list[dict] | None = None, crawler: list[dict] | None = None) -> dict:
    """Arquivo único que o MCP local lê: fontes, recursos, achados da varredura e índice CKAN."""
    varredura = varredura or []
    # Link já curado como recurso não volta como "descoberto" (não validado) da varredura.
    curados = {r.get("url") for f in catalogo.get("fontes", []) for r in f.get("recursos", [])}
    descobertos = []
    for r in varredura:
        mun = r.get("municipio") or {}
        portal = (r.get("portal") or {}).get("url")
        achados = sorted(r.get("achados", []), key=lambda a: (-(a.get("relevancia") or 0), a.get("url", "")))
        for a in [x for x in achados if x.get("url") not in curados][:MAX_ACHADOS_POR_MUNICIPIO]:
            descobertos.append({
                "url": a["url"], "formato": a["formato"], "titulo": a.get("titulo"),
                "pagina": a.get("pagina"), "tamanho_bytes": a.get("tamanho_bytes"),
                "modificado_em": a.get("modificado_em"), "visto_ultimo_em": a.get("visto_ultimo_em"),
                "codigo_ibge": mun.get("codigo_ibge"), "municipio": mun.get("nome"), "uf": mun.get("uf"),
                "portal": portal,
            })
    vistos = curados | {d["url"] for d in descobertos}
    for r in crawler or []:
        achados = sorted(r.get("achados", []), key=lambda a: (-(a.get("relevancia") or 0), a.get("url", "")))
        for a in [x for x in achados if x.get("url") not in vistos][:MAX_ACHADOS_POR_SITE]:
            descobertos.append({
                "url": a["url"], "formato": a["formato"], "titulo": a.get("titulo"), "pagina": a.get("pagina"),
                "visto_ultimo_em": a.get("visto_ultimo_em"), "portal": r.get("host"),
            })
    datas = [r.get("varrido_em") for r in varredura if r.get("varrido_em")]
    datas += [r.get("atualizado_em") for r in crawler or [] if r.get("atualizado_em")]
    return {
        "formato": "mcp.farleir.com/catalogo@1",
        "versao": catalogo.get("versao"),
        "atualizado_em": catalogo.get("atualizado_em"),
        "varredura_ate": max(datas) if datas else None,
        "escopo": catalogo.get("escopo"),
        "chaves_de_juncao": catalogo.get("chaves_de_juncao", {}),
        "fontes": [sem_internos(f) for f in catalogo["fontes"]],
        "descobertos": descobertos,
        "datasets_ckan": [
            {k: d.get(k) for k in ("portal", "name", "titulo", "organizacao", "tags", "formatos",
                                   "datastore", "licenca", "atualizado_em", "url")}
            | {"descricao": (d.get("descricao") or "")[:600]}
            for d in (indice_ckan or [])
        ],
        "municipios": municipios_das_fontes(catalogo, municipios),
        "categorias": catalogo.get("categorias", []),
    }


def pacote_texto(catalogo: dict, dir_catalogo: Path = DIR) -> str:
    varr = dir_catalogo / "varredura"
    p = pacote(catalogo, carregar_varredura(varr), carregar_indice_ckan(dir_catalogo / "indice" / "ckan"),
               _municipios_semente(varr), carregar_crawler(dir_catalogo / "crawler" / "achados"))
    return json.dumps(p, ensure_ascii=False, separators=(",", ":")) + "\n"


def _get_json(url: str, timeout: int = 20) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def sondar_ckan(api_base: str, get_json=_get_json) -> dict:
    """Resumo de um portal CKAN: versão, nº de datasets e organizações."""
    out: dict = {"api_base": api_base}
    try:
        st = get_json(urllib.parse.urljoin(api_base, "status_show"))["result"]
        out["ckan_version"] = st.get("ckan_version")
        out["extensoes"] = st.get("extensions", [])
        out["datastore"] = "datastore" in out["extensoes"]
    except Exception as exc:  # noqa: BLE001 - sonda tolerante
        out["erro_status"] = f"{type(exc).__name__}: {exc}"
    try:
        ps = get_json(urllib.parse.urljoin(api_base, "package_search?rows=0"))["result"]
        out["datasets"] = ps.get("count")
    except Exception as exc:  # noqa: BLE001
        out["erro_busca"] = f"{type(exc).__name__}: {exc}"
    try:
        out["organizacoes"] = get_json(urllib.parse.urljoin(api_base, "organization_list"))["result"]
    except Exception as exc:  # noqa: BLE001
        out["erro_orgs"] = f"{type(exc).__name__}: {exc}"
    return out


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("validar")
    m = sub.add_parser("mapa")
    m.add_argument("--check", action="store_true", help="falha se o mapa em docs/ estiver desatualizado")
    sub.add_parser("exportar")
    s = sub.add_parser("sondar")
    s.add_argument("--id", help="sondar só esta fonte")
    args = p.parse_args(argv)

    cat = carregar()
    if args.cmd == "validar":
        erros = validar(cat) + validar_varredura(carregar_varredura()) + validar_crawler(carregar_crawler())
        for e in erros:
            print("ERRO", e, file=sys.stderr)
        print(f"{len(cat['fontes'])} fontes, {len(erros)} erro(s)")
        return 1 if erros else 0
    if args.cmd == "mapa":
        texto = gerar_mapa(cat)
        if args.check:
            atual = MAPA.read_text(encoding="utf-8") if MAPA.exists() else ""
            if atual != texto:
                print("docs/CATALOGO_FONTES_SC.md desatualizado: rode `python scripts/catalog.py mapa`", file=sys.stderr)
                return 1
            return 0
        MAPA.write_text(texto, encoding="utf-8")
        print(f"escrito {MAPA.relative_to(ROOT)}")
        return 0
    if args.cmd == "exportar":
        EXPORT_PACOTE.write_text(pacote_texto(cat), encoding="utf-8")
        print(f"escrito {EXPORT_PACOTE.relative_to(ROOT)}")
        return 0
    if args.cmd == "sondar":
        alvos = [f for f in cat["fontes"] if f["tipo"] == "ckan" and (not args.id or f["id"] == args.id)]
        for f in alvos:
            print(json.dumps({"id": f["id"], **sondar_ckan(f["api_base"])}, ensure_ascii=False))
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())
