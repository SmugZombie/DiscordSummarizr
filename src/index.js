import 'dotenv/config';
import { Client, GatewayIntentBits, Events, Collection } from 'discord.js';
import summarizeCommand from './commands/summarize.js';

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('DISCORD_TOKEN is required');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    // IMPORTANT: MessageContent intent MUST be enabled in Discord Developer Portal!
    // Steps:
    // 1. Go to https://discord.com/developers/applications
    // 2. Select your bot application
    // 3. Go to "Bot" section
    // 4. Under "Privileged Gateway Intents", enable "MESSAGE CONTENT INTENT"
    // 5. Save changes
    // 6. Rebuild the bot: docker compose up -d --build bot
    GatewayIntentBits.MessageContent,
  ],
});

client.commands = new Collection();
client.commands.set(summarizeCommand.data.name, summarizeCommand);

client.once(Events.ClientReady, () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const cmd = client.commands.get(interaction.commandName);
  if (!cmd) return;

  try {
    await cmd.execute(interaction);
  } catch (err) {
    console.error('Command error:', err);
    const msg = '⚠️ Something went wrong while summarizing.';
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content: msg, ephemeral: true }).catch(() => {});
    } else {
      await interaction.reply({ content: msg, ephemeral: true }).catch(() => {});
    }
  }
});

await client.login(token);
