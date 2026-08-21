// server.js — SkillLink API. All Cypher is parameterised; no string concatenation.
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { runQuery, verifyConnectivity, closeDriver } = require('./db');
const neo4j = require('neo4j-driver');

// Neo4j returns whole numbers as Integer objects, not plain JS numbers.
// This converts them (and leaves everything else untouched) so JSON.stringify
// doesn't serialize them as {low, high} or [object Object].
function neo4jInt(val) {
  if (val == null) return val;
  if (neo4j.isInt(val)) return val.toNumber();
  return val;
}
function deepConvertInts(obj) {
  if (Array.isArray(obj)) return obj.map(deepConvertInts);
  if (obj != null && neo4j.isInt(obj)) return obj.toNumber();
  if (obj != null && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = deepConvertInts(v);
    return out;
  }
  return obj;
}

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;

// Wrap async route handlers so DB errors become clean JSON 500s instead of crashing the process.
const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error('[api error]', err.message);
  res.status(503).json({
    error: 'Database unreachable',
    detail: 'Could not complete the request against CognoDB. Please check the connection and try again.',
  });
});

// Health check — also verifies live DB connectivity.
app.get('/api/health', wrap(async (req, res) => {
  await verifyConnectivity();
  res.json({ status: 'ok', db: 'connected' });
}));

// List all projects with their client and required skills.
app.get('/api/projects', wrap(async (req, res) => {
  const rows = await runQuery(`
    MATCH (c:Client)-[:POSTED]->(p:Project)
    OPTIONAL MATCH (p)-[:REQUIRES]->(s:Skill)
    RETURN p.id AS id, p.title AS title, p.budget AS budget,
           c.name AS clientName, c.industry AS industry,
           collect(DISTINCT s.name) AS requiredSkills
    ORDER BY p.title
  `);
  res.json(deepConvertInts(rows));
}));

// List all freelancers with their skills and average review score.
app.get('/api/freelancers', wrap(async (req, res) => {
  const rows = await runQuery(`
    MATCH (f:Freelancer)
    OPTIONAL MATCH (f)-[:HAS_SKILL]->(s:Skill)
    OPTIONAL MATCH (f)-[w:WORKED_ON]->(:Project)
    RETURN f.id AS id, f.name AS name, f.rating AS rating,
           collect(DISTINCT s.name) AS skills,
           count(w) AS projectsCompleted,
           avg(w.reviewScore) AS avgReview
    ORDER BY f.name
  `);
  res.json(deepConvertInts(rows));
}));

// CORE QUERY 1 (multi-hop, graph-native):
// For a given project, find candidate freelancers who either directly have a
// required skill, OR are within 1-3 referral hops of someone who has already
// worked on a project for the same client — a trust-weighted recommendation
// that a relational join simply can't express without recursive CTEs and still
// wouldn't rank by path distance the way a graph traversal does natively.
app.get('/api/projects/:id/candidates', wrap(async (req, res) => {
  const { id } = req.params;
  const rows = await runQuery(`
    MATCH (p:Project {id: $id})-[:REQUIRES]->(reqSkill:Skill)
    MATCH (p)<-[:POSTED]-(client:Client)
    MATCH (f:Freelancer)-[:HAS_SKILL]->(reqSkill)
    OPTIONAL MATCH (trusted:Freelancer)-[:WORKED_ON]->(:Project)<-[:POSTED]-(client)
    OPTIONAL MATCH path = (trusted)-[:REFERRED*1..3]->(f)
    WITH f, reqSkill, min(length(path)) AS referralDistance
    RETURN f.id AS id, f.name AS name, f.rating AS rating,
           collect(DISTINCT reqSkill.name) AS matchedSkills,
           count(DISTINCT reqSkill) AS matchedSkillCount,
           min(referralDistance) AS closestReferralHops
    ORDER BY matchedSkillCount DESC, closestReferralHops ASC, f.rating DESC
  `, { id });
  res.json(deepConvertInts(rows));
}));

// CORE QUERY 2 (multi-hop, variable-length path — the "SQL-awkward" query):
// Shortest referral chain between two freelancers, showing the trust path.
app.get('/api/referral-path', wrap(async (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) {
    return res.status(400).json({ error: 'Both "from" and "to" freelancer ids are required.' });
  }
  const rows = await runQuery(`
    MATCH (a:Freelancer {id: $from}), (b:Freelancer {id: $to})
    MATCH path = shortestPath((a)-[:REFERRED*1..6]->(b))
    RETURN [n IN nodes(path) | {id: n.id, name: n.name}] AS chain,
           length(path) AS hops
  `, { from, to });
  const row = rows[0];
  if (!row) return res.json({ chain: [], hops: null });
  // Neo4j integers come back as Integer objects (not plain JS numbers) — convert for JSON.
  res.json({ chain: row.chain, hops: neo4jInt(row.hops) });
}));

// Skill-adjacency: which skills most commonly co-occur on the same freelancer
// (2-hop: Skill <- Freelancer -> Skill). Useful for "people who know X also know Y".
app.get('/api/skills/:name/related', wrap(async (req, res) => {
  const { name } = req.params;
  const rows = await runQuery(`
    MATCH (s:Skill {name: $name})<-[:HAS_SKILL]-(f:Freelancer)-[:HAS_SKILL]->(related:Skill)
    WHERE related <> s
    RETURN related.name AS skill, count(DISTINCT f) AS sharedFreelancers
    ORDER BY sharedFreelancers DESC
  `, { name });
  res.json(deepConvertInts(rows));
}));

