# Finders

A photo scavenger hunt for one to eight players on a trusted local network. Requires Node.js 24. No install or API keys needed.

Run `npm start` here, then open http://localhost:3177. Set PORT to change the port. Keep the process running during the game. Stop it with Ctrl+C.

## Play together

1. Host a game. Choose a setting, prompt style, number of rounds and timer. Use Anywhere when people are in different settings.
2. Copy the invite link and share it with friends on the same Wi-Fi. When hosting from localhost, the game suggests a private network address. If the computer has multiple network adapters, check the address against the Wi-Fi IPv4 address in ipconfig. Guest networks and firewalls can block access.
3. Everyone joins before the first round. Submit a photo before time runs out. Tap photos to enlarge them. The host advances between rounds. Refresh in the same tab to reconnect. Use Leave to transfer hosting before closing the tab.

Solo earns one point per submission. In pairs the first submission scores. Larger groups have 30 seconds to vote anonymously, one point per vote. A sole entry earns one point. Players judge whether photos match. There is no automated verification.

## Privacy and limits

Use nicknames and photograph objects only. The browser scales images down and re-encodes them as JPEG. Room members see entries. The server keeps photos in memory for the current round, clearing them when advancing or ending the game. Rooms expire after an hour without activity. A server restart clears all games.

This prototype serves HTTP on local network interfaces. Use a trusted network. Do not expose it directly to the public internet. Room codes are invitations, not strong authentication. There is no public matchmaking or moderation. Closing a tab without leaving can strand a host until they reconnect or the group creates another room.

## Checks

Run `npm test` for server integration tests. The frontend is plain JavaScript and CSS. Fredoka and DM Sans are bundled under their respective OFL licenses in public.

