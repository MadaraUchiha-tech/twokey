<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/banner/heading-dark.webp"><img src="docs/banner/heading-light.webp" alt="Twokey makes AI agents ask first" width="100%"></picture></h1>

[![M8ven Score](https://m8ven.ai/badge/mcp/madarauchiha-tech-twokey-caejfw?v=892a2f489d98252a04668a1bd9f7bf54)](https://m8ven.ai/mcp/madarauchiha-tech-twokey-caejfw?s=readme&mp=tr0ek0.1EKUE2IsecZtOumKx_X--U)

<a href="https://twokey-gateway.vercel.app"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/banner/banner-still.webp"><img src="docs/banner/banner.webp" alt="It takes two. Two people press their keys, the drops flow together, and only then is £420 paid" width="100%"></picture></a>

An approval gateway for AI agents. Safe tool calls go through, forbidden ones stop, and risky ones wait until a person approves exactly what will be sent.

**[Try the live demo](https://twokey-gateway.vercel.app)**. You get your own pretend shop, an agent to boss around, and both of the people who have to approve what it does. No account needed.

![A refund of 420 has been approved by Asha and is waiting for a second person. The money has not moved yet.](docs/calls.png)

## Why

An agent that can issue refunds can also issue the wrong ones. A prompt that says "ask before you refund more than 50" is a request, and the model may ignore it. Twokey puts the check outside the model: the agent never has the tools themselves, only Twokey's address.

It speaks the [Model Context Protocol](https://modelcontextprotocol.io) on both sides, so neither the agent nor the tools need to change.

```text
                          ┌──────────── Twokey ─────────────┐
AI agent ── tools/call ──▶│ rules ─▶ allow ─────────▶ claim ├──▶ your MCP servers
         ◀── result ──────│      ─▶ hold ─▶ people ──▲      │
                          │      ─▶ deny                    │
                          └──────── PostgreSQL ─────────────┘
```

## What it does

- **A call is sent at most once.** Two people can press Approve while the agent asks again. One of them gets to send the call. If the answer is lost, the call is marked "no answer" and never repeated, because the refund may have gone through.
- **An approval covers exactly what was on the screen.** It belongs to one tool, one version of its description and one set of arguments. Hidden characters are made visible.
- **Rules don't trust the agent's types.** If a rule says "deny refunds over 500" and the agent sends `"9000"` as text, the comparison can't be made, so a person is asked.
- **Large actions can need several people.** One person can't approve twice.
- **A tool that changes is blocked.** Agents follow tool descriptions, so a server that edits one can steer them. Twokey shows the difference and waits until someone trusts the new version.
- **Rule changes can be tried on the past.** Before you save, you see which earlier calls would have gone differently.
- **The log shows tampering.** Each entry contains the hash of the one before it, and is saved in the same transaction as the change it describes.

## How I know it holds up

Most of this is about two things happening at once, which ordinary tests don't cover. So I test it with [doublebook](https://github.com/MadaraUchiha-tech/doublebook), a tool I wrote that sits between an app and PostgreSQL and tries the orders two requests can run in:

| Two requests at once                       | Orders tried | Result  |
| ------------------------------------------ | ------------ | ------- |
| Two people approve the same refund         | 122          | No race |
| One person approves while the other denies | 78           | No race |
| The agent repeats a call that has to wait  | 88           | No race |
| Two people save different rules            | 32           | No race |

To check that these results mean something, I removed one row lock from a copy. doublebook found an order in which the denial is accepted and the refund is paid anyway.

There are also 50 tests that run against a real PostgreSQL and a real MCP server, and 6 that use the app in a browser. All of it runs in [CI](https://github.com/MadaraUchiha-tech/twokey/actions).

## Run it yourself

You need Node.js 22.18 or newer and PostgreSQL 14 or newer. `docker compose up -d` starts one.

```sh
git clone https://github.com/MadaraUchiha-tech/twokey && cd twokey
npm install
cp .env.example .env
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres

npm run migrate
npm run admin -- init
npm run admin -- person asha          # prints a token to sign in with
npm run admin -- agent support-bot    # prints a token for the agent
npm run admin -- server shop https://shop.example.com/mcp --token-env SHOP_TOKEN

npm run build && npm start
```

Sign in, review the tools under **Tools**, and point your agent at Twokey instead of at the shop:

```json
{
  "mcpServers": {
    "twokey": {
      "type": "http",
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer tk_agent_..." }
    }
  }
}
```

Every call waits for a person until you add rules that allow some.

| Setting        | Meaning                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL` | PostgreSQL connection                                                                                                    |
| `APP_URL`      | Where agents reach Twokey. Not needed on Vercel.                                                                         |
| `WAIT_SECONDS` | How long an agent's request stays open while a person decides. After that, it gets an id to ask about later. Default: 20 |
| `DEMO`         | `1` adds the live demo                                                                                                   |

## API

Agents only use `POST /mcp`. The web app uses these, with the cookie you get from `POST /api/session`:

| Request                                 | What it does                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------- |
| `GET /api/state`                        | Recent calls and who decided what                                             |
| `POST /api/calls/:id`                   | `{ approve, seen, note }`, where `seen` is the hash of the call you looked at |
| `GET`, `PUT /api/rules`                 | Read or replace the rules                                                     |
| `POST /api/rules/replay`                | Try rules on past calls                                                       |
| `GET /api/tools`, `POST /api/tools/:id` | List tools, trust one version                                                 |
| `GET /api/log`                          | Check the log. `?download` returns all of it.                                 |

## Limits

- **"At most once" is not "exactly once".** If a call gets no answer, someone has to look at what happened. The call's id is sent along as `twokey/call-id`, so a server that wants to can recognise repeats.
- **It doesn't read results.** A tool can still return text that misleads the agent. Twokey limits what the agent can do next, not what it believes.
- **It only guards what goes through it.** An agent that also has a shell or its own credentials can go around it.
- **People sign in with a token.** There are no passwords, roles or single sign-on yet.
- **I haven't used it in production or load-tested it.**

## Code

| Path                                   | What is in it                                     |
| -------------------------------------- | ------------------------------------------------- |
| `src/core/calls.ts`                    | The life of a call: submit, decide, claim, finish |
| `src/core/rules.ts`, `replay.ts`       | Rules, and trying them on past calls              |
| `src/core/gateway.ts`, `downstream.ts` | MCP on both sides                                 |
| `src/core/log.ts`                      | The chained log                                   |
| `src/ui`, `app`                        | React interface and Next.js routes                |
| `races/run.ts`                         | The doublebook scenarios                          |

[docs/design.md](docs/design.md) explains the decisions.

```sh
docker compose up -d
npm test                                  # rules, gateway, database
npm run build && npm run test:e2e         # in Chrome
pip install git+https://github.com/MadaraUchiha-tech/doublebook && npm run test:races
```

## License

MIT
