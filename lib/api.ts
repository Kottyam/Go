import { NextResponse } from "next/server";

export type ErrCode =
  | "bad_login"
  | "shop_disabled"
  | "shop_unavailable"
  | "rate_limited"
  | "unauthorized"
  | "not_found"
  | "conflict"
  | "invalid"
  | "no_upi"
  | "empty"
  | "no_shop"
  | "server";

export function ok(data: unknown = { ok: true }, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function err(code: ErrCode, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: code, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

export function clientIp(req: Request) {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") || "local";
}

export function publicOrigin(req: Request) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "localhost:8080";
  const proto = req.headers.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
