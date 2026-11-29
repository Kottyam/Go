"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { inr, validPin, waLink } from "@/lib/logic";
import { FlashHost, useAct, useFlash } from "./flash";
import { api, Button, Card, ErrorText, Field, Form, Shell } from "./ui";

type Shop = {
  shopId: string;
  name: string;
  ownerMobile: string;
  ownerEmail: string;
  upiId: string;
  disabled: boolean;
  deleted?: boolean;
  expiresAt?: number | null;
  subscriptionKind?: string | null;
  planName?: string | null;
  status?: string;
  unavailable?: boolean;
};
type Plan = { id: string; name: string; price: number; days: number };
type PlanPayment = {
  id: string;
  shopId: string;
  shopName: string;
  planName: string;
  amount: number;
  days: number;
  utr?: string;
  status: "pending" | "verified" | "rejected";
  createdAt: number;
};
type AdminSettings = { upiId: string; trialDays: number };

type Session = { role: string } | null;

function AdminInner() {
  const { t, err } = useT();
  const flash = useFlash();
  const act = useAct();
  const [session, setSession] = useState<Session | "loading">("loading");
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", ownerMobile: "", ownerPin: "", ownerEmail: "" });
  const [created, setCreated] = useState<Shop | null>(null);
  const [pw, setPw] = useState({ open: false, current: "", next: "" });
  const [settings, setSettings] = useState<AdminSettings>({ upiId: "", trialDays: 14 });
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planPays, setPlanPays] = useState<PlanPayment[]>([]);
  const [planForm, setPlanForm] = useState({ name: "", price: "", days: "" });
  const [showDeleted, setShowDeleted] = useState(false);

  async function refresh() {
    const me = await api<{ session: Session }>("me");
    setSession(me.session?.role === "admin" ? me.session : null);
    if (me.session?.role === "admin") {
      const [s, st, pl, pp] = await Promise.all([
        api<{ shops: Shop[] }>("admin/shops"),
        api<{ settings: AdminSettings }>("admin/settings"),
        api<{ plans: Plan[] }>("admin/plans"),
        api<{ payments: PlanPayment[] }>("admin/plan-payments"),
      ]);
      setShops(s.shops);
      setSettings(st.settings);
      setPlans(pl.plans);
      setPlanPays(pp.payments);
    }
  }

  useEffect(() => {
    refresh().catch(() => setSession(null));
  }, []);

  async function login() {
    setBusy(true);
    setError(null);
    try {
      await api("admin/login", { method: "POST", body: JSON.stringify({ id, password }) });
      setPassword("");
      await refresh();
    } catch (e) {
      setError((e as { code?: string }).code || "server");
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ shop: Shop }>("admin/shops", { method: "POST", body: JSON.stringify(form) });
      setCreated(r.shop);
      setForm({ name: "", ownerMobile: "", ownerPin: "", ownerEmail: "" });
      await refresh();
      flash.ok(`${t("shopCreated")}: ${r.shop.shopId}`);
    } catch (e) {
      const code = (e as { code?: string }).code || "server";
      setError(code);
      flash.error(err(code));
    } finally {
      setBusy(false);
    }
  }

  if (session === "loading") return <Shell title="Go Service" />;

  if (!session) {
    return (
      <Shell title="Go Service" sub={t("superAdmin")}>
        <Card>
          <ErrorText error={error} />
          <Form onSubmit={login}>
            <Field label={t("userId")}>
              <input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" />
            </Field>
            <Field label={t("password")}>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </Field>
            <Button kind="primary" disabled={busy} onClick={() => undefined} type="submit">
              {busy ? t("signingIn") : t("signIn")}
            </Button>
          </Form>
        </Card>
      </Shell>
    );
  }

  return (
    <Shell title="Go Service" sub={t("superAdmin")}>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button kind="ghost" onClick={() => setPw((p) => ({ ...p, open: !p.open }))}>
          {t("changePassword")}
        </Button>
        <Button
          kind="ghost"
          onClick={async () => {
            await api("admin/logout", { method: "POST" });
            setSession(null);
          }}
        >
          {t("signOut")}
        </Button>
      </div>
      {pw.open && (
        <Card className="mb-4">
          <Form
            onSubmit={async () => {
              setError(null);
              try {
                await api("admin/password", { method: "POST", body: JSON.stringify({ current: pw.current, next: pw.next }) });
                setPw({ open: false, current: "", next: "" });
                flash.ok(t("passwordChanged"));
              } catch (e) {
                const code = (e as { code?: string }).code || "server";
                setError(code);
                flash.error(err(code));
              }
            }}
          >
            <Field label={t("currentPassword")}>
              <input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            </Field>
            <Field label={t("newPassword")}>
              <input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            </Field>
            <Button type="submit">{t("save")}</Button>
          </Form>
        </Card>
      )}
      <ErrorText error={error} />
      <Card className="mb-5">
        <h2 className="mb-3 font-semibold">{t("settings")}</h2>
        <Form
          onSubmit={async () => {
            await act("settingsSaved", async () => {
              const r = await api<{ settings: AdminSettings }>("admin/settings", { method: "POST", body: JSON.stringify(settings) });
              setSettings(r.settings);
            });
          }}
        >
          <Field label={t("adminUpi")}>
            <input value={settings.upiId} onChange={(e) => setSettings({ ...settings, upiId: e.target.value })} placeholder="admin@upi" />
          </Field>
          <Field label={t("trialDays")}>
            <input inputMode="numeric" value={String(settings.trialDays)} onChange={(e) => setSettings({ ...settings, trialDays: Number(e.target.value) || 0 })} />
          </Field>
          <Button type="submit">{t("saveSettings")}</Button>
        </Form>
      </Card>
      <Card className="mb-5">
        <h2 className="mb-3 font-semibold">{t("plans")}</h2>
        <Form
          onSubmit={async () => {
            await act("planAdded", async () => {
              await api("admin/plans", { method: "POST", body: JSON.stringify({ name: planForm.name, price: Number(planForm.price), days: Number(planForm.days) }) });
              setPlanForm({ name: "", price: "", days: "" });
              await refresh();
            });
          }}
        >
          <Field label={t("planName")}>
            <input value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} />
          </Field>
          <Field label={t("price")}>
            <input inputMode="decimal" value={planForm.price} onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })} />
          </Field>
          <Field label={t("days")}>
            <input inputMode="numeric" value={planForm.days} onChange={(e) => setPlanForm({ ...planForm, days: e.target.value })} />
          </Field>
          <Button type="submit">{t("addPlan")}</Button>
        </Form>
        {plans.map((pl) => (
          <div key={pl.id} className="mt-3 flex items-center justify-between gap-2 text-sm">
            <div>
              <span className="font-medium">{pl.name}</span> · {inr(pl.price)} · {pl.days} {t("days")}
            </div>
            <Button
              kind="ghost"
              onClick={async () => {
                if (!confirm(t("delete") + "?")) return;
                await act("planDeleted", async () => {
                  await api(`admin/plans/${pl.id}/delete`, { method: "POST" });
                  await refresh();
                });
              }}
            >
              {t("delete")}
            </Button>
          </div>
        ))}
      </Card>
      {planPays.some((p) => p.status === "pending") && (
        <div className="mb-5">
          <h2 className="mb-2 font-semibold">{t("pendingPlanPayments")}</h2>
          {planPays
            .filter((p) => p.status === "pending")
            .map((p) => (
              <Card key={p.id} className="mb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-medium">
                      {p.shopName} ({p.shopId}) · {p.planName} · {inr(p.amount)}
                    </div>
                    <div className="text-sm text-muted">
                      {p.days} {t("days")}
                      {p.utr ? ` · ${p.utr}` : ""}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Button
                      kind="soft"
                      onClick={() => act("paymentVerified", () => api(`admin/plan-payments/${p.id}/verify`, { method: "POST" }).then(refresh))}
                    >
                      {t("verify")}
                    </Button>
                    <Button
                      kind="ghost"
                      onClick={() => act("paymentRejected", () => api(`admin/plan-payments/${p.id}/reject`, { method: "POST" }).then(refresh))}
                    >
                      {t("reject")}
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
        </div>
      )}
      {created && (
        <Card className="mb-4 border-accent">
          <div className="mb-1 text-sm text-muted">{t("shopCreated")}</div>
          <div className="mb-1 text-3xl font-semibold tracking-widest">{created.shopId}</div>
          <div className="mb-3 text-sm">{created.name}</div>
          <Button kind="ghost" onClick={() => setCreated(null)}>
            {t("close")}
          </Button>
        </Card>
      )}
      <Card className="mb-5">
        <h2 className="mb-3 font-semibold">{t("createShop")}</h2>
        <p className="mb-3 text-sm text-muted">{t("shopIdAuto")}</p>
        <Form onSubmit={create}>
          <Field label={t("shopName")}>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label={t("ownerMobile")}>
            <input inputMode="tel" value={form.ownerMobile} onChange={(e) => setForm({ ...form, ownerMobile: e.target.value })} />
          </Field>
          <Field label={t("ownerPin")}>
            <input inputMode="numeric" value={form.ownerPin} onChange={(e) => setForm({ ...form, ownerPin: e.target.value })} />
          </Field>
          <Field label={t("ownerEmail")} hint={t("optional")}>
            <input type="email" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} placeholder="owner@gmail.com" />
          </Field>
          <Button type="submit" disabled={busy}>
            {t("createShop")}
          </Button>
        </Form>
      </Card>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{t("shops")}</h2>
        <Button kind="ghost" onClick={() => setShowDeleted((v) => !v)}>
          {showDeleted ? t("hideDeleted") : t("showDeleted")}
        </Button>
      </div>
      {shops.filter((s) => showDeleted || !s.deleted).map((s) => (
        <ShopRow key={s.shopId} shop={s} onChange={refresh} />
      ))}
    </Shell>
  );
}

