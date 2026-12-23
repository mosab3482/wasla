# Wasla: design

Status: approved 2026-12-23. Replaces the `url-shortener` prototype.

## Intent

Wasla (وصلة, Arabic for "a link") is a link shortener that shows its work. It has to be useful to
someone who only wants a short link, and worth reading for an engineer who opens the repository.
It is a portfolio project, so it has to be understood quickly, work without signing up, and explain
its decisions.

## What was wrong with the prototype

Confirmed by running it, not only by reading it:

| Problem | Evidence |
|---|---|
| Redis going away kills the process | No `error` listener on the client; stopping Redis crashed and restarted the app |
| Every visitor sees everyone's links | The home page lists the whole collection, unpaginated |
| No limits on creation | 60 links created in one burst |
| Broken URLs accepted, rejected ones answer 500 | `https://???` returned 302, `ftp://x` returned 500 |
| 6 known vulnerabilities, 3 critical | `npm audit` |
| Runtime older than its dependencies allow | `node:18` image, mongoose 9 requires Node 20.19 or later |
| Container runs as root, Redis published on the host without a password | Dockerfile, Compose file |

## Goals

- Shorten a link immediately, without an account, in a workspace only that visitor can see.
- Keep redirecting when Redis is down.
- Three things people remember: live clicks, the redirect X-ray, and routing with a simulator.
- Arabic and English as equals, with correct right-to-left layout. One light appearance, on every device.
- A documented API, and tests that run against real MongoDB and Redis.

## Non-goals

Payments, teams, custom domains, outbound webhooks, email delivery (so no password reset),
country routing (needs a GeoIP source), and scanning destinations for malware.

## Anti-goals

- Demo numbers that look real. Sample data is always labelled.
- An X-ray that fakes its timings. Only the fault is simulated; every duration is measured.

## Approaches considered

1. **Keep Express, MongoDB and Redis; move to TypeScript; add a React front end.** Chosen. Keeps the
   strongest part of the prototype (the cache-aside redirect) and allows live, interactive views.
2. **Keep the EJS pages.** Less work, but the live and interactive features would be hand-wired.
3. **Rewrite on Next.js.** Popular, but it replaces the redirect server, which is the interesting part.

## Decisions

- Node 24 runs the TypeScript source directly (type stripping). No server build step; `tsc` only checks.
- `shared/` holds pure code used on both sides: URL rules, user-agent parsing, routing, CSV. The
  browser simulator and the server run the same `resolveRoute` function.
- Zod schemas validate requests and generate the OpenAPI document, so the two cannot drift.
- Redis is an optimisation, never a dependency. Calls have a 50 ms budget and sit behind a circuit
  breaker. Invalidations that fail are kept and replayed before the cache is trusted again.
- Clicks are recorded after the response, in batches. A crash can lose up to 250 ms of clicks.
  Links with a click limit are the exception: they are counted synchronously and atomically.
- No IP address is stored. Unique visitors are counted with an HMAC that changes every day.
- Guests get a random token in an `HttpOnly` cookie; the database stores only its hash. Adding an
  email and password later keeps the same workspace.

## Routing rules

A link has a default destination and up to 10 ordered rules. A rule has 1 to 4 conditions, all of
which must match; the first matching rule wins. Conditions: device, operating system, language,
time window (with days and time zone), and percentage share. The share is sticky per visitor for a day.

The create form offers the most common rules directly: one destination for iPhone and iPad, one for
Android.

## Opening hours

A link can be limited to a daily time window on chosen days, in the owner's time zone. It uses the
same time window as the routing rules, so both cross midnight the same way. Outside it the visitor
gets a page naming the weekday, time and time zone of the next opening, and the destination stays
hidden. The check runs on every visit, so a cached link opens and closes on time.

## Visual identity

Advance-direction signs on Arabic motorways: bilingual, green panels with an inset white line,
thick white route strokes, and a yellow "detour" colour used only for faults and warnings.

- A link with rules is drawn as a junction: one stem, one branch per destination.
- The X-ray draws the redirect as a road. When Redis fails, the road closes and a yellow detour
  leads to MongoDB.
- Type: Overpass (derived from Highway Gothic) and Noto Kufi Arabic. Overpass Mono only for code,
  slugs and measurements. All fonts are self-hosted.
- The app itself is restrained: neutral surfaces, green for primary actions and the current selection.
