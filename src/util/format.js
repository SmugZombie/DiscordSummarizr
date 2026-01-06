export function formatTranscript(messages) {
  const lines = [];
  for (const m of messages) {
    const ts = new Date(m.createdTimestamp).toISOString();
    const author = m.author?.username ?? 'unknown';
    let content = (m.content ?? '').replace(/\s+/g, ' ').trim();

    // Add embed information
    const embedParts = [];
    if (m.embeds?.length) {
      for (const embed of m.embeds) {
        const parts = [];
        if (embed.title) parts.push(`Title: ${embed.title}`);
        if (embed.description) parts.push(`Description: ${embed.description}`);
        if (embed.url) parts.push(`URL: ${embed.url}`);
        if (embed.footer?.text) parts.push(`Footer: ${embed.footer.text}`);
        if (embed.author?.name) parts.push(`Author: ${embed.author.name}`);
        if (parts.length) {
          embedParts.push(`[embed] ${parts.join(' | ')}`);
        }
      }
    }
    if (embedParts.length) {
      content = content ? `${content}\n${embedParts.join('\n')}` : embedParts.join('\n');
    }

    // Add attachments
    const atts = [];
    if (m.attachments?.size) {
      for (const a of m.attachments.values()) {
        atts.push(`${a.name ?? 'attachment'} (${a.url})`);
      }
    }
    if (atts.length) content = `${content}\n[attachments] ${atts.join(' | ')}`.trim();

    // If still no content, use a placeholder
    if (!content.trim()) {
      content = '[message with no text content]';
    }

    if (content.length > 1500) content = content.slice(0, 1500) + '…';

    lines.push(`[${ts}] ${author}: ${content}`);
  }
  return lines.join('\n');
}

export function chunkText(text, maxLen) {
  if (text.length <= maxLen) return [text];

  const chunks = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + maxLen, text.length);

    // Prefer breaking on newline
    const nl = text.lastIndexOf('\n', end);
    if (nl > start + 2000) end = nl;

    chunks.push(text.slice(start, end));
    start = end;
  }

  return chunks;
}