function ShopRow({ shop, onChange }: { shop: Shop; onChange: () => Promise<void> }) {
  const { t, err, lang } = useT();
  const flash = useFlash();
  const act = useAct();
  const [pin, setPin] = useState("");
  const [pinResult, setPinResult] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState(shop.ownerEmail);
  const [name, setName] = useState(shop.name);
  const [mobile, setMobile] = useState(shop.ownerMobile);
  const [editing, setEditing] = useState(false);
  const status =
    shop.deleted
      ? t("delete")
      : shop.status === "blocked"
        ? t("blocked")
        : shop.status === "expired"
          ? t("expired")
          : shop.status === "trial"
            ? t("trial")
            : shop.disabled
              ? t("disabled")
              : t("planActive");
  return (
    <Card className="mb-3">
      <div className="font-semibold">
        {shop.name} <span className="font-normal text-muted">{shop.shopId}</span>
      </div>
      <div className="text-sm text-muted">
        {shop.ownerMobile}
        {shop.upiId ? ` · ${shop.upiId}` : ""}
        {shop.ownerEmail ? ` · ${shop.ownerEmail}` : ""}
        {` · ${status}`}
        {shop.expiresAt ? ` · ${t("expiresOn")} ${new Date(shop.expiresAt).toLocaleDateString()}` : ""}
      </div>
      {!shop.deleted && (
        editing ? (
          <Form
            onSubmit={async () => {
              await act("shopUpdated", async () => {
                await api(`admin/shops/${shop.shopId}/update`, { method: "POST", body: JSON.stringify({ name, ownerMobile: mobile, ownerEmail: email }) });
                setEditing(false);
                await onChange();
              });
            }}
          >
            <Field label={t("shopName")}>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label={t("ownerMobile")}>
              <input inputMode="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} />
            </Field>
            <Field label={t("ownerEmail")}>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">{t("save")}</Button>
              <Button kind="ghost" onClick={() => setEditing(false)}>
                {t("cancel")}
              </Button>
            </div>
          </Form>
        ) : (
          <>
            <div className="actions">
              <Button kind="soft" onClick={() => setEditing(true)}>
                {t("editShop")}
              </Button>
              <Button
                kind="soft"
                onClick={async () => {
                  const action = shop.disabled || shop.status === "expired" ? "activate" : "block";
                  await act(action === "activate" ? "shopActivated" : "shopBlocked", async () => {
                    await api(`admin/shops/${shop.shopId}/${action}`, { method: "POST" });
                    await onChange();
                  });
                }}
              >
                {shop.disabled || shop.status === "expired" ? t("activate") : t("block")}
              </Button>
              <Button
                kind="danger"
                onClick={async () => {
                  if (!confirm(t("confirmDeleteShop"))) return;
                  await act("shopDeleted", async () => {
                    await api(`admin/shops/${shop.shopId}/delete`, { method: "POST" });
                    await onChange();
                  });
                }}
              >
                {t("deleteShop")}
              </Button>
            </div>
            <div className="mt-2 flex gap-2">
              <input className="flex-1" placeholder={t("newPin")} inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} />
              <Button
                kind="soft"
                onClick={async () => {
                  if (!validPin(pin)) {
                    flash.error(t("pinInvalid"));
                    return;
                  }
                  const next = pin;
                  try {
                    await api(`admin/shops/${shop.shopId}/reset-pin`, { method: "POST", body: JSON.stringify({ pin: next }) });
                    setPinResult(next);
                    setPin("");
                    flash.ok(t("pinUpdated"));
                  } catch (e) {
                    flash.error(err((e as { code?: string }).code || "server"));
                  }
                }}
              >
                {t("resetPin")}
              </Button>
            </div>
            {pinResult && (
              <div className="mt-3 rounded-xl border border-accent bg-[#edf7f4] p-3">
                <div className="mb-1 text-sm font-semibold">{t("pinUpdated")}</div>
                <div className="text-sm text-muted">{t("newPin")}</div>
                <div className="pin-box mb-3">{pinResult}</div>
                <div className="actions" style={{ marginTop: 0 }}>
                  <Button
                    kind="soft"
                    onClick={async () => {
                      await navigator.clipboard.writeText(pinResult);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? t("copied") : t("copy")}
                  </Button>
                  <a
                    className="btn-soft"
                    href={waLink(
                      shop.ownerMobile,
                      lang === "ml"
                        ? `${shop.name} (${shop.shopId}) — പുതിയ ഉടമ PIN: ${pinResult}`
                        : `${shop.name} (${shop.shopId}) — your new owner PIN is ${pinResult}`,
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("shareWhatsApp")}
                  </a>
                </div>
              </div>
            )}
          </>
        )
      )}
    </Card>
  );
}

export function AdminApp() {
  return (
    <FlashHost>
      <AdminInner />
    </FlashHost>
  );
}
