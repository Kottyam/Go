import { FieldValue } from "firebase-admin/firestore";
import { db } from "./firebase";
import {
  balanceOf,
  linesTotal,
  newCode,
  normMobile,
  normShopId,
  validCode,
  validMobile,
  validPin,
  validShopId,
  validUpi,
  waLink,
  normEmail,
  validEmail,
  normPlace,
  goShopId,
  goShopSeq,
  dayMs,
  extendExpiry,
  shopExpiryStatus,
  shopUnavailable,
  DEFAULT_TRIAL_DAYS,
} from "./logic";
import { hashSecret } from "./auth";

export type Shop = {
  shopId: string;
  name: string;
  ownerMobile: string;
  ownerPinHash: string;
  ownerEmail: string;
  upiId: string;
  disabled: boolean;
  deleted: boolean;
  createdAt: number;
  expiresAt?: number;
  subscriptionKind?: "trial" | "plan";
  planId?: string;
  planName?: string;
};

export type Plan = { id: string; name: string; price: number; days: number; deleted?: boolean; createdAt: number };
export type PlanPayment = {
  id: string;
  shopId: string;
  shopName: string;
  planId: string;
  planName: string;
  amount: number;
  days: number;
  utr?: string;
  note?: string;
  status: "pending" | "verified" | "rejected";
  createdAt: number;
  resolvedAt?: number;
};
export type AdminSettings = { upiId: string; trialDays: number };

export type Item = { id: string; name: string; price: number; on: boolean; deleted?: boolean; createdAt: number };
export type Customer = { id: string; name: string; mobile: string; codeHash: string; place?: string; deleted?: boolean; createdAt: number };
export type OrderLine = { itemId: string; name: string; qty: number; price: number };
export type Order = {
  id: string;
  customerId: string;
  customerName: string;
  lines: OrderLine[];
  total: number;
  status: "new" | "done" | "delivered";
  place?: string;
  createdAt: number;
  doneAt?: number;
  deliveredAt?: number;
};
export type Payment = {
  id: string;
  customerId: string;
  amount: number;
  method: "cash" | "upi";
  status: "pending" | "verified" | "rejected";
  source: "owner" | "customer";
  note?: string;
  utr?: string;
  createdAt: number;
  resolvedAt?: number;
};

export class DataError extends Error {
  constructor(
    public code: "invalid" | "conflict" | "not_found" | "shop_disabled" | "empty",
    message?: string,
  ) {
    super(message || code);
  }
}

function shops() {
  return db().collection("v3_shops");
}
function shopRef(id: string) {
  return shops().doc(id);
}
function mobiles() {
  return db().collection("v3_ownerMobiles");
}

function asShop(id: string, d: FirebaseFirestore.DocumentData): Shop {
  return {
    shopId: id,
    name: d.name,
    ownerMobile: d.ownerMobile,
    ownerPinHash: d.ownerPinHash,
    ownerEmail: d.ownerEmail || "",
    upiId: d.upiId || "",
    disabled: !!d.disabled,
    deleted: !!d.deleted,
    createdAt: d.createdAt,
    expiresAt: typeof d.expiresAt === "number" ? d.expiresAt : undefined,
    subscriptionKind: d.subscriptionKind === "plan" || d.subscriptionKind === "trial" ? d.subscriptionKind : undefined,
    planId: d.planId || undefined,
    planName: d.planName || undefined,
  };
}

