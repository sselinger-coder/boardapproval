// ---- Config ----
const API = '/api';

// ---- State ----
let token = localStorage.getItem('bv_token') || '';
let currentMember = null;
let currentBoard = null;
let currentItemId = null;
let pollInterval = null;

// ---- API helpers ----
async function api(method, path, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Member-Token': token } : {}) },
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(API + path, opts);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || 'Request failed');
  }
  if (res.status === 204) return null;
  return res.json();
}

const get = (p) => api('GET', p);
const post = (p, b) => api('POST', p, b);
const put = (p, b) => api('PUT', p, b);

// ---- DOM helpers ----
const $ = (id) => document.getElementById(id);
const show = (id) => $(id).classList.remove('hidden');
const hide = (id) => $(id).classList.add('hidden');

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function typLabel(type) {
  return {
    financial_report: 'Financial Report',
    budget_approval: 'Budget Approval',
    policy_change: 'Policy Change',
    election: 'Election',
    other: 'Other',
  }[type] || type;
}

function statusBadge(status, result) {
  if (status === 'open') return `<span class="badge badge-open">● Open</span>`;
  if (status === 'draft') return `<span class="badge badge-draft">Draft</span>`;
  if (status === 'closed') {
    const res = result ? `<span class="badge badge-${result}">${result.charAt(0).toUpperCase() + result.slice(1)}</span>` : '';
    return `<span class="badge badge-closed">Closed</span> ${res}`;
  }
  return '';
}

function voteChoiceBadge(choice) {
  const map = { approve: '#1a7f4e', reject: '#c0392b', abstain: '#868e96' };
  const color = map[choice] || '#868e96';
  return `<span style="color:${color};font-weight:600;text-transform:capitalize">${choice}</span>`;
}

// ---- Routing ----
function showPage(name) {
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
  const page = $(`page-${name}`);
  if (page) page.classList.remove('hidden');

  document.querySelectorAll('.topbar-nav a').forEach(a => {
    a.classList.toggle('active', a.dataset.page === name);
  });

  if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
}

// ---- Auth ----
async function doLogin() {
  const t = $('token-input').value.trim();
  if (!t) return;
  token = t;
  try {
    await loadApp();
    localStorage.setItem('bv_token', token);
    hide('login-error');
  } catch (e) {
    $('login-error').textContent = 'Invalid token. Please check and try again.';
    show('login-error');
  }
}

function doLogout() {
  localStorage.removeItem('bv_token');
  token = '';
  currentMember = null;
  currentBoard = null;
  if (pollInterval) clearInterval(pollInterval);
  hide('view-app');
  show('view-login');
  $('token-input').value = '';
}

// ---- App init ----
async function loadApp() {
  currentMember = await get('/members/me');
  const boards = await get('/boards');
  currentBoard = boards.find(b => b.id === currentMember.board_id) || boards[0];

  hide('view-login');
  show('view-app');

  $('user-name-display').textContent = currentMember.name;
  const badge = $('user-role-badge');
  badge.textContent = currentMember.role;

  buildNav();
  await loadDashboard();
}

function buildNav() {
  const nav = $('topbar-nav');
  nav.innerHTML = '';
  const pages = [
    { page: 'dashboard', label: 'Dashboard', fn: loadDashboard },
    { page: 'members', label: 'Members', fn: loadMembers },
  ];
  pages.forEach(({ page, label, fn }) => {
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = label;
    a.dataset.page = page;
    a.addEventListener('click', e => { e.preventDefault(); fn(); });
    nav.appendChild(a);
  });
}

