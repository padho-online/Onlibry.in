// Field value sentinels with the same import site for both transports.
//
// Vercel/Node keeps the official firebase-admin classes. The Workers runtime is
// detected explicitly (ONLIBRY_FIRESTORE_REST) or from the runtime user agent,
// and uses the markers understood by `lib/firestore-rest.js`.
import { FieldValue as AdminFieldValue, FieldPath as AdminFieldPath } from 'firebase-admin/firestore';
import { FieldValue as RestFieldValue, FieldPath as RestFieldPath } from './firestore-sentinels.js';

const workersRuntime = typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');

export const firestoreUsesRest = process.env.ONLIBRY_FIRESTORE_REST === 'true' || workersRuntime;

export const FieldValue = firestoreUsesRest ? RestFieldValue : AdminFieldValue;
export const FieldPath = firestoreUsesRest ? RestFieldPath : AdminFieldPath;
