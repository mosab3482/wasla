<div align="center">

<img src="web/public/favicon.svg" width="72" alt="">

# Wasla · وصلة

A link shortener that shows its work.

[![CI](https://github.com/mosab3482/wasla/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mosab3482/wasla/actions/workflows/ci.yml) [![MIT License](https://img.shields.io/badge/license-MIT-00674b)](LICENSE)

[اقرأ بالعربية](README.ar.md)

</div>

![The home page, drawn as a green motorway sign: short links that know the way](docs/images/home-en.webp)

Paste a link and you have a short one, without an account. Send iPhone users to the App Store and
everyone else to your site. Print the QR code and watch each scan arrive on your screen. Then turn
Redis off and see that the redirect still gets there.

*Wasla* is Arabic for "a link". The whole interface works in Arabic and English, and looks like the
road signs that inspired it.

## Try it

You need Docker.

```bash
git clone https://github.com/mosab3482/wasla.git
cd wasla
docker compose up --build
```

Open <http://localhost:5000>. For something to look at right away, choose **Sample workspace** at the
bottom of the home page. It adds four links and a month of generated clicks, all labelled as samples.

A phone cannot open `localhost`. To scan the QR codes, start it with your computer's address on the
same network, for example `PUBLIC_URL=http://192.168.1.20:5000 docker compose up --build`, and open
that address on the computer too.

## Three things worth a look

### An X-ray of every redirect

![A redirect with Redis down: the road is closed at Redis and a yellow detour leads through MongoDB](docs/images/xray-redis-down.webp)

This runs the same code as a real visit and draws the time each step took. In "Redis is down", Redis
accepts the call and never answers. The first three visits each wait 50 ms, then the circuit breaker
opens and later visits go straight to MongoDB. Only the fault is simulated, and only for that one
request. The timings are measured.

### Routing you can test before you publish

![A visitor on an iPhone is sent to the App Store, with the reason beside the sign](docs/images/routing.webp)

Rules can use the device, operating system, language, time of day, or a percentage of visitors. Change
the visitor and the sign shows where they go and why. The browser and the server import the same
function ([`shared/routing.ts`](shared/routing.ts)), so the simulator and a real visit always agree.

### Clicks as they happen

Create a link on the home page and open it on your phone. The visit appears on the board through
server-sent events, with the device, language and source. Bots and chat previews are answered but
left out of the numbers.

## What else it does

- Aliases in Arabic or English, end dates, passwords, pausing, tags and search
- One link with a separate destination for iPhone and for Android, set while creating it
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
    W->>W: check state, choose destination
    W-->>V: 302 to the destination
    W-)M: store the click, in batches
    W-)V: show it on the owner's screen
```

## Decisions, and what they cost

**Redis is optional while the app runs.** The hard part is an edit that Redis never hears about: when
it returns, it would serve the old destination. Wasla remembers those links and deletes their cached
copies before trusting the cache for them again. The cost is more code in
[`linkCache.ts`](server/src/cache/linkCache.ts), and
[tests that cut and freeze the connection](server/test/redis-outage.test.ts).

**Clicks are written after the response.** They are stored in batches every 250 ms, so statistics never
slow a visitor down. If the process crashes, the last batch is lost. Links with a click limit are
different: MongoDB counts them in one atomic update before anyone is let through.

**No IP address is stored.** Unique visitors are counted with a keyed hash that changes every day.
The same person on two days counts as two visitors.

**Node runs the TypeScript directly.** There is no build step for the server. `tsc` only checks types,
which means no enums or other syntax that needs compiling.

**An endpoint is declared once.** The same object mounts the route, validates the request and writes the
documentation ([`routes.ts`](server/src/api/routes.ts)).

## What it does not do

There is no email delivery, so addresses are not verified and a lost password cannot be reset. It does
not check destinations for malware, does not route by country, and has no teams or custom domains. If
you run it for the public, you will want at least the first two.

## Working on it

Node 24 or later, and Docker for the databases.

```bash
npm ci
npm run services:up      # MongoDB and Redis for tests, kept in memory
npm run build
npm test                 # starts real servers on those databases
npm run typecheck
```

To run the app against the same databases, copy `.env.example` to `.env`, set
`MONGO_URL=mongodb://127.0.0.1:27117/wasla` and `REDIS_URL=redis://127.0.0.1:6390`, then start
`npm run dev` and, in a second terminal, `npm run dev:web`.

```
shared/    rules both sides use: addresses, aliases, routing, CSV
server/    redirects, API, cache, live clicks, and tests on real databases
web/       the React app and the static pages' styles
docs/      the design and the plan it was built from
```

Built with TypeScript, Express 5, MongoDB, Redis, React 19 and Vite.

## Putting it online

The [Dockerfile](Dockerfile) builds one image that serves everything. It runs without root and needs a
MongoDB address. [`render.yaml`](render.yaml) sets it up on Render with a free MongoDB Atlas cluster.

| Variable | Needed | Meaning |
|---|---|---|
| `MONGO_URL` | yes | MongoDB address |
| `APP_SECRET` | in production | At least 32 characters: `openssl rand -hex 32` |
| `PUBLIC_URL` | yes, except on Render | The address people see in short links |
| `REDIS_URL` | recommended | Redis address. If it cannot be reached, visits are answered from MongoDB |
| `TRUST_PROXY` | behind a proxy | How many proxies stand in front. The log warns if the first visit shows a different number |
| `PORT` | no | 5000 unless set |

## Author

Mosab Mohammed Alawad: [GitHub](https://github.com/mosab3482), [LinkedIn](https://www.linkedin.com/in/mosab3482/)

The code is under the [MIT License](LICENSE). The fonts, Overpass and Noto Kufi Arabic, are under the
[SIL Open Font License](web/public/fonts/OFL.txt).
