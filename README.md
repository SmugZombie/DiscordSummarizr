# Discord Summarizer Bot (Bedrock + Redis + Threads) — Containerized

A fully containerized Discord bot that provides a `/summarize` slash command to summarize:
- last `Nh` (e.g. `2h`, `8h`)
- last `N messages` (e.g. `30 messages`)
- `since-me` (since the requester last posted in the channel/thread)

It uses **AWS Bedrock** for summarization and **Redis** for caching.
It can also summarize **active threads** for a channel.

## Prereqs
- Docker + Docker Compose
- A Discord App + Bot created in the Discord Developer Portal

## Discord setup
1. Create an application, add a bot, copy the Bot Token.
2. Copy the Application (Client) ID.
3. Invite the bot to your server with scopes:
   - `bot`
   - `applications.commands`
4. Bot permissions needed (at minimum):
   - Read Message History
   - Send Messages
   - View Channels

## Configure
```bash
cp .env.example .env
# edit .env and set DISCORD_TOKEN, DISCORD_CLIENT_ID, AWS_REGION, BEDROCK_MODEL_ID
```

### AWS credentials
The container needs AWS credentials that can call Bedrock `InvokeModel`.
Options:
- set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (and optional `AWS_SESSION_TOKEN`) in `.env`
- or run on an environment with an attached role (ECS/EC2/IRSA/etc.)

## Register the slash command (one-time)
```bash
docker compose run --rm bot npm run register
```

Commands are registered globally; it may take a few minutes to appear.

## Run
```bash
docker compose up -d
docker logs -f discord-summarizer-bot
```

## Usage
In Discord, in a channel or thread:

- Summarize last 2 hours:
  `/summarize range:2h`
- Summarize last 30 messages:
  `/summarize range:"30 messages"`
- Summarize since you last posted:
  `/summarize range:since-me`

### Include threads
From a normal text channel, you can include active threads:
`/summarize range:2h include_threads:true`

That returns:
- a channel summary
- followed by summaries of each active thread (cached individually)

## Notes
- Default replies are **ephemeral** (only you see them).
- Cache TTL defaults to 300 seconds. Adjust `CACHE_TTL_SECONDS`.
- Fetch cap defaults to 400 messages per target; adjust `MAX_FETCH_MESSAGES`.