export async function listShops(): Promise<Shop[]> {
  const snap = await shops().get();
  return snap.docs
    .map((d) => asShop(d.id, d.data()))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function getShop(shopId: string): Promise<Shop | null> {
  const id = normShopId(shopId);
  if (!id) return null;
  const snap = await shopRef(id).get();
  return snap.exists ? asShop(snap.id, snap.data()!) : null;
}

export async function getShopByMobile(mobile: string): Promise<Shop | null> {
  const m = normMobile(mobile);
  if (!m) return null;
  const idx = await mobiles().doc(m).get();
  const shopId = idx.data()?.shopId as string | undefined;
  return shopId ? getShop(shopId) : null;
}

export async function shopsForEmail(email: string): Promise<Shop[]> {
  const e = normEmail(email);
  if (!e) return [];
  const snap = await shops().where("ownerEmail", "==", e).get();
  return snap.docs.map((d) => asShop(d.id, d.data()));
}

function counters() {
  return db().collection("v3_counters");
}

async function maxGoSeq() {
  const snap = await shops().get();
  let max = 0;
  for (const d of snap.docs) {
    const n = goShopSeq(d.id);
    if (n != null && n > max) max = n;
  }
  return max;
}

export async function createShop(input: {
  name: string;
  ownerMobile: string;
  ownerPin: string;
  upiId?: string;
  ownerEmail?: string;
}): Promise<Shop> {
  const name = input.name.trim();
  const ownerMobile = normMobile(input.ownerMobile);
  const upiId = (input.upiId || "").trim();
  const ownerEmail = normEmail(input.ownerEmail || "");
  if (!name) throw new DataError("invalid", "shop");
  if (!validMobile(ownerMobile) || !validPin(input.ownerPin)) throw new DataError("invalid", "owner");
  if (upiId && !validUpi(upiId)) throw new DataError("invalid", "upi");
  if (!validEmail(ownerEmail)) throw new DataError("invalid", "email");
  const ownerPinHash = await hashSecret(input.ownerPin);
  const createdAt = Date.now();
  const trialDays = (await getAdminSettings()).trialDays;
  const expiresAt = createdAt + dayMs(trialDays);
  const seed = await maxGoSeq();
  let shopId = "";
  await db().runTransaction(async (tx) => {
    const cref = counters().doc("shops");
    const csnap = await tx.get(cref);
    let n = csnap.exists ? Number(csnap.data()?.last) || 0 : 0;
    if (seed > n) n = seed;
    const mref = mobiles().doc(ownerMobile);
    if ((await tx.get(mref)).exists) throw new DataError("conflict", "mobile");
    for (let i = 0; i < 1000; i++) {
      n += 1;
      const id = goShopId(n);
      if (!validShopId(id)) throw new DataError("invalid", "shop");
      if (!(await tx.get(shopRef(id))).exists) {
        shopId = id;
        break;
      }
    }
    if (!shopId) throw new DataError("conflict", "shopId");
    tx.set(shopRef(shopId), { name, ownerMobile, ownerPinHash, ownerEmail, upiId, disabled: false, deleted: false, createdAt, expiresAt, subscriptionKind: "trial" });
    tx.set(mref, { shopId });
    tx.set(cref, { last: n, updatedAt: createdAt }, { merge: true });
  });
  return { shopId, name, ownerMobile, ownerPinHash, ownerEmail, upiId, disabled: false, deleted: false, createdAt, expiresAt, subscriptionKind: "trial" };
}

export async function resetOwnerPin(shopId: string, pin: string) {
  if (!validPin(pin)) throw new DataError("invalid", "pin");
  const ref = shopRef(normShopId(shopId));
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  await ref.update({ ownerPinHash: await hashSecret(pin) });
}

export async function setShopDisabled(shopId: string, disabled: boolean) {
  const ref = shopRef(normShopId(shopId));
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  await ref.update({ disabled });
}

export async function setOwnerEmail(shopId: string, email: string) {
  const ownerEmail = normEmail(email);
  if (!validEmail(ownerEmail)) throw new DataError("invalid", "email");
  const ref = shopRef(normShopId(shopId));
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  await ref.update({ ownerEmail });
}

export async function listItems(shopId: string): Promise<Item[]> {
  const snap = await shopRef(shopId).collection("items").orderBy("createdAt", "asc").get();
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Item, "id">) }))
    .filter((i) => !i.deleted);
}

export async function saveItem(shopId: string, input: { id?: string; name: string; price: number; on?: boolean }) {
  const name = input.name.trim();
  const price = Number(input.price);
  if (!name || !Number.isFinite(price) || price < 0) throw new DataError("invalid", "item");
  const col = shopRef(shopId).collection("items");
  if (input.id) {
    const ref = col.doc(input.id);
    if (!(await ref.get()).exists) throw new DataError("not_found");
    await ref.update({ name, price, on: input.on ?? true });
    return input.id;
  }
  const ref = await col.add({ name, price, on: input.on ?? true, createdAt: Date.now() });
  return ref.id;
}

export async function patchItem(shopId: string, id: string, patch: Partial<Pick<Item, "name" | "price" | "on">>) {
  const ref = shopRef(shopId).collection("items").doc(id);
  if (!(await ref.get()).exists) throw new DataError("not_found");
  const upd: Record<string, unknown> = {};
  if (patch.name != null) {
    const name = patch.name.trim();
    if (!name) throw new DataError("invalid", "item");
    upd.name = name;
  }
  if (patch.price != null) {
    const price = Number(patch.price);
    if (!Number.isFinite(price) || price < 0) throw new DataError("invalid", "item");
    upd.price = price;
  }
  if (patch.on != null) upd.on = patch.on;
  await ref.update(upd);
}

