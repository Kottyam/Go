import { cert, getApps, initializeApp, type App, type Credential } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

export const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "go-1729-b9fc3";
export const DATABASE_ID = process.env.FIREBASE_DATABASE_ID || "default";

function credential(): Credential | undefined {
  if (process.env.FIRESTORE_EMULATOR_HOST) return undefined;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const parsed = JSON.parse(raw) as {
      project_id?: string;
      client_email: string;
      private_key: string;
    };
    return cert({
      projectId: parsed.project_id || PROJECT_ID,
      clientEmail: parsed.client_email,
      privateKey: parsed.private_key,
    });
  }
  const email = process.env.FIREBASE_CLIENT_EMAIL;
  const key = process.env.FIREBASE_PRIVATE_KEY;
  if (email && key) {
    return cert({
      projectId: PROJECT_ID,
      clientEmail: email,
      privateKey: key.replace(/\\n/g, "\n"),
    });
  }
  throw new Error("Missing Firebase Admin credentials");
}

let app: App;
let firestore: Firestore;

export function adminApp() {
  if (!app) {
    const existing = getApps()[0];
    if (existing) app = existing;
    else {
      const c = credential();
      app = initializeApp(c ? { credential: c, projectId: PROJECT_ID } : { projectId: PROJECT_ID });
    }
  }
  return app;
}

export function db() {
  if (!firestore) firestore = getFirestore(adminApp(), DATABASE_ID);
  return firestore;
}
