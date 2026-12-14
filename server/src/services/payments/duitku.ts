import { createHash } from 'node:crypto';
import { safeEqual } from '../../lib/crypto.js';

/**
 * Duitku "API" (v2 inquiry) integration.
 * Contract verified against https://docs.duitku.com/api/id (Request Transaction, Callback, Check Transaction).
 *  - inquiry signature:   MD5(merchantCode + merchantOrderId + paymentAmount + apiKey)
 *  - callback signature:  MD5(merchantCode + amount + merchantOrderId + apiKey)
 *  - status signature:    MD5(merchantCode + merchantOrderId + apiKey)
 *  - payment methods:     SHA256(merchantCode + amount + datetime + apiKey)
 */
export interface PaymentMethodOption {
  method: string;
  name: string;
  imageUrl: string | null;
  totalFee: number;
}

export interface CreateTransactionInput {
  merchantOrderId: string;
  amount: number;
  paymentMethod: string;
  productDetails: string;
  email: string;
  customerName: string;
  callbackUrl: string;
  returnUrl: string;
  expiryMinutes: number;
}

export interface CreateTransactionResult {
  reference: string;
  paymentUrl: string;
  vaNumber?: string;
  qrString?: string;
}

export interface TransactionStatus {
  merchantOrderId: string;
  reference: string | null;
  amount: number;
  /** 00 = success, 01 = pending, 02 = canceled/failed */
  statusCode: string;
  statusMessage: string;
}

export interface PaymentGateway {
  readonly provider: 'DUITKU';
  getPaymentMethods(amount: number): Promise<PaymentMethodOption[]>;
  createTransaction(input: CreateTransactionInput): Promise<CreateTransactionResult>;
  verifyCallback(params: Record<string, string>): boolean;
  checkStatus(merchantOrderId: string): Promise<TransactionStatus>;
}

export class PaymentGatewayError extends Error {
  constructor(message: string, public responseBody?: string) {
    super(message);
  }
}

const md5 = (s: string) => createHash('md5').update(s).digest('hex');
const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');

/** yyyy-MM-dd HH:mm:ss in Western Indonesia Time (Duitku operates in WIB). */
export function duitkuDatetime(d = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

export class DuitkuGateway implements PaymentGateway {
  readonly provider = 'DUITKU' as const;
  private base: string;

  constructor(
    private merchantCode: string,
    private apiKey: string,
    env: 'sandbox' | 'production',
    private fetchImpl: typeof fetch = fetch,
  ) {
    this.base = env === 'production' ? 'https://passport.duitku.com' : 'https://sandbox.duitku.com';
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await this.fetchImpl(`${this.base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) throw new PaymentGatewayError(`Duitku ${path} returned HTTP ${res.status}`, text.slice(0, 500));
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new PaymentGatewayError(`Duitku ${path} returned invalid JSON`, text.slice(0, 500));
    }
  }

  async getPaymentMethods(amount: number): Promise<PaymentMethodOption[]> {
    const datetime = duitkuDatetime();
    const body = { merchantcode: this.merchantCode, amount, datetime, signature: sha256hex(`${this.merchantCode}${amount}${datetime}${this.apiKey}`) };
    const r = await this.post<{ paymentFee?: { paymentMethod: string; paymentName: string; paymentImage?: string; totalFee?: string | number }[]; responseCode?: string; responseMessage?: string }>(
      '/webapi/api/merchant/paymentmethod/getpaymentmethod',
      body,
    );
    if (r.responseCode !== '00' || !Array.isArray(r.paymentFee)) throw new PaymentGatewayError(`Duitku payment methods failed: ${r.responseMessage ?? 'unknown error'}`);
    return r.paymentFee.map((p) => ({ method: p.paymentMethod, name: p.paymentName, imageUrl: p.paymentImage ?? null, totalFee: Number(p.totalFee ?? 0) }));
  }

  async createTransaction(i: CreateTransactionInput): Promise<CreateTransactionResult> {
    const body = {
      merchantCode: this.merchantCode,
      paymentAmount: i.amount,
      paymentMethod: i.paymentMethod,
      merchantOrderId: i.merchantOrderId,
      productDetails: i.productDetails.slice(0, 255),
      email: i.email,
      customerVaName: i.customerName.slice(0, 20),
      callbackUrl: i.callbackUrl,
      returnUrl: i.returnUrl,
      expiryPeriod: i.expiryMinutes,
      signature: md5(`${this.merchantCode}${i.merchantOrderId}${i.amount}${this.apiKey}`),
    };
    const r = await this.post<{ reference?: string; paymentUrl?: string; vaNumber?: string; qrString?: string; statusCode?: string; statusMessage?: string }>(
      '/webapi/api/merchant/v2/inquiry',
      body,
    );
    if (r.statusCode !== '00' || !r.reference || !r.paymentUrl) throw new PaymentGatewayError(`Duitku inquiry failed: ${r.statusMessage ?? 'unknown error'}`);
    return { reference: r.reference, paymentUrl: r.paymentUrl, vaNumber: r.vaNumber, qrString: r.qrString };
  }

  verifyCallback(p: Record<string, string>): boolean {
    if (!p.merchantCode || !p.amount || !p.merchantOrderId || !p.signature) return false;
    if (p.merchantCode !== this.merchantCode) return false;
    const expected = md5(`${p.merchantCode}${p.amount}${p.merchantOrderId}${this.apiKey}`);
    return safeEqual(expected, p.signature.toLowerCase());
  }

  async checkStatus(merchantOrderId: string): Promise<TransactionStatus> {
    const r = await this.post<{ merchantOrderId?: string; reference?: string; amount?: string | number; statusCode?: string; statusMessage?: string }>(
      '/webapi/api/merchant/transactionStatus',
      { merchantCode: this.merchantCode, merchantOrderId, signature: md5(`${this.merchantCode}${merchantOrderId}${this.apiKey}`) },
    );
    if (!r.statusCode) throw new PaymentGatewayError('Duitku status check returned no statusCode');
    return {
      merchantOrderId: r.merchantOrderId ?? merchantOrderId,
      reference: r.reference ?? null,
      amount: Number(r.amount ?? NaN),
      statusCode: r.statusCode,
      statusMessage: r.statusMessage ?? '',
    };
  }
}

/** Exposed for tests that need to build a correctly signed callback. */
export const duitkuCallbackSignature = (merchantCode: string, amount: string, merchantOrderId: string, apiKey: string) =>
  md5(`${merchantCode}${amount}${merchantOrderId}${apiKey}`);
