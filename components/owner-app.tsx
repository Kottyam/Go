"use client";

import { googleIdToken } from "@/lib/firebase-client";
import { useT } from "@/lib/i18n";
import { inr, upiUrl } from "@/lib/logic";
import { useEffect, useMemo, useState } from "react";
import { FlashHost, useAct, useFlash } from "./flash";
import { api, Button, Card, ErrorText, Field, Form, Shell } from "./ui";
import { UpiQr } from "./upi-qr";

type Shop = { shopId: string; name: string; ownerMobile: string; ownerEmail?: string; upiId: string; status?: string; expiresAt?: number | null; planName?: string | null; subscriptionKind?: string | null };
type Item = { id: string; name: string; price: number; on: boolean };
type Customer = { id: string; name: string; mobile: string; place?: string };
type Order = {
  id: string;
  customerId: string;
  customerName: string;
  lines: { name: string; qty: number; price: number }[];
  total: number;
  status: "new" | "done" | "delivered";
  place?: string;
  createdAt: number;
};
type Payment = {
  id: string;
  customerId: string;
  amount: number;
  method: "cash" | "upi";
  status?: "pending" | "verified" | "rejected";
  source?: "owner" | "customer";
  note?: string;
  utr?: string;
  createdAt: number;
};
type State = { shop: Shop | null; shops: Shop[]; needsShop?: boolean; limited?: boolean; billing?: Billing; items: Item[]; customers: Customer[]; orders: Order[]; payments: Payment[]; dues: Record<string, number> };
type Share = { code: string; link: string; wa: string; text: string; customer: Customer };
type Plan = { id: string; name: string; price: number; days: number };
type PlanPayment = { id: string; planName: string; amount: number; days: number; utr?: string; status: "pending" | "verified" | "rejected"; createdAt: number };
type Billing = {
  status: string;
  expiresAt: number | null;
  kind: string | null;
  planName: string | null;
  adminUpi: string;
  plans: Plan[];
  planPayments: PlanPayment[];
};
type Tab = "orders" | "items" | "customers" | "settings" | "plan";


