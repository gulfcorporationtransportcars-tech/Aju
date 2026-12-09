import { Injectable } from "@nestjs/common";
import { PaymentGateway } from "@luxora/db";
import { randomBytes } from "crypto";
import { env } from "../config/env";

/**
 * Online card payments sit behind this interface (rule 6: integrations are adapters).
 *
 * Today only the mock provider exists: the shopper is sent to a test page on the web shop
 * where they choose "pay" or "fail". Stripe, Telr, PayTabs and Network International get their
 * own class with the same three methods in Step 8, chosen by PAYMENT_PROVIDER.
 */
export interface PaymentSessionInput {
  orderNumber: string;
  amountAed: string; // VAT included, 2 decimals
  email: string;
  description: string;
}

export interface PaymentSession {
  gatewayRef: string; // the provider's id for this payment
  /** Where to send the shopper: an absolute https URL (hosted payment page) or a web shop path. */
  redirectUrl: string;
}

export type PaymentOutcome = "CAPTURED" | "FAILED";

export interface PaymentProvider {
  readonly gateway: PaymentGateway;
  /** False when no card gateway may be used: the shop then takes cash on delivery only. */
  readonly available: boolean;
  /** Start a payment and get the page the shopper pays on. */
  createSession(input: PaymentSessionInput): Promise<PaymentSession>;
  /**
   * Read the provider's notification (webhook) or return call and say how the payment ended.
   * A real adapter must check the provider's signature here; the result is only trusted after that.
   */
  verify(input: { gatewayRef: string; payload: Record<string, unknown> }): Promise<PaymentOutcome>;
}

/** Test gateway: no money moves. Refused in production. */
@Injectable()
export class MockPaymentProvider implements PaymentProvider {
  readonly gateway = "MOCK" as const;
  readonly available = true;

  async createSession(_input: PaymentSessionInput): Promise<PaymentSession> {
    // Unguessable reference: only the shopper who started the payment can finish it
    const gatewayRef = `mock_${randomBytes(18).toString("base64url")}`;
    return { gatewayRef, redirectUrl: `/checkout/pay?ref=${gatewayRef}` };
  }

  async verify({ payload }: { gatewayRef: string; payload: Record<string, unknown> }): Promise<PaymentOutcome> {
    return payload.outcome === "paid" ? "CAPTURED" : "FAILED";
  }
}

/** Used in production until a real gateway is connected: every card payment is refused. */
export class DisabledPaymentProvider implements PaymentProvider {
  readonly gateway = "MOCK" as const;
  readonly available = false;
  async createSession(): Promise<PaymentSession> {
    throw new Error("Card payments are not available");
  }
  async verify(): Promise<PaymentOutcome> {
    return "FAILED";
  }
}

export const PAYMENT_PROVIDER = Symbol("PAYMENT_PROVIDER");

/** Pick the provider from PAYMENT_PROVIDER (only "mock" exists until Step 8). */
export function paymentProviderFactory(): PaymentProvider {
  const name = env().PAYMENT_PROVIDER;
  if (name === "mock") {
    if (env().NODE_ENV === "production" && !env().ALLOW_MOCK_PAYMENTS) {
      // The API still starts; card payment is switched off and the shop takes cash on delivery.
      return new DisabledPaymentProvider();
    }
    return new MockPaymentProvider();
  }
  throw new Error(`Payment provider "${name}" is not built yet`);
}
