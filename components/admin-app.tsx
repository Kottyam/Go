"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { api, Button, Card, ErrorText, Field, Form, Shell } from "./ui";

type Shop = {
  shopId: string;
  name: string;
  ownerMobile: string;
  ownerEmail: string;
  upiId: string;
  disabled: boolean;
  deleted?: boolean;
};

type Session = { role: string } | null;

export function AdminApp() {
  const { t } = useT();
  const [session, setSession] = useState<Session | "loading">("loading");
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", ownerMobile: "", ownerPin: "", ownerEmail: "" });
  const [created, setCreated] = useState<Shop | null>(null);
  const [pw, setPw] = useState({ open: false, current: "", next: "" });

  async function refresh() {
    const me = await api<{ session: Session }>("me");
    setSession(me.session?.role === "admin" ? me.session : null);
    if (me.session?.role === "admin") {
      const s = await api<{ shops: Shop[] }>("admin/shops");
      setShops(s.shops);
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
    } catch (e) {
      setError((e as { code?: string }).code || "server");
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
              } catch (e) {
                setError((e as { code?: string }).code || "server");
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
      <h2 className="mb-2 font-semibold">{t("shops")}</h2>
      {shops.map((s) => (
        <ShopRow key={s.shopId} shop={s} onChange={refresh} />
      ))}
    </Shell>
  );
}

function ShopRow({ shop, onChange }: { shop: Shop; onChange: () => Promise<void> }) {
  const { t } = useT();
  const [pin, setPin] = useState("");
  const [email, setEmail] = useState(shop.ownerEmail);
  const [name, setName] = useState(shop.name);
  const [mobile, setMobile] = useState(shop.ownerMobile);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  return (
    <Card className="mb-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold">
            {shop.name} <span className="font-normal text-muted">{shop.shopId}</span>
          </div>
          <div className="text-sm text-muted">
            {shop.ownerMobile}
            {shop.upiId ? ` · ${shop.upiId}` : ""}
            {shop.ownerEmail ? ` · ${shop.ownerEmail}` : ""}
            {shop.deleted ? ` · ${t("delete")}` : shop.disabled ? ` · ${t("disabled")}` : ""}
          </div>
        </div>
        <Button kind="ghost" onClick={() => setOpen((o) => !o)}>
          {open ? t("close") : "…"}
        </Button>
      </div>
      {open && !shop.deleted && (
        <div className="mt-3 space-y-2">
          {editing ? (
            <Form
              onSubmit={async () => {
                await api(`admin/shops/${shop.shopId}/update`, { method: "POST", body: JSON.stringify({ name, ownerMobile: mobile, ownerEmail: email }) });
                setEditing(false);
                await onChange();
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
              <div className="flex gap-2">
                <Button type="submit">{t("save")}</Button>
                <Button kind="ghost" onClick={() => setEditing(false)}>
                  {t("cancel")}
                </Button>
              </div>
            </Form>
          ) : (
            <>
              <Button kind="soft" onClick={() => setEditing(true)}>
                {t("editShop")}
              </Button>
              <div className="flex gap-2">
                <input className="flex-1" placeholder={t("newPin")} inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} />
                <Button
                  kind="soft"
                  onClick={async () => {
                    await api(`admin/shops/${shop.shopId}/reset-pin`, { method: "POST", body: JSON.stringify({ pin }) });
                    setPin("");
                  }}
                >
                  {t("resetPin")}
                </Button>
              </div>
              <Button
                kind="soft"
                onClick={async () => {
                  await api(`admin/shops/${shop.shopId}/disable`, { method: "POST", body: JSON.stringify({ disabled: !shop.disabled }) });
                  await onChange();
                }}
              >
                {shop.disabled ? t("enable") : t("disable")}
              </Button>
              <Button
                kind="danger"
                onClick={async () => {
                  if (!confirm(t("confirmDeleteShop"))) return;
                  await api(`admin/shops/${shop.shopId}/delete`, { method: "POST" });
                  await onChange();
                }}
              >
                {t("deleteShop")}
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
