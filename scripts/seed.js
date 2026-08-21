// scripts/seed.js — loads realistic seed data into CognoDB.
// Run with: npm run seed
require('dotenv').config();
const { runQuery, closeDriver } = require('../db');

const skills = [
  'n8n Automation', 'Python', 'LLM Fine-tuning', 'Prompt Engineering', 'React',
  'Node.js', 'Data Analytics', 'SQL', 'Chatbot Development', 'Cypher / Graph DB',
  'UI/UX Design', 'DevOps', 'Web Scraping', 'REST API Design', 'TensorFlow',
];

const freelancers = [
  { id: 'f1', name: 'Bhanu Prasad', rating: 4.9, skills: ['n8n Automation', 'Chatbot Development', 'Python', 'Prompt Engineering'] },
  { id: 'f2', name: 'Ananya Rao', rating: 4.8, skills: ['React', 'UI/UX Design', 'Node.js'] },
  { id: 'f3', name: 'Rahul Mehta', rating: 4.6, skills: ['Data Analytics', 'SQL', 'Python'] },
  { id: 'f4', name: 'Sara Kim', rating: 4.7, skills: ['LLM Fine-tuning', 'TensorFlow', 'Python'] },
  { id: 'f5', name: 'Ivan Petrov', rating: 4.5, skills: ['DevOps', 'Node.js', 'REST API Design'] },
  { id: 'f6', name: 'Fatima Noor', rating: 4.9, skills: ['Web Scraping', 'Python', 'Data Analytics'] },
  { id: 'f7', name: 'Diego Alvarez', rating: 4.4, skills: ['Chatbot Development', 'Prompt Engineering', 'n8n Automation'] },
  { id: 'f8', name: 'Priya Sharma', rating: 4.8, skills: ['Cypher / Graph DB', 'Node.js', 'REST API Design'] },
  { id: 'f9', name: 'Tom Becker', rating: 4.3, skills: ['UI/UX Design', 'React'] },
  { id: 'f10', name: 'Leila Haddad', rating: 4.9, skills: ['LLM Fine-tuning', 'Prompt Engineering', 'Python'] },
];

// referrer -> referee (directed trust/referral edges, forms chains for multi-hop queries)
const referrals = [
  ['f1', 'f7'], ['f7', 'f4'], ['f4', 'f10'],
  ['f2', 'f9'], ['f9', 'f8'],
  ['f3', 'f6'], ['f6', 'f1'],
  ['f8', 'f5'], ['f5', 'f2'],
];

const clients = [
  { id: 'c1', name: 'Northwind Retail', industry: 'E-commerce' },
  { id: 'c2', name: 'Vertex Health', industry: 'Healthcare' },
  { id: 'c3', name: 'Quantify Labs', industry: 'AI Research' },
  { id: 'c4', name: 'Bright Path Edu', industry: 'EdTech' },
];

const projects = [
  { id: 'p1', title: 'Automated WhatsApp Support Bot', clientId: 'c1', budget: 1200, requires: ['n8n Automation', 'Chatbot Development', 'Prompt Engineering'] },
  { id: 'p2', title: 'Patient Intake Dashboard', clientId: 'c2', budget: 3000, requires: ['React', 'UI/UX Design', 'Node.js'] },
  { id: 'p3', title: 'Domain-Specific LLM Fine-tune', clientId: 'c3', budget: 5000, requires: ['LLM Fine-tuning', 'TensorFlow', 'Python'] },
  { id: 'p4', title: 'Student Engagement Analytics', clientId: 'c4', budget: 1800, requires: ['Data Analytics', 'SQL', 'Python'] },
  { id: 'p5', title: 'Graph-Based Recommendation API', clientId: 'c3', budget: 2600, requires: ['Cypher / Graph DB', 'REST API Design', 'Node.js'] },
  { id: 'p6', title: 'Price Monitoring Scraper', clientId: 'c1', budget: 900, requires: ['Web Scraping', 'Python'] },
];

// completed engagements: freelancer worked on project, with a review score
const worked = [
  ['f1', 'p1', 5], ['f7', 'p1', 4],
  ['f2', 'p2', 5], ['f9', 'p2', 4],
  ['f4', 'p3', 5], ['f10', 'p3', 5],
  ['f3', 'p4', 4], ['f6', 'p4', 5],
  ['f8', 'p5', 5],
  ['f6', 'p6', 4],
];

async function seed() {
  console.log('Wiping existing data...');
  await runQuery('MATCH (n) DETACH DELETE n');

  console.log('Creating constraints...');
  await runQuery('CREATE CONSTRAINT freelancer_id IF NOT EXISTS FOR (f:Freelancer) REQUIRE f.id IS UNIQUE');
  await runQuery('CREATE CONSTRAINT skill_name IF NOT EXISTS FOR (s:Skill) REQUIRE s.name IS UNIQUE');
  await runQuery('CREATE CONSTRAINT client_id IF NOT EXISTS FOR (c:Client) REQUIRE c.id IS UNIQUE');
  await runQuery('CREATE CONSTRAINT project_id IF NOT EXISTS FOR (p:Project) REQUIRE p.id IS UNIQUE');

  console.log('Loading skills...');
  for (const name of skills) {
    await runQuery('MERGE (s:Skill {name: $name})', { name });
  }

  console.log('Loading freelancers + HAS_SKILL...');
  for (const f of freelancers) {
    await runQuery(
      'MERGE (f:Freelancer {id: $id}) SET f.name = $name, f.rating = $rating',
      { id: f.id, name: f.name, rating: f.rating }
    );
    for (const skill of f.skills) {
      await runQuery(
        `MATCH (f:Freelancer {id: $id}), (s:Skill {name: $skill})
         MERGE (f)-[:HAS_SKILL]->(s)`,
        { id: f.id, skill }
      );
    }
  }

  console.log('Loading referrals...');
  for (const [from, to] of referrals) {
    await runQuery(
      `MATCH (a:Freelancer {id: $from}), (b:Freelancer {id: $to})
       MERGE (a)-[:REFERRED]->(b)`,
      { from, to }
    );
  }

  console.log('Loading clients...');
  for (const c of clients) {
    await runQuery(
      'MERGE (c:Client {id: $id}) SET c.name = $name, c.industry = $industry',
      c
    );
  }

  console.log('Loading projects + POSTED + REQUIRES...');
  for (const p of projects) {
    await runQuery(
      `MATCH (c:Client {id: $clientId})
       MERGE (p:Project {id: $id}) SET p.title = $title, p.budget = $budget
       MERGE (c)-[:POSTED]->(p)`,
      { id: p.id, title: p.title, budget: p.budget, clientId: p.clientId }
    );
    for (const skill of p.requires) {
      await runQuery(
        `MATCH (p:Project {id: $id}), (s:Skill {name: $skill})
         MERGE (p)-[:REQUIRES]->(s)`,
        { id: p.id, skill }
      );
    }
  }

  console.log('Loading WORKED_ON + reviews...');
  for (const [freelancerId, projectId, score] of worked) {
    await runQuery(
      `MATCH (f:Freelancer {id: $freelancerId}), (p:Project {id: $projectId})
       MERGE (f)-[r:WORKED_ON]->(p)
       SET r.reviewScore = $score`,
      { freelancerId, projectId, score }
    );
  }

  console.log('Seed complete.');
  await closeDriver();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
