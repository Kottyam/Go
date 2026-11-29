import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { getAuth } from "firebase-admin/auth";
import { normEmail } from "./logic";
import { adminApp, db } from "./firebase";
import { err, type ErrCode } from "./api";

export const ADMIN_ID = "229132";
const COOKIE = "go_v3";
const ROUNDS = 10;
const MAX_TRIES = 8;
const WINDOW_MS = 15 * 60 * 1000;

// Initial hash only used when v3_admin/config does not exist yet. After the
// first successful login (or a password change) the hash in Firestore is used.
// This is a bcrypt hash, not a password.
export const ADMIN_BOOTSTRAP_HASH =
  process.env.ADMIN_PASSWORD_HASH || "$2b$10$1AEdesIfsJg61mWd/.1QCuspK3vz041EVKBK4uDkJlrdQXsbVRrSa";

export type Role = "admin" | "owner" | "customer";

export type Session = {
  role: Role;
  shopId?: string;
  customerId?: string;
  mobile?: string;
  email?: string;
};

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("SESSION_SECRET is missing or too short");
  return new TextEncoder().encode(s);
}

export async function hashSecret(plain: string) {
  return bcrypt.hash(plain, ROUNDS);
}

export async function checkSecret(plain: string, hash: string) {
  return bcrypt.compare(plain, hash);
}

export async function signSession(input: Omit<Session, "iat" | "exp">, days: number) {
  return new SignJWT({ ...input })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${days}d`)
    .sign(secret());
}

export async function readSession(): Promise<Session | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return payload as Session;
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string, days: number) {
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: days * 24 * 60 * 60,
  });
}

export async function clearSessionCookie() {
  const jar = await cookies();
  jar.set(COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export async function requireRole(role: Role): Promise<Session | ReturnType<typeof err>> {
  const s = await readSession();
  if (!s || s.role !== role) return err("unauthorized", 401);
  return s;
}

export function isSession(x: Session | ReturnType<typeof err>): x is Session {
  return typeof (x as Session).role === "string" && !("error" in (x as object));
}

export async function rateLimit(ip: string, kind: string, id: string): Promise<ErrCode | null> {
  const key = createHash("sha256").update(`${ip}:${kind}:${id}`).digest("hex").slice(0, 32);
  const ref = db().collection("v3_attempts").doc(key);
  const now = Date.now();
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as { n?: number; resetAt?: number } | undefined;
    let n = data?.n ?? 0;
    let resetAt = data?.resetAt ?? now + WINDOW_MS;
    if (now > resetAt) {
      n = 0;
      resetAt = now + WINDOW_MS;
    }
    if (n >= MAX_TRIES) return "rate_limited" as const;
    tx.set(ref, { n: n + 1, resetAt, kind });
    return null;
  });
}

export async function clearAttempts(ip: string, kind: string, id: string) {
  const key = createHash("sha256").update(`${ip}:${kind}:${id}`).digest("hex").slice(0, 32);
  await db().collection("v3_attempts").doc(key).delete().catch(() => undefined);
}

export async function adminHash(): Promise<string> {
  const snap = await db().collection("v3_admin").doc("config").get();
  const stored = snap.data()?.passwordHash as string | undefined;
  return stored || ADMIN_BOOTSTRAP_HASH;
}

export async function saveAdminHash(hash: string) {
  await db().collection("v3_admin").doc("config").set({ passwordHash: hash, updatedAt: Date.now() }, { merge: true });
}


export async function verifyGoogleIdToken(idToken: string): Promise<{ email: string; uid: string }> {
  if (!idToken) throw new Error("missing token");
  const decoded = await getAuth(adminApp()).verifyIdToken(idToken);
  const email = normEmail(decoded.email || "");
  const emu = !!process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!email) throw new Error("no email");
  if (!emu && decoded.email_verified === false) throw new Error("unverified");
  return { email, uid: decoded.uid };
}