export async function listCustomers(shopId: string, opts?: { includeDeleted?: boolean }): Promise<Customer[]> {
  const snap = await shopRef(shopId).collection("customers").orderBy("createdAt", "asc").get();
  const all = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, "id">) }));
  return opts?.includeDeleted ? all : all.filter((c) => !c.deleted);
}

export async function getCustomer(shopId: string, customerId: string): Promise<Customer | null> {
  const snap = await shopRef(shopId).collection("customers").doc(customerId).get();
  return snap.exists ? { id: snap.id, ...(snap.data() as Omit<Customer, "id">) } : null;
}

export async function getCustomerByMobile(shopId: string, mobile: string): Promise<Customer | null> {
  const m = normMobile(mobile);
  const idx = await shopRef(shopId).collection("customerMobiles").doc(m).get();
  const id = idx.data()?.customerId as string | undefined;
  return id ? getCustomer(shopId, id) : null;
}

export async function addCustomer(shopId: string, input: { name: string; mobile: string }) {
  const name = input.name.trim();
  const mobile = normMobile(input.mobile);
  if (!name || !validMobile(mobile)) throw new DataError("invalid", "customer");
  const code = newCode();
  const codeHash = await hashSecret(code);
  const createdAt = Date.now();
  const cref = shopRef(shopId).collection("customers").doc();
  const mref = shopRef(shopId).collection("customerMobiles").doc(mobile);
  await db().runTransaction(async (tx) => {
    if ((await tx.get(mref)).exists) throw new DataError("conflict", "mobile");
    tx.set(cref, { name, mobile, codeHash, createdAt });
    tx.set(mref, { customerId: cref.id });
  });
  return { customer: { id: cref.id, name, mobile, codeHash, createdAt }, code };
}

export async function resetCustomerCode(shopId: string, customerId: string) {
  const ref = shopRef(shopId).collection("customers").doc(customerId);
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  const code = newCode();
  await ref.update({ codeHash: await hashSecret(code) });
  const c = { id: snap.id, ...(snap.data() as Omit<Customer, "id">) };
  return { customer: c, code };
}

export async function listOrders(shopId: string): Promise<Order[]> {
  const snap = await shopRef(shopId).collection("orders").orderBy("createdAt", "desc").get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, "id">) }));
}

export async function placeOrder(shopId: string, customer: Customer, rawLines: { itemId: string; qty: number }[], placeRaw?: string) {
  const items = await listItems(shopId);
  const byId = new Map(items.filter((i) => i.on && !i.deleted).map((i) => [i.id, i]));
  const lines: OrderLine[] = [];
  for (const l of rawLines) {
    const item = byId.get(l.itemId);
    const qty = Math.floor(Number(l.qty));
    if (!item || !Number.isFinite(qty) || qty < 1) continue;
    lines.push({ itemId: item.id, name: item.name, qty, price: item.price });
  }
  if (!lines.length) throw new DataError("empty", "order");
  const total = linesTotal(lines);
  const createdAt = Date.now();
  const place = placeRaw != null ? normPlace(placeRaw) : normPlace(customer.place || "");
  if (placeRaw != null && place !== (customer.place || "")) {
    await shopRef(shopId).collection("customers").doc(customer.id).update({ place });
  }
  const payload: Record<string, unknown> = {
    customerId: customer.id,
    customerName: customer.name,
    lines,
    total,
    status: "new",
    createdAt,
  };
  if (place) payload.place = place;
  const ref = await shopRef(shopId).collection("orders").add(payload);
  return { id: ref.id, customerId: customer.id, customerName: customer.name, lines, total, status: "new" as const, place, createdAt };
}

export async function markDone(shopId: string, orderId: string) {
  const ref = shopRef(shopId).collection("orders").doc(orderId);
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  const st = snap.data()?.status;
  if (st && st !== "new") throw new DataError("invalid", "status");
  await ref.update({ status: "done", doneAt: Date.now() });
}

export async function listPayments(shopId: string): Promise<Payment[]> {
  const snap = await shopRef(shopId).collection("payments").orderBy("createdAt", "desc").get();
  return snap.docs.map((d) => {
    const data = d.data() as Omit<Payment, "id">;
    return {
      id: d.id,
      ...data,
      status: data.status || "verified",
      source: data.source || "owner",
    };
  });
}

