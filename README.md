# Finders

A photo scavenger hunt for one to eight players with a local Node server or a Vercel deployment. Requires Node.js 24. No install or API keys needed.

Run `npm start` here, then open http://localhost:3177. Set PORT to change the port. Keep the process running during the game. Stop it with Ctrl+C.

## Play together

1. Host a game. Choose a setting, prompt style, number of rounds and timer. Use Anywhere when people are in different settings.
2. Copy the invite link and share it with friends on the same Wi-Fi. When hosting from localhost, the game suggests a private network address. If the computer has multiple network adapters, check the address against the Wi-Fi IPv4 address in ipconfig. Guest networks and firewalls can block access.
3. Everyone joins before the first round. Submit a photo before time runs out. Tap photos to enlarge them. The host advances between rounds. Refresh in the same tab to reconnect. Use Leave to transfer hosting before closing the tab.

Solo earns one point per submission. In pairs the first submission scores. Larger groups have 30 seconds to vote anonymously, one point per vote. A sole entry earns one point. Players judge whether photos match. There is no automated verification.

## Local privacy and limits

Use nicknames and photograph objects only. The browser scales images down and re-encodes them as JPEG. Room members see entries. The server keeps photos in memory for the current round, clearing them when advancing or ending the game. Rooms expire after an hour without activity. A server restart clears all games.

This prototype serves HTTP on local network interfaces. Use a trusted network. Do not expose it directly to the public internet. Room codes are invitations, not strong authentication. There is no public matchmaking or moderation. Closing a tab without leaving can strand a host until they reconnect or the group creates another room.

## Vercel hosting

Use the Other preset with public as the static output directory and Node 24. The /api endpoint rewrites to api/game.mjs. Connect a dedicated Upstash Redis database via Vercel Marketplace before deploying. The function expects KV_REST_API_URL and KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN. Keep these server-side. Never commit an environment file.

The hosted game uses the same rules as local play. Players can join over the internet. Room state expires after an hour without a game change. Photos are separate from room metadata, deleted on round change or departure, and have an independent 3,700-second expiration. The hosted service limits each encoded photo to 480,000 characters. Share codes only with friends. This prototype has no account verification, automated moderation or anti-abuse protections for broad public matchmaking.

## Checks

Run `npm test` for server integration tests. The frontend is plain JavaScript and CSS. Fredoka and DM Sans are bundled under their respective OFL licenses in public.

