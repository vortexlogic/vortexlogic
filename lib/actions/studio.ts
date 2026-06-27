'use server'

import { and, desc, eq, inArray } from 'drizzle-orm'

import { chats, messages, parts } from '@/lib/db/schema'
import { withRLS } from '@/lib/db/with-rls'

export interface GeneratedAsset {
  id: string
  type: 'image' | 'video' | 'music'
  url: string
  thumbnail?: string
  prompt: string
  aspectRatio?: string
  style?: string
  duration?: number
  title?: string
  genre?: string
  cover?: string
  provider?: string
  createdAt: Date
  chatId: string
}

/**
 * Retrieves the complete set of successfully generated media assets for a user.
 */
export async function getUserGeneratedAssets(
  userId: string
): Promise<GeneratedAsset[]> {
  return withRLS(userId, async tx => {
    const dbResults = await tx
      .select({
        partId: parts.id,
        partType: parts.type,
        toolState: parts.tool_state,
        toolDynamicName: parts.tool_dynamic_name,
        toolDynamicOutput: parts.tool_dynamic_output,
        createdAt: parts.createdAt,
        chatId: messages.chatId
      })
      .from(parts)
      .innerJoin(messages, eq(messages.id, parts.messageId))
      .innerJoin(chats, eq(chats.id, messages.chatId))
      .where(
        and(
          eq(chats.userId, userId),
          eq(parts.tool_state, 'output-available'),
          eq(parts.type, 'tool-dynamic'),
          inArray(parts.tool_dynamic_name, [
            'generateImage',
            'generateVideo',
            'generateMusic'
          ])
        )
      )
      .orderBy(desc(parts.createdAt))

    return dbResults
      .map(row => {
        const output = row.toolDynamicOutput || {}
        const rawType = row.toolDynamicName || ''
        const cleanType =
          rawType === 'generateImage'
            ? 'image'
            : rawType === 'generateVideo'
              ? 'video'
              : 'music'

        return {
          id: row.partId,
          type: cleanType as 'image' | 'video' | 'music',
          url: output.url || '',
          thumbnail: output.thumbnail || undefined,
          prompt: output.prompt || '',
          aspectRatio: output.aspectRatio || undefined,
          style: output.style || undefined,
          duration: output.duration || undefined,
          title: output.title || undefined,
          genre: output.genre || undefined,
          cover: output.cover || undefined,
          provider: output.provider || undefined,
          createdAt: row.createdAt,
          chatId: row.chatId
        }
      })
      .filter(asset => asset.url)
  })
}
