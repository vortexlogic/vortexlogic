import { type NextRequest, NextResponse } from 'next/server'

import { addUserCredits, updateUserSubscription } from '@/lib/actions/billing'
import { verifyRazorpaySignature } from '@/lib/billing/razorpay'

/**
 * Handles incoming Razorpay webhook events to sync payments, credits, and subscription status.
 */
export async function POST(req: NextRequest) {
  const bodyText = await req.text()
  const signature = req.headers.get('x-razorpay-signature')
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET

  if (!signature || !webhookSecret) {
    return NextResponse.json(
      { error: 'Missing signature or webhook secret' },
      { status: 400 }
    )
  }

  const isValid = verifyRazorpaySignature(bodyText, signature, webhookSecret)
  if (!isValid) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  const payload = JSON.parse(bodyText)
  const event = payload.event

  console.log(`[Billing] Received Razorpay Webhook Event: ${event}`)

  try {
    switch (event) {
      case 'subscription.charged': {
        const subscriptionEntity = payload.payload.subscription.entity
        const razorpaySubId = subscriptionEntity.id
        const status = subscriptionEntity.status
        const planId = subscriptionEntity.plan_id

        // Retrieve userId from notes metadata
        const userId = subscriptionEntity.notes?.userId
        const currentPeriodEnd = new Date(subscriptionEntity.current_end * 1000)

        if (userId) {
          await updateUserSubscription(userId, {
            razorpaySubscriptionId: razorpaySubId,
            status:
              status === 'authenticated' || status === 'active'
                ? 'active'
                : status,
            planId,
            currentPeriodEnd
          })

          // Add a generous balance refill when charged successfully
          await addUserCredits(userId, 1000)
          console.log(
            `[Billing] Active subscription synced. Refilled 1000 credits for: ${userId}`
          )
        }
        break
      }

      case 'subscription.cancelled':
      case 'subscription.halted': {
        const subscriptionEntity = payload.payload.subscription.entity
        const razorpaySubId = subscriptionEntity.id
        const userId = subscriptionEntity.notes?.userId
        const status =
          event === 'subscription.cancelled' ? 'cancelled' : 'halted'

        if (userId) {
          await updateUserSubscription(userId, {
            razorpaySubscriptionId: razorpaySubId,
            status
          })
          console.log(
            `[Billing] Subscription ${razorpaySubId} marked as ${status}`
          )
        }
        break
      }

      case 'order.paid': {
        const orderEntity = payload.payload.order.entity
        const userId = orderEntity.notes?.userId

        // Parse package credits from order notes
        const creditsAdded = parseInt(orderEntity.notes?.credits || '0', 10)

        if (userId && creditsAdded > 0) {
          await addUserCredits(userId, creditsAdded)
          console.log(
            `[Billing] One-time refill complete: added ${creditsAdded} credits to user ${userId}`
          )
        }
        break
      }

      default:
        console.log(`[Billing] Unhandled Razorpay event: ${event}`)
    }

    return NextResponse.json({ received: true })
  } catch (error) {
    console.error('[Billing] Webhook processing error:', error)
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500 }
    )
  }
}