export async function recordPayment(
  shopId: string,
  input: {
    customerId: string;
    amount: number;
    method: "cash" | "upi";
    status?: "pending" | "verified";
    source?: "owner" | "customer";
    note?: string;
    utr?: string;
  },
) {
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!input.customerId || !Number.isFinite(amount) || amount <= 0) throw new DataError("invalid", "payment");
  if (input.method !== "cash" && input.method !== "upi") throw new DataError("invalid", "method");
  const c = await getCustomer(shopId, input.customerId);
  if (!c || c.deleted) throw new DataError("not_found");
  const createdAt = Date.now();
  const status = input.status || "verified";
  const source = input.source || "owner";
  const note = (input.note || "").trim().slice(0, 120);
  const utr = (input.utr || "").trim().slice(0, 40);
  const payload: Record<string, unknown> = { customerId: input.customerId, amount, method: input.method, status, source, createdAt };
  if (note) payload.note = note;
  if (utr) payload.utr = utr;
  const ref = await shopRef(shopId).collection("payments").add(payload);
  return { id: ref.id, customerId: input.customerId, amount, method: input.method, status, source, note, utr, createdAt } as Payment;
}

export async function setPaymentStatus(shopId: string, paymentId: string, status: "verified" | "rejected") {
  const ref = shopRef(shopId).collection("payments").doc(paymentId);
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  const cur = (snap.data()?.status as string) || "verified";
  if (cur !== "pending") throw new DataError("invalid", "status");
  await ref.update({ status, resolvedAt: Date.now() });
}

export function duesMap(orders: Order[], payments: Payment[]) {
  const ids = new Set([...orders.map((o) => o.customerId), ...payments.map((p) => p.customerId)]);
  const map: Record<string, number> = {};
  for (const id of ids) map[id] = balanceOf(id, orders, payments);
  return map;
}

export function customerShare(shop: Shop, customer: Customer, code: string, origin: string, lang: "en" | "ml" = "en") {
  const link = `${origin}/s/${shop.shopId}/c/${customer.id}`;
  const text =
    lang === "ml"
      ? `${shop.name} — നിങ്ങളുടെ ലോഗിൻ ലിങ്ക്: ${link}\n4-അക്ക കോഡ്: ${code}`
      : `${shop.name} — your login link: ${link}\nYour 4-digit code: ${code}`;
  return { code, link, wa: waLink(customer.mobile, text), text };
}


export async function updateShopAdmin(
  shopId: string,
  input: { name?: string; ownerMobile?: string; ownerEmail?: string },
) {
  const id = normShopId(shopId);
  const ref = shopRef(id);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new DataError("not_found");
    const cur = snap.data()!;
    const upd: Record<string, unknown> = {};
    if (input.name != null) {
      const name = input.name.trim();
      if (!name) throw new DataError("invalid", "shop");
      upd.name = name;
    }
    if (input.ownerEmail != null) {
      const ownerEmail = normEmail(input.ownerEmail);
      if (!validEmail(ownerEmail)) throw new DataError("invalid", "email");
      upd.ownerEmail = ownerEmail;
    }
    if (input.ownerMobile != null) {
      const ownerMobile = normMobile(input.ownerMobile);
      if (!validMobile(ownerMobile)) throw new DataError("invalid", "owner");
      const old = cur.ownerMobile as string;
      if (ownerMobile !== old) {
        const nref = mobiles().doc(ownerMobile);
        if ((await tx.get(nref)).exists) throw new DataError("conflict", "mobile");
        tx.set(nref, { shopId: id });
        tx.delete(mobiles().doc(old));
        upd.ownerMobile = ownerMobile;
      }
    }
    if (Object.keys(upd).length) tx.update(ref, upd);
  });
}

export async function updateOwnerShop(shopId: string, input: { name?: string; upiId?: string }) {
  const ref = shopRef(normShopId(shopId));
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  const upd: Record<string, unknown> = {};
  if (input.name != null) {
    const name = input.name.trim();
    if (!name) throw new DataError("invalid", "shop");
    upd.name = name;
  }
  if (input.upiId != null) {
    const upiId = input.upiId.trim();
    if (upiId && !validUpi(upiId)) throw new DataError("invalid", "upi");
    upd.upiId = upiId;
  }
  if (Object.keys(upd).length) await ref.update(upd);
}

