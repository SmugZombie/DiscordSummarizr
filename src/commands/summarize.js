import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { parseRange } from '../util/parse.js';
import { fetchMessagesForRange, fetchActiveThreads } from '../util/fetchMessages.js';
import { formatTranscript, chunkText } from '../util/format.js';
import { getRedis } from '../util/redis.js';
import { bedrockSummarize } from '../summarizers/bedrock.js';

const CACHE_TTL_SECONDS = parseInt(process.env.CACHE_TTL_SECONDS || '300', 10);
const MAX_FETCH_MESSAGES = parseInt(process.env.MAX_FETCH_MESSAGES || '400', 10);
const CHUNK_MAX_CHARS = parseInt(process.env.CHUNK_MAX_CHARS || '12000', 10);

function cacheKeyFor({ guildId, channelId, rangeKey, userId, includeThreads, threadId }) {
  // include userId for since-me because result depends on requester
  const u = userId ? `u:${userId}` : 'u:-';
  const t = threadId ? `t:${threadId}` : 't:-';
  const th = includeThreads ? 'threads:1' : 'threads:0';
  return `dsb:v1:g:${guildId}:c:${channelId}:${t}:${rangeKey}:${u}:${th}`;
}

async function summarizeWithBedrock(transcript, metaLabel) {
  const prompt = [
    `You are summarizing a Discord conversation. Be concise and accurate.`,
    `Do NOT invent details. If unsure, say you are unsure.`,
    ``,
    `Return in Markdown with these sections:`,
    `## Summary`,
    `- 5-10 bullets`,
    ``,
    `## Decisions / Actions`,
    `- action items with owners if obvious`,
    ``,
    `## Links / Artifacts`,
    `- list any URLs mentioned`,
    ``,
    `## Open Questions`,
    `- unanswered questions or follow-ups`,
    ``,
    `Context: ${metaLabel}`,
    ``,
    transcript
  ].join('\n');

  const chunks = chunkText(prompt, CHUNK_MAX_CHARS);
  if (chunks.length === 1) {
    return await bedrockSummarize(chunks[0]);
  }

  const partials = [];
  for (let i = 0; i < chunks.length; i++) {
    const part = await bedrockSummarize(
      `PARTIAL SUMMARY TASK (${i + 1}/${chunks.length}):\n\n${chunks[i]}`
    );
    partials.push(part);
  }

  return await bedrockSummarize([
    `Combine the partial summaries into one final answer.`,
    `Keep the same section headings.`,
    ``,
    partials.map((p, i) => `### Partial ${i + 1}\n${p}`).join('\n\n')
  ].join('\n'));
}

export default {
  data: new SlashCommandBuilder()
    .setName('summarize')
    .setDescription('Summarize recent messages in this channel (optionally include active threads).')
    .addStringOption(opt =>
      opt.setName('range')
        .setDescription('Examples: 2h, 8h, 30 messages, since-me')
        .setRequired(true)
    )
    .addBooleanOption(opt =>
      opt.setName('include_threads')
        .setDescription('If run in a normal text channel, also summarize active threads.')
        .setRequired(false)
    )
    .addBooleanOption(opt =>
      opt.setName('ephemeral')
        .setDescription('Send only to you (default true).')
        .setRequired(false)
    ),

  async execute(interaction) {
    const rangeStr = interaction.options.getString('range', true);
    const includeThreads = interaction.options.getBoolean('include_threads') ?? false;
    const ephemeral = interaction.options.getBoolean('ephemeral') ?? true;

    await interaction.deferReply({ flags: ephemeral ? MessageFlags.Ephemeral : undefined });

    const channel = interaction.channel;
    if (!channel?.isTextBased?.()) {
      return interaction.editReply('This command only works in text channels/threads.');
    }

    const range = parseRange(rangeStr);
    if (!range.ok) {
      return interaction.editReply(`❌ ${range.error}\nTry: \`2h\`, \`8h\`, \`30 messages\`, \`since-me\``);
    }

    const redis = await getRedis();

    // Summarize "current context" first (could be a thread or a channel)
    const isThread = Boolean(channel.isThread?.());
    const guildId = interaction.guildId ?? 'noguild';
    const baseChannelId = channel.id;

    const userIdForCache = range.value.type === 'since_me' ? interaction.user.id : null;

    const key = cacheKeyFor({
      guildId,
      channelId: baseChannelId,
      threadId: isThread ? baseChannelId : null,
      rangeKey: range.value.key,
      userId: userIdForCache,
      includeThreads: false
    });

    const cached = await redis.get(key);
    if (cached) {
      // If cached and threads requested, we still have to do thread section; keep simple: only cache per-target.
      if (!includeThreads || isThread) return interaction.editReply(cached);
    }

    const { messages, meta } = await fetchMessagesForRange({
      channel,
      range: range.value,
      requesterUserId: interaction.user.id,
      maxMessages: MAX_FETCH_MESSAGES
    });

    if (!messages.length) {
      return interaction.editReply('No messages found for that range.');
    }

    const transcript = formatTranscript(messages);
    const mainSummary = await summarizeWithBedrock(transcript, meta.label);

    const header = `🧾 **Summary** (${meta.label}) • ${messages.length} messages`;
    const mainOut = `${header}\n\n${mainSummary}`.slice(0, 1900);

    // Cache the per-target summary
    await redis.set(key, mainOut, 'EX', CACHE_TTL_SECONDS);

    // If invoked inside a thread OR includeThreads is false, return main
    if (isThread || !includeThreads) {
      return interaction.editReply(mainOut);
    }

    // Include active threads (only meaningful from a normal channel)
    const threads = await fetchActiveThreads(channel);
    if (!threads.length) {
      return interaction.editReply(`${mainOut}\n\n_(No active threads found.)_`.slice(0, 1900));
    }

    // Summarize each thread (cached individually)
    const threadSummaries = [];
    for (const th of threads) {
      const thKey = cacheKeyFor({
        guildId,
        channelId: baseChannelId,
        threadId: th.id,
        rangeKey: range.value.key,
        userId: userIdForCache,
        includeThreads: false
      });

      const thCached = await redis.get(thKey);
      if (thCached) {
        threadSummaries.push(`### 🧵 ${th.name}\n${thCached.replace(/^🧾 \*\*Summary\*\*.*\n\n/, '')}`);
        continue;
      }

      const thRes = await fetchMessagesForRange({
        channel: th,
        range: range.value,
        requesterUserId: interaction.user.id,
        maxMessages: MAX_FETCH_MESSAGES
      });

      if (!thRes.messages.length) continue;

      const thTranscript = formatTranscript(thRes.messages);
      const thSummary = await summarizeWithBedrock(thTranscript, `Thread "${th.name}" — ${thRes.meta.label}`);

      const thOut = `🧾 **Summary** (${thRes.meta.label}) • ${thRes.messages.length} messages\n\n${thSummary}`.slice(0, 1900);
      await redis.set(thKey, thOut, 'EX', CACHE_TTL_SECONDS);

      threadSummaries.push(`### 🧵 ${th.name}\n${thSummary}`.slice(0, 1800));
    }

    let combined = [
      mainOut,
      '',
      '---',
      '',
      `## Threads (${threads.length} active)`,
      '',
      ...threadSummaries
    ].join('\n');

    // If too long for a single message, truncate politely.
    if (combined.length > 1900) {
      combined = combined.slice(0, 1850) + '\n\n_(Truncated to fit Discord message limits.)_';
    }

    return interaction.editReply(combined);
  }
};
