# CallPilot

CallPilot is a single-business phone receptionist and operator dashboard. It can quote services, find a free appointment, ask for confirmation, and flag calls for a callback or urgent review. Operators can search transcripts, view bookings, and edit the greeting, hours, time zone, services, and prices.

[Open the demo](https://logunderscoren.github.io/callpilot/) · [Devpost submission and 90-second script](DEVPOST_SUBMISSION.md)

## Pilot links

[US example](https://logunderscoren.github.io/callpilot/?market=us&business=Acme+Plumbing) · [South African example](https://logunderscoren.github.io/callpilot/?market=za&business=Acme+Plumbing)

| Market | Pilot pricing | Sample job estimates |
| --- | --- | --- |
| US | $199/mo + $299 one-time setup | $350–$950 |
| South Africa | R2,990/mo + R3,500 one-time setup | R2,500–R6,500 |

The header switcher sets `market=us` or `market=za`. Add `business=Acme+Plumbing` to personalize the dashboard, greeting and revenue estimate. Either parameter opens a fresh browser demo, even on a server deployment. Remove the query to return to the live workspace. This keeps demo edits and currency changes separate from real bookings.

**Start 7-Day Live Pilot** opens a calculator that assumes four weeks and one job per missed call. The action opens a prefilled email draft to the project author. For a hosted payment page, append a URL-encoded HTTPS link such as `&checkout=https%3A%2F%2Fexample.org%2Fpay%3Fplan%3Dza`. The link stays the same when switching markets. Use a checkout that supports both currencies or share a dedicated link for each pilot. CallPilot does not collect card data or verify payment.

## Run locally

Use Node.js 22.12 or newer and npm. Run these commands from the repository root.

```sh
npm ci
npm run build
npm test
npm start
```

Open [CallPilot](http://127.0.0.1:3000). The default setup works without credentials and creates a sample workspace with 48 calls and 30 bookings. For development, run `npm run dev` and open the Vite URL. Its API proxy expects the server on port 3000.

Try **Simulate call → Teeth cleaning → I’m Alex Morgan → Yes, confirm → Done**. Open **Bookings** and use the arrow on the new row to return to the transcript. Try **Burst pipe emergency** to see an escalation. You can type a different request or use voice controls in browsers that support speech recognition and synthesis. Browser speech services may process audio remotely.

## Static demo

```sh
npm run build:demo
npm --prefix web run preview
```

The root `build:demo` command also refreshes the tracked `docs/` folder for GitHub Pages. You can also run `npm run build` and `npm run preview` from `web/` after installing dependencies at the repository root. Publish the contents of `web/dist/` on any static HTTP host, including under a subdirectory. Serve the files over HTTP or HTTPS so the browser can load JavaScript modules.

The root build also produces a static-ready `dist/web/`. Run `npm run preview` from the root to preview it. The **Demo** badge means calls and playbook edits stay in the current tab and reset on reload. The demo uses the same dialogue, calendar, and booking rules, with no CallPilot API, external model, Twilio calls, or SMS. Express and the full development server mark their HTML for API use. Their **Live** badge shows the dashboard event connection.

## Configure the server

Copy `.env.example` to `.env` and restart the process after changes. Keep credentials on the server.

| Setting | Behavior |
| --- | --- |
| `HOST`, `PORT` | Default to `127.0.0.1` and `3000`. |
| `DATA_FILE` | Defaults to `data/callpilot.json`. Use one server process per file. |
| `MARKET` | Use `us` (default) or `za` when creating a workspace. Existing files keep their currency. Choose a new `DATA_FILE` to change markets. |
| `SEED_DEMO` | Set to `false` before creating a new file for an empty call history. Existing files keep their data. |
| `OPERATOR_TOKEN` | Enables the sign-in form and API authentication. Required for a public origin or a non-loopback bind address. |
| `PUBLIC_BASE_URL` | Public HTTPS origin, for example `https://calls.example.org`. Omit paths and query strings. |
| `TWILIO_AUTH_TOKEN` | Enables signature verification for inbound voice with a configured public origin. |
| `TWILIO_ACCOUNT_SID` | Restricts incoming calls to the configured account. Required for SMS. |
| `TWILIO_FROM_NUMBER` | SMS sender in E.164 format. SMS also requires the account SID and auth token. |
| `OWNER_ALERT_PHONE` | Owner SMS destination. Requires all three Twilio SMS settings. Accepts US and ZA numbers, preferably in E.164 format. |
| `OWNER_ALERT_WEBHOOK_URL` | Optional HTTPS destination for urgent call data. Works independently of SMS. |
| `LLM_PROVIDER`, `LLM_MODEL` | Optional classifier provider and model override. Supported providers are `openai`, `anthropic`, and `openrouter`. |

Without a provider selection the server uses the first available key in this order — `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`. With no key, built-in rules handle all calls. For ambiguous requests the configured model receives the latest caller message and catalog names and IDs. Phone redaction is best effort. Other personal details can remain in that message. The application validates model hints and determines prices, availability, and confirmation locally.

### Twilio voice and SMS

1. Set a private operator token, public HTTPS origin, and Twilio auth token. Configure the business in **Playbook** before routing real calls.
2. Forward requests to the Node server, including WebSocket upgrades for `/relay`. Disable proxy buffering for `/api/events`.
3. In **Twilio setup**, copy the inbound URL. Configure the Twilio number to send incoming voice calls by HTTP POST to that exact `/voice` URL. The response connects ConversationRelay to the matching `wss://` relay.
4. To enable optional booking texts, configure the account SID and sending number. A caller can say “Yes and text me” when confirming. CallPilot sends only to the matching inbound number. The simulator always uses simulated SMS.
5. Set one or both owner destinations. Confirm the **Twilio setup** indicators, then place a controlled test call from a real phone and check the owner handset or webhook receiver. For paying pilots start with `SEED_DEMO=false` and a fresh data file per business.

An emergency triggers one alert per configured channel using the information available at detection. The webhook receives `event` (`emergency_call`), `callId`, `businessName`, `callerName`, `callerPhone`, `address`, `issue`, `estimatedValue`, `currency` and an ISO `timestamp`. Missing contact details are null. Only use a trusted endpoint authorized to receive caller data. Both channels time out after five seconds. Acceptance does not confirm delivery or owner acknowledgement. Check failed or unknown outcomes manually. Simulations and calls without a configured destination log a simulated alert locally.

Keypad digits 0, 1, 2, and 9 request a callback, confirm, decline, and flag an emergency respectively. CallPilot records callbacks and escalations for human follow-up. It does not dispatch a team or contact emergency services.

### Data and operating limits

- The JSON file stores caller details, transcripts, and appointments in plain text. Restrict access and arrange backups and retention appropriate for your use. A restart marks interrupted live calls as failed and pending SMS as unknown.
- The built-in calendar uses hourly slots in the business time zone. Demo and simulator calls share a calendar. Twilio bookings use a separate calendar. There is no external calendar sync.
- Revenue is the sum of quoted prices for confirmed bookings. The source filter separates real and simulated activity. Latency measures server processing per timed response and excludes telephone audio playback.
- Each change writes a replacement state file and streams the dashboard to connected operators. This design is intended for a small single-process workspace.

## API and verification

With an operator token set, use the browser sign-in form or send `Authorization: Bearer <token>` to the API. Signing in sets an HTTP-only session cookie that expires on server restart.

| Request | Purpose |
| --- | --- |
| `POST /api/login` | Submit JSON with a `token` field. |
| `GET /api/dashboard` | Read the playbook, calls, bookings, metrics, and integration status. |
| `GET /api/events` | Subscribe to server-sent dashboard snapshots. |
| `PUT /api/business` | Save the full business object with its original ID. |
| `POST /api/simulate-call` | Start with `{"text":"How much for brake pads?"}`. Include the returned `call.id` as `callId` on later turns. Send `{"callId":"…","end":true}` to hang up. Idle sessions expire after 15 minutes. |

`npm run build` runs both strict TypeScript checks and bundles the React app with Vite. `npm test` runs the Node test suite using temporary data files, local HTTP and WebSocket connections, and mocked provider responses. The suite requires no live credentials.
