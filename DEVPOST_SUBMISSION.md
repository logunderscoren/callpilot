# CallPilot — The after-hours receptionist for service crews

**Tagline**

A burst pipe gets the owner’s attention. A routine repair gets a confirmed time on the calendar. Both start with a phone call.

**Twilio Voice AI Hackathon · Track 1 · The Voice AI Agent**

[Live browser demo](https://logunderscoren.github.io/callpilot/) · [Source code and setup](https://github.com/logunderscoren/callpilot) · [South African plumbing demo](https://logunderscoren.github.io/callpilot/?market=za&business=Acme+Plumbing)

## Inspiration

Imagine a plumber under a sink when the phone rings. One caller wants a quote. Another has water pouring through a ceiling. Both end up in the same voicemail queue, and the plumber has no way to know which one needs a call back first.

We built CallPilot to answer the question a busy owner asks between jobs. **Who needs me right now, and what can wait until morning?**

## What it does

CallPilot answers in the business’s name, identifies itself as an AI assistant, and lets the caller describe the problem in their own words.

- **Urgent calls** interrupt the booking flow. CallPilot flags the call immediately and alerts the owner by SMS, webhook, or both. The operator sees the caller’s words, callback number, any captured address, an estimated job value, and the alert result. The caller hears that nobody has been dispatched.
- **Routine jobs** get an estimate from the business’s price list and an opening during local working hours. CallPilot checks the slot again before accepting a spoken confirmation. A caller can request a confirmation text.
- **People who want a human** can leave a callback request. The team can open the call from the feed and read the conversation before dialing back.

US and South African businesses have separate price lists, time zones, and phone formats. The dashboard counts only confirmed jobs toward estimated booked revenue. The pilot calculator shows the potential value of missed calls separately.

## How we built it

1. **Answer the phone.** Twilio sends an inbound call to `POST /voice`. The Node.js server validates the Twilio signature and returns TwiML containing `<Connect><ConversationRelay>`. The configured greeting plays as the call connects to a signed WebSocket at `/relay`.
2. **Listen and respond.** ConversationRelay handles speech recognition and playback. The TypeScript session processes final speech prompts, interruptions, and keypad events in order. It sends text back for Twilio to speak. Pressing 9 also flags an emergency.
3. **Decide what the agent can promise.** Local rules catch explicit emergencies immediately. For ambiguous requests, a configured language model can suggest an intent and a service ID. CallPilot validates the suggestion against the playbook. Application code owns prices, calendar availability, and confirmation. The rules still work if the model times out.
4. **Reach the owner.** On the first emergency turn, the server records pending channels before submitting a message to Twilio’s Messages API and an optional JSON event to the owner’s HTTPS endpoint. Each has a five-second timeout. The spoken response can proceed while the requests finish. The owner alert is independent of the caller’s opt-in for a booking text.
5. **Show the outcome.** A React dashboard receives server-sent updates. It distinguishes accepted, failed, uncertain, and simulated alerts. A successful submission means the provider accepted the request. Human acknowledgement is a separate step.

## Challenges

A caller can interrupt an offer, change their mind, or mention a flood halfway through scheduling. We record interrupted speech and require a fresh offer before confirmation. If two callers choose the same hour, the second caller hears the next available time and must agree again.

An alert can also time out after a provider has accepted it. CallPilot records that uncertainty and avoids automatic duplicate sends when the caller repeats the emergency or hangs up.

## Accomplishments

One conversation engine runs behind both the live Twilio integration and the browser simulator. We can reproduce a tricky exchange without placing a paid call. Automated tests exercise signed TwiML and WebSocket requests, competing bookings, US and South African numbers, and independent SMS and webhook failures. We kept the emergency estimate out of booked revenue, even when the owner alert succeeds.

## Try it

Open the [browser demo](https://logunderscoren.github.io/callpilot/), choose **Simulate call**, and select **Burst pipe emergency**. Choose **Done** to inspect the escalation. Switch to **ZA (R)** and try “My name is Sam Green, book a leak repair.” Confirm the offered time and open **Bookings**.

The public preview uses sample data, simulates notifications, and resets on refresh. The [server setup guide](https://github.com/logunderscoren/callpilot#twilio-voice-and-sms) explains how to connect a Twilio number for live phone calls.

## What’s next

Give the owner an acknowledgement button, route unanswered alerts to the next on-call technician, and synchronize confirmed slots with the crew’s calendar. During pilots, compare confirmed jobs with completed invoices to measure how much quoted work becomes collected revenue.

## 90-second demo video script

Record a real Twilio call with a test business and an owner handset. Use fictional caller details, mask phone numbers, and keep the live call audio audible. Show the browser preview only in the final segment.

| Time | Picture and sound |
| --- | --- |
| 0–10 s | **Open on the connected phone and dashboard.** Let the greeting play. **Caller** — “I’m Sam Green. A pipe burst at 12 Long Street. Water’s flooding the kitchen!” |
| 10–23 s | **Stay on the call.** Let CallPilot finish its urgent response, including the dispatch disclaimer. Show the call moving to **Escalated** and the incoming owner SMS. Hang up. |
| 23–36 s | **Open the emergency card.** “The owner can call Sam back with the address and problem already in hand. That figure is an estimate. Watch the booked revenue total. It didn’t move.” |
| 36–50 s | **Show the path from phone to dashboard.** “Twilio answers the call. Our TwiML connects ConversationRelay, which turns speech into text and speaks our replies. A language model helps with ambiguous requests. An explicit emergency goes straight to the owner alert.” |
| 50–66 s | **Cut to a second live call. Caller** — “My name is Alex Morgan. Can I book a leak repair?” Let the agent offer a time and price. **Caller** — “Yes, and text me.” Let the confirmation play. |
| 66–78 s | **Show the new booking and confirmation text.** “Now the total changes. Alex agreed to an available slot and asked for the text. The crew has a booking and the conversation that led to it.” |
| 78–90 s | **Label the browser demo and switch from US to ZA.** “Here’s the same workflow for a South African business, with local numbers and rand estimates. Try the burst pipe scenario in CallPilot and see what reaches the owner.” |
