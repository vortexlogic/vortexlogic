import { beforeEach, describe, expect, it, vi } from 'vitest'

import { db } from '@/lib/db'

import {
  addUserCredits,
  deductCreditsForTool,
  getUserCredits,
  getUserSubscription
} from '../billing'

vi.mock('@/lib/db')
vi.mock('@/lib/db/with-rls', () => ({
  withRLS: vi.fn((_userId, callback) => callback(db))
}))

describe('Billing Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('getUserCredits returns initial credits if record does not exist', async () => {
    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([])
      })
    })
    const mockInsert = vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ balance: 20 }])
      })
    })

    db.select = mockSelect as any
    db.insert = mockInsert as any

    const balance = await getUserCredits('user-123')
    expect(balance).toBe(20)
    expect(mockSelect).toHaveBeenCalled()
    expect(mockInsert).toHaveBeenCalled()
  })

  it('getUserCredits returns balance if record exists', async () => {
    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ balance: 45 }])
      })
    })

    db.select = mockSelect as any

    const balance = await getUserCredits('user-123')
    expect(balance).toBe(45)
    expect(mockSelect).toHaveBeenCalled()
  })

  it('addUserCredits inserts record if none exists', async () => {
    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([])
      })
    })
    const mockInsert = vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ balance: 50 }])
      })
    })

    db.select = mockSelect as any
    db.insert = mockInsert as any

    const balance = await addUserCredits('user-123', 30)
    expect(balance).toBe(50)
    expect(mockInsert).toHaveBeenCalled()
  })

  it('getUserSubscription returns null when no subscription exists', async () => {
    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([])
        })
      })
    })

    db.select = mockSelect as any

    const sub = await getUserSubscription('user-123')
    expect(sub).toBeNull()
  })

  it('deductCreditsForTool returns true if user has active subscription', async () => {
    const mockSelect = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([{ status: 'active' }])
        })
      })
    })

    db.select = mockSelect as any

    const result = await deductCreditsForTool('user-123', 'generateVideo')
    expect(result).toBe(true)
  })

  it('deductCreditsForTool deducts credits and returns true if user has enough credits and no active sub', async () => {
    let callCount = 0
    const mockSelect = vi.fn().mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        // subscription query
        return {
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([])
            })
          })
        }
      } else {
        // credits query
        return {
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ balance: 10 }])
          })
        }
      }
    })

    const mockUpdate = vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ balance: 5 }])
      })
    })

    db.select = mockSelect as any
    db.update = mockUpdate as any

    const result = await deductCreditsForTool('user-123', 'generateVideo') // costs 5 credits
    expect(result).toBe(true)
    expect(mockUpdate).toHaveBeenCalled()
  })
})
