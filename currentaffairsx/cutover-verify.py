"""Prepare and verify the private Current Affairs to Blog D1 cutover."""
import argparse
import hashlib
import json
import sqlite3
from pathlib import Path

TABLES = {
    'articles', 'cax_auto_generation', 'cax_date_checks', 'cax_expired_release_ids',
    'cax_release_dates', 'cax_retention_run', 'logs', 'release_images', 'releases',
    'settings', 'versions',
}
FREEZE_PREFIX = 'cax_copy_freeze_'


def load(path):
    connection = sqlite3.connect(':memory:')
    connection.executescript(path.read_text(encoding='utf-8-sig'))
    if connection.execute('PRAGMA integrity_check').fetchone() != ('ok',):
        raise RuntimeError(f'Invalid SQL export: {path.name}')
    return connection


def objects(db):
    return db.execute(
        "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL "
        "AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY type,name"
    ).fetchall()


def cax_tables(db):
    actual = {name for kind, name, _, _ in objects(db) if kind == 'table'}
    if actual != TABLES:
        raise RuntimeError(f'Unexpected Current Affairs tables: {sorted(actual ^ TABLES)}')


def write(path, sql):
    path.write_text('\n'.join(row.rstrip(';') + ';' for row in sql) + '\n', encoding='utf-8')


def prepare(folder):
    source = load(folder / 'cax-preflight.sql')
    cax_tables(source)
    blog = load(folder / 'blog-before.sql')
    overlap = {row[1] for row in objects(source)} & {row[1] for row in objects(blog)}
    if overlap:
        raise RuntimeError(f'Destination name conflicts: {sorted(overlap)}')
    operations = [(f'{FREEZE_PREFIX}{table}_{event}', table, event.upper())
                  for table in sorted(TABLES) for event in ('insert', 'update', 'delete')]
    write(folder / 'freeze.sql', [
        f'CREATE TRIGGER "{name}" BEFORE {event} ON "{table}" BEGIN '
        "SELECT RAISE(ABORT, 'Current Affairs database cutover in progress'); END"
        for name, table, event in operations
    ])
    write(folder / 'unfreeze.sql', [f'DROP TRIGGER IF EXISTS "{name}"' for name, *_ in operations])
    print(f'Validated SQL recovery exports, {len(TABLES)} source tables and zero destination collisions.')


def fingerprint(db, table):
    rows = sorted(json.dumps(row, ensure_ascii=True, separators=(',', ':'))
                  for row in db.execute(f'SELECT * FROM "{table}"'))
    digest = hashlib.sha256('\n'.join(rows).encode('ascii')).hexdigest()
    return len(rows), digest


def require_frozen(db):
    cax_tables(db)
    freezes = [row for row in objects(db) if row[1].startswith(FREEZE_PREFIX)]
    if len(freezes) != 3 * len(TABLES):
        raise RuntimeError('Snapshot was taken without every source-write freeze')


def assemble(folder):
    source = load(folder / 'cax-frozen.sql')
    require_frozen(source)
    rows = [row for row in objects(source) if not row[1].startswith(FREEZE_PREFIX)]
    target = folder / 'content-import.sql'
    with target.open('w', encoding='utf-8', newline='\n') as output:
        for kind, _, _, sql in rows:
            if kind == 'table':
                output.write(sql.rstrip(';') + ';\n')
        for sql in source.iterdump():
            if sql.startswith('INSERT INTO "sqlite_sequence"'):
                continue
            if sql.startswith('INSERT INTO ') and sql.split('"')[1] in TABLES:
                output.write(sql + '\n')
        for kind, _, _, sql in rows:
            if kind != 'table':
                output.write(sql.rstrip(';') + ';\n')
    imported = load(target)
    cax_tables(imported)
    if any(fingerprint(source, table) != fingerprint(imported, table) for table in TABLES):
        raise RuntimeError('Generated import would alter source records')
    if objects(imported) != rows:
        raise RuntimeError('Generated import would alter source schema')
    print(f'Import passed integrity and row-digest checks for {len(TABLES)} tables.')


def verify(folder):
    source = load(folder / 'cax-frozen.sql')
    require_frozen(source)
    target = load(folder / 'content-verified.sql')
    actual = [row for row in objects(target) if row[2] in TABLES]
    expected = [row for row in objects(source) if not row[1].startswith(FREEZE_PREFIX)]
    if actual != expected:
        raise RuntimeError('Destination table, index or trigger schema differs')
    for table in sorted(TABLES):
        count, expected_digest = fingerprint(source, table)
        if (count, expected_digest) != fingerprint(target, table):
            raise RuntimeError(f'Destination digest differs for {table}')
        print(f'{table}: {count} rows verified')


def quote(value):
    if value is None:
        return 'NULL'
    if isinstance(value, (int, float)):
        return str(value)
    if not isinstance(value, str):
        raise RuntimeError('Unexpected value type in content snapshot')
    if '\0' in value:
        return "CAST(X'" + value.encode('utf-8').hex() + "' AS TEXT)"
    return "'" + value.replace("'", "''") + "'"


def refresh(folder):
    source = load(folder / 'cax-frozen.sql')
    require_frozen(source)
    staging = load(folder / 'content-verified.sql')
    source_rows = [row for row in objects(source) if not row[1].startswith(FREEZE_PREFIX)]
    for kind, name, _, definition in source_rows:
        if kind == 'table' and (kind, name, name, definition) not in objects(staging):
            raise RuntimeError(f'Unexpected destination table {name}')
    changed = []
    for table in sorted(TABLES):
        first = source.execute(f'PRAGMA table_info("{table}")').fetchone()
        if not first or first[5] != 1:
            raise RuntimeError(f'Unexpected primary key in {table}')
        column = first[1]
        old = {row[0]: row for row in staging.execute(f'SELECT * FROM "{table}"')}
        desired = {row[0]: row for row in source.execute(f'SELECT * FROM "{table}"')}
        for key in old.keys() - desired.keys():
            changed.append(f'DELETE FROM "{table}" WHERE "{column}"={quote(key)}')
        for key, row in desired.items():
            if old.get(key) != row:
                values = ','.join(quote(value) for value in row)
                changed.append(f'INSERT OR REPLACE INTO "{table}" VALUES ({values})')
    if changed:
        triggers = [(name, sql) for kind, name, _, sql in source_rows if kind == 'trigger']
        write(folder / 'content-refresh.sql', [
            *(f'DROP TRIGGER "{name}"' for name, _ in triggers),
            *changed,
            *(sql for _, sql in triggers),
        ])
    else:
        write(folder / 'content-refresh.sql', ['SELECT 1'])
    print(f'Destination refresh contains {len(changed)} incoming row changes.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['prepare', 'assemble', 'refresh', 'verify'])
    parser.add_argument('backup_directory', type=Path)
    args = parser.parse_args()
    globals()[args.action](args.backup_directory)
