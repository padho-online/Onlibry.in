// Workers-native Firestore transport.
//
// `firebase-admin` reaches Firestore through google-gax, whose REST fallback
// loads .proto descriptors with protobufjs and compiles them with
// `new Function`. Workers forbids code generation from strings, so every
// Firestore call dies with "Code generation from strings disallowed".
//
// This module implements the small slice of the admin Firestore API that the
// Onlibry handlers actually use, directly against the Firestore REST API:
// documents, runQuery, commit, batches and read-write transactions. It is
// selected by `lib/firebase-admin.js` when `ONLIBRY_FIRESTORE_REST` is on (or
// when it detects the Workers runtime), and the Node/Vercel path keeps using
// the official SDK unchanged.
import { FieldPath, FieldValue, fieldPathOf, isDocumentId, isFieldPath, isFieldValue } from './firestore-sentinels.js';

const DOCUMENTS = 'documents';
const BATCH_GET_LIMIT = 100;
const SCOPE = 'https://www.googleapis.com/auth/datastore';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const OPERATORS = {
  '==': 'EQUAL',
  '!=': 'NOT_EQUAL',
  '<': 'LESS_THAN',
  '<=': 'LESS_THAN_OR_EQUAL',
  '>': 'GREATER_THAN',
  '>=': 'GREATER_THAN_OR_EQUAL',
  'array-contains': 'ARRAY_CONTAINS',
  'array-contains-any': 'ARRAY_CONTAINS_ANY',
  in: 'IN',
  'not-in': 'NOT_IN',
};

export class FirestoreError extends Error {
  constructor(message, { status = 0, code = 0, reason = '' } = {}) {
    super(message);
    this.name = 'FirestoreError';
    this.status = status;
    this.code = code;
    this.reason = reason;
  }
}

export class Timestamp {
  constructor(millis) {
    this._millis = Number(millis) || 0;
  }

  get seconds() { return Math.floor(this._millis / 1000); }

  get nanoseconds() { return (this._millis % 1000) * 1e6; }

  toMillis() { return this._millis; }

  toDate() { return new Date(this._millis); }

  valueOf() { return this._millis; }

  toJSON() { return { seconds: this.seconds, nanoseconds: this.nanoseconds }; }
}

const isPlainObject = value => {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const isTimestampLike = value => value && typeof value === 'object' &&
  Number.isFinite(value.seconds) && Number.isFinite(value.nanoseconds) &&
  typeof value.toMillis === 'function';

function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new FirestoreError('Unsupported number value');
    return Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (isTimestampLike(value)) return { timestampValue: new Date(value.toMillis()).toISOString() };
  if (Array.isArray(value)) return { arrayValue: value.length ? { values: value.map(encodeValue) } : {} };
  if (value instanceof Uint8Array) {
    let binary = '';
    for (const byte of value) binary += String.fromCharCode(byte);
    return { bytesValue: btoa(binary) };
  }
  if (isPlainObject(value)) {
    const fields = {};
    for (const [key, item] of Object.entries(value)) fields[key] = encodeValue(item);
    return { mapValue: Object.keys(fields).length ? { fields } : {} };
  }
  throw new FirestoreError(`Unsupported Firestore value: ${Object.prototype.toString.call(value)}`);
}

function decodeValue(value) {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return new Timestamp(Date.parse(value.timestampValue));
  if ('bytesValue' in value) return Uint8Array.from(atob(value.bytesValue), char => char.charCodeAt(0));
  if ('referenceValue' in value) return value.referenceValue;
  if ('geoPointValue' in value) {
    return { latitude: Number(value.geoPointValue.latitude) || 0, longitude: Number(value.geoPointValue.longitude) || 0 };
  }
  if ('arrayValue' in value) return (value.arrayValue?.values || []).map(decodeValue);
  if ('mapValue' in value) return decodeFields(value.mapValue?.fields || {});
  return null;
}

function decodeFields(fields) {
  const out = {};
  for (const [key, item] of Object.entries(fields)) out[key] = decodeValue(item);
  return out;
}

