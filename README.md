<div align="center">

<img src="web/public/favicon.svg" width="72" alt="">

# Wasla · وصلة

A link shortener that shows its work.

**[wasla-qjw7.onrender.com](https://wasla-qjw7.onrender.com)**<br>
The free server sleeps when nobody visits, so the first page can take about a minute.

[![CI](https://github.com/mosab3482/wasla/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mosab3482/wasla/actions/workflows/ci.yml) [![MIT License](https://img.shields.io/badge/license-MIT-00674b)](LICENSE)

[Run it](#run-it-yourself) · [Decisions](#decisions-and-what-they-cost) · [Code worth reading](#code-worth-reading) · [Author](#author) · [اقرأ بالعربية](README.ar.md)

</div>

![The home page, drawn as a green motorway sign: short links that know the way](docs/images/home-en.webp)

Paste a link and you have a short one, without an account. Send iPhone users to the App Store and
everyone else to your site. Print the QR code and watch each scan arrive on your screen. Then turn
Redis off and see that the redirect still gets there.

*Wasla* is Arabic for "a link". The whole interface works in Arabic and English, and looks like the
road signs that inspired it.

Built with TypeScript, Node.js 24, Express 5, MongoDB, Redis, React 19 and Docker. More than 100 tests
run on every pull request, nearly half of them against real MongoDB and Redis servers.

## Run it yourself

You need Docker.

```bash
git clone https://github.com/mosab3482/wasla.git
cd wasla
docker compose up --build
```

Open <http://localhost:5000>. For something to look at right away, choose **Sample workspace** at the
bottom of the home page. It adds four links and a month of generated clicks, all labelled as samples.

A phone cannot open `localhost`. To scan the QR codes, put your computer's address on the network in a
file named `.env`, for example `PUBLIC_URL=http://192.168.1.20:5000`. Start Wasla again and open that
address on the computer too.

## Three things worth a look

### An X-ray of every redirect

![A redirect with Redis down: the road is closed at Redis and a yellow detour leads through MongoDB](docs/images/xray-redis-down.webp)

This runs the same code as a real visit and draws the time each step took. In "Redis is down", Redis
accepts the call and never answers. The first three visits each wait 50 ms, then the circuit breaker
opens and later visits go straight to MongoDB. Only the fault is simulated, and only for that one
request. The timings are measured.

### Routing you can test before you publish

![A visitor on an iPhone is sent to the App Store, with the reason beside the sign](docs/images/routing.webp)

The create form has a field for iPhone and one for Android. Rules on the link's page can also use the
language, the time of day or a percentage of visitors. Change the visitor and the sign shows where they
go and why. The browser and the server import the same function
([`shared/routing.ts`](shared/routing.ts)), so the simulator and a real visit always agree.

### Clicks as they happen

Create a link on the home page and open it on your phone. The visit appears on the board through
server-sent events, with the device, language and source. Bots and chat previews are answered but
left out of the numbers.

## What else it does

- Aliases in Arabic or English, end dates, passwords, pausing, tags and search
- Opening hours: outside them visitors see when the link opens, in their language
- Click limits that hold when many people arrive at once: 25 simultaneous visits to a link with a limit of 3 let exactly 3 through
- Statistics by day, hour, source, system, browser and language. The chart also opens as a table
- QR codes as SVG or PNG, CSV import with an explanation for every rejected row, CSV export
- API keys and an [OpenAPI 3.1](server/src/api/openapi.ts) document generated from the endpoints themselves
- A guest workspace that becomes an account when you add an email, with its links in place

![Statistics for a sample link](docs/images/statistics.webp)

## How a visit is answered

```mermaid
sequenceDiagram
    participant V as Visitor
    participant W as Wasla
    participant R as Redis
    participant M as MongoDB
    V->>W: GET /menu
    W->>R: get link (50 ms at most)
    alt found
        R-->>W: link
    else missing, slow or down
        W->>M: find link
        M-->>W: link
    end
    W->>W: check that it is open, choose destination
    W-->>V: 302 to the destination
    W-)M: store the click, in batches
    W-)V: show it on the owner's screen
```

## Decisions, and what they cost

Wasla replaced a small prototype that crashed when Redis stopped and showed every visitor everyone's
links. The [design document](docs/specs/2026-12-23-wasla-design.md) lists what was wrong, how each
problem was confirmed, and the approaches that were turned down.

**Redis is optional while the app runs.** The hard part is an edit that Redis never hears about: when
it returns, it would serve the old destination. Wasla remembers those links and deletes their cached
copies before trusting the cache for them again. The cost is more code in
[`linkCache.ts`](server/src/cache/linkCache.ts).

**Clicks are written after the response.** They are stored in batches every 250 ms, so statistics never
slow a visitor down. If the process crashes, the last batch is lost. Links with a click limit are
different: MongoDB counts them in one atomic update before anyone is let through.

**A guest is a workspace without an email.** The browser holds a random token in an `HttpOnly` cookie,
and the database stores only its hash. A guest who clears their cookies loses their links, unless they
added an email first.

**No IP address is stored.** Unique visitors are counted with a keyed hash that changes every day.
The same person on two days counts as two visitors.

**Node runs the TypeScript directly.** There is no build step for the server. `tsc` only checks types,
which means no enums or other syntax that needs compiling.

## Code worth reading

| Question | Where it is answered |
|---|---|
| What happens when Redis hangs, drops, or comes back with old data? | [`circuitBreaker.ts`](server/src/cache/circuitBreaker.ts), [`linkCache.ts`](server/src/cache/linkCache.ts) |
| How are those failures tested without mocking Redis? | [`redis-outage.test.ts`](server/test/redis-outage.test.ts), through a proxy that cuts or freezes the connection |
| How does the last allowed click go to exactly one person? | `takeVisit` in [`redirect/routes.ts`](server/src/redirect/routes.ts) |
| How do the API, its validation and its documentation stay in step? | [`endpoints.ts`](server/src/api/endpoints.ts): one declaration mounts, validates and documents a route |
| How does a rule choose a destination across time zones and past midnight? | [`shared/routing.ts`](shared/routing.ts) and [its tests](shared/shared.test.ts) |

## What it does not do

Addresses are not verified when an account is made. A password reset is the first proof that someone
owns the address, so it ends every session and API key the account had. Wasla does not check
destinations for malware, does not route by country, and has no teams or custom domains. If you run it
for the public, you will want at least the first two.

## Working on it

Node 24 or later, and Docker for the databases.

```bash
npm ci
npm run services:up      # MongoDB and Redis for tests, kept in memory
npm run build
npm test                 # starts real servers on those databases
npm run typecheck
```

[CI](.github/workflows/ci.yml) runs the same steps and audits the dependencies. A second job builds the
Docker image, creates a link in it and follows the redirect.

To run the app against the same databases, copy `.env.example` to `.env`, set
`MONGO_URL=mongodb://127.0.0.1:27117/wasla` and `REDIS_URL=redis://127.0.0.1:6390`, then start
`npm run dev` and, in a second terminal, `npm run dev:web`.

```
shared/    rules both sides use: addresses, aliases, routing, CSV
server/    redirects, API, cache, live clicks, and tests on real databases
web/       the React app and the static pages' styles
docs/      the design and the plan it was built from
```

## Putting it online

The [Dockerfile](Dockerfile) builds one image that serves everything. It runs without root and needs a
MongoDB address. [`render.yaml`](render.yaml) is a blueprint for Render, which asks you for the address
of a MongoDB cluster, such as a free one from Atlas.

| Variable | Needed | Meaning |
|---|---|---|
| `MONGO_URL` | yes | MongoDB address |
| `APP_SECRET` | in production | At least 32 characters: `openssl rand -hex 32` |
| `PUBLIC_URL` | yes, except on Render | The address people see in short links |
| `REDIS_URL` | recommended | Redis address. If it cannot be reached, visits are answered from MongoDB |
| `TRUST_PROXY` | behind a proxy | How many proxies stand in front. The log warns if the first visit shows a different number |
| `SMTP_URL`, `MAIL_FROM` | for password resets | Both or neither. See [Email](#email) |
| `PORT` | no | 5000 unless set |

### Email

Wasla sends one kind of message: the link that replaces a forgotten password. Without `SMTP_URL` and
`MAIL_FROM` the app hides that option. On your own machine the message goes to the log instead.

Any SMTP provider works. With a free Brevo account, for example:

```
SMTP_URL=smtp://LOGIN%40smtp-brevo.com:SMTP_KEY@smtp-relay.brevo.com:2525?requireTLS=true
MAIL_FROM=an address you confirmed as a sender in Brevo
```

An `@` in the login is written `%40`. Port 2525 matters on Render, whose free plan blocks 25, 465 and 587.

### Backups

A free Atlas cluster keeps no backups. Put its address in a file named `.env.backup`, as `MONGO_URL=...`,
and add your own IP address to the cluster's access list. This then saves a copy in `backups/`:

```bash
docker compose -f compose.backup.yaml run --rm backup
```

To put a copy back in place of what the database holds now:

```bash
docker compose -f compose.backup.yaml run --rm restore wasla-2026-12-23-1830.gz
```

A copy contains account emails and password hashes, so keep it private. Git ignores both the file with
the address and the folder.

## Author

Mosab Mohammed Alawad: [LinkedIn](https://www.linkedin.com/in/mosab3482/), [GitHub](https://github.com/mosab3482)

The code is under the [MIT License](LICENSE). The fonts, Overpass and Noto Kufi Arabic, are under the
[SIL Open Font License](web/public/fonts/OFL.txt).
