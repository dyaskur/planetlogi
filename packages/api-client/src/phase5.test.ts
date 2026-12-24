import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "./index";

const base = "https://planetlogi.example.test";
const client = createApiClient(`${base}/`);

afterEach(() => vi.unstubAllGlobals());

describe("Phase 5 billing and privacy API client", () => {
  it("sends signed raw webhook bodies and provider signature headers without reserializing", async () => {
    const rawBody =
      '{"eventId":"evt-client-1","checkoutId":"chk-1","accountId":"parent-1","planCode":"GALAXY_PREMIUM_MONTHLY","currency":"USD","amountMinor":999,"paymentMethod":"STRIPE_CARD","eventType":"PAYMENT_SUCCEEDED"}';
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ wasDuplicate: false, subscription: { accountId: "parent-1" } })
    );
    vi.stubGlobal("fetch", fetchMock);

    await client.sendBillingWebhook({
      provider: "stripe",
      rawBody,
      stripeSignature: "t=1700000000,v1=abc123",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, request] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${base}/api/v1/billing/webhooks/stripe`);
    expect(request).toMatchObject({
      method: "POST",
      credentials: "include",
      body: rawBody,
      headers: expect.objectContaining({
        "Content-Type": "application/json",
        "Stripe-Signature": "t=1700000000,v1=abc123",
      }),
    });
    expect(request?.headers).not.toHaveProperty("X-Webhook-Timestamp");
    expect(request?.headers).not.toHaveProperty("X-Webhook-Signature");
  });

  it("does not attempt a parent-session refresh when a signed webhook gets 401", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ detail: "invalid webhook signature" }, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      client.sendBillingWebhook({
        provider: "stripe",
        rawBody: '{"eventId":"evt-bad-sig"}',
        stripeSignature: "t=1700000000,v1=bad",
      })
    ).rejects.toMatchObject({ status: 401, detail: "invalid webhook signature" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${base}/api/v1/billing/webhooks/stripe`);
  });

  it("forwards non-Stripe webhook signed raw bodies and headers", async () => {
    const rawBody = '{"eventId":"evt-mid-1","checkoutId":"chk-2","accountId":"parent-2","amountMinor":99000}';
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ wasDuplicate: true, subscription: {} })
    );
    vi.stubGlobal("fetch", fetchMock);

    await client.sendBillingWebhook({
      provider: "midtrans",
      rawBody,
      timestampHeader: "1700000000",
      signatureHeader: "sha256=deadbeef",
    });

    const [url, request] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${base}/api/v1/billing/webhooks/midtrans`);
    expect(request).toMatchObject({
      method: "POST",
      body: rawBody,
      headers: expect.objectContaining({
        "X-Webhook-Timestamp": "1700000000",
        "X-Webhook-Signature": "sha256=deadbeef",
      }),
    });
    expect(request?.headers).not.toHaveProperty("Stripe-Signature");
  });

  it("requests a privacy export with X-Parent-OTP when supplied and returns expanded bundle fields", async () => {
    const bundle = {
      jobId: "job-1",
      accountId: "parent-1",
      exportedAt: "2026-12-24T00:00:00Z",
      planCode: "GALAXY_PREMIUM_ANNUAL",
      invoiceCount: 2,
      piiStatus: "PRIVATE_PARENT_EXPORT",
      account: { id: "parent-1" },
      children: [{ id: "child-1" }],
      learningRecords: { question_attempts: [] },
      stateStores: { shared_state: [] },
      economy: { student_wallets: [] },
      billing: { billing_invoices: [] },
      auditLogs: [],
      retentionPolicy: {
        audit_logs: { store: "audit_logs", action: "REDACTED_PROPOSED_1_YEAR", retentionDays: 365, basis: "proposed" },
      },
      storeCounts: { audit_logs: 0, shared_state: 1 },
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(bundle));
    vi.stubGlobal("fetch", fetchMock);

    const res = await client.exportPrivacyData("123456");

    expect(res).toEqual(bundle);
    const [url, request] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${base}/api/v1/privacy/export`);
    expect(request).toMatchObject({
      method: "GET",
      credentials: "include",
      headers: expect.objectContaining({ "X-Parent-OTP": "123456" }),
    });
  });

  it("omits X-Parent-OTP for exports when no code is provided", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ accountId: "parent-2", exportedAt: "2026-12-24T00:00:00Z" })
    );
    vi.stubGlobal("fetch", fetchMock);

    await client.exportPrivacyData();

    const [, request] = fetchMock.mock.calls[0]!;
    expect(request?.headers).not.toHaveProperty("X-Parent-OTP");
    expect(request?.method).toBe("GET");
  });

  it("erases privacy data with DELETE and X-Parent-OTP and returns the receipt", async () => {
    const receipt = {
      jobId: "job-erase-1",
      accountId: "parent-1",
      status: "COMPLETED",
      purged: true,
      purgedAt: "2026-12-24T00:05:00Z",
      retainedPii: 0,
      storeProofs: [
        {
          store: "audit_logs",
          action: "REDACTED_PROPOSED_1_YEAR",
          deletedCount: 0,
          anonymizedCount: 1,
          invalidatedCount: 0,
          remainingPiiCount: 0,
          verified: true,
        },
      ],
      retentionPolicy: {},
      summary: { allVerified: true },
    };
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json(receipt));
    vi.stubGlobal("fetch", fetchMock);

    const res = await client.erasePrivacyData("654321");

    expect(res.purged).toBe(true);
    expect(res.storeProofs?.[0]?.verified).toBe(true);
    const [url, request] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${base}/api/v1/privacy/erasure`);
    expect(request).toMatchObject({
      method: "DELETE",
      credentials: "include",
      headers: expect.objectContaining({ "X-Parent-OTP": "654321" }),
    });
  });
});
