"use client";

import { useT } from "@/lib/i18n";
import { inr, upiUrl } from "@/lib/logic";
import { useEffect, useState } from "react";
import { FlashHost, useAct } from "./flash";
import { api, Button, Card, ErrorText, Field, Form, Shell } from "./ui";
import { UpiQr } from "./upi-qr";

type Item = { id: string; name: string; price: number };
type Order = { id: string; lines: { name: string; qty: number; price: number }[]; total: number; status: "new" | "done" | "delivered"; place?: string; createdAt: number };
type Payment = { id: string; amount: number; method: "cash" | "upi"; status?: "pending" | "verified" | "rejected"; note?: string; utr?: string; createdAt: number };
type State = {
  shop: { shopId: string; name: string; upiId: string };
  customer: { id: string; name: string; mobile: string; place?: string };
  items: Item[];
  orders: Order[];
  payments: Payment[];
  balance: number;
};

function CustomerInner({ shopId, customerId }: { shopId: string; customerId?: string }) {
  const { t, lang } = useT();
  const act = useAct();
  const [shopName, setShopName] = useState("");
  const [disabled, setDisabled] = useState(false);
  const [state, setState] = useState<State | null | "loading">("loading");
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [place, setPlace] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [tab, setTab] = useState<"menu" | "orders" | "history">("menu");
  const [payAmt, setPayAmt] = useState("");
  const [utr, setUtr] = useState("");
  const [note, setNote] = useState("");
  const [showPay, setShowPay] = useState(false);

  async function refresh() {
    const pub = await api<{ shop: { name: string; disabled?: boolean; unavailable?: boolean } }>(`shop/${shopId}`).catch(() => null);
    if (pub) {
      setShopName(pub.shop.name);
      setDisabled(!!(pub.shop.unavailable || pub.shop.disabled));
    }
    const me = await api<{ session: { role?: string; shopId?: string; customerId?: string } | null }>("me");
    if (me.session?.role === "customer" && me.session.shopId === shopId && (!customerId || me.session.customerId === customerId)) {
      const s = await api<State>("customer/state");
      setState(s);
      if (s.customer.place) setPlace(s.customer.place);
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
      await api("customer/login", { method: "POST", body: JSON.stringify({ shopId, mobile, code, customerId, place }) });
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
        <p>{t("shopUnavailable")}</p>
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
            <Field label={t("setPlace")} hint={t("optional")}>
              <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder={t("placeHint")} />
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
  const amt = Number(payAmt) > 0 ? Number(payAmt) : state.balance;
  const payLink = state.shop.upiId && amt > 0 ? upiUrl(state.shop.upiId, state.shop.name, amt) : "";

  return (
    <Shell title={state.shop.name} sub={state.customer.name}>
      <Card className="mb-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm text-muted">{t("balance")}</div>
            <div className="text-2xl font-semibold">{inr(state.balance)}</div>
          </div>
          {state.balance > 0 && (
            <Button kind="soft" onClick={() => { setPayAmt(state.balance ? String(state.balance) : ""); setShowPay(true); }}>
              {t("payUpi")}
            </Button>
          )}
        </div>
        {showPay && (
          <div className="mt-4 border-t border-line pt-4">
            {state.shop.upiId ? (
              <>
                <div className="mb-2 text-center text-sm">
                  {t("upiId")}: <span className="font-medium">{state.shop.upiId}</span>
                </div>
                {payLink && <UpiQr url={payLink} />}
                {payLink && (
                  <a className="btn mb-3 mt-3" href={payLink}>
                    {t("payUpi")}
                  </a>
                )}
              </>
            ) : (
              <p className="mb-3 text-sm text-muted">{t("upiNotSet")}</p>
            )}
            <Form
              onSubmit={async () => {
                setBusy(true);
                try {
                  await act("paymentSent", async () => {
                    await api("customer/payments", { method: "POST", body: JSON.stringify({ amount: amt, utr, note }) });
                    setUtr("");
                    setNote("");
                    setShowPay(false);
                    await refresh();
                  });
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Field label={t("amount")}>
                <input inputMode="decimal" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} placeholder={String(state.balance)} />
              </Field>
              <Field label={t("utr")} hint={t("optional")}>
                <input value={utr} onChange={(e) => setUtr(e.target.value)} />
              </Field>
              <Field label={t("paymentNote")} hint={t("optional")}>
                <input value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" disabled={busy || !(amt > 0)}>
                  {t("iPaid")}
                </Button>
                <Button kind="ghost" onClick={() => setShowPay(false)}>
                  {t("close")}
                </Button>
              </div>
            </Form>
          </div>
        )}
      </Card>
      <Card className="mb-4">
        <Form
          onSubmit={async () => {
            await act("placeSaved", async () => {
              await api("customer/place", { method: "POST", body: JSON.stringify({ place }) });
              await refresh();
            });
          }}
        >
          <Field label={t("setPlace")}>
            <div className="flex gap-2">
              <input className="flex-1" value={place} onChange={(e) => setPlace(e.target.value)} placeholder={t("placeHint")} />
              <Button type="submit" kind="soft">
                {t("save")}
              </Button>
            </div>
          </Field>
        </Form>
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
                    await act("orderPlaced", async () => {
                      await api("customer/orders", { method: "POST", body: JSON.stringify({ lines, place }) });
                      setQty({});
                      setTab("orders");
                      await refresh();
                    });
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
          {state.orders.length === 0 && <p className="text-sm text-muted">{t("noOrders")}</p>}
          {state.orders.map((o) => (
            <OrderCard key={o.id} order={o} lang={lang} badge={t("placed")} />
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
                    {t("payment")} ({row.method === "upi" ? t("upi") : t("cash")}) · {row.status === "pending" ? t("pending") : row.status === "rejected" ? t("rejected") : t("verified")}
                    {row.utr ? ` · ${row.utr}` : ""}
                    <div className="text-sm text-muted">{new Date(row.createdAt).toLocaleString(lang === "ml" ? "ml-IN" : "en-IN")}</div>
                  </div>
                  <div className="font-medium">{row.status === "rejected" ? inr(row.amount) : `−${inr(row.amount)}`}</div>
                </Card>
              ) : (
                <OrderCard key={row.id} order={row} lang={lang} badge={t("placed")} />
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
            {badge}
            {order.place ? ` · ${order.place}` : ""}
            {" · "}
            {new Date(order.createdAt).toLocaleString(lang === "ml" ? "ml-IN" : "en-IN")}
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

export function CustomerApp(props: { shopId: string; customerId?: string }) {
  return (
    <FlashHost>
      <CustomerInner {...props} />
    </FlashHost>
  );
}
