import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const s3Mocks = vi.hoisted(() => {
  const send = vi.fn()
  const S3Client = vi.fn(function () {
    return { send }
  })
  class PutObjectCommand {
    input: unknown
    constructor(input: unknown) {
      this.input = input
    }
  }
  return {
    PutObjectCommand,
    S3Client,
    send
  }
})

vi.mock('@aws-sdk/client-s3', () => ({
  PutObjectCommand: s3Mocks.PutObjectCommand,
  S3Client: s3Mocks.S3Client
}))

const originalEnv = {
  R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
  R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
  R2_PUBLIC_URL: process.env.R2_PUBLIC_URL,
  S3_ENDPOINT: process.env.S3_ENDPOINT
}

describe('persist-media', () => {
  beforeEach(() => {
    s3Mocks.send.mockReset()
    s3Mocks.S3Client.mockClear()

    process.env.R2_ACCESS_KEY_ID = 'test-access-key'
    process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key'
    process.env.R2_BUCKET_NAME = 'test-bucket'
    process.env.R2_PUBLIC_URL = 'https://uploads.example.com'
    process.env.S3_ENDPOINT = 'https://r2.example.com'

    global.fetch = vi.fn().mockImplementation((url: string) => {
      let contentType = 'image/png'
      if (url.includes('thumb.jpg')) {
        contentType = 'image/jpeg'
      }
      return Promise.resolve({
        ok: true,
        headers: {
          get: (name: string) => {
            if (name.toLowerCase() === 'content-type') return contentType
            return null
          }
        },
        arrayBuffer: async () => new ArrayBuffer(8)
      } as any)
    })
  })

  afterEach(() => {
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  })

  it('uploads url to r2 successfully when configured', async () => {
    const { uploadUrlToR2 } = await import('../persist-media')
    const resultUrl = await uploadUrlToR2(
      'https://temp-cdn.com/image.png',
      'user-123',
      'chat-456'
    )

    expect(resultUrl).toContain(
      'https://uploads.example.com/user-123/generations/chat-456/'
    )
    expect(resultUrl.endsWith('.png')).toBe(true)
    expect(global.fetch).toHaveBeenCalledWith('https://temp-cdn.com/image.png')
    expect(s3Mocks.send).toHaveBeenCalledTimes(1)
  })

  it('skips uploading when already stored on r2 public cdn', async () => {
    const { uploadUrlToR2 } = await import('../persist-media')
    const resultUrl = await uploadUrlToR2(
      'https://uploads.example.com/user-123/generations/chat-456/file.png',
      'user-123',
      'chat-456'
    )

    expect(resultUrl).toBe(
      'https://uploads.example.com/user-123/generations/chat-456/file.png'
    )
    expect(global.fetch).not.toHaveBeenCalled()
    expect(s3Mocks.send).not.toHaveBeenCalled()
  })

  it('skips uploading when r2 is not configured', async () => {
    delete process.env.R2_ACCESS_KEY_ID
    const { uploadUrlToR2 } = await import('../persist-media')
    const resultUrl = await uploadUrlToR2(
      'https://temp-cdn.com/image.png',
      'user-123',
      'chat-456'
    )

    expect(resultUrl).toBe('https://temp-cdn.com/image.png')
    expect(global.fetch).not.toHaveBeenCalled()
    expect(s3Mocks.send).not.toHaveBeenCalled()
  })

  it('persists tool result media in message parts', async () => {
    const { persistMessageMedia } = await import('../persist-media')

    const message = {
      parts: [
        { type: 'text', text: 'hello' },
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          result: {
            state: 'complete',
            url: 'https://temp-cdn.com/image.png',
            thumbnail: 'https://temp-cdn.com/thumb.jpg',
            provider: 'fal'
          }
        }
      ]
    }

    const updatedMessage = await persistMessageMedia(
      message,
      'user-123',
      'chat-456'
    )
    expect(updatedMessage.parts[0]).toEqual({ type: 'text', text: 'hello' })

    const resultPart = updatedMessage.parts[1]
    expect(resultPart.result.url).toContain(
      'https://uploads.example.com/user-123/generations/chat-456/'
    )
    expect(resultPart.result.thumbnail).toContain(
      'https://uploads.example.com/user-123/thumbnails/chat-456/'
    )
    expect(resultPart.result.url.endsWith('.png')).toBe(true)
    expect(resultPart.result.thumbnail.endsWith('.jpg')).toBe(true)
  })
})
