// lib/firebase-admin.js
import admin from 'firebase-admin';
import { restFirestore } from './firestore-rest.js';

// Check if already initialized
if (!admin.apps.length) {
  // For Vercel, use environment variables
  const serviceAccount = {
    type: process.env.FIREBASE_TYPE,
    project_id: process.env.FIREBASE_PROJECT_ID,
    private_key_id: process.env.FIREBASE_PRIVATE_KEY_ID,
    private_key: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    client_email: process.env.FIREBASE_CLIENT_EMAIL,
    client_id: process.env.FIREBASE_CLIENT_ID,
    auth_uri: process.env.FIREBASE_AUTH_URI,
    token_uri: process.env.FIREBASE_TOKEN_URI,
    auth_provider_x509_cert_url: process.env.FIREBASE_AUTH_PROVIDER_X509_CERT_URL,
    client_x509_cert_url: process.env.FIREBASE_CLIENT_X509_CERT_URL
  };

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: process.env.FIREBASE_PROJECT_ID
  });
}

// Workers cannot run the gax/protobufjs stack that firebase-admin needs for
// Firestore ("Code generation from strings disallowed"), so the REST transport
// implements the same surface the handlers use. Auth is unaffected.
const workersRuntime = typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');
const useRestFirestore = process.env.ONLIBRY_FIRESTORE_REST === 'true' || workersRuntime;

export const db = admin;
export const auth = admin.auth();
export const firestore = useRestFirestore ? restFirestore() : admin.firestore();
