import { PutObjectCommand } from '@aws-sdk/client-s3'
import { randomUUID } from 'crypto'

import {
  getR2Client,
  isObjectStorageConfigured,
  R2_BUCKET_NAME,
  R2_PUBLIC_URL
} from './r2-client'

// Helper to determine file extension from Content-Type
function getExtensionFromContentType(contentType: string): string {
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg'
  }
  return map[contentType.toLowerCase()] || 'bin'
}

/**
 * Downloads a file from a remote URL and uploads it to Cloudflare R2 / S3 storage.
 */
export async function uploadUrlToR2(
  url: string,
  userId: string,
  chatId: string,
  prefix = 'generations'
): Promise<string> {
  if (!isObjectStorageConfigured()) {
    return url
  }

  // Skip if it's already stored on our R2 bucket
  const publicUrlRoot = R2_PUBLIC_URL.replace(/\/+$/, '')
  if (url.startsWith(publicUrlRoot)) {
    return url
  }

  try {
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`Failed to fetch URL: ${response.statusText}`)
    }

    const contentType =
      response.headers.get('content-type') || 'application/octet-stream'
    const extension = getExtensionFromContentType(contentType)
    const arrayBuffer = await response.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    const key = `${userId}/${prefix}/${chatId}/${Date.now()}-${randomUUID()}.${extension}`
    const r2Client = getR2Client()

    await r2Client.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable'
      })
    )

    return `${publicUrlRoot}/${key}`
  } catch (error) {
    console.error(`[Storage] Error uploading URL to R2 (${url}):`, error)
    return url // Return original URL as a fallback if the transfer fails
  }
}

/**
 * Iterates through message parts, identifies generated media URLs,
 * and replaces temporary third-party CDN URLs with permanent R2 URLs.
 */
export async function persistMessageMedia(
  message: any,
  userId: string,
  chatId: string
): Promise<any> {
  if (!message.parts || !Array.isArray(message.parts)) {
    return message
  }

  if (!isObjectStorageConfigured()) {
    return message
  }

  const updatedParts = await Promise.all(
    message.parts.map(async (part: any) => {
      // 1. Handle tool-result part containing completed media generation
      if (
        part.type === 'tool-result' &&
        part.result &&
        typeof part.result === 'object'
      ) {
        const result = part.result
        if (result.state === 'complete' && typeof result.url === 'string') {
          console.log(`[Storage] Persisting generated media url: ${result.url}`)
          const newUrl = await uploadUrlToR2(
            result.url,
            userId,
            chatId,
            'generations'
          )
          const updatedResult = { ...result, url: newUrl }

          // Sync video/image thumbnail if available
          if (
            typeof result.thumbnail === 'string' &&
            result.thumbnail.trim().length > 0
          ) {
            console.log(
              `[Storage] Persisting media thumbnail url: ${result.thumbnail}`
            )
            const newThumbnail = await uploadUrlToR2(
              result.thumbnail,
              userId,
              chatId,
              'thumbnails'
            )
            updatedResult.thumbnail = newThumbnail
          }

          return { ...part, result: updatedResult }
        }
      }

      // 2. Handle other custom parts (like tool-generateImage output if present)
      if (
        part.type?.startsWith?.('tool-') &&
        part.output &&
        typeof part.output === 'object'
      ) {
        const output = part.output
        if (typeof output.url === 'string') {
          console.log(
            `[Storage] Persisting custom tool output url: ${output.url}`
          )
          const newUrl = await uploadUrlToR2(
            output.url,
            userId,
            chatId,
            'generations'
          )
          const updatedOutput = { ...output, url: newUrl }

          if (
            typeof output.thumbnail === 'string' &&
            output.thumbnail.trim().length > 0
          ) {
            console.log(
              `[Storage] Persisting custom tool output thumbnail: ${output.thumbnail}`
            )
            const newThumbnail = await uploadUrlToR2(
              output.thumbnail,
              userId,
              chatId,
              'thumbnails'
            )
            updatedOutput.thumbnail = newThumbnail
          }

          return { ...part, output: updatedOutput }
        }
      }

      return part
    })
  )

  return { ...message, parts: updatedParts }
}