// ---- Dashboard ----
async function loadDashboard() {
  showPage('dashboard');
  const items = await get(`/boards/${currentBoard.id}/items`);

  $('board-title').textContent = currentBoard.name;
  $('board-description').textContent = currentBoard.description;

  // Stats
  const open = items.filter(i => i.status === 'open');
  const closed = items.filter(i => i.status === 'closed');
  const myVotes = items.filter(i => i.status === 'open' && i.my_vote);
  const pending = open.length - myVotes.length;

  $('dashboard-stats').innerHTML = `
    <div class="stat-card">
      <div class="stat-icon" style="background:#e8f0fe"><svg width="22" height="22" fill="none" stroke="#2e7df7" stroke-width="2" viewBox="0 0 24 24"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg></div>
      <div><div class="stat-value" style="color:#2e7df7">${open.length}</div><div class="stat-label">Open Votes</div></div>
    </div>
    <div class="stat-card">
      <div class="stat-icon" style="background:#fef3cd"><svg width="22" height="22" fill="none" stroke="#b45309" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg></div>
      <div><div class="stat-value" style="color:#b45309">${pending}</div><div class="stat-label">Awaiting My Vote</div></div>
    </div>
    <div class="stat-card">
      <div class="stat-icon" style="background:#d4f0e2"><svg width="22" height="22" fill="none" stroke="#1a7f4e" stroke-width="2" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></div>
      <div><div class="stat-value" style="color:#1a7f4e">${closed.length}</div><div class="stat-label">Closed</div></div>
    </div>
    <div class="stat-card">
      <div class="stat-icon" style="background:#f1f3f5"><svg width="22" height="22" fill="none" stroke="#495057" stroke-width="2" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></div>
      <div><div class="stat-value" style="color:#495057">${currentBoard.member_count}</div><div class="stat-label">Members</div></div>
    </div>
  `;

  // Open items cards
  const openList = $('open-items-list');
  if (open.length === 0) {
    openList.innerHTML = '<p class="text-muted">No open votes at this time.</p>';
  } else {
    openList.innerHTML = '';
    open.forEach(item => {
      const card = el('div', 'item-card');
      const t = item.tally;
      const total = t.total_members || 1;
      const pct = Math.round((t.approve / total) * 100);
      const voted = item.my_vote
        ? `<span class="voted-indicator" style="color:#1a7f4e">✓ Voted: ${item.my_vote}</span>`
        : `<span class="voted-indicator" style="color:#b45309">Awaiting your vote</span>`;
      card.innerHTML = `
        <div class="item-card-type type-${item.item_type}">${typLabel(item.item_type)}</div>
        <div class="item-card-title">${item.title}</div>
        <div class="item-card-desc">${item.description}</div>
        <div class="item-card-footer">
          ${voted}
          <span class="text-muted">${t.total_voted}/${t.total_members} voted</span>
        </div>
      `;
      card.addEventListener('click', () => loadItem(item.id));
      openList.appendChild(card);
    });
  }

  // All items table
  const tbody = $('items-tbody');
  tbody.innerHTML = '';
  if (items.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No motions yet.</td></tr>';
  } else {
    items.forEach(item => {
      const tr = el('tr');
      tr.innerHTML = `
        <td style="font-weight:500">${item.title}</td>
        <td><span class="type-${item.item_type}" style="font-size:13px;font-weight:600">${typLabel(item.item_type)}</span></td>
        <td>${statusBadge(item.status, item.result)}</td>
        <td><span class="text-muted">${item.tally.total_voted}/${item.tally.total_members}</span></td>
        <td><button class="btn btn-ghost btn-sm">View →</button></td>
      `;
      tr.addEventListener('click', () => loadItem(item.id));
      tbody.appendChild(tr);
    });
  }

  // Admin: show new item button
  const btn = $('new-item-btn');
  if (currentMember.role === 'admin') btn.classList.remove('hidden');
  btn.onclick = () => openNewItemModal();
}

// ---- Item detail ----
async function loadItem(itemId) {
  currentItemId = itemId;
  showPage('item');

  const refresh = async () => {
    const item = await get(`/boards/${currentBoard.id}/items/${itemId}`);
    renderItem(item);
    if (currentMember.role === 'admin' && item.status !== 'draft') {
      const votes = await get(`/boards/${currentBoard.id}/items/${itemId}/votes`);
      renderAdminVotes(votes, item.tally.total_members);
    }
  };

  await refresh();
  // Poll every 5s when open
  pollInterval = setInterval(async () => {
    const item = await get(`/boards/${currentBoard.id}/items/${itemId}`).catch(() => null);
    if (item) {
      renderItem(item);
      if (currentMember.role === 'admin' && item.status !== 'draft') {
        const votes = await get(`/boards/${currentBoard.id}/items/${itemId}/votes`).catch(() => []);
        renderAdminVotes(votes, item.tally.total_members);
      }
    }
  }, 5000);

  $('back-btn').onclick = () => { if (pollInterval) clearInterval(pollInterval); loadDashboard(); };
}

