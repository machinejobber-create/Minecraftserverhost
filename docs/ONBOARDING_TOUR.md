# Dashboard onboarding tour

The dashboard loads the tour content for the environment the server is actually running.

## Environment selection

- `demo.treehost.online` always uses `public/data/onboarding-tour-preview.json` (the public preview and simulated server).
- When `/api/site` reports `testSite` or `staging`, the dashboard uses `public/data/onboarding-tour-testers.json`.
- When both flags are off, the dashboard uses `public/data/onboarding-tour.json` (live).
- If the site-config request fails, the hostname is used only as a fallback: the testers hostname gets the tester tour; other hosts get live.

This means switching the existing staging setting off changes the tour to live on the next dashboard load. The tester PC is identified by the server's existing `testSite` flag; it does not need a separate dashboard codebase.

Tour completion is stored separately for preview, testers, and live, so completing one version does not suppress another after an environment switch.

## Tour content and voice

Each JSON step supports:

- `title`, `body`: on-screen copy.
- `target`: CSS selector to spotlight.
- `narration`: browser speech-synthesis fallback.
- `audio`: optional pre-generated MP3 URL.
- `link`: optional link shown in the step.

The three voice sets are mapped as follows:

- Preview: `Demo Tour Version`
- Testers: `Testers Tour Version`
- Live: `Live Tour Version`

The MP3s are tracked with Git LFS. The JSON uses GitHub's media host for the actual LFS objects because this app's deployment checkout does not automatically materialize LFS files; serving the  pointer text from the local static folder would not play as audio. Keep the repository public for these audio URLs to remain publicly accessible.

Do not call ElevenLabs from the browser with an API key. Voice is opt-in through **Listen**. If an MP3 cannot play, the tour falls back to browser speech synthesis.

## Behavior

- Starts automatically for a new account landing with `?welcome` or `?signup`, subject to that environment's completion state.
- Can be replayed from **Take the dashboard tour** in the sidebar.
- Finish stores completion for the current environment. Skip/close does not mark it complete.
- The site-config lookup and tour fetch fail closed without breaking the dashboard.
