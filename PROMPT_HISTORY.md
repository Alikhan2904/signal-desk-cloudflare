# AI assistance and prompt history

The prototype was produced with AI assistance. The assistant researched current Cloudflare documentation, wrote the implementation, and ran the checks described in the README. This log records the shareable development prompts, not an assertion that the applicant personally authored or tested the code. Personal data, unrelated application work, platform instructions and internal coordinates are omitted. No other coding model was called during implementation. Separately, the running application uses a Workers AI model when AI mode is enabled; its complete system prompt is in `src/triage.js`.

## 1. Applicant brief (as given)
> u can make a project for cloudflare.

## 2. Cloudflare assignment (paraphrased from the public role)
Use an LLM, coordination, a chat or voice interface, and memory or state. Build it on Cloudflare. The posting encourages AI assistance and requests prompt history.  
Source: https://job-boards.greenhouse.io/cloudflare/jobs/8250155

## 3. Implementation brief (privacy-edited excerpts of the actual coding instruction)
> Build a private, testable Cloudflare Workers app: a small support triage chat for SaaS teams with Workers AI LLM, workflow/orchestration (e.g. Workers, Durable Objects), web chat and persisted session memory. Use synthetic sample data, no live external actions/endpoints other than the configured established Workers AI binding, no cybersecurity attack features, no scraping, no secrets.

> Produce source + README with local test setup, what was verified vs not verified, deployment and transparent AI-use guide, a real sanitized prompt-history log of the brief and developer prompts used, no private instructions/user data or fabricated authorship. Read matching engineering and official Cloudflare docs. Work through reversible blockers yourself. Test through the entry point the user uses, and say what you couldn't verify. Do not deploy, publish a repo, use user account, or submit to Cloudflare; user must review before anything public.

## Development notes, not additional prompts
- Confirmed the optional assignment and checked official Workers AI, Durable Object SQLite and static assets documentation.
- Chose one Workers-hosted web chat, one Durable Object per opaque session, and a five-entry fictional runbook with constrained routing. Added a deterministic fixture so reviewers can run the end-to-end flow without credentials and can tell local outputs from live inference.
- Set a finite turn limit, cookie-based session isolation, bounded/redacted prompt history, 24-hour idle expiry, and explicit clear. Added tests for malformed inference and level-of-impact escalation. No browser extension, third-party analytics, authentication bypass, actual support actions or account data.
- A unit test originally caught a singular “every workspace” scope being underclassified; the implementation now recognizes both singular and plural wording, with a separate regression check for a correction to one affected workspace.

A Chromium demo review exposed a repetitive follow-up when the fictional HTTP status and time were already known. The sample now asks about the next retry instead, with browser and unit coverage.

If you extend this project with an AI coding tool, append the shareable text of subsequent prompts and identify which changes you made or reviewed. Do not describe the final app as unaided work.
