# DiscordBot

A multi-purpose Discord bot built with discord.js v14.

## Features
Slash commands grouped by category in `commands/`: Admin, Fun, Games, General, Leveling (XP), Profiles and Welcome. A small web dashboard lives in `dashboard/`.

## Stack
Node.js, discord.js, MongoDB (mongoose), canvacord and @napi-rs/canvas for image cards, express for the dashboard.

## Setup
1. `npm install`
2. Copy your secrets into a `.env` file (bot token, MongoDB URI, client ID). Never commit it.
3. Register slash commands: `npm run deploy-commands`
4. Start the bot: `node .`

## Navidrome playback

Set these in the bot's ignored `.env` file and restart the bot:

```dotenv
NAVIDROME_URL=http://127.0.0.1:4533
NAVIDROME_USERNAME=discord-bot
NAVIDROME_PASSWORD=your-dedicated-account-password
```

Use the Navidrome address reachable from the bot. The example assumes both run on the same host and Navidrome listens on port 4533. Give the dedicated Navidrome user access to the music library and make sure FFmpeg is available on the bot host.

Run `.play <song or artist>` while in voice to play the first match. Register the updated slash commands to use `/play query:<song or artist>`. Omitting the query plays the bundled sample. If the bot is already connected to voice in your server, join its channel.

Browse the library with `.songs` or filter by title or artist with `.songs <query>`. Use the Previous and Next buttons to browse 10 songs at a time. The slash command is `/songs` with an optional `query` field.

Set `RADIO_VOICE_CHANNEL_ID` in `.env` to enable shuffle in one voice channel. The bot stays connected, starts playback when a person joins, and stops streaming when the last person leaves. In that channel, `.play <song or artist>` queues a request ahead of shuffled tracks. The queue clears when the channel empties. Radio mode takes over the automatic voice join on startup.

The authenticated dashboard's Music tab shows the current track, listeners, and requests. Use it to search Navidrome, queue a song, pause or resume, and skip. Requests can be queued while someone is in the radio channel.

## Production
Runs 24/7 on an Android phone under Termux with `pm2`. Pushing to `main` auto-deploys via a watcher script. Commands and details are in [SERVER_OPS.md](SERVER_OPS.md).
