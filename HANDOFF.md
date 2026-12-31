# Finders handoff · December 31, 2026

Avi paused development and deployment for sign-in and progress recording. Resume the deployment in a later session.

## Verified work

- The private [GitHub repository](https://github.com/avitaldrel/finders) has the game on main through commit `0652846`. The preceding commit `1ea6712` contains the UI revisions from three Claude reviews.
- Local Chrome tests completed solo, two-player races and three-player voting. Tests used sample image uploads and simulated phone dimensions. Physical phone cameras remain untested.
- Five automated tests passed. The hosted concurrency test used simulated storage. A live Redis database and Vercel deployment have yet to be verified.

## Deployment status

Vercel CLI sign-in succeeded on December 31, 2026. A separate `vercel whoami` check returned `avitaldrel`. This checkout has no linked Vercel project. No deployed URL or provisioned database has been confirmed.

## Resume here

1. Check `vercel whoami` and the intended team. Look for an existing Finders project before creating one. Keep the private GitHub repository and use the default Vercel domain initially.
2. Follow the [hosting notes](README.md#vercel-hosting) to connect dedicated Redis storage. Confirm the plan and any new provider permissions before proceeding. Keep credentials out of the repository.
3. Run `npm test`, deploy a preview and test remote joins, simultaneous photo submissions, anonymous voting, final scores and photo removal. Check a real phone camera and a second network.
4. Once verified, deploy to production, test the public URL and record it here.
