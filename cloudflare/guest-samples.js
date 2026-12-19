const COOKIE = 'onlibry_guest_sample';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function guestSamples(db, cookieHeader) {
  const existing = (cookieHeader || '').split(';').map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  let guestId = uuid.test(existing) ? existing : null;
  let cookie = null;

  function owned(kind) {
    return db.prepare('SELECT resource_id FROM guest_samples WHERE guest_id=? AND kind=?').bind(guestId, kind).first();
  }

  return {
    get cookie() { return cookie; },
    async claim(kind, resource) {
      const id = String(resource);
      if (guestId) {
        const current = await owned(kind);
        if (current) return current.resource_id === id;
      } else {
        guestId = crypto.randomUUID();
        cookie = COOKIE + '=' + guestId + '; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax';
      }
      await db.prepare('INSERT INTO guest_samples (guest_id, kind, resource_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
        .bind(guestId, kind, id).run();
      return (await owned(kind))?.resource_id === id;
    },
  };
}