app.get('/api/freelancers/:id', wrap(async (req, res) => {
  const { id } = req.params;
  const rows = await runQuery(`
    MATCH (f:Freelancer {id: $id})
    OPTIONAL MATCH (f)-[:HAS_SKILL]->(s:Skill)
    OPTIONAL MATCH (f)-[w:WORKED_ON]->(proj:Project)<-[:POSTED]-(cl:Client)
    OPTIONAL MATCH (f)-[:REFERRED]->(referred:Freelancer)
    OPTIONAL MATCH (referrer:Freelancer)-[:REFERRED]->(f)
    RETURN f.id AS id, f.name AS name, f.rating AS rating,
           collect(DISTINCT s.name) AS skills,
           collect(DISTINCT {title: proj.title, client: cl.name, score: w.reviewScore}) AS history,
           collect(DISTINCT referred.name) AS referred,
           collect(DISTINCT referrer.name) AS referredBy
  `, { id });
  if (!rows.length) return res.status(404).json({ error: 'Freelancer not found' });
  res.json(deepConvertInts(rows[0]));
}));

// NEW: network-wide stats for the dashboard header.
app.get('/api/stats', wrap(async (req, res) => {
  const rows = await runQuery(`
    MATCH (f:Freelancer) WITH count(f) AS freelancers
    MATCH (c:Client) WITH freelancers, count(c) AS clients
    MATCH (p:Project) WITH freelancers, clients, count(p) AS projects
    MATCH (s:Skill) WITH freelancers, clients, projects, count(s) AS skills
    MATCH ()-[r:REFERRED]->() WITH freelancers, clients, projects, skills, count(r) AS referrals
    OPTIONAL MATCH path = shortestPath((a:Freelancer)-[:REFERRED*]->(b:Freelancer))
    WHERE a <> b
    RETURN freelancers, clients, projects, skills, referrals,
           max(length(path)) AS longestChain
  `);
  res.json(deepConvertInts(rows[0] || {}));
}));

// NEW: whole referral network as nodes + edges, for the force-graph visualization.
app.get('/api/graph/referral-network', wrap(async (req, res) => {
  const rows = await runQuery(`
    MATCH (f:Freelancer)
    OPTIONAL MATCH (f)-[w:WORKED_ON]->(:Project)
    WITH f, count(w) AS projectsCompleted
    RETURN collect(DISTINCT {id: f.id, name: f.name, rating: f.rating, projectsCompleted: projectsCompleted}) AS nodes
  `);
  const edgeRows = await runQuery(`
    MATCH (a:Freelancer)-[:REFERRED]->(b:Freelancer)
    RETURN collect(DISTINCT {source: a.id, target: b.id}) AS edges
  `);
  res.json(deepConvertInts({ nodes: rows[0]?.nodes || [], edges: edgeRows[0]?.edges || [] }));
}));

// NEW: skill co-occurrence graph — freelancers and skills as nodes, HAS_SKILL as edges.
app.get('/api/graph/skill-network', wrap(async (req, res) => {
  const rows = await runQuery(`
    MATCH (f:Freelancer)-[:HAS_SKILL]->(s:Skill)
    RETURN collect(DISTINCT {id: f.id, label: f.name, type: 'freelancer'}) AS freelancerNodes,
           collect(DISTINCT {id: s.name, label: s.name, type: 'skill'}) AS skillNodes,
           collect(DISTINCT {source: f.id, target: s.name}) AS edges
  `);
  const row = rows[0] || { freelancerNodes: [], skillNodes: [], edges: [] };
  res.json(deepConvertInts({
    nodes: [...row.freelancerNodes, ...row.skillNodes],
    edges: row.edges,
  }));
}));

// NEW: exposes the exact Cypher text behind each named query, for the "View Cypher" UI toggle.
// This is static documentation of queries defined above — not itself a live query.
const QUERY_TEXT = {
  candidates: `MATCH (p:Project {id: $id})-[:REQUIRES]->(reqSkill:Skill)
MATCH (p)<-[:POSTED]-(client:Client)
MATCH (f:Freelancer)-[:HAS_SKILL]->(reqSkill)
OPTIONAL MATCH (trusted:Freelancer)-[:WORKED_ON]->(:Project)<-[:POSTED]-(client)
OPTIONAL MATCH path = (trusted)-[:REFERRED*1..3]->(f)
WITH f, reqSkill, min(length(path)) AS referralDistance
RETURN f.id AS id, f.name AS name, f.rating AS rating,
       collect(DISTINCT reqSkill.name) AS matchedSkills,
       count(DISTINCT reqSkill) AS matchedSkillCount,
       min(referralDistance) AS closestReferralHops
ORDER BY matchedSkillCount DESC, closestReferralHops ASC, f.rating DESC`,
  referralPath: `MATCH (a:Freelancer {id: $from}), (b:Freelancer {id: $to})
MATCH path = shortestPath((a)-[:REFERRED*1..6]->(b))
RETURN [n IN nodes(path) | {id: n.id, name: n.name}] AS chain,
       length(path) AS hops`,
  relatedSkills: `MATCH (s:Skill {name: $name})<-[:HAS_SKILL]-(f:Freelancer)-[:HAS_SKILL]->(related:Skill)
WHERE related <> s
RETURN related.name AS skill, count(DISTINCT f) AS sharedFreelancers
ORDER BY sharedFreelancers DESC`,
};
app.get('/api/queries/:name', (req, res) => {
  const text = QUERY_TEXT[req.params.name];
  if (!text) return res.status(404).json({ error: 'Unknown query name' });
  res.json({ name: req.params.name, cypher: text });
});

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

app.listen(PORT, () => {
  console.log(`SkillLink API running on http://localhost:${PORT}`);
});

process.on('SIGINT', async () => {
  await closeDriver();
  process.exit(0);
});
