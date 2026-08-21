// db.js — CognoDB (openCypher over Bolt) connection using the official Neo4j driver.
// Connection details are read exclusively from environment variables — never hardcoded.
require('dotenv').config();
const neo4j = require('neo4j-driver');

const URI = process.env.COGNODB_URI;
const USER = process.env.COGNODB_USER || 'cognodb';
const PASSWORD = process.env.COGNODB_PASSWORD;

if (!URI || !PASSWORD) {
  console.error(
    '[db] Missing COGNODB_URI or COGNODB_PASSWORD environment variables. ' +
    'Copy .env.example to .env and fill in your CognoDB Cloud connection details.'
  );
}

let driver = null;

function getDriver() {
  if (driver) return driver;
  driver = neo4j.driver(URI, neo4j.auth.basic(USER, PASSWORD), {
    maxConnectionPoolSize: 20,
  });
  return driver;
}

/**
 * Run a single parameterised Cypher query and return plain JS records.
 * Never string-concatenate Cypher — always pass params.
 */
async function runQuery(cypher, params = {}) {
  const session = getDriver().session();
  try {
    const result = await session.run(cypher, params);
    return result.records.map((r) => r.toObject());
  } finally {
    await session.close();
  }
}

async function verifyConnectivity() {
  await getDriver().verifyConnectivity();
}

async function closeDriver() {
  if (driver) await driver.close();
}

module.exports = { getDriver, runQuery, verifyConnectivity, closeDriver };
