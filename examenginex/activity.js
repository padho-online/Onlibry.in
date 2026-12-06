const kinds = new Set(['visit','search','save','unsave','file_read']);

export async function writeActivity(db, owner, input) {
  const { kind, path, detail = '', value = null } = input;
  if (!kinds.has(kind) || typeof path !== 'string' || !/^\/(?!\/)[^?#\s]{0,299}$/.test(path)
      || typeof detail !== 'string' || detail.length > 240
      || (value !== null && (!Number.isSafeInteger(value) || value < 0 || value > 1000000))) return false;
  const now = Date.now();
  await db.prepare(`INSERT INTO user_activity(owner,kind,path,detail,value,created_at)
    SELECT ?,?,?,?,?,? WHERE NOT EXISTS (
      SELECT 1 FROM user_activity WHERE owner=? AND kind=? AND path=? AND detail=? AND created_at>?
    )`).bind(owner,kind,path,detail,value,now,owner,kind,path,detail,now-1000).run();
  return true;
}

export async function readActivity(db, input) {
  const { kind = '', before = Number.MAX_SAFE_INTEGER, owner = '' } = input;
  if ((kind && kind !== 'result' && !kinds.has(kind)) || !Number.isSafeInteger(before) || before < 1
      || typeof owner !== 'string' || (owner && !/^(?:firebase|guest):[a-f0-9]{64}$/.test(owner))) return null;
  const query = kind === 'result'
    ? db.prepare(`SELECT a.rowid AS id,a.owner,'result' AS kind,p.slug AS path,p.title AS detail,
        a.score,a.submitted_at AS createdAt FROM exam_attempts a
        JOIN exam_versions v ON v.id=a.version_id JOIN exam_papers p ON p.id=v.paper_id AND p.kind=v.kind
        WHERE a.rowid<? AND a.submitted_at IS NOT NULL AND (?='' OR a.owner=?) ORDER BY a.rowid DESC LIMIT 51`).bind(before,owner,owner)
    : db.prepare(`SELECT id,owner,kind,path,detail,value,created_at AS createdAt FROM user_activity
        WHERE id<? AND (?='' OR kind=?) AND (?='' OR owner=?) ORDER BY id DESC LIMIT 51`).bind(before,kind,kind,owner,owner);
  const { results } = await query.all();
  const items = results.slice(0,50).map(row => row.score ? { ...row, score:JSON.parse(row.score) } : row);
  return { items, before:results.length>50 ? items.at(-1).id : null };
}
