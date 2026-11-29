import { ADMIN_ID, adminHash, checkSecret, clearAttempts, clearSessionCookie, hashSecret, isSession, rateLimit, readSession, requireRole, saveAdminHash, setSessionCookie, signSession, verifyGoogleIdToken } from "@/lib/auth";
import { clientIp, err, ok, publicOrigin, readJson, type ErrCode } from "@/lib/api";
import { DataError, addCustomer, createShop, customerShare, duesMap, getCustomer, getCustomerByMobile, getShop, getShopByMobile, listCustomers, listItems, listOrders, listPayments, listShops, markDelivered, patchItem, placeOrder, recordPayment, resetCustomerCode, resetOwnerPin, saveItem, setOwnerEmail, setShopDisabled, shopsForEmail } from "@/lib/data";
export const dynamic = "force-dynamic";

function publicShop(s: { shopId: string; name: string; ownerMobile: string; ownerEmail: string; upiId: string; disabled: boolean; createdAt: number }) {
  return { shopId: s.shopId, name: s.name, ownerMobile: s.ownerMobile, ownerEmail: s.ownerEmail, upiId: s.upiId, disabled: s.disabled, createdAt: s.createdAt };
}

function handleData(e: unknown) {
  if (e instanceof DataError) return err(e.code as ErrCode, e.code === "not_found" ? 404 : e.code === "conflict" ? 409 : 400);
  console.error(e);
  return err("server", 500);
}

async function ownerShop(session: { shopId?: string; email?: string }) {
  if (!session.shopId) return null;
  const shop = await getShop(session.shopId);
  if (!shop || shop.disabled) return null;
  if (session.email && shop.ownerEmail && shop.ownerEmail !== session.email) return null;
  return shop;
}

