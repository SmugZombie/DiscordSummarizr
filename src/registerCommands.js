import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import summarizeCommand from './commands/summarize.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;

if (!token) throw new Error('DISCORD_TOKEN is required');
if (!clientId) throw new Error('DISCORD_CLIENT_ID is required');

const rest = new REST({ version: '10' }).setToken(token);

console.log('Registering slash commands...');
await rest.put(
  Routes.applicationCommands(clientId),
  { body: [summarizeCommand.data.toJSON()] }
);
console.log('✅ Commands registered globally (may take a few minutes to appear).');
