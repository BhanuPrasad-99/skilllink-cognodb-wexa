const API = '/api';

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstChild;
}

function showView(name) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${name}`).classList.add('active');
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
}

document.getElementById('tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  showView(btn.dataset.view);
  if (btn.dataset.view === 'freelancers') loadFreelancers();
  if (btn.dataset.view === 'path') loadPathSelectors();
  if (btn.dataset.view === 'network') loadNetworkGraph('referral');
});

// ---------- Cypher viewer toggle ----------
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('.cypher-toggle');
  if (!btn) return;
  const name = btn.dataset.cypher;
  const box = document.getElementById(`cypher-${name}`);
  if (box.classList.contains('hidden')) {
    if (!box.textContent) {
      try {
        const data = await api(`/queries/${name}`);
        box.textContent = data.cypher;
      } catch (err) {
        box.textContent = 'Could not load query text.';
      }
    }
    box.classList.remove('hidden');
    btn.textContent = '{ } Hide Cypher';
  } else {
    box.classList.add('hidden');
    btn.textContent = '{ } View Cypher';
  }
});

// ---------- Stats bar ----------
async function loadStats() {
  const bar = document.getElementById('statsBar');
  try {
    const s = await api('/stats');
    bar.innerHTML = `
      <span><span class="stat-num">${s.freelancers ?? 0}</span>freelancers</span>
      <span><span class="stat-num">${s.clients ?? 0}</span>clients</span>
      <span><span class="stat-num">${s.projects ?? 0}</span>projects</span>
      <span><span class="stat-num">${s.skills ?? 0}</span>skills</span>
      <span><span class="stat-num">${s.referrals ?? 0}</span>referral edges</span>
      <span><span class="stat-num">${s.longestChain ?? '—'}</span>longest referral chain</span>
    `;
  } catch (err) {
    bar.innerHTML = '';
  }
}

// ---------- Network graph (vis-network) ----------
let networkInstance = null;
async function loadNetworkGraph(kind) {
  document.querySelectorAll('.graph-btn').forEach((b) => b.classList.toggle('active', b.dataset.graph === kind));
  const container = document.getElementById('graphContainer');
  container.innerHTML = '<div class="loading">Loading graph…</div>';
  try {
    const endpoint = kind === 'referral' ? '/graph/referral-network' : '/graph/skill-network';
    const data = await api(endpoint);
    container.innerHTML = '';

    let nodes, edges;
    if (kind === 'referral') {
      nodes = new vis.DataSet(data.nodes.map((n) => ({
        id: n.id,
        label: n.name,
        color: { background: '#1e222b', border: '#6ee7b7' },
        font: { color: '#e9ebf0', size: 13 },
        shape: 'dot',
        size: 14 + (n.projectsCompleted || 0) * 3,
      })));
      edges = new vis.DataSet(data.edges.map((e) => ({
        from: e.source, to: e.target, arrows: 'to',
        color: { color: '#7dd3fc', opacity: 0.6 },
      })));
    } else {
      nodes = new vis.DataSet(data.nodes.map((n) => ({
        id: n.id,
        label: n.label,
        shape: n.type === 'skill' ? 'box' : 'dot',
        color: n.type === 'skill'
          ? { background: '#1e222b', border: '#fbbf24' }
          : { background: '#1e222b', border: '#6ee7b7' },
        font: { color: '#e9ebf0', size: 12 },
        size: n.type === 'skill' ? 12 : 16,
      })));
      edges = new vis.DataSet(data.edges.map((e) => ({
        from: e.source, to: e.target,
        color: { color: '#4b5563', opacity: 0.5 },
      })));
    }

    if (networkInstance) networkInstance.destroy();
    networkInstance = new vis.Network(container, { nodes, edges }, {
      physics: { stabilization: true, barnesHut: { gravitationalConstant: -3000, springLength: 120 } },
      interaction: { hover: true },
      edges: { smooth: { type: 'continuous' } },
    });
  } catch (err) {
    container.innerHTML = `<div class="error-msg">${err.message}</div>`;
  }
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('.graph-btn');
  if (!btn) return;
  loadNetworkGraph(btn.dataset.graph);
});

document.addEventListener('click', (e) => {
  const back = e.target.closest('[data-back]');
  if (back) showView(back.dataset.back);
});

async function api(path) {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || body.error || `Request failed (${res.status})`);
  }
  return res.json();
}

async function checkHealth() {
  const badge = document.getElementById('dbStatus');
  try {
    await api('/health');
    badge.textContent = 'DB connected';
    badge.className = 'db-status ok';
  } catch (err) {
    badge.textContent = 'DB unreachable';
    badge.className = 'db-status err';
  }
}

function loadingCard(container) {
  container.innerHTML = '<div class="loading">Loading…</div>';
}
function errorCard(container, msg) {
  container.innerHTML = `<div class="error-msg">${msg}</div>`;
}
function emptyCard(container, msg = 'No results found.') {
  container.innerHTML = `<div class="empty-state">${msg}</div>`;
}

// ---------- Projects ----------
async function loadProjects() {
  const container = document.getElementById('projectsList');
  loadingCard(container);
  try {
    const projects = await api('/projects');
    if (!projects.length) return emptyCard(container, 'No projects yet — run the seed script.');
    container.innerHTML = '';
    projects.forEach((p) => {
      const card = el(`
        <div class="card">
          <h3>${p.title}</h3>
          <div class="meta">${p.clientName} · ${p.industry} · $${p.budget}</div>
          <div class="chips">${p.requiredSkills.map((s) => `<span class="chip">${s}</span>`).join('')}</div>
        </div>
      `);
      card.addEventListener('click', () => loadCandidates(p.id, p.title));
      container.appendChild(card);
    });
  } catch (err) {
    errorCard(container, err.message);
  }
}

async function loadCandidates(projectId, title) {
  showView('candidates');
  document.getElementById('candidatesTitle').textContent = `Candidates for "${title}"`;
  document.getElementById('candidatesSub').textContent =
    'Ranked by matched required skills, then by referral distance from freelancers the client already trusts.';
  const container = document.getElementById('candidatesList');
  loadingCard(container);
  try {
    const rows = await api(`/projects/${projectId}/candidates`);
    if (!rows.length) return emptyCard(container, 'No matching freelancers found.');
    container.innerHTML = '';
    rows.forEach((f) => {
      const hop = f.closestReferralHops != null
        ? `<div class="hop-badge">${f.closestReferralHops} referral hop(s) from a trusted freelancer</div>`
        : '';
      const card = el(`
        <div class="card">
          <h3>${f.name}</h3>
          <div class="rating">★ ${f.rating}</div>
          <div class="chips">${f.matchedSkills.map((s) => `<span class="chip match">${s}</span>`).join('')}</div>
          ${hop}
        </div>
      `);
      card.addEventListener('click', () => loadFreelancerDetail(f.id));
      container.appendChild(card);
    });
  } catch (err) {
    errorCard(container, err.message);
  }
}

// ---------- Freelancers ----------
async function loadFreelancers() {
  const container = document.getElementById('freelancersList');
  loadingCard(container);
  try {
    const rows = await api('/freelancers');
    if (!rows.length) return emptyCard(container, 'No freelancers yet — run the seed script.');
    container.innerHTML = '';
    rows.forEach((f) => {
      const avg = f.avgReview != null ? f.avgReview.toFixed(1) : '—';
      const card = el(`
        <div class="card">
          <h3>${f.name}</h3>
          <div class="meta">★ ${f.rating} · ${f.projectsCompleted} projects · avg review ${avg}</div>
          <div class="chips">${f.skills.map((s) => `<span class="chip">${s}</span>`).join('')}</div>
        </div>
      `);
      card.addEventListener('click', () => loadFreelancerDetail(f.id));
      container.appendChild(card);
    });
  } catch (err) {
    errorCard(container, err.message);
  }
}

async function loadFreelancerDetail(id) {
  showView('freelancer-detail');
  const body = document.getElementById('fDetailBody');
  loadingCard(body);
  try {
    const f = await api(`/freelancers/${id}`);
    document.getElementById('fDetailName').textContent = f.name;
    const history = f.history.filter((h) => h.title);
    body.innerHTML = `
      <div class="detail-section">
        <h4>Skills</h4>
        <div class="chips">${f.skills.map((s) => `<span class="chip">${s}</span>`).join('')}</div>
      </div>
      <div class="detail-section">
        <h4>Project History</h4>
        ${history.length ? history.map((h) => `
          <div class="history-row"><span>${h.title} — ${h.client}</span><span class="rating">★ ${h.score}</span></div>
        `).join('') : '<div class="meta">No completed projects yet.</div>'}
      </div>
      <div class="detail-section">
        <h4>Referral Network</h4>
        <div class="meta">Referred by: ${f.referredBy.length ? f.referredBy.join(', ') : '—'}</div>
        <div class="meta">Has referred: ${f.referred.length ? f.referred.join(', ') : '—'}</div>
      </div>
    `;
  } catch (err) {
    errorCard(body, err.message);
  }
}

// ---------- Referral Path ----------
async function loadPathSelectors() {
  try {
    const rows = await api('/freelancers');
    const fromSel = document.getElementById('fromSelect');
    const toSel = document.getElementById('toSelect');
    if (fromSel.options.length) return; // already populated
    rows.forEach((f) => {
      fromSel.appendChild(el(`<option value="${f.id}">${f.name}</option>`));
      toSel.appendChild(el(`<option value="${f.id}">${f.name}</option>`));
    });
    toSel.selectedIndex = Math.min(1, rows.length - 1);
  } catch (err) {
    document.getElementById('pathResult').innerHTML = `<div class="error-msg">${err.message}</div>`;
  }
}

document.getElementById('findPathBtn').addEventListener('click', async () => {
  const from = document.getElementById('fromSelect').value;
  const to = document.getElementById('toSelect').value;
  const result = document.getElementById('pathResult');
  loadingCard(result);
  try {
    const data = await api(`/referral-path?from=${from}&to=${to}`);
    if (!data.chain || !data.chain.length) {
      return emptyCard(result, 'No referral path exists between these two freelancers.');
    }
    result.innerHTML = `
      <p class="sub" style="margin-bottom:14px;">${data.hops} hop(s) apart</p>
      <div class="chain">
        ${data.chain.map((n, i) => `
          ${i > 0 ? '<span class="chain-arrow">→</span>' : ''}
          <span class="chain-node">${n.name}</span>
        `).join('')}
      </div>
    `;
  } catch (err) {
    errorCard(result, err.message);
  }
});

checkHealth();
loadStats();
loadProjects();