function renderItem(item) {
  const typColors = { financial_report: '#1565c0', budget_approval: '#1a7f4e', policy_change: '#7b1fa2', election: '#b45309', other: '#868e96' };
  $('detail-type-badge').innerHTML = `<span style="color:${typColors[item.item_type] || '#868e96'};font-weight:600;font-size:13px;text-transform:uppercase;letter-spacing:.5px">${typLabel(item.item_type)}</span>`;
  $('detail-title').textContent = item.title;
  $('detail-description').textContent = item.description;
  $('detail-status-bar').innerHTML = statusBadge(item.status, item.result);

  // Tally bars
  const t = item.tally;
  const total = t.total_members || 1;
  $('tally-bars').innerHTML = `
    ${tallyBar('Approve', t.approve, total, 'fill-approve', '#1a7f4e')}
    ${tallyBar('Reject', t.reject, total, 'fill-reject', '#c0392b')}
    ${tallyBar('Abstain', t.abstain, total, 'fill-abstain', '#868e96')}
    ${tallyBar('Not Voted', t.not_voted, total, 'fill-not-voted', '#adb5bd')}
  `;
  $('tally-summary').innerHTML = `
    <span>${t.total_voted} of ${t.total_members} members have voted</span>
    ${item.closed_at ? `<span>Closed: ${new Date(item.closed_at).toLocaleDateString()}</span>` : ''}
  `;

  // Vote panel
  const panel = $('vote-panel');
  const resultBanner = $('result-banner');
  if (item.status === 'open') {
    panel.classList.remove('hidden');
    resultBanner.classList.add('hidden');
    const lbl = $('vote-current-label');
    lbl.textContent = item.my_vote ? `Your current vote: ${item.my_vote}. You may change it below.` : 'You have not voted yet.';
    document.querySelectorAll('.vote-btn').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.choice === item.my_vote);
    });
  } else {
    panel.classList.add('hidden');
    if (item.status === 'closed' && item.result) {
      const icons = { passed: '✓', failed: '✗', tie: '=' };
      const labels = { passed: 'Motion Passed', failed: 'Motion Failed', tie: 'Result: Tie' };
      resultBanner.className = `result-banner ${item.result}`;
      resultBanner.innerHTML = `<span style="font-size:24px">${icons[item.result]}</span> ${labels[item.result]}`;
      resultBanner.classList.remove('hidden');
    }
  }

  // Admin controls
  const adminCtrl = $('admin-controls');
  if (currentMember.role === 'admin') {
    adminCtrl.classList.remove('hidden');
    const sc = $('status-controls');
    sc.innerHTML = '';
    if (item.status === 'draft') {
      const btn = el('button', 'btn btn-primary', '▶ Open Voting');
      btn.onclick = () => changeStatus(item.id, 'open');
      sc.appendChild(btn);
    } else if (item.status === 'open') {
      const btn = el('button', 'btn btn-danger', '■ Close Voting');
      btn.onclick = () => changeStatus(item.id, 'closed');
      sc.appendChild(btn);
    } else {
      sc.innerHTML = '<p class="text-muted" style="font-size:13px">Voting is closed.</p>';
    }
  } else {
    adminCtrl.classList.add('hidden');
  }
}

function tallyBar(label, count, total, fillClass, color) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return `
    <div class="tally-bar-row">
      <div class="tally-bar-label">
        <span style="color:${color}">${label}</span>
        <span>${count} <span style="color:#868e96;font-weight:400">(${pct}%)</span></span>
      </div>
      <div class="tally-bar-track">
        <div class="tally-bar-fill ${fillClass}" style="width:${pct}%"></div>
      </div>
    </div>
  `;
}

function renderAdminVotes(votes, totalMembers) {
  const list = $('votes-list');
  if (!votes.length) {
    list.innerHTML = '<p class="text-muted" style="font-size:13px">No votes cast yet.</p>';
    return;
  }
  list.innerHTML = votes.map(v => `
    <div class="vote-row">
      <span class="member-name">${v.member_name || 'Member'}</span>
      ${voteChoiceBadge(v.choice)}
    </div>
  `).join('');
}

async function changeStatus(itemId, status) {
  try {
    await put(`/boards/${currentBoard.id}/items/${itemId}/status`, { status });
    const item = await get(`/boards/${currentBoard.id}/items/${itemId}`);
    renderItem(item);
  } catch (e) {
    alert(e.message);
  }
}

// ---- Vote casting ----
document.querySelectorAll('.vote-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    if (!currentItemId) return;
    const choice = btn.dataset.choice;
    hide('vote-error');
    try {
      const item = await post(`/boards/${currentBoard.id}/items/${currentItemId}/votes`, { choice });
      renderItem(item);
    } catch (e) {
      $('vote-error').textContent = e.message;
      show('vote-error');
    }
  });
});

