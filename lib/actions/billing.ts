'use server'

import { eq } from 'drizzle-orm'

import { getRazorpayClient } from '@/lib/billing/razorpay'
import { db } from '@/lib/db'
import {
  userCredits,
  type UserSubscription,
  userSubscriptions
} from '@/lib/db/schema'
import { withRLS } from '@/lib/db/with-rls'

const INITIAL_FREE_CREDITS = 20


/**
 * Gets a user's current credit balance. Initializes to 20 credits for new users.
 */
export async function getUserCredits(userId: string): Promise<number> {
  return withRLS(userId, async tx => {
    const [record] = await tx
      .select()
      .from(userCredits)
      .where(eq(userCredits.userId, userId))

    if (!record) {
      // First-time user initialization
      const [newRecord] = await tx
        .insert(userCredits)
        .values({
          userId,
          balance: INITIAL_FREE_CREDITS
        })
        .returning()
      return newRecord.balance
    }

    return record.balance
  })
}

/**
 * Adds credits to a user's balance.
 */
export async function addUserCredits(
  userId: string,
  amount: number
): Promise<number> {
  return withRLS(userId, async tx => {
    const [record] = await tx
      .select()
      .from(userCredits)
      .where(eq(userCredits.userId, userId))

    if (!record) {
      const [newRecord] = await tx
        .insert(userCredits)
        .values({
          userId,
          balance: INITIAL_FREE_CREDITS + amount
        })
        .returning()
      return newRecord.balance
    }

    const [updated] = await tx
      .update(userCredits)
      .set({
        balance: record.balance + amount,
        updatedAt: new Date()
      })
      .where(eq(userCredits.userId, userId))
      .returning()

    return updated.balance
  })
}

/**
 * Deducts credits from a user's balance. Returns false if balance is insufficient.
 */
export async function deductUserCredits(
  userId: string,
  amount: number
): Promise<boolean> {
  return withRLS(userId, async tx => {
    const [record] = await tx
      .select()
      .from(userCredits)
      .where(eq(userCredits.userId, userId))

    const currentBalance = record ? record.balance : INITIAL_FREE_CREDITS

    if (currentBalance < amount) {
      return false
    }

    if (!record) {
      await tx.insert(userCredits).values({
        userId,
        balance: INITIAL_FREE_CREDITS - amount
      })
      return true
    }

    await tx
      .update(userCredits)
      .set({
        balance: record.balance - amount,
        updatedAt: new Date()
      })
      .where(eq(userCredits.userId, userId))

    return true
  })
}

/**
 * Retrieves the active subscription record for a user.
 */
export async function getUserSubscription(
  userId: string
): Promise<UserSubscription | null> {
  return withRLS(userId, async tx => {
    const [subscription] = await tx
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, userId))
      .limit(1)
    return subscription || null
  })
}

/**
 * Updates or inserts a user's subscription record (called by webhook or checkout workflows).
 */
export async function updateUserSubscription(
  userId: string,
  data: {
    razorpaySubscriptionId?: string | null
    razorpayCustomerId?: string | null
    status?: string | null
    planId?: string | null
    currentPeriodEnd?: Date | null
  }
): Promise<void> {
  await withRLS(userId, async tx => {
    const [existing] = await tx
      .select()
      .from(userSubscriptions)
      .where(eq(userSubscriptions.userId, userId))
      .limit(1)

    if (existing) {
      await tx
        .update(userSubscriptions)
        .set({
          razorpaySubscriptionId:
            data.razorpaySubscriptionId !== undefined
              ? data.razorpaySubscriptionId
              : existing.razorpaySubscriptionId,
          razorpayCustomerId:
            data.razorpayCustomerId !== undefined
              ? data.razorpayCustomerId
              : existing.razorpayCustomerId,
          status: data.status !== undefined ? data.status : existing.status,
          planId: data.planId !== undefined ? data.planId : existing.planId,
          currentPeriodEnd:
            data.currentPeriodEnd !== undefined
              ? data.currentPeriodEnd
              : existing.currentPeriodEnd,
          updatedAt: new Date()
        })
        .where(eq(userSubscriptions.id, existing.id))
    } else {
      await tx.insert(userSubscriptions).values({
        userId,
        razorpaySubscriptionId: data.razorpaySubscriptionId || undefined,
        razorpayCustomerId: data.razorpayCustomerId || undefined,
        status: data.status || undefined,
        planId: data.planId || undefined,
        currentPeriodEnd: data.currentPeriodEnd || undefined
      })
    }
  })
}