function OwnerInner() {
  const { t, err } = useT();
  const flash = useFlash();
  const [state, setState] = useState<State | null | "loading">("loading");
  const [login, setLogin] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("orders");

  async function refresh() {
    const me = await api<{ session: { role?: string; shopId?: string } | null }>("me");
    if (me.session?.role !== "owner") {
      setState(null);
      return;
    }
    const s = await api<State>("owner/state");
    setState(s);
  }

  useEffect(() => {
    refresh().catch(() => setState(null));
  }, []);

  useEffect(() => {
    if (!state || state === "loading" || !state.shop) return;
    const tmr = setInterval(() => refresh().catch(() => undefined), 3000);
    return () => clearInterval(tmr);
  }, [state && state !== "loading" ? state.shop?.shopId : ""]);

  async function pinLogin() {
    setBusy(true);
    setError(null);
    try {
      await api("owner/login", { method: "POST", body: JSON.stringify({ login, pin }) });
      setPin("");
      await refresh();
    } catch (e) {
      setError((e as { code?: string }).code || "server");
    } finally {
      setBusy(false);
    }
  }

  async function googleLogin() {
    setBusy(true);
    setError(null);
    try {
      const idToken = await googleIdToken();
      await api("owner/google", { method: "POST", body: JSON.stringify({ idToken }) });
      await refresh();
    } catch (e) {
      setError((e as { code?: string }).code || "bad_login");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return <Shell title="Go Service" />;

  if (!state) {
    return (
      <Shell title="Go Service" sub={t("owner")}>
        <Card>
          <ErrorText error={error} />
          <Form onSubmit={pinLogin}>
            <Field label={t("loginId")}>
              <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" />
            </Field>
            <Field label={t("pin")}>
              <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="current-password" />
            </Field>
            <Button type="submit" disabled={busy}>
              {busy ? t("signingIn") : t("signIn")}
            </Button>
          </Form>
          <div className="or">{t("or")}</div>
          <Button kind="soft" disabled={busy} onClick={googleLogin}>
            {t("googleSignIn")}
          </Button>
        </Card>
      </Shell>
    );
  }

  if (!state.shop || state.needsShop) {
    return (
      <Shell title="Go Service" sub={t("pickShop")}>
        <ErrorText error={error} />
        {(state.shops || []).map((s) => (
          <Card key={s.shopId} className="mb-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold">{s.name}</div>
                <div className="text-sm text-muted">{s.shopId}</div>
              </div>
              <Button
                onClick={async () => {
                  try {
                    await api("owner/select-shop", { method: "POST", body: JSON.stringify({ shopId: s.shopId }) });
                    await refresh();
                  } catch (e) {
                    const code = (e as { code?: string }).code || "server";
                    setError(code);
                    flash.error(err(code));
                  }
                }}
              >
                {t("signIn")}
              </Button>
            </div>
          </Card>
        ))}
      </Shell>
    );
  }

  if (state.limited && state.billing) {
    return (
      <Shell title={state.shop.name} sub={state.shop.shopId}>
        <div className="mb-4 flex justify-end">
          <Button
            kind="ghost"
            onClick={async () => {
              await api("owner/logout", { method: "POST" });
              setState(null);
            }}
          >
            {t("signOut")}
          </Button>
        </div>
        <RenewPlan billing={state.billing} onChange={refresh} locked />
      </Shell>
    );
  }

  return (
    <Shell title={state.shop.name} sub={state.shop.shopId}>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <CopyLink label={t("shopLink")} value={`${location.origin}/s/${state.shop.shopId}`} />
        {state.shops?.length > 1 && (
          <select
            className="max-w-[10rem]"
            value={state.shop.shopId}
            onChange={async (e) => {
              try {
                await api("owner/select-shop", { method: "POST", body: JSON.stringify({ shopId: e.target.value }) });
                await refresh();
              } catch (ex) {
                flash.error(err((ex as { code?: string }).code || "server"));
              }
            }}
          >
            {state.shops.map((s) => (
              <option key={s.shopId} value={s.shopId}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <Button
          kind="ghost"
          onClick={async () => {
            await api("owner/logout", { method: "POST" });
            setState(null);
          }}
        >
          {t("signOut")}
        </Button>
      </div>
      {state.billing && <PlanBanner billing={state.billing} onRenew={() => setTab("plan")} />}
      <nav className="tabbar">
        {(["orders", "customers", "items", "settings", "plan"] as const).map((k) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)} type="button">
            {k === "plan" ? t("renewPlan") : t(k)}
          </button>
        ))}
      </nav>
      {tab === "orders" && <Orders state={state} onChange={refresh} />}
      {tab === "items" && <Items state={state} onChange={refresh} />}
      {tab === "customers" && <Customers state={state} onChange={refresh} />}
      {tab === "settings" && <Settings state={state} onChange={refresh} />}
      {tab === "plan" && state.billing && <RenewPlan billing={state.billing} onChange={refresh} />}
    </Shell>
  );
}

function CopyLink({ label, value }: { label: string; value: string }) {
  const { t } = useT();
  const [done, setDone] = useState(false);
  return (
    <Button
      kind="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? t("copied") : label}
    </Button>
  );
}

function placeKey(p?: string) {
  return (p || "").trim();
}

function Orders({ state, onChange }: { state: State; onChange: () => Promise<void> }) {
  const { t, lang } = useT();
  const act = useAct();
  const [filter, setFilter] = useState("");
  const todayKey = new Date().toDateString();
  const today = state.orders.filter((o) => new Date(o.createdAt).toDateString() === todayKey).length;
  const totalDue = Object.values(state.dues).reduce((s, n) => s + Math.max(0, n), 0);
  const pending = state.payments.filter((p) => p.status === "pending");
  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of state.orders) {
      const k = placeKey(o.place);
      map[k] = (map[k] || 0) + 1;
    }
    return map;
  }, [state.orders]);
  const places = Object.keys(counts).sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  const shown = state.orders
    .filter((o) => !filter || placeKey(o.place) === filter)
    .slice()
    .sort((a, b) => {
      const pa = placeKey(a.place);
      const pb = placeKey(b.place);
      if (pa !== pb) return pa.localeCompare(pb);
      return b.createdAt - a.createdAt;
    });
  const nameOf = (id: string) => state.customers.find((c) => c.id === id)?.name || id;

  return (
    <div>
      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        <Stat label={t("todayOrders")} value={String(today)} />
        <Stat label={t("totalDues")} value={inr(totalDue)} />
        <Stat label={t("customers")} value={String(state.customers.length)} />
      </div>
      {pending.length > 0 && (
        <div className="mb-4">
          <h3 className="mb-2 font-semibold">{t("pendingPayments")}</h3>
          {pending.map((p) => (
            <Card key={p.id} className="mb-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">
                    {nameOf(p.customerId)} · {inr(p.amount)}
                  </div>
                  <div className="text-sm text-muted">
                    {t("upi")}
                    {p.utr ? ` · ${p.utr}` : ""}
                    {p.note ? ` · ${p.note}` : ""}
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <Button kind="soft" onClick={() => act("paymentVerified", () => api(`owner/payments/${p.id}/verify`, { method: "POST" }).then(onChange))}>
                    {t("verify")}
                  </Button>
                  <Button kind="ghost" onClick={() => act("paymentRejected", () => api(`owner/payments/${p.id}/reject`, { method: "POST" }).then(onChange))}>
                    {t("reject")}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {places.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          <button type="button" className={`chip ${filter === "" ? "on" : ""}`} onClick={() => setFilter("")}>
            {t("allPlaces")} ({state.orders.length})
          </button>
          {places.map((pl) => (
            <button key={pl || "_none"} type="button" className={`chip ${filter === pl ? "on" : ""}`} onClick={() => setFilter(pl)}>
              {pl || t("noPlace")} ({counts[pl]})
            </button>
          ))}
        </div>
      )}
      <h3 className="mb-2 font-semibold">{t("orders")}</h3>
      {shown.length === 0 && <p className="mb-4 text-sm text-muted">{t("noOrders")}</p>}
      {shown.map((o) => {
        const done = o.status === "done" || o.status === "delivered";
        return (
          <Card key={o.id} className="mb-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-medium">{o.customerName}</div>
                <div className="text-sm text-muted">
                  {t("placed")}
                  {o.place ? ` · ${o.place}` : ""}
                  {" · "}
                  {new Date(o.createdAt).toLocaleString(lang === "ml" ? "ml-IN" : "en-IN")}
                </div>
                <ul className="mt-1 text-sm">
                  {o.lines.map((l, i) => (
                    <li key={i}>
                      {l.qty} × {l.name}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="text-right">
                <div className="font-semibold">{inr(o.total)}</div>
                {!done && (
                  <Button className="mt-2" kind="soft" onClick={() => act("markedDone", () => api(`owner/orders/${o.id}/done`, { method: "POST" }).then(onChange))}>
                    {t("markDone")}
                  </Button>
                )}
                {done && <div className="mt-1 text-xs text-muted">{t("done")}</div>}
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="py-3">
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-xs text-muted">{label}</div>
    </Card>
  );
}

function Items({ state, onChange }: { state: State; onChange: () => Promise<void> }) {
  const { t } = useT();
  const act = useAct();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [editing, setEditing] = useState<Item | null>(null);

  return (
    <div>
      <Card className="mb-4">
        <Form
          onSubmit={async () => {
            await act("itemAdded", async () => {
              await api("owner/items", { method: "POST", body: JSON.stringify({ name, price: Number(price) }) });
              setName("");
              setPrice("");
              await onChange();
            });
          }}
        >
          <Field label={t("name")}>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("price")}>
            <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Button type="submit">{t("addItem")}</Button>
        </Form>
      </Card>
      {state.items.length === 0 && <p className="text-sm text-muted">{t("noItems")}</p>}
      {state.items.map((it) => (
        <Card key={it.id} className="mb-2">
          {editing?.id === it.id ? (
            <Form
              onSubmit={async () => {
                await act("itemUpdated", async () => {
                  await api(`owner/items/${it.id}`, { method: "PATCH", body: JSON.stringify({ name: editing.name, price: Number(editing.price) }) });
                  setEditing(null);
                  await onChange();
                });
              }}
            >
              <Field label={t("name")}>
                <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </Field>
              <Field label={t("price")}>
                <input inputMode="decimal" value={String(editing.price)} onChange={(e) => setEditing({ ...editing, price: Number(e.target.value) })} />
              </Field>
              <div className="flex gap-2">
                <Button type="submit">{t("save")}</Button>
                <Button kind="ghost" onClick={() => setEditing(null)}>
                  {t("cancel")}
                </Button>
              </div>
            </Form>
          ) : (
            <div>
              <div className="font-medium">{it.name}</div>
              <div className="text-sm text-muted">{inr(it.price)}</div>
              <div className="actions">
                <Button kind={it.on ? "soft" : "ghost"} onClick={() => act("itemUpdated", () => api(`owner/items/${it.id}`, { method: "PATCH", body: JSON.stringify({ on: !it.on }) }).then(onChange))}>
                  {it.on ? t("available") : t("off")}
                </Button>
                <Button kind="soft" onClick={() => setEditing(it)}>
                  {t("edit")}
                </Button>
                <Button
                  kind="danger"
                  onClick={async () => {
                    if (!confirm(t("confirmDeleteItem"))) return;
                    await act("itemDeleted", async () => {
                      await api(`owner/items/${it.id}`, { method: "DELETE" });
                      await onChange();
                    });
                  }}
                >
                  {t("delete")}
                </Button>
              </div>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

function Customers({ state, onChange }: { state: State; onChange: () => Promise<void> }) {
  const { t } = useT();
  const act = useAct();
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [share, setShare] = useState<Share | null>(null);
  const [payFor, setPayFor] = useState<Customer | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "upi">("cash");
  const [editing, setEditing] = useState<Customer | null>(null);

  return (
    <div>
      <Card className="mb-4">
        <Form
          onSubmit={async () => {
            await act("customerAdded", async () => {
              const r = await api<Share>("owner/customers", { method: "POST", body: JSON.stringify({ name, mobile }) });
              setName("");
              setMobile("");
              setShare(r);
              await onChange();
            });
          }}
        >
          <Field label={t("name")}>
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("mobile")}>
            <input inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />
          </Field>
          <Button type="submit">{t("addCustomer")}</Button>
        </Form>
      </Card>
      {share && <ShareCard share={share} onClose={() => setShare(null)} />}
      {state.customers.length === 0 && <p className="text-sm text-muted">{t("noCustomers")}</p>}
      {state.customers.map((c) => (
        <Card key={c.id} className="mb-2">
          {editing?.id === c.id ? (
            <Form
              onSubmit={async () => {
                await act("customerUpdated", async () => {
                  await api(`owner/customers/${c.id}`, { method: "PATCH", body: JSON.stringify({ name: editing.name, mobile: editing.mobile }) });
                  setEditing(null);
                  await onChange();
                });
              }}
            >
              <Field label={t("name")}>
                <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </Field>
              <Field label={t("mobile")}>
                <input inputMode="tel" value={editing.mobile} onChange={(e) => setEditing({ ...editing, mobile: e.target.value })} />
              </Field>
              <div className="flex gap-2">
                <Button type="submit">{t("save")}</Button>
                <Button kind="ghost" onClick={() => setEditing(null)}>
                  {t("cancel")}
                </Button>
              </div>
            </Form>
          ) : (
            <div>
              <div className="font-medium">{c.name}</div>
              <div className="text-sm text-muted">
                {c.mobile}
                {c.place ? ` · ${c.place}` : ""}
              </div>
              <div className="text-sm">
                {t("due")}: {inr(state.dues[c.id] || 0)}
              </div>
              <div className="actions">
                <Button kind="soft" onClick={() => setPayFor(c)}>
                  {t("recordPayment")}
                </Button>
                <Button
                  kind="ghost"
                  onClick={async () => {
                    await act("customerUpdated", async () => {
                      const r = await api<Share>(`owner/customers/${c.id}/reset-code`, { method: "POST" });
                      setShare(r);
                    });
                  }}
                >
                  {t("resetCode")}
                </Button>
                <Button kind="soft" onClick={() => setEditing(c)}>
                  {t("edit")}
                </Button>
                <Button
                  kind="danger"
                  onClick={async () => {
                    if (!confirm(t("confirmDeleteCustomer"))) return;
                    await act("customerDeleted", async () => {
                      await api(`owner/customers/${c.id}`, { method: "DELETE" });
                      await onChange();
                    });
                  }}
                >
                  {t("delete")}
                </Button>
              </div>
            </div>
          )}
        </Card>
      ))}
      {payFor && (
        <div className="sheet">
          <Card>
            <h3 className="mb-2 font-semibold">
              {t("recordPayment")} — {payFor.name}
            </h3>
            <Form
              onSubmit={async () => {
                await act("paymentRecorded", async () => {
                  await api("owner/payments", {
                    method: "POST",
                    body: JSON.stringify({ customerId: payFor.id, amount: Number(amount), method }),
                  });
                  setPayFor(null);
                  setAmount("");
                  await onChange();
                });
              }}
            >
              <Field label={t("amount")}>
                <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <div className="mb-3 flex gap-2">
                <Button kind={method === "cash" ? "soft" : "ghost"} onClick={() => setMethod("cash")}>
                  {t("cash")}
                </Button>
                <Button kind={method === "upi" ? "soft" : "ghost"} onClick={() => setMethod("upi")}>
                  {t("upi")}
                </Button>
              </div>
              <div className="flex gap-2">
                <Button type="submit">{t("save")}</Button>
                <Button kind="ghost" onClick={() => setPayFor(null)}>
                  {t("cancel")}
                </Button>
              </div>
            </Form>
          </Card>
        </div>
      )}
    </div>
  );
}

function Settings({ state, onChange }: { state: State; onChange: () => Promise<void> }) {
  const { t } = useT();
  const act = useAct();
  const shop = state.shop!;
  const [name, setName] = useState(shop.name);
  const [upiId, setUpiId] = useState(shop.upiId || "");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setName(shop.name);
    setUpiId(shop.upiId || "");
  }, [shop.name, shop.upiId]);
  return (
    <Card>
      <h2 className="mb-3 font-semibold">{t("settings")}</h2>
      <Form
        onSubmit={async () => {
          await act("settingsSaved", async () => {
            await api("owner/shop", { method: "POST", body: JSON.stringify({ name, upiId }) });
            setSaved(true);
            setTimeout(() => setSaved(false), 1500);
            await onChange();
          });
        }}
      >
        <Field label={t("shopName")}>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("upiId")}>
          <input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="shop@upi" />
        </Field>
        <Button type="submit">{saved ? t("saved") : t("saveSettings")}</Button>
      </Form>
    </Card>
  );
}

function ShareCard({ share, onClose }: { share: Share; onClose: () => void }) {
  const { t } = useT();
  const [done, setDone] = useState(false);
  return (
    <Card className="mb-4 border-accent">
      <div className="mb-1 text-sm text-muted">{t("loginReady")}</div>
      <div className="mb-1 text-3xl font-semibold tracking-widest">{share.code}</div>
      <div className="mb-3 break-all text-sm">{share.link}</div>
      <div className="flex flex-wrap gap-2">
        <Button
          kind="soft"
          onClick={async () => {
            await navigator.clipboard.writeText(share.text);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          }}
        >
          {done ? t("copied") : t("copy")}
        </Button>
        <a className="btn" href={share.wa} target="_blank" rel="noreferrer">
          {t("sendWhatsApp")}
        </a>
        <Button kind="ghost" onClick={onClose}>
          {t("close")}
        </Button>
      </div>
    </Card>
  );
}

function statusText(status: string, t: (k: "trial" | "planActive" | "expired" | "blocked") => string): string {
  if (status === "trial") return t("trial");
  if (status === "expired") return t("expired");
  if (status === "blocked") return t("blocked");
  return t("planActive");
}

function PlanBanner({ billing, onRenew }: { billing: Billing; onRenew: () => void }) {
  const { t, lang } = useT();
  const exp = billing.expiresAt ? new Date(billing.expiresAt).toLocaleDateString(lang === "ml" ? "ml-IN" : "en-IN") : t("noExpiry");
  return (
    <Card className="mb-4 flex items-center justify-between gap-2">
      <div>
        <div className="text-sm text-muted">{t("planStatus")}</div>
        <div className="font-medium">
          {statusText(billing.status, t)}
          {billing.planName ? ` · ${billing.planName}` : ""}
          {billing.expiresAt ? ` · ${t("expiresOn")} ${exp}` : ""}
        </div>
      </div>
      <Button kind="soft" onClick={onRenew}>
        {t("renewPlan")}
      </Button>
    </Card>
  );
}

function RenewPlan({ billing, onChange, locked }: { billing: Billing; onChange: () => Promise<void>; locked?: boolean }) {
  const { t, lang } = useT();
  const act = useAct();
  const [planId, setPlanId] = useState(billing.plans[0]?.id || "");
  const [utr, setUtr] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const plan = billing.plans.find((p) => p.id === planId) || billing.plans[0];
  const payLink = billing.adminUpi && plan && plan.price > 0 ? upiUrl(billing.adminUpi, "Go Service", plan.price) : "";
  const exp = billing.expiresAt ? new Date(billing.expiresAt).toLocaleDateString(lang === "ml" ? "ml-IN" : "en-IN") : t("noExpiry");
  const pending = billing.planPayments.filter((p) => p.status === "pending");
  return (
    <div>
      <Card className="mb-4">
        <h2 className="mb-1 font-semibold">{t("planStatus")}</h2>
        <p>
          {statusText(billing.status, t)}
          {billing.planName ? ` · ${billing.planName}` : ""}
          {billing.expiresAt ? ` · ${t("expiresOn")} ${exp}` : ` · ${t("noExpiry")}`}
        </p>
        {locked && <p className="mt-2 text-sm text-muted">{t("renewPlan")}</p>}
      </Card>
      {pending.length > 0 && (
        <Card className="mb-4">
          {pending.map((p) => (
            <div key={p.id} className="mb-1 text-sm">
              {p.planName} · {inr(p.amount)} · {t("pending")}
              {p.utr ? ` · ${p.utr}` : ""}
            </div>
          ))}
        </Card>
      )}
      <Card>
        <h2 className="mb-3 font-semibold">{t("renewPlan")}</h2>
        {billing.plans.length === 0 && <p className="mb-3 text-sm text-muted">{t("plans")}</p>}
        <div className="mb-3 space-y-2">
          {billing.plans.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`chip ${planId === p.id ? "on" : ""}`}
              onClick={() => setPlanId(p.id)}
            >
              {p.name} · {inr(p.price)} · {p.days} {t("days")}
            </button>
          ))}
        </div>
        {billing.adminUpi ? (
          <>
            <div className="mb-2 flex items-center justify-center gap-2 text-sm">
              <span>
                {t("adminUpi")}: <span className="font-medium">{billing.adminUpi}</span>
              </span>
              <Button
                kind="ghost"
                onClick={async () => {
                  await navigator.clipboard.writeText(billing.adminUpi);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? t("copied") : t("copy")}
              </Button>
            </div>
            {payLink && <UpiQr url={payLink} />}
          </>
        ) : (
          <p className="mb-3 text-sm text-muted">{t("upiNotSet")}</p>
        )}
        {plan && (
          <Form
            onSubmit={async () => {
              setBusy(true);
              try {
                await act("planPaymentSent", async () => {
                  await api("owner/plan-payments", { method: "POST", body: JSON.stringify({ planId: plan.id, utr }) });
                  setUtr("");
                  await onChange();
                });
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field label={t("utr")} hint={t("optional")}>
              <input value={utr} onChange={(e) => setUtr(e.target.value)} />
            </Field>
            <Button type="submit" disabled={busy || !plan}>
              {t("paid")}
            </Button>
          </Form>
        )}
      </Card>
    </div>
  );
}

export function OwnerApp() {
  return (
    <FlashHost>
      <OwnerInner />
    </FlashHost>
  );
}
