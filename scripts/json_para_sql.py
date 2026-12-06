"""Converte uma exportação do banco do Claude (uma linha JSON por documento: {"col","id","data"})
em SQL para colar no SQL Editor do Supabase. Uso: python3 scripts/json_para_sql.py export.jsonl > migrar-dados.sql"""
import sys, json
def q(s): return "'" + str(s).replace("'", "''") + "'"
print('-- Dados migrados do app no Claude. Pode rodar mais de uma vez: substitui pelo conteúdo exportado.')
print('insert into public.docs (col, id, data) values')
linhas = [json.loads(l) for l in open(sys.argv[1], encoding='utf-8') if l.strip()]
print(',\n'.join(f"  ({q(d['col'])}, {q(d['id'])}, {q(json.dumps(d['data'], ensure_ascii=False))}::jsonb)" for d in linhas))
print('on conflict (col, id) do update set data = excluded.data;')