/**
 * Validates active subscription or deducts the appropriate amount of credits for a tool.
 */
export async function deductCreditsForTool(
  userId: string,
  toolName: string
): Promise<boolean> {
  // Active subscriptions receive unlimited generations
  const subscription = await getUserSubscription(userId)
  if (subscription && subscription.status === 'active') {
    return true
  }

  const costMap: Record<string, number> = {
    generateImage: 1,
    generateVideo: 5,
    generateMusic: 2
  }
  const cost = costMap[toolName] || 1

  return deductUserCredits(userId, cost)
}

/**
 * Creates a Razorpay Order for purchasing one-time credit top-ups.
 */
export async function createRazorpayOrder(
  userId: string,
  creditsAmount: number
): Promise<{ id: string; amount: number; key: string } | null> {
  const rzp = getRazorpayClient()
  const priceMap: Record<number, number> = {
    100: 150, // 100 credits for ₹150 INR
    500: 600, // 500 credits for ₹600 INR
    1000: 1000 // 1000 credits for ₹1000 INR
  }
  const amount = priceMap[creditsAmount] || creditsAmount * 1.5 // default fallback in INR

  try {
    const order = await rzp.orders.create({
      amount: amount * 100, // in paise
      currency: 'INR',
      receipt: `receipt_${userId}_${Date.now()}`,
      notes: {
        userId,
        credits: String(creditsAmount)
      }
    })

    return {
      id: order.id,
      amount:
        typeof order.amount === 'string'
          ? parseInt(order.amount, 10)
          : order.amount,
      key: process.env.RAZORPAY_KEY_ID || 'rzp_test_placeholder'
    }
  } catch (error) {
    console.error('[Billing] Error creating Razorpay order:', error)
    return null
  }
}

/**
 * Creates a Razorpay Subscription for the Pro recurring billing plan.
 */
export async function createRazorpaySubscription(
  userId: string,
  planId: string
): Promise<{ id: string; key: string } | null> {
  const rzp = getRazorpayClient()
  try {
    const subscription = await rzp.subscriptions.create({
      plan_id: planId,
      customer_notify: 1,
      total_count: 12, // 12 billing cycles (monthly)
      notes: {
        userId
      }
    })

    return {
      id: subscription.id,
      key: process.env.RAZORPAY_KEY_ID || 'rzp_test_placeholder'
    }
  } catch (error) {
    console.error('[Billing] Error creating Razorpay subscription:', error)
    return null
  }
}

/**
 * Local simulation only: directly credits the user or upgrades subscription.
 * Only allowed if RAZORPAY_KEY_ID is missing or equal to 'rzp_test_placeholder'.
 */
export async function simulateSuccessfulPayment(
  userId: string,
  type: 'order' | 'subscription',
  creditsOrPlanId: string
): Promise<boolean> {
  const isMock =
    !process.env.RAZORPAY_KEY_ID ||
    process.env.RAZORPAY_KEY_ID === 'rzp_test_placeholder'
  if (!isMock) {
    throw new Error('Simulation only allowed in development/local mode.')
  }

  if (type === 'order') {
    const credits = parseInt(creditsOrPlanId, 10) || 100
    await addUserCredits(userId, credits)
    return true
  } else {
    // subscription
    await updateUserSubscription(userId, {
      razorpaySubscriptionId: `sub_sim_${Math.random()
        .toString(36)
        .substring(7)}`,
      status: 'active',
      planId: creditsOrPlanId,
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    })
    return true
  }
}


