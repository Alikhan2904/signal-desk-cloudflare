# Signal Desk — Cloudflare Worker deployment bundle

AI-assisted Signal Desk split Worker, packaged for Cloudflare Git Builds. Source commit: cd6ed4b15e784e001654f21de6b0455c81ea3bba (netlify-split). OpenAI Codex assisted with implementation and testing. The complete source distribution includes editable code and development prompt history. Do not present this as unaided work.

Use the repository root as the build directory. No separate build command is needed. Use this deployment command:

    npx --yes wrangler@4.66.0 deploy --config wrangler.web-deploy.jsonc

The allowed frontend is https://signal-desk-ali-khan.netlify.app. Install the identical cryptographically random SIGNAL_DESK_PROXY_TOKEN as a Cloudflare Worker secret and in Netlify Functions scope. Do not commit the token. The Netlify function also needs its canonical site origin and this Worker's exact HTTPS origin. Missing or mismatched token makes the API fail closed. Live inference is disabled by default. This packaging step did not deploy or use live inference.
