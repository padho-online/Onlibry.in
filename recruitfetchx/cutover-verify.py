"""Build and validate a scoped copy of production Recruitment tables."""
import argparse
import runpy
from pathlib import Path

tools = runpy.run_path(Path(__file__).resolve().parents[1] / 'currentaffairsx' / 'cutover-verify.py')
load, objects, fingerprint, write = (tools[key] for key in ('load', 'objects', 'fingerprint', 'write'))
TABLES = ['api_usage', 'notices', 'blog_queue', 'settings', 'sources', 'sync_logs']
TARGET = ['recruit_settings' if name == 'settings' else name for name in TABLES]
PREFIX = 'recruit_cutover_freeze_'


def guards(folder, tables, label):
    triggers = [(f'{PREFIX}{label}_{table}_{event}', table, event.upper())
                for table in tables for event in ('insert', 'update', 'delete')]
    write(folder / f'{label}-freeze.sql', [
        f'CREATE TRIGGER "{name}" BEFORE {event} ON "{table}" BEGIN '
        "SELECT RAISE(ABORT, 'Recruitment data cutover in progress'); END"
        for name, table, event in triggers
    ])
    write(folder / f'{label}-resume.sql', [f'DROP TRIGGER IF EXISTS "{name}"' for name, *_ in triggers])


def prepare(folder):
    db = load(folder / 'recruit-preflight.sql')
    assert {name for kind, name, _, _ in objects(db) if kind == 'table'} == set(TABLES)
    guards(folder, TABLES, 'source')
    guards(folder, TARGET, 'target')
    posts = [(event, row) for event, row in [('insert','NEW'), ('update','OLD'), ('delete','OLD')]]
    write(folder / 'blog-freeze.sql', [
        f'CREATE TRIGGER "{PREFIX}blog_{event}" BEFORE {event.upper()} ON posts '
        f"WHEN substr({row}.id,1,4)='rfx_' BEGIN SELECT RAISE(ABORT, 'Recruitment data cutover in progress'); END"
        for event, row in posts
    ])
    write(folder / 'blog-resume.sql', [f'DROP TRIGGER IF EXISTS "{PREFIX}blog_{event}"' for event,_ in posts])


def namespaced_source(folder):
    source = load(folder / 'recruit-frozen.sql')
    if sum(name.startswith(PREFIX) for _,name,_,_ in objects(source)) != len(TABLES)*3:
        raise RuntimeError('Source export is missing its write guards')
    source.execute('ALTER TABLE settings RENAME TO recruit_settings')
    return source


def assemble(folder):
    source = namespaced_source(folder)
    schema = [entry for entry in objects(source) if not entry[1].startswith(PREFIX)]
    definitions = {name: sql for kind, name, _, sql in schema if kind == 'table'}
    if set(definitions) != set(TARGET):
        raise RuntimeError('Unexpected namespaced schema')
    data = {}
    for statement in source.iterdump():
        if statement.startswith('INSERT INTO "'):
            table = statement.split('"')[1]
            if table in TARGET:
                data.setdefault(table, []).append(statement)
    supplied = folder / 'recruit-import.sql'
    write(supplied, [
        *(definitions[table] for table in TARGET),
        *(statement for table in TARGET for statement in data.get(table, [])),
        *(sql for kind, _, _, sql in schema if kind != 'table'),
    ])
    candidate = load(supplied)
    if candidate.execute('PRAGMA foreign_key_check').fetchone() is not None:
        raise RuntimeError('Import has dangling foreign keys')
    if schema != objects(candidate) or any(fingerprint(source, name)!=fingerprint(candidate,name) for name in TARGET):
        raise RuntimeError('Snapshot failed schema or row equivalence')
    write(folder / 'expected-recruit-schema.txt', [f'{kind}|{name}|{table}' for kind,name,table,_ in schema])
    print('Recruitment import passed namespaced schema, row digest, and reference checks.')


def verify(folder):
    source = namespaced_source(folder)
    destination = load(folder / 'recruit-destination.sql')
    for table in TARGET:
        if fingerprint(source,table)!=fingerprint(destination,table):
            raise RuntimeError(f'Destination rows differ for {table}')
        print(f'{table}: {fingerprint(source,table)[0]} rows verified')
    if destination.execute('PRAGMA foreign_key_check').fetchone() is not None:
        raise RuntimeError('Destination foreign key references failed')
    actual = (folder / 'actual-recruit-schema.txt').read_text(encoding='utf-8-sig')
    expected = (folder / 'expected-recruit-schema.txt').read_text(encoding='utf-8-sig')
    if sorted(actual.split()) != sorted(expected.replace(';','').split()):
        raise RuntimeError('Destination schema objects differ')


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('action',choices=['prepare','assemble','verify'])
    cli.add_argument('directory',type=Path)
    arguments=cli.parse_args()
    globals()[arguments.action](arguments.directory)
