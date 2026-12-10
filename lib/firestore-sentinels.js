// Sentinel values used by the Workers-native Firestore transport.
//
// `firebase-admin` implements these as protobuf transforms and needs the
// official SDK to build them. The REST transport here only needs a marker, so
// the same call sites can build a sentinel without pulling in the SDK.
export class FieldValue {
  constructor(kind, values) {
    this.kind = kind;
    if (values !== undefined) this.values = values;
  }

  static serverTimestamp() { return new FieldValue('serverTimestamp'); }
  static delete() { return new FieldValue('delete'); }
  static arrayUnion(...values) { return new FieldValue('arrayUnion', values); }
  static arrayRemove(...values) { return new FieldValue('arrayRemove', values); }
  static increment(value) { return new FieldValue('increment', Number(value)); }
}

export class FieldPath {
  constructor(...segments) {
    this.segments = segments.flat();
  }

  static documentId() { return new FieldPath('__name__'); }

  toString() { return this.segments.join('.'); }
}

export const isFieldValue = value => value instanceof FieldValue;

export const isFieldPath = value => value instanceof FieldPath;

export const fieldPathOf = field => (isFieldPath(field) ? field.segments.join('.') : String(field));

export const isDocumentId = field => isFieldPath(field) &&
  field.segments.length === 1 && field.segments[0] === '__name__';