// ---- Members ----
async function loadMembers() {
  showPage('members');
  const members = await get(`/boards/${currentBoard.id}/members`);
  const isAdmin = currentMember.role === 'admin';

  const header = $('token-col-header');
  if (isAdmin) header.classList.remove('hidden');
  else header.classList.add('hidden');

  const addBtn = $('add-member-btn');
  if (isAdmin) addBtn.classList.remove('hidden');
  addBtn.onclick = () => openAddMemberModal();

  const tbody = $('members-tbody');
  tbody.innerHTML = '';
  members.forEach(m => {
    const tr = el('tr');
    tr.innerHTML = `
      <td style="font-weight:500">${m.name} ${m.id === currentMember.id ? '<span style="font-size:11px;color:#2e7df7">(you)</span>' : ''}</td>
      <td class="text-muted">${m.email || '—'}</td>
      <td><span class="badge ${m.role === 'admin' ? 'badge-open' : 'badge-closed'}">${m.role}</span></td>
      ${isAdmin ? `<td class="token-cell">${m.token || '—'}</td>` : ''}
    `;
    tbody.appendChild(tr);
  });
}

// ---- Modals ----
function openModal(title, bodyHtml, submitLabel, onSubmit) {
  $('modal-title').textContent = title;
  $('modal-body').innerHTML = bodyHtml;
  $('modal-submit').textContent = submitLabel;
  show('modal-overlay');

  $('modal-submit').onclick = async () => {
    try {
      await onSubmit();
      hide('modal-overlay');
    } catch (e) {
      const err = $('modal-body').querySelector('.modal-error');
      if (err) { err.textContent = e.message; err.classList.remove('hidden'); }
      else alert(e.message);
    }
  };
}

function openNewItemModal() {
  openModal('New Motion', `
    <div class="form-group">
      <label>Title</label>
      <input id="m-title" type="text" placeholder="e.g. Q2 Financial Report Approval" />
    </div>
    <div class="form-group">
      <label>Type</label>
      <select id="m-type">
        <option value="financial_report">Financial Report</option>
        <option value="budget_approval">Budget Approval</option>
        <option value="policy_change">Policy Change</option>
        <option value="election">Election</option>
        <option value="other">Other</option>
      </select>
    </div>
    <div class="form-group">
      <label>Description</label>
      <textarea id="m-desc" placeholder="Provide details about this motion..."></textarea>
    </div>
    <p class="error-text hidden modal-error"></p>
  `, 'Create Motion', async () => {
    const title = $('m-title').value.trim();
    if (!title) throw new Error('Title is required');
    await post(`/boards/${currentBoard.id}/items`, {
      title,
      item_type: $('m-type').value,
      description: $('m-desc').value.trim(),
    });
    await loadDashboard();
  });
}

function openAddMemberModal() {
  openModal('Add Board Member', `
    <div class="form-group">
      <label>Full Name</label>
      <input id="m-name" type="text" placeholder="e.g. Jane Smith" />
    </div>
    <div class="form-group">
      <label>Email</label>
      <input id="m-email" type="email" placeholder="jane@example.com" />
    </div>
    <div class="form-group">
      <label>Role</label>
      <select id="m-role">
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </select>
    </div>
    <p class="error-text hidden modal-error"></p>
  `, 'Add Member', async () => {
    const name = $('m-name').value.trim();
    if (!name) throw new Error('Name is required');
    const result = await post(`/boards/${currentBoard.id}/members`, {
      name,
      email: $('m-email').value.trim(),
      role: $('m-role').value,
    });
    alert(`Member added!\n\nAccess token:\n${result.token}\n\nShare this token with the new member.`);
    await loadMembers();
  });
}

// ---- Modal close ----
$('modal-close').addEventListener('click', () => hide('modal-overlay'));
$('modal-cancel').addEventListener('click', () => hide('modal-overlay'));
$('modal-overlay').addEventListener('click', e => { if (e.target === $('modal-overlay')) hide('modal-overlay'); });

// ---- Login handlers ----
$('login-btn').addEventListener('click', doLogin);
$('token-input').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
$('logout-btn').addEventListener('click', doLogout);

// ---- Bootstrap ----
(async () => {
  if (token) {
    try {
      await loadApp();
    } catch {
      show('view-login');
    }
  } else {
    show('view-login');
  }
})();