function readField(data, field) {
  const path = fieldPathOf(field);
  if (path === '__name__') return undefined;
  let cursor = data;
  for (const segment of path.split('.')) {
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') return undefined;
    cursor = cursor[segment];
  }
  return cursor;
}

// Splits handler data into plain leaves, transform sentinels and deletions.
// Nested plain objects are flattened into dotted paths because the REST write
// mask addresses leaves, while the document body is rebuilt as nested maps.
function decompose(data) {
  const leaves = [];
  const transforms = [];
  const deleted = [];
  const walk = (value, prefix) => {
    if (isFieldValue(value)) {
      if (value.kind === 'delete') {
        if (prefix) deleted.push(prefix);
      } else {
        transforms.push({ path: prefix, value });
      }
      return;
    }
    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      if (!keys.length) {
        if (prefix) leaves.push({ path: prefix, value: {} });
        return;
      }
      for (const key of keys) walk(value[key], prefix ? `${prefix}.${key}` : key);
      return;
    }
    if (prefix) leaves.push({ path: prefix, value });
  };
  for (const [key, value] of Object.entries(data || {})) walk(value, key);
  return { leaves, transforms, deleted };
}

function nestLeaves(leaves) {
  const root = {};
  for (const leaf of leaves) {
    const parts = leaf.path.split('.');
    let cursor = root;
    for (let index = 0; index < parts.length - 1; index += 1) {
      const key = parts[index];
      if (!isPlainObject(cursor[key])) cursor[key] = {};
      cursor = cursor[key];
    }
    cursor[parts[parts.length - 1]] = leaf.value;
  }
  return root;
}

function encodeFields(leaves) {
  const fields = {};
  for (const [key, value] of Object.entries(nestLeaves(leaves))) fields[key] = encodeValue(value);
  return fields;
}

