import pLimit from 'p-limit';

export async function fetchMessagesForRange({ channel, range, requesterUserId, maxMessages }) {
  const limit = pLimit(1);

  const collected = [];
  let beforeId = undefined;

  const now = Date.now();
  const sinceTs = range.type === 'since_time' ? (now - range.ms) : null;

  let stop = false;
  let label = '';

  if (range.type === 'last_n') label = `last ${range.n} messages`;
  if (range.type === 'since_time') {
    const hours = Math.round(range.ms / 3_600_000 * 10) / 10;
    label = hours >= 24 ? `last ${Math.round(hours / 24)}d` : `last ${hours}h`;
  }
  if (range.type === 'since_me') label = `since you last posted`;

  // Debug logging
  if (range.type === 'since_time') {
    console.log(`[fetchMessages] Fetching messages since ${new Date(sinceTs).toISOString()} (${range.ms}ms ago, ${label})`);
  }

  async function fetchPage() {
    // Fetch with cache to ensure embeds are included
    const page = await channel.messages.fetch({ limit: 100, before: beforeId, cache: true }).catch(() => null);
    if (!page) return null;
    const arr = Array.from(page.values());
    if (!arr.length) return [];
    beforeId = arr[arr.length - 1].id; // oldest in this page
    return arr;
  }

  let pagesFetched = 0;
  let messagesSkippedNoContent = 0;
  let sampleSkipped = null; // Store a sample skipped message for debugging
  
  while (!stop && collected.length < maxMessages) {
    const page = await limit(fetchPage);
    if (!page || page.length === 0) break;
    pagesFetched++;

    for (const msg of page) {
      // Check time range BEFORE filtering content (for since_time type)
      if (range.type === 'since_time') {
        if (msg.createdTimestamp < sinceTs) {
          stop = true;
          break; // Stop when we hit messages older than the range
        }
      }

      // Fetch partial messages to get full content
      if (msg.partial) {
        try {
          await msg.fetch();
        } catch (err) {
          // If fetch fails, continue with partial message
          console.log(`[fetchMessages] Warning: Could not fetch partial message ${msg.id}:`, err.message);
        }
      }
      
      // Include messages with text, attachments, or embeds
      // Try multiple content properties in case one is populated
      const content = msg.content || msg.cleanContent || msg.systemContent || '';
      const hasText = Boolean(content && content.trim().length);
      const hasAttachments = msg.attachments?.size > 0;
      // Check embeds - they might be a Collection or array
      const embedsSize = msg.embeds?.size ?? msg.embeds?.length ?? 0;
      const hasEmbeds = embedsSize > 0;
      
      // Debug: log first few messages to see their structure
      if (pagesFetched === 1 && collected.length < 3 && messagesSkippedNoContent < 3) {
        // Try to get content from different possible properties
        const rawContent = msg.content;
        const systemContent = msg.systemContent;
        const cleanContent = msg.cleanContent;
        
        console.log(`[fetchMessages] Debug message ${msg.id}:`, {
          content: rawContent ? `"${rawContent.substring(0, 50)}..."` : '(empty)',
          contentLength: rawContent?.length ?? 0,
          systemContent: systemContent || '(none)',
          cleanContent: cleanContent ? `"${cleanContent.substring(0, 50)}..."` : '(none)',
          attachmentsSize: msg.attachments?.size ?? 0,
          embedsSize: embedsSize,
          embedsType: typeof msg.embeds,
          embedsIsCollection: msg.embeds?.constructor?.name,
          partial: msg.partial,
          hasText,
          hasAttachments,
          hasEmbeds,
          // Check if message is partial and needs fetching
          needsFetch: msg.partial
        });
        
        // If message is partial, try to fetch it
        if (msg.partial) {
          try {
            await msg.fetch();
            console.log(`[fetchMessages] Fetched partial message ${msg.id}, content length: ${msg.content?.length ?? 0}`);
          } catch (err) {
            console.log(`[fetchMessages] Failed to fetch partial message ${msg.id}:`, err.message);
          }
        }
      }
      
      if (!hasText && !hasAttachments && !hasEmbeds) {
        messagesSkippedNoContent++;
        // Store first skipped message as sample for debugging
        if (!sampleSkipped) {
          sampleSkipped = {
            id: msg.id,
            author: msg.author?.tag || 'unknown',
            content: msg.content || '(empty)',
            contentLength: msg.content?.length ?? 0,
            hasAttachments: hasAttachments,
            attachmentsSize: msg.attachments?.size ?? 0,
            hasEmbeds: hasEmbeds,
            embedsSize: embedsSize,
            embedsType: typeof msg.embeds,
            timestamp: new Date(msg.createdTimestamp).toISOString()
          };
        }
        continue;
      }

      // Add message to collection
      collected.push(msg);

      if (range.type === 'last_n' && collected.length >= range.n) {
        stop = true;
        break;
      }

      if (range.type === 'since_me') {
        if (msg.author?.id === requesterUserId) {
          stop = true;
          break;
        }
      }

      if (collected.length >= maxMessages) {
        stop = true;
        break;
      }
    }
  }

  // collected is newest->older due to backwards pagination; sort oldest->newest
  collected.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  // If since_me, drop everything up to and including the requester's last message
  if (range.type === 'since_me') {
    const idx = collected.map(m => m.author?.id).lastIndexOf(requesterUserId);
    if (idx >= 0) collected.splice(0, idx + 1);
  }

  // Debug logging
  console.log(`[fetchMessages] Fetched ${pagesFetched} pages, collected ${collected.length} messages (skipped ${messagesSkippedNoContent} with no content)`);
  if (sampleSkipped && messagesSkippedNoContent > 0) {
    console.log(`[fetchMessages] Sample skipped message: ${JSON.stringify(sampleSkipped)}`);
  }
  if (collected.length > 0) {
    const oldest = new Date(collected[0].createdTimestamp).toISOString();
    const newest = new Date(collected[collected.length - 1].createdTimestamp).toISOString();
    console.log(`[fetchMessages] Message range: ${oldest} to ${newest}`);
  } else if (messagesSkippedNoContent > 0) {
    console.log(`[fetchMessages] WARNING: Found ${messagesSkippedNoContent} messages but all were skipped (no text, attachments, or embeds)`);
  }

  return {
    messages: collected,
    meta: { label }
  };
}

export async function fetchActiveThreads(textChannel) {
  // Only for guild text channels. If thread already, return empty.
  if (!textChannel?.threads?.fetchActive) return [];
  const res = await textChannel.threads.fetchActive().catch(() => null);
  if (!res) return [];
  return Array.from(res.threads.values());
}
