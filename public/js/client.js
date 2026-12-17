// ========================================
// CLIENT DASHBOARD LOGIC - Laha Studios
// ========================================

let meName = '';

async function init() {
  try {
    const me = await fetchJson('/api/auth/me');
    if (!me.user || me.user.role !== 'client') {
      window.location.href = '/client/login';
      return;
    }
    meName = me.user.name;
    document.getElementById('userName').textContent = me.user.name;
    document.getElementById('greetName').textContent = me.user.name;
    loadOverview();
  } catch (e) {
    window.location.href = '/client/login';
  }
}

function showSection(name, e) {
  if (e) e.preventDefault();
  document.querySelectorAll('.sidebar a').forEach(a => a.classList.remove('active'));
  if (e && e.target.closest('a')) e.target.closest('a').classList.add('active');
  document.querySelectorAll('.section').forEach(s => (s.style.display = 'none'));
  document.getElementById('sec-' + name).style.display = 'block';
  if (name === 'overview') loadOverview();
  else if (name === 'growth') loadGrowth();
  else if (name === 'images') loadImages();
  else if (name === 'messages') loadMessages();
}

async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/client/login';
}

// ---------- Overview ----------
async function loadOverview() {
  try {
    const [analyticsRes, imagesRes, messagesRes] = await Promise.all([
      fetchJson('/api/client/analytics'),
      fetchJson('/api/client/images'),
      fetchJson('/api/client/messages')
    ]);
    const gained = analyticsRes.gained || [];
    const maintaining = analyticsRes.maintaining || [];
    const images = imagesRes.images || [];
    const unread = (messagesRes.messages || []).filter(m => !m.is_read).length;

    document.getElementById('overviewStats').innerHTML = `
      <div class="stat-card"><div class="value">${gained.length}</div><div class="label">Growth Gained</div></div>
      <div class="stat-card"><div class="value">${maintaining.length}</div><div class="label">Maintaining Well</div></div>
      <div class="stat-card"><div class="value">${images.length}</div><div class="label">Growth Images</div></div>
      <div class="stat-card"><div class="value">${unread}</div><div class="label">Unread Messages</div></div>
    `;

    const summary = `You have ${gained.length} gained metric(s) and ${maintaining.length} maintaining metric(s) tracked by your admin.`;
    document.getElementById('summaryText').textContent = summary;
  } catch (e) {
    console.error(e);
  }
}

// ---------- My Growth ----------
async function loadGrowth() {
  try {
    const res = await fetchJson('/api/client/analytics');
    const gained = res.gained || [];
    const maintaining = res.maintaining || [];

    const gl = document.getElementById('gainedList');
    const ml = document.getElementById('maintainingList');

    gl.innerHTML = gained.map(a => `
      <div style="padding:0.75rem;background:var(--card);border:1px solid var(--border);border-radius:0.5rem;">
        <strong>${escapeHtml(a.metric)}</strong>
        <span style="float:right;color:var(--red-light);font-weight:700;">${escapeHtml(a.value)}</span>
        <div style="font-size:0.8rem;color:var(--text-muted);margin-top:0.25rem;">${new Date(a.date).toLocaleDateString()}</div>
      </div>
    `).join('') || '<p style="color:var(--text-muted);">No gained entries.</p>';

    ml.innerHTML = maintaining.map(a => `
      <div style="padding:0.75rem;background:var(--card);border:1px solid var(--border);border-radius:0.5rem;">
        <strong>${escapeHtml(a.metric)}</strong>
        <span style="float:right;color:#60a5fa;font-weight:700;">${escapeHtml(a.value)}</span>
        <div style="font-size:0.8rem;color:var(--text-muted);margin-top:0.25rem;">${new Date(a.date).toLocaleDateString()}</div>
      </div>
    `).join('') || '<p style="color:var(--text-muted);">No maintaining entries.</p>';
  } catch (e) {
    console.error(e);
  }
}

// ---------- Growth Images ----------
async function loadImages() {
  try {
    const res = await fetchJson('/api/client/images');
    const images = res.images || [];
    const container = document.getElementById('clientImages');
    const noImages = document.getElementById('noImages');

    if (images.length === 0) {
      container.style.display = 'none';
      noImages.style.display = 'block';
      return;
    }
    container.style.display = 'grid';
    noImages.style.display = 'none';
    container.innerHTML = images.map(img => `
      <div class="image-card">
        <img src="/uploads/${encodeURIComponent(img.filename)}" alt="${escapeHtml(img.original_name)}"
             onerror="this.parentElement.innerHTML='<div style=height:160px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);border:1px dashed var(--border);>Image unavailable</div>'">
        <div class="caption">${escapeHtml(img.caption || 'No caption')} &bull; ${new Date(img.uploaded_at).toLocaleDateString()}</div>
      </div>
    `).join('');
  } catch (e) {
    console.error(e);
  }
}

// ---------- Messages ----------
async function loadMessages() {
  try {
    const res = await fetchJson('/api/client/messages');
    const messages = res.messages || [];
    const container = document.getElementById('clientMessages');
    const noMessages = document.getElementById('noMessages');

    if (messages.length === 0) {
      container.innerHTML = '';
      noMessages.style.display = 'block';
      return;
    }
    noMessages.style.display = 'none';
    container.innerHTML = messages.map(m => `
      <div class="message-item ${!m.is_read ? 'unread' : ''}" onclick="markRead(${m.id})">
        <div class="meta">
          <span>Laha Studios</span>
          <span>${new Date(m.created_at).toLocaleString()} ${!m.is_read ? '<span style="color:var(--red-light);">NEW</span>' : ''}</span>
        </div>
        <div>${escapeHtml(m.content)}</div>
      </div>
    `).join('');
  } catch (e) {
    console.error(e);
  }
}

async function markRead(id) {
  try {
    await fetchJson('/api/client/messages/' + id + '/read', { method: 'POST' });
    loadMessages();
    loadOverview();
  } catch (e) {
    console.error(e);
  }
}

// ---------- util ----------
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

init();