export async function deleteShop(shopId: string) {
  const id = normShopId(shopId);
  const ref = shopRef(id);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new DataError("not_found");
    const data = snap.data() || {};
    if (data.deleted) return;
    const raw = data.ownerMobile != null ? String(data.ownerMobile) : "";
    const keys = [...new Set([raw, normMobile(raw)].filter(Boolean))];
    const drop = [];
    for (const key of keys) {
      const mref = mobiles().doc(key);
      const m = await tx.get(mref);
      if (m.exists && m.data()?.shopId === id) drop.push(mref);
    }
    tx.update(ref, { deleted: true, disabled: true, deletedAt: Date.now() });
    for (const mref of drop) tx.delete(mref);
  });
}

export function shopClosed(shop: Shop | null | undefined) {
  return shopUnavailable(shop);
}

export function shopDeleted(shop: Shop | null | undefined) {
  return !shop || !!shop.deleted;
}

export { shopExpiryStatus, shopUnavailable };

function adminConfig() {
  return db().collection("v3_admin").doc("config");
}
function plansCol() {
  return db().collection("v3_plans");
}
function planPaymentsCol() {
  return db().collection("v3_planPayments");
}

export async function getAdminSettings(): Promise<AdminSettings> {
  const snap = await adminConfig().get();
  const d = snap.data() || {};
  const trialDays = Math.round(Number(d.trialDays));
  return {
    upiId: String(d.upiId || ""),
    trialDays: trialDays > 0 ? trialDays : DEFAULT_TRIAL_DAYS,
  };
}

export async function saveAdminSettings(input: { upiId?: string; trialDays?: number }) {
  const upd: Record<string, unknown> = { updatedAt: Date.now() };
  if (input.upiId != null) {
    const upiId = input.upiId.trim();
    if (upiId && !validUpi(upiId)) throw new DataError("invalid", "upi");
    upd.upiId = upiId;
  }
  if (input.trialDays != null) {
    const trialDays = Math.round(Number(input.trialDays));
    if (!Number.isFinite(trialDays) || trialDays < 1 || trialDays > 3650) throw new DataError("invalid");
    upd.trialDays = trialDays;
  }
  await adminConfig().set(upd, { merge: true });
  return getAdminSettings();
}

export async function listPlans(): Promise<Plan[]> {
  const snap = await plansCol().orderBy("createdAt", "asc").get();
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<Plan, "id">) }))
    .filter((p) => !p.deleted);
}

export async function createPlan(input: { name: string; price: number; days: number }): Promise<Plan> {
  const name = input.name.trim();
  const price = Number(input.price);
  const days = Math.round(Number(input.days));
  if (!name) throw new DataError("invalid", "plan");
  if (!Number.isFinite(price) || price < 0) throw new DataError("invalid", "price");
  if (!Number.isFinite(days) || days < 1 || days > 3650) throw new DataError("invalid", "days");
  const createdAt = Date.now();
  const ref = await plansCol().add({ name, price, days, deleted: false, createdAt });
  return { id: ref.id, name, price, days, deleted: false, createdAt };
}

export async function deletePlan(id: string) {
  const ref = plansCol().doc(id);
  if (!(await ref.get()).exists) throw new DataError("not_found");
  await ref.update({ deleted: true, deletedAt: Date.now() });
}

export async function getPlan(id: string): Promise<Plan | null> {
  const snap = await plansCol().doc(id).get();
  if (!snap.exists || snap.data()?.deleted) return null;
  return { id: snap.id, ...(snap.data() as Omit<Plan, "id">) };
}

export async function listPlanPayments(shopId?: string): Promise<PlanPayment[]> {
  const snap = await planPaymentsCol().orderBy("createdAt", "desc").get();
  const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlanPayment, "id">) }));
  return shopId ? rows.filter((p) => p.shopId === shopId) : rows;
}

export async function createPlanPayment(shopId: string, input: { planId: string; utr?: string; note?: string }): Promise<PlanPayment> {
  const shop = await getShop(shopId);
  if (!shop || shop.deleted) throw new DataError("not_found");
  const plan = await getPlan(input.planId);
  if (!plan) throw new DataError("not_found");
  const createdAt = Date.now();
  const payload: Omit<PlanPayment, "id"> = {
    shopId: shop.shopId,
    shopName: shop.name,
    planId: plan.id,
    planName: plan.name,
    amount: plan.price,
    days: plan.days,
    status: "pending",
    createdAt,
  };
  const utr = (input.utr || "").trim();
  const note = (input.note || "").trim();
  if (utr) payload.utr = utr;
  if (note) payload.note = note;
  const ref = await planPaymentsCol().add(payload);
  return { id: ref.id, ...payload };
}

