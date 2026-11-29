"use client";

import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import { GoogleAuthProvider, connectAuthEmulator, getAuth, signInWithPopup, signOut, type Auth } from "firebase/auth";

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAQt2HjW3BoX2YsQdQ66I7ao7aHLIaMrog",
  authDomain: "go-1729-b9fc3.firebaseapp.com",
  projectId: "go-1729-b9fc3",
  storageBucket: "go-1729-b9fc3.firebasestorage.app",
  messagingSenderId: "535180088089",
  appId: "1:535180088089:web:e4cde232e4513af9feab88",
};

let app: FirebaseApp;
let auth: Auth;
let wired = false;

export function clientAuth() {
  if (!app) app = getApps()[0] || initializeApp(FIREBASE_CONFIG);
  if (!auth) auth = getAuth(app);
  if (!wired && process.env.NEXT_PUBLIC_EMULATOR === "1") {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    wired = true;
  }
  return auth;
}

export async function googleIdToken() {
  const auth = clientAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const cred = await signInWithPopup(auth, provider);
  const token = await cred.user.getIdToken();
  await signOut(auth).catch(() => undefined);
  return token;
}
