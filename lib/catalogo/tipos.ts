/** Formato do catalogo.json (só os campos usados aqui). */
export interface Verificacao {
  status?: string;
  data?: string;
  notas?: string;
}

export interface Recurso {
  id: string;
  titulo: string;
  url: string;
  formato?: string;
  perguntas?: string[];
  descricao?: string;
  cobertura?: string;
  como_extrair?: string;
  codigo_ibge?: string[];
  temas?: string[];
  licenca?: string;
  periodo?: { inicio?: string; fim?: string; notas?: string };
  verificacao?: Verificacao;
}

export interface Fonte {
  id: string;
  nome: string;
  nivel?: string;
  mantenedor?: string;
  tipo?: string;
  url: string;
  api_base?: string | null;
  temas?: string[];
  licenca?: string;
  verificacao?: Verificacao;
  municipio?: { codigo_ibge: string; nome: string; uf?: string };
  recursos?: Recurso[];
}

export interface Achado {
  url: string;
  formato?: string;
  titulo?: string;
  codigo_ibge?: string | number;
  municipio?: string;
  uf?: string;
  visto_ultimo_em?: string;
  portal?: string;
}

export interface Municipio {
  codigo_ibge: string;
  nome: string;
  uf?: string;
}

export interface Catalogo {
  formato: string;
  atualizado_em?: string;
  escopo?: string;
  fontes: Fonte[];
  descobertos?: Achado[];
  municipios?: Municipio[];
}
