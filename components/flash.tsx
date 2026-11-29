"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useT, type Key } from "@/lib/i18n";

type Flash = { kind: "ok" | "error"; text: string } | null;

const Ctx = createContext<{ ok: (text: string) => void; error: (text: string) => void } | null>(null);

export function FlashHost({ children }: { children: ReactNode }) {
  const [flash, setFlash] = useState<Flash>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((next: Flash) => {
    setFlash(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlash(null), next?.kind === "error" ? 8000 : 5000);
  }, []);
  const ok = useCallback((text: string) => show({ kind: "ok", text }), [show]);
  const error = useCallback((text: string) => show({ kind: "error", text }), [show]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <Ctx.Provider value={{ ok, error }}>
      {flash && (
        <div role="status" className={`flash ${flash.kind === "ok" ? "flash-ok" : "flash-err"}`}>
          <span>{flash.text}</span>
          <button type="button" className="btn-ghost" onClick={() => setFlash(null)} aria-label="Close">
            ×
          </button>
        </div>
      )}
      {children}
    </Ctx.Provider>
  );
}

export function useFlash() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("FlashHost required");
  return ctx;
}

export function useAct() {
  const flash = useFlash();
  const { t, err } = useT();
  return async (success: Key, fn: () => Promise<unknown>) => {
    try {
      const result = await fn();
      flash.ok(t(success));
      return result;
    } catch (e) {
      flash.error(err((e as { code?: string }).code || "server"));
      return undefined;
    }
  };
}

export function failMessage(e: unknown, err: (code: string) => string) {
  return err((e as { code?: string }).code || "server");
}
