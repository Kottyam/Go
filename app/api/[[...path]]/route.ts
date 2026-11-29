import { ADMIN_ID, adminHash, checkSecret, clearAttempts, clearSessionCookie, hashSecret, isSession, rateLimit, readSession, requireRole, saveAdminHash, setSessionCookie, signSession, verifyGoogleIdToken } from "@/lib/auth";
import { clientIp, err, ok, publicOrigin, readJson, type ErrCode } from "@/lib/api";
import { DataError, activateShop, addCustomer, blockShop, createPlan, createPlanPayment, createShop, customerShare, deleteCustomer, deleteItem, deletePlan, deleteShop, duesMap, expireShopNow, getAdminSettings, getCustomer, getCustomerByMobile, getShop, getShopByMobile, listCustomers, listItems, listOrders, listPayments, listPlanPayments, listPlans, listShops, markDone, patchItem, placeOrder, recordPayment, resetCustomerCode, resetOwnerPin, saveAdminSettings, saveItem, setCustomerPlace, setOwnerEmail, setPaymentStatus, setPlanPaymentStatus, setShopDisabled, shopDeleted, shopExpiryStatus, shopUnavailable, shopsForEmail, updateCustomer, updateOwnerShop, updateShopAdmin, type Shop } from "@/lib/data";
export const dynamic = "force-dynamic";

function publicShop(s: Shop) {
  return {
    shopId: s.shopId,
    name: s.name,
    ownerMobile: s.ownerMobile,
    ownerEmail: s.ownerEmail,
    upiId: s.upiId,
    disabled: !!s.disabled,
    deleted: !!s.deleted,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt || null,
    subscriptionKind: s.subscriptionKind || null,
    planName: s.planName || null,
    status: shopExpiryStatus(s),
    unavailable: shopUnavailable(s),
  };
}

async function billingFor(shop: Shop) {
  const [settings, plans, planPayments] = await Promise.all([getAdminSettings(), listPlans(), listPlanPayments(shop.shopId)]);
  return {
    status: shopExpiryStatus(shop),
    expiresAt: shop.expiresAt || null,
    kind: shop.subscriptionKind || null,
    planName: shop.planName || null,
    adminUpi: settings.upiId,
    plans,
    planPayments,
  };
}

function handleData(e: unknown) {
  if (e instanceof DataError) return err(e.code as ErrCode, e.code === "not_found" ? 404 : e.code === "conflict" ? 409 : 400);
  console.error(e);
  return err("server", 500);
}