export async function GET(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  try {
    const path = (await ctx.params).path || [];
    const q = path.join("/");
    if (q === "me") {
      const s = await readSession();
      if (!s) return ok({ session: null });
      return ok({ session: { role: s.role, shopId: s.shopId, customerId: s.customerId, mobile: s.mobile, email: s.email } });
    }
    if (q.startsWith("shop/") && path.length === 2) {
      const shop = await getShop(path[1]!);
      if (!shop) return err("not_found", 404);
      return ok({ shop: { shopId: shop.shopId, name: shop.name, disabled: shop.disabled } });
    }
    if (q === "admin/shops") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      const shops = (await listShops()).map(publicShop);
      return ok({ shops });
    }
    if (q === "owner/state") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const mine = s.email ? (await shopsForEmail(s.email)).filter((x) => !x.disabled) : [];
      const shop = await ownerShop(s);
      if (!shop) return ok({ shop: null, shops: mine.map(publicShop), needsShop: true });
      const [items, customers, orders, payments] = await Promise.all([
        listItems(shop.shopId),
        listCustomers(shop.shopId),
        listOrders(shop.shopId),
        listPayments(shop.shopId),
      ]);
      const dues = duesMap(orders, payments);
      return ok({
        shop: publicShop(shop),
        shops: mine.map(publicShop),
        items,
        customers: customers.map(({ codeHash: _c, ...c }) => c),
        orders,
        payments,
        dues,
      });
    }
    if (q === "customer/state") {
      const s = await requireRole("customer");
      if (!isSession(s)) return s;
      const shop = s.shopId ? await getShop(s.shopId) : null;
      if (!shop || shop.disabled || !s.customerId) return err("shop_disabled", 403);
      const customer = await getCustomer(shop.shopId, s.customerId);
      if (!customer) return err("not_found", 404);
      const [items, orders, payments] = await Promise.all([listItems(shop.shopId), listOrders(shop.shopId), listPayments(shop.shopId)]);
      const mineOrders = orders.filter((o) => o.customerId === customer.id);
      const minePays = payments.filter((p) => p.customerId === customer.id);
      const { balanceOf } = await import("@/lib/logic");
      return ok({
        shop: { shopId: shop.shopId, name: shop.name, upiId: shop.upiId },
        customer: { id: customer.id, name: customer.name, mobile: customer.mobile },
        items: items.filter((i) => i.on).map(({ on: _o, ...i }) => i),
        orders: mineOrders,
        payments: minePays,
        balance: balanceOf(customer.id, mineOrders, minePays),
      });
    }
    return err("not_found", 404);
  } catch (e) {
    return handleData(e);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  try {
    const path = (await ctx.params).path || [];
    const q = path.join("/");
    const ip = clientIp(req);
    const body = await readJson<Record<string, unknown>>(req);
    const origin = publicOrigin(req);

    if (q === "admin/login") {
      const id = String(body.id || "").trim();
      const password = String(body.password || "");
      const limited = await rateLimit(ip, "admin", id || "x");
      if (limited) return err(limited, 429);
      if (id !== ADMIN_ID) return err("bad_login", 401);
      const hash = await adminHash();
      if (!(await checkSecret(password, hash))) return err("bad_login", 401);
      await saveAdminHash(hash);
      await clearAttempts(ip, "admin", id);
      await setSessionCookie(await signSession({ role: "admin" }, 7), 7);
      return ok({ role: "admin" });
    }
    if (q === "admin/logout" || q === "owner/logout" || q === "customer/logout") {
      await clearSessionCookie();
      return ok();
    }
    if (q === "admin/password") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      const current = String(body.current || "");
      const next = String(body.next || "");
      if (next.length < 6) return err("invalid", 400);
      const hash = await adminHash();
      if (!(await checkSecret(current, hash))) return err("bad_login", 401);
      await saveAdminHash(await hashSecret(next));
      return ok();
    }
    if (q === "admin/shops") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      const shop = await createShop({
        shopId: String(body.shopId || ""),
        name: String(body.name || ""),
        ownerMobile: String(body.ownerMobile || ""),
        ownerPin: String(body.ownerPin || ""),
        upiId: String(body.upiId || ""),
        ownerEmail: String(body.ownerEmail || ""),
      });
      return ok({ shop: publicShop(shop) }, 201);
    }
    if (path[0] === "admin" && path[1] === "shops" && path.length === 4) {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      const shopId = path[2]!;
      const action = path[3]!;
      if (action === "reset-pin") {
        await resetOwnerPin(shopId, String(body.pin || ""));
        return ok();
      }
      if (action === "disable") {
        await setShopDisabled(shopId, body.disabled !== false && body.disabled !== "false");
        return ok();
      }
      if (action === "email") {
        await setOwnerEmail(shopId, String(body.ownerEmail || ""));
        return ok();
      }
    }

    if (q === "owner/login") {
      const login = String(body.login || "").trim();
      const pin = String(body.pin || "");
      const limited = await rateLimit(ip, "owner", login || "x");
      if (limited) return err(limited, 429);
      const digits = login.replace(/\D/g, "");
      const shop = digits.length >= 10 ? await getShopByMobile(login) : await getShop(login);
      if (!shop) return err("bad_login", 401);
      if (shop.disabled) return err("shop_disabled", 403);
      if (!(await checkSecret(pin, shop.ownerPinHash))) return err("bad_login", 401);
      await clearAttempts(ip, "owner", login);
      await setSessionCookie(await signSession({ role: "owner", shopId: shop.shopId, mobile: shop.ownerMobile }, 30), 30);
      return ok({ role: "owner", shopId: shop.shopId });
    }
    if (q === "owner/google") {
      const idToken = String(body.idToken || "");
      const limited = await rateLimit(ip, "owner-google", ip);
      if (limited) return err(limited, 429);
      let email: string;
      try {
        email = (await verifyGoogleIdToken(idToken)).email;
      } catch {
        return err("bad_login", 401);
      }
      const all = await shopsForEmail(email);
      const active = all.filter((s) => !s.disabled);
      if (!active.length) return err(all.length ? "shop_disabled" : "no_shop", 403);
      await clearAttempts(ip, "owner-google", ip);
      if (active.length === 1) {
        const shop = active[0]!;
        await setSessionCookie(await signSession({ role: "owner", shopId: shop.shopId, email, mobile: shop.ownerMobile }, 30), 30);
        return ok({ role: "owner", shopId: shop.shopId, shops: active.map(publicShop) });
      }
      await setSessionCookie(await signSession({ role: "owner", email }, 30), 30);
      return ok({ role: "owner", needsShop: true, shops: active.map(publicShop) });
    }
    if (q === "owner/select-shop") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      if (!s.email) return err("unauthorized", 401);
      const shopId = String(body.shopId || "");
      const shop = (await shopsForEmail(s.email)).find((x) => x.shopId === shopId);
      if (!shop) return err("no_shop", 403);
      if (shop.disabled) return err("shop_disabled", 403);
      await setSessionCookie(await signSession({ role: "owner", shopId: shop.shopId, email: s.email, mobile: shop.ownerMobile }, 30), 30);
      return ok({ role: "owner", shopId: shop.shopId });
    }
    if (q === "owner/items") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      const id = await saveItem(shop.shopId, { name: String(body.name || ""), price: Number(body.price) });
      return ok({ id }, 201);
    }
    if (path[0] === "owner" && path[1] === "customers" && path.length === 2) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      const { customer, code } = await addCustomer(shop.shopId, { name: String(body.name || ""), mobile: String(body.mobile || "") });
      const share = customerShare(shop, customer, code, origin);
      return ok({ customer: { id: customer.id, name: customer.name, mobile: customer.mobile }, ...share }, 201);
    }
    if (path[0] === "owner" && path[1] === "customers" && path[3] === "reset-code") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      const { customer, code } = await resetCustomerCode(shop.shopId, path[2]!);
      return ok({ customer: { id: customer.id, name: customer.name, mobile: customer.mobile }, ...customerShare(shop, customer, code, origin) });
    }
    if (path[0] === "owner" && path[1] === "orders" && path[3] === "deliver") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      await markDelivered(shop.shopId, path[2]!);
      return ok();
    }
    if (q === "owner/payments") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      const payment = await recordPayment(shop.shopId, {
        customerId: String(body.customerId || ""),
        amount: Number(body.amount),
        method: body.method === "upi" ? "upi" : "cash",
      });
      return ok({ payment }, 201);
    }

    if (q === "customer/login") {
      const shopId = String(body.shopId || "");
      const mobile = String(body.mobile || "");
      const code = String(body.code || "");
      const wantId = String(body.customerId || "");
      const limited = await rateLimit(ip, "customer", `${shopId}:${mobile}`);
      if (limited) return err(limited, 429);
      const shop = await getShop(shopId);
      if (!shop) return err("bad_login", 401);
      if (shop.disabled) return err("shop_disabled", 403);
      const customer = await getCustomerByMobile(shop.shopId, mobile);
      if (!customer) return err("bad_login", 401);
      if (wantId && customer.id !== wantId) return err("bad_login", 401);
      if (!(await checkSecret(code, customer.codeHash))) return err("bad_login", 401);
      await clearAttempts(ip, "customer", `${shopId}:${mobile}`);
      await setSessionCookie(
        await signSession({ role: "customer", shopId: shop.shopId, customerId: customer.id, mobile: customer.mobile }, 180),
        180,
      );
      return ok({ role: "customer", shopId: shop.shopId, customerId: customer.id });
    }
    if (q === "customer/orders") {
      const s = await requireRole("customer");
      if (!isSession(s)) return s;
      const shop = s.shopId ? await getShop(s.shopId) : null;
      if (!shop || shop.disabled || !s.customerId) return err("shop_disabled", 403);
      const customer = await getCustomer(shop.shopId, s.customerId);
      if (!customer) return err("not_found", 404);
      const order = await placeOrder(shop.shopId, customer, Array.isArray(body.lines) ? (body.lines as { itemId: string; qty: number }[]) : []);
      return ok({ order }, 201);
    }
    return err("not_found", 404);
  } catch (e) {
    return handleData(e);
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  try {
    const path = (await ctx.params).path || [];
    const body = await readJson<Record<string, unknown>>(req);
    if (path[0] === "owner" && path[1] === "items" && path[2]) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      await patchItem(shop.shopId, path[2], {
        name: body.name != null ? String(body.name) : undefined,
        price: body.price != null ? Number(body.price) : undefined,
        on: body.on != null ? Boolean(body.on) : undefined,
      });
      return ok();
    }
    return err("not_found", 404);
  } catch (e) {
    return handleData(e);
  }
}