function restWritePath(path) {
  return path.split('.').map(segment => {
    if (/^[A-Za-z_][A-Za-z_0-9]*$/.test(segment)) return segment;
    return '`' + segment.replace(/[\\`]/g, '\\$&') + '`';
  }).join('.');
}

function fieldTransforms(transforms) {
  return transforms.map(transform => {
    const fieldPath = restWritePath(transform.path);
    if (transform.value.kind === 'serverTimestamp') {
      return { fieldPath, setToServerValue: 'REQUEST_TIME' };
    }
    if (transform.value.kind === 'increment') {
      const amount = transform.value.values;
      return {
        fieldPath,
        increment: Number.isInteger(amount) && Math.abs(amount) <= Number.MAX_SAFE_INTEGER
          ? { integerValue: String(amount) }
          : { doubleValue: amount },
      };
    }
    if (transform.value.kind === 'arrayUnion' || transform.value.kind === 'arrayRemove') {
      const values = (transform.value.values || []).map(encodeValue);
      return transform.value.kind === 'arrayUnion'
        ? { fieldPath, appendMissingElements: { values } }
        : { fieldPath, removeAllFromArray: { values } };
    }
    throw new FirestoreError(`Unsupported field transform: ${transform.value.kind}`);
  });
}

function randomId() {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  let id = '';
  for (const byte of bytes) id += ID_ALPHABET[byte % ID_ALPHABET.length];
  return id;
}

function base64url(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToBytes(pem) {
  const body = String(pem).replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(body), char => char.charCodeAt(0));
}

function describeError(status, payload) {
  const error = payload?.error || {};
  return new FirestoreError(error.message || `Firestore request failed with HTTP ${status}`, {
    status,
    code: Number(error.code) || 0,
    reason: error.status || '',
  });
}

export class RestFirestore {
  constructor({ projectId, clientEmail, privateKey, fetch: fetchImpl, accessToken, databaseId = '(default)' } = {}) {
    this.projectId = projectId || process.env.FIREBASE_PROJECT_ID;
    this.clientEmail = clientEmail || process.env.FIREBASE_CLIENT_EMAIL;
    this.privateKey = privateKey || (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
    this.databaseId = databaseId;
    this.fetchImpl = fetchImpl || ((...args) => globalThis.fetch(...args));
    this.tokenProvider = accessToken || null;
    this.cachedToken = null;
    this.cachedTokenExpiry = 0;
    this.basePath = `/projects/${this.projectId}/databases/${this.databaseId}/documents`;
    this.baseUrl = `https://firestore.googleapis.com/v1${this.basePath}`;
    this.documentNamePrefix = `projects/${this.projectId}/databases/${this.databaseId}/documents`;
  }

  nameFor(path) {
    return `${this.documentNamePrefix}/${path}`;
  }

  pathFromName(name) {
    const prefix = `${this.documentNamePrefix}/`;
    return String(name).startsWith(prefix) ? String(name).slice(prefix.length) : String(name);
  }

  async accessToken() {
    if (this.tokenProvider) return this.tokenProvider();
    if (this.cachedToken && Date.now() < this.cachedTokenExpiry - 60000) return this.cachedToken;
    if (!this.projectId || !this.clientEmail || !this.privateKey) {
      throw new FirestoreError('Firebase service account is not configured');
    }
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(JSON.stringify({
      iss: this.clientEmail,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }));
    const key = await globalThis.crypto.subtle.importKey(
      'pkcs8',
      pemToBytes(this.privateKey),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const signature = await globalThis.crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      key,
      new TextEncoder().encode(`${header}.${claims}`),
    );
    const assertion = `${header}.${claims}.${base64url(signature)}`;
    const response = await this.fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.access_token) {
      throw new FirestoreError(payload.error_description || payload.error || 'Firestore token request failed', {
        status: response.status,
        reason: 'UNAUTHENTICATED',
      });
    }
    this.cachedToken = payload.access_token;
    this.cachedTokenExpiry = Date.now() + (Number(payload.expires_in) || 3600) * 1000;
    return this.cachedToken;
  }

  async call(path, { method = 'GET', body, transaction } = {}) {
    const token = await this.accessToken();
    const response = await this.fetchImpl(`https://firestore.googleapis.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let payload = null;
    if (text) {
      try { payload = JSON.parse(text); } catch { payload = null; }
    }
    if (!response.ok) {
      // runQuery reports errors inside the (array) response stream rather than
      // as a top-level error object, so unwrap it before building the error.
      const failure = Array.isArray(payload) ? payload.find(entry => entry && entry.error) : payload;
      const error = describeError(response.status, failure);
      error.transaction = transaction || '';
      throw error;
    }
    return payload || {};
  }

  // ---------------------------------------------------------------- collections

  collection(path) {
    return new CollectionReference(this, normalizePath(path));
  }

  doc(path) {
    return new DocumentReference(this, normalizePath(path));
  }

  batch() {
    return new WriteBatch(this);
  }

  // Reads many documents in one subrequest. The Workers Free plan allows 50
  // subrequests per invocation, so fanning out one fetch per reference made the
  // Instagram dashboard fail with "Too many subrequests by single Worker
  // invocation"; `:batchGet` costs one request per chunk instead, and its
  // DocumentMask makes the callers' `{fieldMask}` projection effective.
  async getAll(...refs) {
    const { documents, options } = readOptions(refs);
    if (!documents.length) return [];
    const unique = [...new Set(documents.map(ref => ref.path))];
    const mask = options?.fieldMask ? { fieldPaths: [options.fieldMask].flat().map(fieldPathOf) } : null;
    const found = new Map();
    for (let i = 0; i < unique.length; i += BATCH_GET_LIMIT) {
      const body = { documents: unique.slice(i, i + BATCH_GET_LIMIT).map(path => this.nameFor(path)) };
      if (mask) body.mask = mask;
      const payload = await this.call(`${this.basePath}:batchGet`, { method: 'POST', body });
      for (const entry of Array.isArray(payload) ? payload : []) {
        if (entry?.found?.name) found.set(this.pathFromName(entry.found.name), entry.found);
      }
    }
    return documents.map(ref => new DocumentSnapshot(ref, found.get(ref.path) || null));
  }

  // ------------------------------------------------------------------ documents

  async getDocument(path, { transaction } = {}) {
    const query = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    try {
      const payload = await this.call(`${this.basePath}/${encodePath(path)}${query}`);
      return payload;
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  async runQuery(collectionPath, structuredQuery, { transaction } = {}) {
    const segments = collectionPath.split('/');
    const collectionId = segments.pop();
    const parent = segments.join('/');
    const path = `${this.basePath}${parent ? `/${encodePath(parent)}` : ''}:runQuery`;
    const body = { structuredQuery: { ...structuredQuery, from: [{ collectionId }] } };
    if (transaction) body.transaction = transaction;
    const payload = await this.call(path, { method: 'POST', body, transaction });
    const rows = Array.isArray(payload) ? payload : [];
    return rows.filter(row => row && row.document).map(row => row.document);
  }

  async commit(writes, { transaction } = {}) {
    if (!writes.length && !transaction) return {};
    const body = { writes };
    if (transaction) body.transaction = transaction;
    return this.call(`${this.basePath}:commit`, { method: 'POST', body });
  }

  async beginTransaction() {
    const payload = await this.call(`${this.basePath}:beginTransaction`, { method: 'POST', body: {} });
    if (!payload.transaction) throw new FirestoreError('Firestore did not open a transaction');
    return payload.transaction;
  }

  async rollback(transaction) {
    if (!transaction) return;
    await this.call(`${this.basePath}:rollback`, { method: 'POST', body: { transaction } });
  }

  async runTransaction(fn, { maxAttempts = 5 } = {}) {
    let lastError;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const transactionId = await this.beginTransaction();
      const transaction = new Transaction(this, transactionId);
      try {
        const result = await fn(transaction);
        await transaction.commit();
        return result;
      } catch (error) {
        if (transaction.open) await this.rollback(transactionId).catch(() => {});
        const aborted = error?.reason === 'ABORTED' || error?.status === 409 || error?.code === 10;
        if (!aborted || attempt === maxAttempts - 1) throw error;
        lastError = error;
      }
    }
    throw lastError || new FirestoreError('Firestore transaction failed');
  }
}

function normalizePath(path) {
  return String(path || '').replace(/^\/+|\/+$/g, '');
}

function encodePath(path) {
  return String(path).split('/').map(segment => encodeURIComponent(segment)).join('/');
}

function buildWrites(client, operations) {
  const writes = [];
  for (const operation of operations) {
    const { ref, mode, data, options } = operation;
    const name = client.nameFor(ref.path);
    if (mode === 'delete') {
      writes.push({ delete: name });
      continue;
    }
    const { leaves, transforms, deleted } = decompose(data || {});
    const merge = mode === 'create' ? false : Boolean(options?.merge) || Array.isArray(options?.mergeFields);
    const mergedLeaves = merge && Array.isArray(options?.mergeFields)
      ? mergeFieldLeaves(leaves, options.mergeFields)
      : leaves;
    const mask = merge || mode === 'update'
      ? [...mergedLeaves.map(leaf => leaf.path), ...deleted]
      : [];
    // A write is only needed when something is actually set or cleared. An
    // update that carries nothing but transforms must not send an empty update,
    // because an unmasked empty update would replace the whole document.
    const writesDocument = mergedLeaves.length > 0 || mask.length > 0 ||
      mode === 'create' || (mode === 'set' && !merge);
    if (writesDocument) {
      const write = { update: { name, fields: encodeFields(mergedLeaves) } };
      if (mask.length) write.updateMask = { fieldPaths: mask.map(restWritePath) };
      if (mode === 'create') write.currentDocument = { exists: false };
      writes.push(write);
    }
    if (transforms.length) {
      writes.push({ transform: { document: name, fieldTransforms: fieldTransforms(transforms) } });
    }
  }
  return writes;
}

function mergeFieldLeaves(leaves, mergeFields) {
  const wanted = mergeFields.map(field => fieldPathOf(field));
  return leaves.filter(leaf => wanted.some(field => leaf.path === field || leaf.path.startsWith(`${field}.`)));
}

// `getAll` accepts an optional trailing ReadOptions object (`{fieldMask}`) in
// the client and admin SDKs. Firestore REST batchGet cannot project fields, so
// the mask is ignored here, but it must never be treated as a document path —
// `lib/instagram-dashboard.js` passes one and the Instagram dashboard 502'd
// with "ref.get is not a function" for every admin page load.
function readOptions(args) {
  const documents = args.flat().filter(Boolean);
  const last = documents[documents.length - 1];
  const isReference = Boolean(last) && typeof last.get === 'function';
  if (!last || typeof last !== 'object' || isReference) return { documents, options: null };
  documents.pop();
  return { documents, options: last };
}

export class DocumentReference {
  constructor(client, path) {
    this.client = client;
    this.path = path;
    this.id = path.slice(path.lastIndexOf('/') + 1);
    this.parent = new CollectionReference(client, path.slice(0, path.lastIndexOf('/')));
  }

  get firestore() { return this.client; }

  collection(name) {
    return new CollectionReference(this.client, `${this.path}/${normalizePath(name)}`);
  }

  async get() {
    const payload = await this.client.getDocument(this.path);
    return new DocumentSnapshot(this, payload);
  }

  async getWithTransaction(transaction) {
    const payload = await this.client.getDocument(this.path, { transaction });
    return new DocumentSnapshot(this, payload);
  }

  set(data, options) {
    return this.client.commit(buildWrites(this.client, [{ ref: this, mode: 'set', data, options }]));
  }

  update(data) {
    return this.client.commit(buildWrites(this.client, [{ ref: this, mode: 'update', data }]));
  }

  create(data) {
    return this.client.commit(buildWrites(this.client, [{ ref: this, mode: 'create', data }]));
  }

  delete() {
    return this.client.commit(buildWrites(this.client, [{ ref: this, mode: 'delete' }]));
  }

  isEqual(other) {
    return Boolean(other) && other.path === this.path && other.client === this.client;
  }
}

export class CollectionReference {
  constructor(client, path) {
    this.client = client;
    this.path = path;
    this.id = path.slice(path.lastIndexOf('/') + 1);
    this.parent = path.includes('/')
      ? new DocumentReference(client, path.slice(0, path.lastIndexOf('/')))
      : null;
  }

  get firestore() { return this.client; }

  doc(id) {
    return new DocumentReference(this.client, `${this.path}/${id === undefined ? randomId() : normalizePath(id)}`);
  }

  add(data) {
    const ref = this.doc();
    return ref.set(data).then(() => ref);
  }

  where(field, operator, value) {
    return new Query(this.client, this.path).where(field, operator, value);
  }

  orderBy(field, direction) {
    return new Query(this.client, this.path).orderBy(field, direction);
  }

  limit(count) {
    return new Query(this.client, this.path).limit(count);
  }

  offset(count) {
    return new Query(this.client, this.path).offset(count);
  }

  select(...fields) {
    return new Query(this.client, this.path).select(...fields);
  }

  startAt(...values) {
    return new Query(this.client, this.path).startAt(...values);
  }

  startAfter(...values) {
    return new Query(this.client, this.path).startAfter(...values);
  }

  endAt(...values) {
    return new Query(this.client, this.path).endAt(...values);
  }

  endBefore(...values) {
    return new Query(this.client, this.path).endBefore(...values);
  }

  get() {
    return new Query(this.client, this.path).get();
  }
  getWithTransaction(transaction) {
    return new Query(this.client, this.path).getWithTransaction(transaction);
  }
}

export class Query {
  constructor(client, collectionPath, state = {}) {
    this.client = client;
    this.collectionPath = collectionPath;
    this.path = collectionPath;
    this.filters = state.filters || [];
    this.orders = state.orders || [];
    this.max = state.max ?? null;
    this.offsetValue = state.offsetValue ?? null;
    this.start = state.start || null;
    this.end = state.end || null;
    this.projection = state.projection || null;
  }

  with(patch) {
    return new Query(this.client, this.collectionPath, {
      filters: patch.filters ?? this.filters,
      orders: patch.orders ?? this.orders,
      max: patch.max ?? this.max,
      offsetValue: patch.offsetValue ?? this.offsetValue,
      start: patch.start ?? this.start,
      end: patch.end ?? this.end,
      projection: patch.projection ?? this.projection,
    });
  }

  where(field, operator, value) {
    if (!OPERATORS[operator]) throw new FirestoreError(`Unsupported query operator: ${operator}`);
    return this.with({ filters: [...this.filters, { field: fieldPathOf(field), operator, value }] });
  }

  orderBy(field, direction = 'asc') {
    const dir = String(direction).toLowerCase() === 'desc' ? 'DESCENDING' : 'ASCENDING';
    return this.with({ orders: [...this.orders, { field: fieldPathOf(field), direction: dir }] });
  }

  limit(count) {
    return this.with({ max: Number(count) });
  }

  offset(count) {
    return this.with({ offsetValue: Number(count) });
  }

  select(...fields) {
    return this.with({ projection: fields.flat().map(field => fieldPathOf(field)) });
  }

  startAt(...values) { return this.with({ start: { type: 'startAt', before: true, values } }); }

  startAfter(...values) { return this.with({ start: { type: 'startAfter', before: false, values } }); }

  endAt(...values) { return this.with({ end: { type: 'endAt', before: false, values } }); }

  endBefore(...values) { return this.with({ end: { type: 'endBefore', before: true, values } }); }

  structuredQuery() {
    const query = {};
    if (this.filters.length === 1) {
      query.where = fieldFilter(this.filters[0]);
    } else if (this.filters.length > 1) {
      query.where = { compositeFilter: { op: 'AND', filters: this.filters.map(fieldFilter) } };
    }
    if (this.orders.length) {
      query.orderBy = this.orders.map(order => ({
        field: { fieldPath: order.field },
        direction: order.direction,
      }));
    }
    if (this.projection?.length) query.select = { fields: this.projection.map(fieldPath => ({ fieldPath })) };
    // The REST StructuredQuery only has startAt/endAt cursors; startAfter and
    // endBefore are the same cursors with \`before\` flipped.
    for (const cursor of [this.start, this.end]) {
      if (!cursor) continue;
      const field = cursor.type === 'startAt' || cursor.type === 'startAfter' ? 'startAt' : 'endAt';
      query[field] = { values: this.cursorValues(cursor.values), before: cursor.before };
    }
    if (this.max !== null) query.limit = this.max;
    if (this.offsetValue !== null) query.offset = this.offsetValue;
    return query;
  }

  // Cursors accept the same values the admin SDK does: a document snapshot
  // (use its ordered field values plus its name), or positional values aligned
  // with the orderBy clauses. Document-ID positions become reference values.
  cursorValues(values) {
    const orders = this.orders.length ? this.orders : [{ field: '__name__' }];
    const flat = values.flat();
    if (flat.length === 1 && flat[0] instanceof DocumentSnapshot) {
      const snapshot = flat[0];
      const mapped = orders.map(order => (order.field === '__name__'
        ? { referenceValue: this.client.nameFor(snapshot.ref.path) }
        : encodeValue(snapshot.get(order.field))));
      if (!orders.some(order => order.field === '__name__')) {
        mapped.push({ referenceValue: this.client.nameFor(snapshot.ref.path) });
      }
      return mapped;
    }
    const mapped = flat.map((value, index) => {
      const order = orders[index] || orders[orders.length - 1];
      if (order?.field === '__name__' && typeof value === 'string') {
        return { referenceValue: this.client.nameFor(`${this.collectionPath}/${normalizePath(value)}`) };
      }
      return encodeValue(value);
    });
    return mapped;
  }

  async get() {
    const documents = await this.client.runQuery(this.collectionPath, this.structuredQuery());
    return new QuerySnapshot(this, documents.map(document => new DocumentSnapshot(
      this.client.doc(this.client.pathFromName(document.name)),
      document,
    )));
  }

  async getWithTransaction(transaction) {
    const documents = await this.client.runQuery(this.collectionPath, this.structuredQuery(), { transaction });
    return new QuerySnapshot(this, documents.map(document => new DocumentSnapshot(
      this.client.doc(this.client.pathFromName(document.name)),
      document,
    )));
  }
}

function fieldFilter(filter) {
  return {
    fieldFilter: {
      field: { fieldPath: filter.field },
      op: OPERATORS[filter.operator],
      value: filter.operator === 'in' || filter.operator === 'not-in' || filter.operator === 'array-contains-any'
        ? { arrayValue: { values: (filter.value || []).map(encodeValue) } }
        : encodeValue(filter.value),
    },
  };
}

export class DocumentSnapshot {
  constructor(ref, document) {
    this.ref = ref;
    this.id = ref.id;
    this.exists = Boolean(document);
    this._data = document ? decodeFields(document.fields || {}) : undefined;
    this.createTime = document?.createTime ? new Timestamp(Date.parse(document.createTime)) : undefined;
    this.updateTime = document?.updateTime ? new Timestamp(Date.parse(document.updateTime)) : undefined;
  }

  data() { return this._data; }

  get(field) {
    if (!this._data) return undefined;
    return readField(this._data, field);
  }
}

export class QuerySnapshot {
  constructor(query, docs) {
    this.query = query;
    this.docs = docs;
    this.size = docs.length;
    this.empty = docs.length === 0;
  }

  forEach(callback) {
    for (const doc of this.docs) callback(doc);
  }

  docChanges() { return []; }
}

export class WriteBatch {
  constructor(client) {
    this.client = client;
    this.operations = [];
  }

  set(ref, data, options) {
    this.operations.push({ ref, mode: 'set', data, options });
    return this;
  }

  update(ref, data) {
    this.operations.push({ ref, mode: 'update', data });
    return this;
  }

  create(ref, data) {
    this.operations.push({ ref, mode: 'create', data });
    return this;
  }

  delete(ref) {
    this.operations.push({ ref, mode: 'delete' });
    return this;
  }

  async commit() {
    const writes = buildWrites(this.client, this.operations);
    this.operations = [];
    return this.client.commit(writes);
  }
}

export class Transaction {
  constructor(client, id) {
    this.client = client;
    this.id = id;
    this.open = true;
    this.operations = [];
  }

  get(ref) {
    if (ref instanceof Query) return ref.getWithTransaction(this.id);
    return ref.getWithTransaction(this.id);
  }

  getAll(...refs) {
    const { documents } = readOptions(refs);
    return Promise.all(documents.map(ref => this.get(ref)));
  }

  set(ref, data, options) {
    this.operations.push({ ref, mode: 'set', data, options });
    return this;
  }

  update(ref, data) {
    this.operations.push({ ref, mode: 'update', data });
    return this;
  }

  create(ref, data) {
    this.operations.push({ ref, mode: 'create', data });
    return this;
  }

  delete(ref) {
    this.operations.push({ ref, mode: 'delete' });
    return this;
  }

  async commit() {
    const writes = buildWrites(this.client, this.operations);
    const result = await this.client.commit(writes, { transaction: this.id });
    this.open = false;
    return result;
  }
}

// A lazily configured facade so importing the module never needs credentials.
export function restFirestore(options = {}) {
  let client = null;
  const ensure = () => {
    if (!client) client = new RestFirestore(options);
    return client;
  };
  return {
    collection: path => ensure().collection(path),
    doc: path => ensure().doc(path),
    batch: () => ensure().batch(),
    getAll: (...refs) => ensure().getAll(...refs),
    runTransaction: (fn, settings) => ensure().runTransaction(fn, settings),
    get client() { return ensure(); },
  };
}

export { FieldPath, FieldValue, isDocumentId, isFieldPath };
