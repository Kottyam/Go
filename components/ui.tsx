"use client";

import { useT } from "@/lib/i18n";
import type { FormEvent, ReactNode } from "react";

export async function api<T = Record<string, unknown>>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch("/api/" + path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init,
    body: init?.body,
  });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) {
    const e = new Error(j.error || "server") as Error & { code: string };
    e.code = j.error || "server";
    throw e;
  }
  return j;
}

export function Shell({ title, children, sub }: { title?: string; children?: ReactNode; sub?: ReactNode }) {
  const { t, toggle } = useT();
  return (
    <div className="mx-auto min-h-dvh max-w-md px-4 pb-24 pt-4">
      <header className="mb-5 flex items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold tracking-tight">{title || "Go Service"}</div>
          {sub ? <div className="text-sm text-muted">{sub}</div> : null}
        </div>
        <button type="button" className="btn-ghost text-sm" onClick={toggle}>
          {t("language")}
        </button>
      </header>
      {children}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mb-3 block">
      <div className="mb-1 flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        {hint ? <span className="text-muted">{hint}</span> : null}
      </div>
      {children}
    </label>
  );
}

export function Button({
  children,
  kind = "primary",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "ghost" | "danger" | "soft" }) {
  const cls = kind === "primary" ? "btn" : kind === "danger" ? "btn-danger" : kind === "soft" ? "btn-soft" : "btn-ghost";
  return (
    <button type="button" className={cls} {...props}>
      {children}
    </button>
  );
}

export function ErrorText({ error }: { error?: string | null }) {
  const { err } = useT();
  if (!error) return null;
  return <p className="mb-3 text-sm text-danger">{err(error)}</p>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function Form({ onSubmit, children }: { onSubmit: () => void | Promise<void>; children: ReactNode }) {
  async function go(e: FormEvent) {
    e.preventDefault();
    await onSubmit();
  }
  return <form onSubmit={go}>{children}</form>;
}
