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
  createdAt: number;
};

export type Item = { id: string; name: string; price: number; on: boolean; createdAt: number };
export type Customer = { id: string; name: string; mobile: string; codeHash: string; createdAt: number };
export type OrderLine = { itemId: string; name: string; qty: number; price: number };
export type Order = {
  id: string;
  customerId: string;
  customerName: string;
  lines: OrderLine[];
  total: number;
  status: "new" | "delivered";
  createdAt: number;
  deliveredAt?: number;
};
export type Payment = {
  id: string;
  customerId: string;
  amount: number;
  method: "cash" | "upi";
  createdAt: number;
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
    createdAt: d.createdAt,
  };
}

export async function listShops(): Promise<Shop[]> {
  const snap = await shops().orderBy("createdAt", "desc").get();
  return snap.docs.map((d) => asShop(d.id, d.data()));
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

export async function createShop(input: {
  shopId: string;
  name: string;
  ownerMobile: string;
  ownerPin: string;
  upiId: string;
  ownerEmail?: string;
}): Promise<Shop> {
  const shopId = normShopId(input.shopId);
  const name = input.name.trim();
  const ownerMobile = normMobile(input.ownerMobile);
  const upiId = input.upiId.trim();
  const ownerEmail = normEmail(input.ownerEmail || "");
  if (!validShopId(shopId) || !name) throw new DataError("invalid", "shop");
  if (!validMobile(ownerMobile) || !validPin(input.ownerPin)) throw new DataError("invalid", "owner");
  if (upiId && !validUpi(upiId)) throw new DataError("invalid", "upi");
  if (!validEmail(ownerEmail)) throw new DataError("invalid", "email");
  const ownerPinHash = await hashSecret(input.ownerPin);
  const createdAt = Date.now();
  await db().runTransaction(async (tx) => {
    const sref = shopRef(shopId);
    const mref = mobiles().doc(ownerMobile);
    if ((await tx.get(sref)).exists) throw new DataError("conflict", "shopId");
    if ((await tx.get(mref)).exists) throw new DataError("conflict", "mobile");
    tx.set(sref, { name, ownerMobile, ownerPinHash, ownerEmail, upiId, disabled: false, createdAt });
    tx.set(mref, { shopId });
  });
  return { shopId, name, ownerMobile, ownerPinHash, ownerEmail, upiId, disabled: false, createdAt };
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
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Item, "id">) }));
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

export async function listCustomers(shopId: string): Promise<Customer[]> {
  const snap = await shopRef(shopId).collection("customers").orderBy("createdAt", "asc").get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, "id">) }));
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

export async function placeOrder(shopId: string, customer: Customer, rawLines: { itemId: string; qty: number }[]) {
  const items = await listItems(shopId);
  const byId = new Map(items.filter((i) => i.on).map((i) => [i.id, i]));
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
  const ref = await shopRef(shopId).collection("orders").add({
    customerId: customer.id,
    customerName: customer.name,
    lines,
    total,
    status: "new",
    createdAt,
  });
  return { id: ref.id, customerId: customer.id, customerName: customer.name, lines, total, status: "new" as const, createdAt };
}

export async function markDelivered(shopId: string, orderId: string) {
  const ref = shopRef(shopId).collection("orders").doc(orderId);
  const snap = await ref.get();
  if (!snap.exists) throw new DataError("not_found");
  if (snap.data()?.status !== "new") throw new DataError("invalid", "status");
  await ref.update({ status: "delivered", deliveredAt: Date.now() });
}

export async function listPayments(shopId: string): Promise<Payment[]> {
  const snap = await shopRef(shopId).collection("payments").orderBy("createdAt", "desc").get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Payment, "id">) }));
}

export async function recordPayment(shopId: string, input: { customerId: string; amount: number; method: "cash" | "upi" }) {
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!input.customerId || !Number.isFinite(amount) || amount <= 0) throw new DataError("invalid", "payment");
  if (input.method !== "cash" && input.method !== "upi") throw new DataError("invalid", "method");
  const c = await getCustomer(shopId, input.customerId);
  if (!c) throw new DataError("not_found");
  const createdAt = Date.now();
  const ref = await shopRef(shopId).collection("payments").add({
    customerId: input.customerId,
    amount,
    method: input.method,
    createdAt,
  });
  return { id: ref.id, customerId: input.customerId, amount, method: input.method, createdAt };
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

export { FieldValue, validCode };
