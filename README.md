# hurrynow-bot

A Telegram bot that finds discounted offers in online stores across Arab countries. The user picks a country, and the bot shows offers from that country's stores. It is written in TypeScript and runs as a single Supabase Edge Function (Deno).

## What it does

- Country picker: users choose an Arab country and can change it at any time.
- Search: type a product name and get the best offer as an image card, plus three similar offers. Only discounts of 20% or more are shown.
- Automatic offer feed: new offers above the discount threshold are posted one per message with a product image, and an offer is not repeated for 3 days.
- Daily post: a "best offers today" summary rendered as an image, sent once a day at 22:00 local time.
- Price alerts: users subscribe to a search and get a message when a matching offer appears.
- Store campaigns: banners for store sales events can be pushed to subscribed users, with an opt-out.
- Moderation: a basic profanity filter with 24 hour bans. The owner is never banned.
- Offer cards are rendered from SVG to PNG with `@resvg/resvg-wasm`.

## Commands

| Command | Purpose |
| --- | --- |
| `/start` | Welcome message and country menu |
| `/help` | Usage help |
| `/country` | Change country |
| `/stores` | List stores for the current country |
| `/campaigns` | Turn store campaign messages on or off |
| `/mywatch` | List your price alerts |
| `/unwatch` | Remove a price alert |

Any other text is treated as a product search.

## Setup

1. Create a Supabase project and run `schema.sql` in the SQL editor. It creates the 11 tables the bot uses (`bot_users`, `bot_country`, `watches`, `feed_seen`, `daily_post`, `daily_seen`, `campaigns_seen`, `campaign_optout`, `deals_snapshot`, `store_cache`, `store_logo`), their keys and indexes, and turns on row level security. The function uses the service role key, so no policies are needed.
2. Create a bot with @BotFather and copy the token.
3. Set the variables listed in `.env.example` as function secrets: `supabase secrets set TELEGRAM_TOKEN_3=... OWNER_ID=... DEAL_INGEST_KEY=... DEAL_WARM_KEY=...` (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase inside Edge Functions). `OWNER_ID` is your own Telegram numeric user id.
4. Put `index.ts` at `supabase/functions/deal-bot/index.ts` and deploy: `supabase functions deploy deal-bot --no-verify-jwt`
5. Point Telegram at the function: `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<project-ref>.supabase.co/functions/v1/deal-bot`
6. Schedule a call with the `x-warm` header (value of `DEAL_WARM_KEY`) every hour to refresh store data and post offers.

## Run locally

```bash
cp .env.example .env   # fill in your own values
supabase start         # then run schema.sql against the local database
supabase functions serve deal-bot --env-file .env --no-verify-jwt
```

Then expose the local port with a tunnel and set the Telegram webhook to that URL. Use your own bot token and your own Telegram user id for `OWNER_ID`.

## Notes

- Some store sites block requests from serverless hosts. Those stores are listed by name only, with a link to the store.
- Store logos are fetched at runtime from each store's public site and cached. Embedded logo images were removed from this public copy, so cards fall back to text labels until you add your own logo data.
- No credentials are stored in this repository. All secrets come from environment variables.
