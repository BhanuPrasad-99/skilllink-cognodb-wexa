https://skilllink-cognodb-wexa.vercel.app?utm_source=chatgpt.com

# SkillLink — Freelance Talent & Referral Network

A graph-backed marketplace that matches freelancers to projects using **skills** and **referral trust chains**,
built on **CognoDB** (openCypher over Bolt) via the official Neo4j driver.

## The use case

Clients post projects that require a set of skills. Freelancers have skills, work histories, and — crucially —
they **refer** each other. When a client wants to staff a project, the interesting question isn't just "who has
these skills" but "who has these skills *and* is reachable through a trust chain from people this client has
already worked with." That second part is a variable-length graph traversal, not a lookup.

## Why a graph database?

- **The core query is a multi-hop traversal.** Finding freelancers within 1–3 referral hops of someone the
  client already trusts, ranked by hop distance, means walking a variable-length path
  (`(trusted)-[:REFERRED*1..3]->(candidate)`). In a relational schema this needs a self-join per hop or a
  recursive CTE — and you still don't get native shortest-path ranking.
- **Shortest referral path between two people** (`shortestPath((a)-[:REFERRED*1..6]->(b))`) is the kind of
  query relational databases are structurally bad at: you don't know the path length in advance, so you can't
  write a fixed number of joins. Cypher expresses it in one line.
- **The domain is relationships, not records.** Skills, people, projects, and referrals form a genuinely
  interconnected graph — the "rows" (a freelancer, a project) matter less than how they connect to each other.
  Modeling this as tables would mean either a wide join-heavy schema or a bolted-on adjacency-list table that
  reinvents what a graph database gives you natively.
- **Schema flexibility.** Adding a new relationship type (e.g. `MENTORED`, `COMPETED_AGAINST`) requires no
  migration — just new edges.

## Data model

```
        (Client)
           │  POSTED
           ▼
        (Project) ── REQUIRES ──▶ (Skill) ◀── HAS_SKILL ── (Freelancer)
           ▲                                                    │  │
           │        WORKED_ON (reviewScore prop)                │  │
           └────────────────────────────────────────────────────┘  │
                                                                     │
                                          REFERRED (directed) ◀──────┘
                                    (Freelancer) ──▶ (Freelancer)
```

**Nodes:** `Freelancer {id, name, rating}`, `Client {id, name, industry}`, `Project {id, title, budget}`,
`Skill {name}`

**Relationships:**
- `(Client)-[:POSTED]->(Project)`
- `(Project)-[:REQUIRES]->(Skill)`
- `(Freelancer)-[:HAS_SKILL]->(Skill)`
- `(Freelancer)-[:WORKED_ON {reviewScore}]->(Project)`
- `(Freelancer)-[:REFERRED]->(Freelancer)` — directed trust/referral edge, chains across the network

## Core queries

1. **Candidate matching (multi-hop, `/api/projects/:id/candidates`)** — finds freelancers with required skills,
   then separately finds the shortest referral distance (1–3 hops) from anyone who's already worked for that
   client, and ranks by skill match count then referral proximity.
2. **Shortest referral path (`/api/referral-path`)** — `shortestPath()` over a variable-length `REFERRED*1..6`
   pattern between any two freelancers.
3. **Related skills (2-hop, `/api/skills/:name/related`)** — skills that frequently co-occur on the same
   freelancer, via `Skill <- Freelancer -> Skill`.

All queries are parameterised (`$id`, `$name`, etc.) through the official `neo4j-driver` — no string-concatenated
Cypher anywhere in the codebase.

## Project structure

```
skilllink/
├── server.js          # Express API — all routes, parameterised Cypher
├── db.js               # CognoDB/Bolt driver connection (env-var based)
├── scripts/seed.js     # Realistic seed data loader
├── public/              # Static frontend (vanilla JS, no build step)
│   ├── index.html
│   ├── style.css
│   └── app.js
├── .env.example
└── package.json
```

## Beyond the minimum

- **Interactive network graph** (vis-network) — a "Network Graph" tab renders the live referral trust network
  and the skill co-occurrence graph as an actual force-directed node-link diagram, not just cards. Node size on
  the referral graph scales with projects completed; you can drag, zoom, and see the graph structure the
  queries above are traversing.
- **"View Cypher" toggle** — the Candidates and Referral Path views include a collapsible panel showing the
  exact, unmodified Cypher query that produced the results on screen, served from `/api/queries/:name`.
- **Live network stats bar** — total freelancers, clients, projects, skills, referral edges, and the longest
  referral chain in the graph, computed with a single aggregate Cypher query on load.

## Setup & run

1. **Create a CognoDB Cloud instance**
   - Sign up at https://console.cognodb.com/signup (free, no card required)
   - Create a free `c0` instance, pick a region
   - Copy the `bolt+s://...` URI and the generated `cognodb` password **immediately** — it's shown once

2. **Configure environment**
   ```bash
   cp .env.example .env
   # edit .env and paste in COGNODB_URI and COGNODB_PASSWORD
   ```

3. **Install & seed**
   ```bash
   npm install
   npm run seed
   ```

4. **Run**
   ```bash
   npm start
   # open http://localhost:3000
   ```

If CognoDB is unreachable, the API returns a clean `503` with a friendly message instead of crashing —
try `GET /api/health` to check connectivity directly.

## Deploying the demo

Any free tier works well since this is a lightweight Node app with no build step:
- **Render** / **Railway** / **Fly.io**: connect the GitHub repo, set `COGNODB_URI`, `COGNODB_USER`,
  `COGNODB_PASSWORD` as environment variables in the dashboard, deploy `npm start`.
- Keep the CognoDB instance running so the reviewers can exercise the live app.

## Screenshots

<img width="960" height="479" alt="image" src="https://github.com/user-attachments/assets/adb18b12-2364-4c67-81b7-bc58c2e20a35" />
<img width="959" height="443" alt="image" src="https://github.com/user-attachments/assets/ef574022-542b-4711-a796-b4e6afa1d978" />
<img width="959" height="426" alt="image" src="https://github.com/user-attachments/assets/af32666f-556a-47a8-b600-d24f80dd9b55" />
<img width="959" height="461" alt="image" src="https://github.com/user-attachments/assets/2199077d-d5d0-4b0b-a786-89d678530b2f" />
<img width="959" height="470" alt="image" src="https://github.com/user-attachments/assets/9eff28e1-623d-4e89-923c-18c27348aeb4" />





