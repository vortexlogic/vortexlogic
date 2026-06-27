import { createHmac } from 'crypto'
import Razorpay from 'razorpay'

/**
 * Initializes and returns a Razorpay client instance.
 * Reads keys from environment variables.
 */
export function getRazorpayClient(): Razorpay {
  const keyId = process.env.RAZORPAY_KEY_ID
  const keySecret = process.env.RAZORPAY_KEY_SECRET

  if (!keyId || !keySecret) {
    // Return a mock-fallback client structure for local/offline developer runs to avoid crashing
    console.warn(
      '[Billing] Razorpay API keys (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) not defined. Using mock implementation.'
    )
    return {
      orders: {
        create: async (params: any) => ({
          id: `order_mock_${Date.now()}`,
          amount: params.amount,
          currency: params.currency,
          notes: params.notes
        })
      },
      subscriptions: {
        create: async (params: any) => ({
          id: `sub_mock_${Date.now()}`,
          plan_id: params.plan_id,
          status: 'created',
          notes: params.notes
        })
      }
    } as unknown as Razorpay
  }

  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret
  })
}

/**
 * Verifies Razorpay Webhook Signatures using SHA256 HMAC digest validation.
 */
export function verifyRazorpaySignature(
  body: string,
  signature: string,
  webhookSecret: string
): boolean {
  try {
    const expectedSignature = createHmac('sha256', webhookSecret)
      .update(body)
      .digest('hex')
    return expectedSignature === signature
  } catch (error) {
    console.error('[Billing] Error verifying Razorpay signature:', error)
    return false
  }
}
