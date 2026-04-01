# Image Avatar Discord Bot

Minimal Discord bot that uses images stored in the `bot image/` folder to send images and optionally update the bot avatar.

Prerequisites
- Node.js 18+ installed
- A Discord bot token (set as `DISCORD_TOKEN` environment variable)
- If you want the bot to read message content, enable the `Message Content Intent` in the Discord Developer Portal for your bot.

Install

```bash
npm install
```

Run

```bash
# set token in environment (PowerShell example)
$env:DISCORD_TOKEN = "YOUR_TOKEN_HERE"
# optional: set to 1 to set avatar from first image on startup
$env:SET_AVATAR_ON_START = "1"

npm start
```

Commands (message-based, prefix `!`)
- `!listavatars` — list available images in `bot image/`
- `!sendimage <index>` — send the image with the specified index to the channel
- `!setavatar <index>` — set the bot's avatar to the specified image (be mindful of Discord rate limits)
- `!cycle start [ms]` — start cycling avatar every `[ms]` milliseconds (default 600000 ms)
- `!cycle stop` — stop cycling

Notes
- The bot reads files from the workspace folder `bot image/`. Keep images there (jpg/png/gif).
- Changing a bot avatar is rate-limited by Discord. Use `!setavatar` sparingly.
