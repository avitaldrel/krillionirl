# Search and answer guides

Research checked January 1, 2027. Exa and web results surfaced multiplayer, private rooms, 1v1, Unlimited, scoring and playing with friends. These are qualitative topics. No keyword volume or Search Console performance data was available in this review. Room recovery, prompts and scoring examples come from this game's rules.

[Krillion](https://krillion.io/) links to [Puffer Party](https://krillion.io/party) even though a section of the [developer FAQ](https://krillion.io/faq) still talks about plans. Prefer the live mode for availability. Recheck these links before changing claims. Keep the independent photo game distinct from the official category game.

[Google's guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) favors useful original content over pages for each phrasing. [OpenAI's crawler documentation](https://developers.openai.com/api/docs/bots) distinguishes OAI-SearchBot from training. The wildcard robots rule already allows search crawlers. No special AI file is required. Search visibility and citations are never guaranteed.

Edit [guide data](../guides/content.mjs), run `npm run guides`, then `npm test`. Commit the generated HTML, JSON and XML with the source. Add a link in [How to play](../public/how-to-play.html) for a new topic. Keep section IDs stable. Cloudflare serves the files directly without database calls or player data. Leave canonical and og:url off the game itself to preserve room invitations.

After an approved release, run `node checks/site.mjs`, verify the sitemap in Search Console, inspect the multiplayer and friends URLs, and check that Cloudflare allows verified search crawlers. Compare 28-day impressions, clicks and queries by landing page. Use real questions to improve answers before adding URLs.
