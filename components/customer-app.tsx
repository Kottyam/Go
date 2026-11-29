"use client";

import { useT } from "@/lib/i18n";
import { inr, upiUrl } from "@/lib/logic";
import { useEffect, useState } from "react";
import { api, Button, Card, ErrorText, Field, Form, Shell } from "./ui";

type Item = { id: string; name: string; price: number };
type Order = { id: string; lines: { name: string; qty: number; price: number }[]; total: number; status: "new" | "delivered"; createdAt: number };
type Payment = { id: string; amount: number; method: "cash" | "upi"; createdAt: number };
type State = {
  shop: { shopId: string; name: string; upiId: string };
  customer: { id: string; name: string; mobile: string };
  items: Item[];
  orders: Order[];
  payments: Payment[];
  balance: number;
};

export function CustomerApp({ shopId, customerId }: { shopId: string; customerId?: string }) {
  const { t, lang } = useT();
  const [shopName, setShopName] = useState("");
  const [disabled, setDisabled] = useState(false);
  const [state, setState] = useState<State | null | "loading">("loading");
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [tab, setTab] = useState<"menu" | "orders" | "history">("menu");

  async function refresh() {
    const pub = await api<{ shop: { name: string; disabled: boolean } }>(`shop/${shopId}`).catch(() => null);
    if (pub) {
      setShopName(pub.shop.name);
      setDisabled(pub.shop.disabled);
    }
    const me = await api<{ session: { role?: string; shopId?: string; customerId?: string } | null }>("me");
    if (me.session?.role === "customer" && me.session.shopId === shopId && (!customerId || me.session.customerId === customerId)) {
      const s = await api<State>("customer/state");
      setState(s);
    } else setState(null);
  }

  useEffect(() => {
    refresh().catch(() => setState(null));
  }, [shopId, customerId]);

  useEffect(() => {
    if (!state || state === "loading") return;
    const tmr = setInterval(() => refresh().catch(() => undefined), 3000);
    return () => clearInterval(tmr);
  }, [state && state !== "loading" ? state.customer.id : ""]);

  async function login() {
    setBusy(true);
    setError(null);
    try {
      await api("customer/login", { method: "POST", body: JSON.stringify({ shopId, mobile, code, customerId }) });
      setCode("");
      await refresh();
    } catch (e) {
      setError((e as { code?: string }).code || "server");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return <Shell title="Go Service" />;
  if (disabled && !state) {
    return (
      <Shell title="Go Service">
        <p>{t("shopDisabled")}</p>
      </Shell>
    );
  }
  if (!state) {
    return (
      <Shell title={shopName || "Go Service"} sub={t("customer")}>
        <Card>
          <ErrorText error={error} />
          <p className="mb-3 text-sm text-muted">{t("askOwner")}</p>
          <Form onSubmit={login}>
            <Field label={t("enterMobile")}>
              <input inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} autoComplete="tel" />
            </Field>
            <Field label={t("enterCode")}>
              <input inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
            </Field>
            <Button type="submit" disabled={busy}>
              {busy ? t("signingIn") : t("signIn")}
            </Button>
          </Form>
        </Card>
      </Shell>
    );
  }

  const lines = Object.entries(qty)
    .filter(([, n]) => n > 0)
    .map(([itemId, n]) => ({ itemId, qty: n }));
  const total = lines.reduce((s, l) => {
    const it = state.items.find((i) => i.id === l.itemId);
    return s + (it ? it.price * l.qty : 0);
  }, 0);

  return (
    <Shell title={state.shop.name} sub={state.customer.name}>
      <Card className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm text-muted">{t("balance")}</div>
          <div className="text-2xl font-semibold">{inr(state.balance)}</div>
        </div>
        {state.shop.upiId && state.balance > 0 ? (
          <a className="btn" href={upiUrl(state.shop.upiId, state.shop.name, state.balance)}>
            {t("payUpi")}
          </a>
        ) : state.balance > 0 ? (
          <span className="text-sm text-muted">{t("noUpi")}</span>
        ) : null}
      </Card>
      <nav className="tabbar">
        {(["menu", "orders", "history"] as const).map((k) => (
          <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {k === "menu" ? t("menu") : k === "orders" ? t("orders") : t("history")}
          </button>
        ))}
      </nav>
      {tab === "menu" && (
        <div>
          {state.items.length === 0 && <p className="text-sm text-muted">{t("noItems")}</p>}
          {state.items.map((it) => (
            <Card key={it.id} className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="font-medium">{it.name}</div>
                <div className="text-sm text-muted">{inr(it.price)}</div>
              </div>
              <div className="flex items-center gap-2">
                <Button kind="soft" onClick={() => setQty((q) => ({ ...q, [it.id]: Math.max(0, (q[it.id] || 0) - 1) }))}>
                  −
                </Button>
                <span className="w-6 text-center">{qty[it.id] || 0}</span>
                <Button kind="soft" onClick={() => setQty((q) => ({ ...q, [it.id]: (q[it.id] || 0) + 1 }))}>
                  +
                </Button>
              </div>
            </Card>
          ))}
          {total > 0 && (
            <div className="sticky bottom-4 mt-4">
              <Button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api("customer/orders", { method: "POST", body: JSON.stringify({ lines }) });
                    setQty({});
                    setTab("orders");
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {t("placeOrder")} · {inr(total)}
              </Button>
            </div>
          )}
        </div>
      )}
      {tab === "orders" && (
        <div>
          {state.orders.filter((o) => o.status === "new").length === 0 && <p className="text-sm text-muted">{t("noOrders")}</p>}
          {state.orders
            .filter((o) => o.status === "new")
            .map((o) => (
              <OrderCard key={o.id} order={o} lang={lang} badge={t("statusNew")} />
            ))}
        </div>
      )}
      {tab === "history" && (
        <div>
          {[...state.orders, ...state.payments.map((p) => ({ kind: "pay" as const, ...p }))]
            .sort((a, b) => b.createdAt - a.createdAt)
            .map((row) =>
              "kind" in row ? (
                <Card key={"p" + row.id} className="mb-2 flex justify-between">
                  <div>
                    {t("recordPayment")} ({row.method === "upi" ? t("upi") : t("cash")})
                    <div className="text-sm text-muted">{new Date(row.createdAt).toLocaleString(lang === "ml" ? "ml-IN" : "en-IN")}</div>
                  </div>
                  <div className="font-medium">−{inr(row.amount)}</div>
                </Card>
              ) : (
                <OrderCard key={row.id} order={row} lang={lang} badge={row.status === "new" ? t("statusNew") : t("delivered")} />
              ),
            )}
        </div>
      )}
      <div className="mt-8">
        <Button
          kind="ghost"
          onClick={async () => {
            await api("customer/logout", { method: "POST" });
            setState(null);
          }}
        >
          {t("signOut")}
        </Button>
      </div>
    </Shell>
  );
}

function OrderCard({ order, lang, badge }: { order: Order; lang: "en" | "ml"; badge: string }) {
  return (
    <Card className="mb-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-sm text-muted">
            {badge} · {new Date(order.createdAt).toLocaleString(lang === "ml" ? "ml-IN" : "en-IN")}
          </div>
          <ul className="text-sm">
            {order.lines.map((l, i) => (
              <li key={i}>
                {l.qty} × {l.name}
              </li>
            ))}
          </ul>
        </div>
        <div className="font-semibold">{inr(order.total)}</div>
      </div>
    </Card>
  );
}