export async function setPlanPaymentStatus(id: string, status: "verified" | "rejected") {
  const pref = planPaymentsCol().doc(id);
  await db().runTransaction(async (tx) => {
    const paySnap = await tx.get(pref);
    if (!paySnap.exists) throw new DataError("not_found");
    const pay = paySnap.data() as Omit<PlanPayment, "id">;
    if (pay.status !== "pending") throw new DataError("conflict");
    const sref = pay.shopId ? shopRef(pay.shopId) : null;
    const shopSnap = sref ? await tx.get(sref) : null;
    const now = Date.now();
    tx.update(pref, { status, resolvedAt: now });
    if (status === "verified" && sref && shopSnap?.exists) {
      const cur = shopSnap.data()!;
      const expiresAt = extendExpiry(typeof cur.expiresAt === "number" ? cur.expiresAt : undefined, pay.days, now);
      tx.update(sref, {
        disabled: false,
        expiresAt,
        subscriptionKind: "plan",
        planId: pay.planId,
        planName: pay.planName,
      });
    }
  });
}

export async function blockShop(shopId: string) {
  const ref = shopRef(normShopId(shopId));
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.deleted) throw new DataError("not_found");
  await ref.update({ disabled: true });
}

export async function activateShop(shopId: string) {
  const ref = shopRef(normShopId(shopId));
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.deleted) throw new DataError("not_found");
  const cur = snap.data()!;
  const now = Date.now();
  const upd: Record<string, unknown> = { disabled: false };
  if (typeof cur.expiresAt === "number" && cur.expiresAt <= now) {
    const trialDays = (await getAdminSettings()).trialDays;
    upd.expiresAt = extendExpiry(undefined, trialDays, now);
    if (!cur.subscriptionKind) upd.subscriptionKind = "trial";
  }
  await ref.update(upd);
}

export async function expireShopNow(shopId: string) {
  const ref = shopRef(normShopId(shopId));
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.deleted) throw new DataError("not_found");
  await ref.update({ expiresAt: Date.now() - 1000 });
}

export async function deleteItem(shopId: string, id: string) {
  const ref = shopRef(shopId).collection("items").doc(id);
  if (!(await ref.get()).exists) throw new DataError("not_found");
  await ref.update({ deleted: true, on: false });
}

export async function updateCustomer(shopId: string, customerId: string, input: { name?: string; mobile?: string; place?: string }) {
  const cref = shopRef(shopId).collection("customers").doc(customerId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(cref);
    if (!snap.exists || snap.data()?.deleted) throw new DataError("not_found");
    const cur = snap.data()!;
    const upd: Record<string, unknown> = {};
    if (input.name != null) {
      const name = input.name.trim();
      if (!name) throw new DataError("invalid", "customer");
      upd.name = name;
    }
    if (input.place != null) upd.place = normPlace(input.place);
    if (input.mobile != null) {
      const mobile = normMobile(input.mobile);
      if (!validMobile(mobile)) throw new DataError("invalid", "customer");
      const old = cur.mobile as string;
      if (mobile !== old) {
        const nref = shopRef(shopId).collection("customerMobiles").doc(mobile);
        if ((await tx.get(nref)).exists) throw new DataError("conflict", "mobile");
        tx.set(nref, { customerId });
        tx.delete(shopRef(shopId).collection("customerMobiles").doc(old));
        upd.mobile = mobile;
      }
    }
    if (Object.keys(upd).length) tx.update(cref, upd);
  });
}

export async function setCustomerPlace(shopId: string, customerId: string, place: string) {
  await updateCustomer(shopId, customerId, { place });
}

export async function deleteCustomer(shopId: string, customerId: string) {
  const cref = shopRef(shopId).collection("customers").doc(customerId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(cref);
    if (!snap.exists || snap.data()?.deleted) throw new DataError("not_found");
    const mobile = snap.data()?.mobile as string | undefined;
    const mref = mobile ? shopRef(shopId).collection("customerMobiles").doc(mobile) : null;
    const m = mref ? await tx.get(mref) : null;
    tx.update(cref, { deleted: true, deletedAt: Date.now() });
    if (mref && m?.exists && m.data()?.customerId === customerId) tx.delete(mref);
  });
}

export { FieldValue, validCode };