async function ownerShop(session: { shopId?: string; email?: string }) {
  if (!session.shopId) return null;
  const shop = await getShop(session.shopId);
  if (!shop || shopDeleted(shop)) return null;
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
      return ok({
        shop: {
          shopId: shop.shopId,
          name: shop.name,
          disabled: shopUnavailable(shop),
          unavailable: shopUnavailable(shop),
          status: shopExpiryStatus(shop),
        },
      });
    }
    if (q === "admin/shops") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      const shops = (await listShops()).map(publicShop);
      return ok({ shops });
    }
    if (q === "admin/settings") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      return ok({ settings: await getAdminSettings() });
    }
    if (q === "admin/plans") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      return ok({ plans: await listPlans() });
    }
    if (q === "admin/plan-payments") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      return ok({ payments: await listPlanPayments() });
    }
    if (q === "owner/state") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const mine = s.email ? (await shopsForEmail(s.email)).filter((x) => !shopDeleted(x)) : [];
      const shop = await ownerShop(s);
      if (!shop) return ok({ shop: null, shops: mine.map(publicShop), needsShop: true });
      const billing = await billingFor(shop);
      const limited = shopUnavailable(shop);
      if (limited) {
        return ok({
          shop: publicShop(shop),
          shops: mine.map(publicShop),
          limited: true,
          billing,
          items: [],
          customers: [],
          orders: [],
          payments: [],
          dues: {},
        });
      }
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
        limited: false,
        billing,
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
      if (!shop || shopUnavailable(shop) || !s.customerId) return err("shop_unavailable", 403);
      const customer = await getCustomer(shop.shopId, s.customerId);
      if (!customer || customer.deleted) return err("not_found", 404);
      const [items, orders, payments] = await Promise.all([listItems(shop.shopId), listOrders(shop.shopId), listPayments(shop.shopId)]);
      const mineOrders = orders.filter((o) => o.customerId === customer.id);
      const minePays = payments.filter((p) => p.customerId === customer.id);
      const { balanceOf } = await import("@/lib/logic");
      return ok({
        shop: { shopId: shop.shopId, name: shop.name, upiId: shop.upiId },
        customer: { id: customer.id, name: customer.name, mobile: customer.mobile, place: customer.place || "" },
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
      if (action === "block") {
        await blockShop(shopId);
        return ok();
      }
      if (action === "activate") {
        await activateShop(shopId);
        return ok();
      }
      if (action === "expire") {
        await expireShopNow(shopId);
        return ok();
      }
      if (action === "email") {
        await setOwnerEmail(shopId, String(body.ownerEmail || ""));
        return ok();
      }
      if (action === "update") {
        await updateShopAdmin(shopId, {
          name: body.name != null ? String(body.name) : undefined,
          ownerMobile: body.ownerMobile != null ? String(body.ownerMobile) : undefined,
          ownerEmail: body.ownerEmail != null ? String(body.ownerEmail) : undefined,
        });
        return ok();
      }
      if (action === "delete") {
        await deleteShop(shopId);
        return ok();
      }
    }


    if (q === "admin/settings") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      const settings = await saveAdminSettings({
        upiId: body.upiId != null ? String(body.upiId) : undefined,
        trialDays: body.trialDays != null ? Number(body.trialDays) : undefined,
      });
      return ok({ settings });
    }
    if (q === "admin/plans") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      const plan = await createPlan({ name: String(body.name || ""), price: Number(body.price), days: Number(body.days) });
      return ok({ plan }, 201);
    }
    if (path[0] === "admin" && path[1] === "plans" && path.length === 4 && path[3] === "delete") {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      await deletePlan(path[2]!);
      return ok();
    }
    if (path[0] === "admin" && path[1] === "plan-payments" && path.length === 4 && (path[3] === "verify" || path[3] === "reject")) {
      const s = await requireRole("admin");
      if (!isSession(s)) return s;
      await setPlanPaymentStatus(path[2]!, path[3] === "verify" ? "verified" : "rejected");
      return ok();
    }
    if (q === "owner/plan-payments") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      const payment = await createPlanPayment(shop.shopId, {
        planId: String(body.planId || ""),
        utr: body.utr != null ? String(body.utr) : "",
        note: body.note != null ? String(body.note) : "",
      });
      return ok({ payment }, 201);
    }

    if (q === "owner/login") {
      const login = String(body.login || "").trim();
      const pin = String(body.pin || "");
      const limited = await rateLimit(ip, "owner", login || "x");
      if (limited) return err(limited, 429);
      const digits = login.replace(/\D/g, "");
      const shop = digits.length >= 10 ? await getShopByMobile(login) : await getShop(login);
      if (!shop || shop.deleted) return err("bad_login", 401);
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
      const active = all.filter((s) => !shopDeleted(s));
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
      if (!shop || shopDeleted(shop)) return err("no_shop", 403);
      await setSessionCookie(await signSession({ role: "owner", shopId: shop.shopId, email: s.email, mobile: shop.ownerMobile }, 30), 30);
      return ok({ role: "owner", shopId: shop.shopId });
    }
    if (q === "owner/items") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      const id = await saveItem(shop.shopId, { name: String(body.name || ""), price: Number(body.price) });
      return ok({ id }, 201);
    }
    if (path[0] === "owner" && path[1] === "customers" && path.length === 2) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      const { customer, code } = await addCustomer(shop.shopId, { name: String(body.name || ""), mobile: String(body.mobile || "") });
      const share = customerShare(shop, customer, code, origin);
      return ok({ customer: { id: customer.id, name: customer.name, mobile: customer.mobile }, ...share }, 201);
    }
    if (path[0] === "owner" && path[1] === "customers" && path[3] === "reset-code") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      const { customer, code } = await resetCustomerCode(shop.shopId, path[2]!);
      return ok({ customer: { id: customer.id, name: customer.name, mobile: customer.mobile }, ...customerShare(shop, customer, code, origin) });
    }
    if (path[0] === "owner" && path[1] === "orders" && (path[3] === "done" || path[3] === "deliver")) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await markDone(shop.shopId, path[2]!);
      return ok();
    }
    if (q === "owner/shop") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await updateOwnerShop(shop.shopId, {
        name: body.name != null ? String(body.name) : undefined,
        upiId: body.upiId != null ? String(body.upiId) : undefined,
      });
      return ok();
    }
    if (q === "owner/payments") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      const payment = await recordPayment(shop.shopId, {
        customerId: String(body.customerId || ""),
        amount: Number(body.amount),
        method: body.method === "upi" ? "upi" : "cash",
        status: "verified",
        source: "owner",
      });
      return ok({ payment }, 201);
    }
    if (path[0] === "owner" && path[1] === "payments" && path[3] === "verify") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await setPaymentStatus(shop.shopId, path[2]!, "verified");
      return ok();
    }
    if (path[0] === "owner" && path[1] === "payments" && path[3] === "reject") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await setPaymentStatus(shop.shopId, path[2]!, "rejected");
      return ok();
    }
    if (path[0] === "owner" && path[1] === "customers" && path.length === 3) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await updateCustomer(shop.shopId, path[2]!, {
        name: body.name != null ? String(body.name) : undefined,
        mobile: body.mobile != null ? String(body.mobile) : undefined,
        place: body.place != null ? String(body.place) : undefined,
      });
      return ok();
    }

    if (q === "customer/login") {
      const shopId = String(body.shopId || "");
      const mobile = String(body.mobile || "");
      const code = String(body.code || "");
      const wantId = String(body.customerId || "");
      const limited = await rateLimit(ip, "customer", `${shopId}:${mobile}`);
      if (limited) return err(limited, 429);
      const shop = await getShop(shopId);
      if (!shop || shop.deleted) return err("bad_login", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      const customer = await getCustomerByMobile(shop.shopId, mobile);
      if (!customer || customer.deleted) return err("bad_login", 401);
      if (wantId && customer.id !== wantId) return err("bad_login", 401);
      if (!(await checkSecret(code, customer.codeHash))) return err("bad_login", 401);
      if (body.place != null) await setCustomerPlace(shop.shopId, customer.id, String(body.place));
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
      if (!shop || shopUnavailable(shop) || !s.customerId) return err("shop_unavailable", 403);
      const customer = await getCustomer(shop.shopId, s.customerId);
      if (!customer || customer.deleted) return err("not_found", 404);
      const order = await placeOrder(
        shop.shopId,
        customer,
        Array.isArray(body.lines) ? (body.lines as { itemId: string; qty: number }[]) : [],
        body.place != null ? String(body.place) : customer.place,
      );
      return ok({ order }, 201);
    }
    if (q === "customer/place") {
      const s = await requireRole("customer");
      if (!isSession(s)) return s;
      const shop = s.shopId ? await getShop(s.shopId) : null;
      if (!shop || shopUnavailable(shop) || !s.customerId) return err("shop_unavailable", 403);
      await setCustomerPlace(shop.shopId, s.customerId, String(body.place || ""));
      return ok();
    }
    if (q === "customer/payments") {
      const s = await requireRole("customer");
      if (!isSession(s)) return s;
      const shop = s.shopId ? await getShop(s.shopId) : null;
      if (!shop || shopUnavailable(shop) || !s.customerId) return err("shop_unavailable", 403);
      const payment = await recordPayment(shop.shopId, {
        customerId: s.customerId,
        amount: Number(body.amount),
        method: "upi",
        status: "pending",
        source: "customer",
        note: body.note != null ? String(body.note) : "",
        utr: body.utr != null ? String(body.utr) : "",
      });
      return ok({ payment }, 201);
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
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await patchItem(shop.shopId, path[2], {
        name: body.name != null ? String(body.name) : undefined,
        price: body.price != null ? Number(body.price) : undefined,
        on: body.on != null ? Boolean(body.on) : undefined,
      });
      return ok();
    }
    if (path[0] === "owner" && path[1] === "customers" && path[2]) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await updateCustomer(shop.shopId, path[2], {
        name: body.name != null ? String(body.name) : undefined,
        mobile: body.mobile != null ? String(body.mobile) : undefined,
        place: body.place != null ? String(body.place) : undefined,
      });
      return ok();
    }
    if (path[0] === "owner" && path[1] === "shop") {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await updateOwnerShop(shop.shopId, {
        name: body.name != null ? String(body.name) : undefined,
        upiId: body.upiId != null ? String(body.upiId) : undefined,
      });
      return ok();
    }
    return err("not_found", 404);
  } catch (e) {
    return handleData(e);
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  try {
    const path = (await ctx.params).path || [];
    if (path[0] === "owner" && path[1] === "items" && path[2]) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await deleteItem(shop.shopId, path[2]);
      return ok();
    }
    if (path[0] === "owner" && path[1] === "customers" && path[2]) {
      const s = await requireRole("owner");
      if (!isSession(s)) return s;
      const shop = await ownerShop(s);
      if (!shop) return err("unauthorized", 401);
      if (shopUnavailable(shop)) return err("shop_unavailable", 403);
      await deleteCustomer(shop.shopId, path[2]);
      return ok();
    }
    return err("not_found", 404);
  } catch (e) {
    return handleData(e);
  }
}
