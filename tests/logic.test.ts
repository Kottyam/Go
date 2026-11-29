import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { balanceOf, extendExpiry, goShopId, goShopSeq, inr, linesTotal, normEmail, normMobile, normShopId, shopExpiryStatus, shopUnavailable, validEmail, validPin, validShopId, upiUrl } from "../lib/logic.ts";

describe("logic", () => {
  it("formats money and totals", () => {
    assert.equal(inr(250), "₹250");
    assert.equal(linesTotal([{ qty: 2, price: 25.5 }, { qty: 1, price: 10 }]), 61);
  });
  it("computes dues", () => {
    const orders = [{ customerId: "c1", total: 100 }, { customerId: "c1", total: 50 }, { customerId: "c2", total: 10 }];
    const pays = [{ customerId: "c1", amount: 30 }];
    assert.equal(balanceOf("c1", orders, pays), 120);
    const mixed = [
      { customerId: "c1", amount: 30, status: "verified" },
      { customerId: "c1", amount: 20, status: "pending" },
      { customerId: "c1", amount: 10, status: "rejected" },
    ];
    assert.equal(balanceOf("c1", orders, mixed), 120);
  });
  it("normalizes ids and builds UPI links", () => {
    assert.equal(normShopId(" ab-12 "), "AB12");
    assert.equal(validShopId("AB12"), true);
    assert.equal(validShopId("GO1"), true);
    assert.equal(goShopId(1), "GO1");
    assert.equal(goShopId(12), "GO12");
    assert.equal(goShopSeq("GO1"), 1);
    assert.equal(goShopSeq("GO12"), 12);
    assert.equal(goShopSeq("TESTBAKERY"), null);
    assert.equal(normMobile("+91 98765 43210"), "9876543210");
    assert.equal(normEmail("  Owner@Gmail.com "), "owner@gmail.com");
    assert.equal(validEmail("owner@gmail.com"), true);
    assert.equal(validPin("1234"), true);
    assert.ok(upiUrl("shop@upi", "My Shop", 50).startsWith("upi://pay?pa=shop@upi"));
    assert.ok(upiUrl("shop@upi", "My Shop", 50).includes("am=50.00"));
  });
  it("extends plan expiry and derives shop access", () => {
    const now = 1_700_000_000_000;
    assert.equal(extendExpiry(undefined, 14, now), now + 14 * 86400000);
    assert.equal(extendExpiry(now + 3 * 86400000, 30, now), now + 33 * 86400000);
    assert.equal(extendExpiry(now - 1000, 30, now), now + 30 * 86400000);
    assert.equal(shopExpiryStatus({ subscriptionKind: "trial", expiresAt: now + 1000 }, now), "trial");
    assert.equal(shopExpiryStatus({ subscriptionKind: "plan", expiresAt: now - 1 }, now), "expired");
    assert.equal(shopExpiryStatus({ disabled: true, expiresAt: now + 1000 }, now), "blocked");
    assert.equal(shopExpiryStatus({ deleted: true }, now), "deleted");
    assert.equal(shopExpiryStatus({}, now), "active");
    assert.equal(shopUnavailable({ expiresAt: now - 1 }, now), true);
    assert.equal(shopUnavailable({ expiresAt: now + 1000 }, now), false);
  });
});
