export function inr(n: number) {
  const v = Math.round(n * 100) / 100;
  return "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
}

export function linesTotal(lines: { qty: number; price: number }[]) {
  return Math.round(lines.reduce((s, l) => s + l.qty * l.price, 0) * 100) / 100;
}

export function paymentCounts(p: { status?: string }) {
  return !p.status || p.status === "verified";
}

export function balanceOf(
  customerId: string,
  orders: { customerId: string; total: number }[],
  payments: { customerId: string; amount: number; status?: string }[],
) {
  const sales = orders.filter((o) => o.customerId === customerId).reduce((s, o) => s + o.total, 0);
  const paid = payments
    .filter((p) => p.customerId === customerId && paymentCounts(p))
    .reduce((s, p) => s + p.amount, 0);
  return Math.round((sales - paid) * 100) / 100;
}

export function normPlace(raw: string) {
  return raw.trim().replace(/\s+/g, " ").slice(0, 80);
}

export function upiUrl(upi: string, payee: string, amount: number, note = "Go Service") {
  const q = [`pa=${upi.trim()}`, `pn=${encodeURIComponent(payee)}`, "cu=INR", `tn=${encodeURIComponent(note)}`];
  if (amount > 0) q.push(`am=${amount.toFixed(2)}`);
  return `upi://pay?${q.join("&")}`;
}

export function normShopId(raw: string) {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function normMobile(raw: string) {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("91") && d.length === 12) d = d.slice(2);
  if (d.startsWith("0") && d.length === 11) d = d.slice(1);
  return d;
}

export function validShopId(id: string) {
  return /^[A-Z0-9]{3,16}$/.test(id);
}

export function goShopId(n: number) {
  return "GO" + String(n);
}

export function goShopSeq(id: string) {
  const m = /^GO(\d+)$/.exec(id);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function validMobile(m: string) {
  return /^[6-9]\d{9}$/.test(m) || /^\d{10,15}$/.test(m);
}

export function validPin(pin: string) {
  return /^\d{4,8}$/.test(pin);
}

export function validCode(code: string) {
  return /^\d{4}$/.test(code);
}

export function validUpi(upi: string) {
  return /^[\w.\-]+@[\w.\-]+$/.test(upi.trim());
}

export function newCode() {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0] % 10000).padStart(4, "0");
}

export function waLink(mobile: string, text: string) {
  const m = normMobile(mobile);
  const num = m.length === 10 ? `91${m}` : m;
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
}

export function when(ms: number, lang: "en" | "ml" = "en") {
  return new Date(ms).toLocaleString(lang === "ml" ? "ml-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function normEmail(raw: string) {
  return raw.trim().toLowerCase();
}

export function validEmail(e: string) {
  return e === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

export const DEFAULT_TRIAL_DAYS = 14;

export function dayMs(days: number) {
  return days * 24 * 60 * 60 * 1000;
}

export function extendExpiry(current: number | null | undefined, days: number, now = Date.now()) {
  const n = Math.round(Number(days));
  const base = current && current > now ? current : now;
  return base + dayMs(n);
}

export type ShopAccess = "active" | "trial" | "expired" | "blocked" | "deleted";

export function shopExpiryStatus(
  shop: { deleted?: boolean; disabled?: boolean; expiresAt?: number | null; subscriptionKind?: string } | null | undefined,
  now = Date.now(),
): ShopAccess {
  if (!shop || shop.deleted) return "deleted";
  if (shop.disabled) return "blocked";
  if (shop.expiresAt != null && shop.expiresAt <= now) return "expired";
  if (shop.subscriptionKind === "trial") return "trial";
  return "active";
}

export function shopUnavailable(
  shop: { deleted?: boolean; disabled?: boolean; expiresAt?: number | null; subscriptionKind?: string } | null | undefined,
  now = Date.now(),
) {
  const s = shopExpiryStatus(shop, now);
  return s === "deleted" || s === "blocked" || s === "expired";
}
