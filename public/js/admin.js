// ========================================
// ADMIN PANEL LOGIC - Laha Studios
// ========================================

let myRole = '';
let myId = '';

async function init() {
  try {
    const me = await fetchJson('/api/auth/me');
    if (!me.user || me.user.role === 'client') {
      window.location.href = '/admin/login';
      return;
    }
    myRole = me.user.role;
    myId = me.user.id;
    document.getElementById('userName').textContent = me.user.name;
    document.getElementById('userRole').textContent = me.user.role.replace('_', ' ').toUpperCase();

    // Hide admin management unless super_admin
    const adminNavLink = Array.from(document.querySelectorAll('.sidebar a')).find(a => a.textContent.includes('Admins'));
    if (adminNavLink) {
      if (myRole !== 'super_admin') adminNavLink.style.display = 'none';
    }
    document.getElementById('adminRoleNotice').style.display = myRole === 'super_admin' ? 'block' : 'none';

    loadDashboard();
  } catch (e) {
    window.location.href = '/admin/login';
  }
}

// ---------- Section navigation ----------
function showSection(name, e) {
  if (e) e.preventDefault();
  document.querySelectorAll('.sidebar a').forEach(a => a.classList.remove('active'));
  if (e && e.target.closest('a')) e.target.closest('a').classList.add('active');
  document.querySelectorAll('.section').forEach(s => (s.style.display = 'none'));
  document.getElementById('sec-' + name).style.display = 'block';

  if (name === 'dashboard') loadDashboard();
  else if (name === 'clients') loadClients();
  else if (name === 'admins') loadAdmins();
  else if (name === 'analytics') loadAnalytics();
  else if (name === 'images') loadImages();
  else if (name === 'messages') loadMessages();
  else if (name === 'reports') loadReports();
  else if (name === 'activity') loadActivity();
  else if (name === 'profile') loadProfile();
  else if (name === 'export') { /* export handled by button click */ }
}

async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/admin/login';
}

// ---------- Dashboard ----------
async function loadDashboard() {
  try {
    const [clientsRes, reportsRes, activityRes] = await Promise.all([
      fetchJson('/api/admin/clients'),
      fetchJson('/api/admin/reports'),
      fetchJson('/api/admin/activity-logs')
    ]);
    const clients = clientsRes.clients || [];
    const r = reportsRes || {};
    const logs = activityRes.logs || [];

    document.getElementById('adminStats').innerHTML = `
      <div class="stat-card"><div class="value">${r.clients || 0}</div><div class="label">Total Clients</div></div>
      <div class="stat-card"><div class="value">${r.admins || 0}</div><div class="label">Admins</div></div>
      <div class="stat-card"><div class="value">${r.gained || 0}</div><div class="label">Gained Entries</div></div>
      <div class="stat-card"><div class="value">${r.maintaining || 0}</div><div class="label">Maintaining Entries</div></div>
      <div class="stat-card"><div class="value">${r.images || 0}</div><div class="label">Growth Images</div></div>
      <div class="stat-card"><div class="value">${r.messages || 0}</div><div class="label">Messages Sent</div></div>
    `;

    const tbody = document.getElementById('recentClients');
    if (clients.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="color:var(--text-muted);">No clients yet.</td></tr>';
    } else {
      tbody.innerHTML = clients.slice(0, 6).map(c => `
        <tr>
          <td>${escapeHtml(c.name)}</td>
          <td>${escapeHtml(c.email)}</td>
          <td><span class="badge ${c.status === 'active' ? 'badge-gained' : 'badge-maintaining'}">${c.status}</span></td>
          <td>Client</td>
        </tr>
      `).join('');
    }
  } catch (e) {
    console.error(e);
  }
}

// ---------- Clients ----------
async function loadClients() {
  try {
    const res = await fetchJson('/api/admin/clients');
    const clients = res.clients || [];

    const clientOptionHtml = clients.map(c => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.email)})</option>`).join('');
    document.getElementById('analyticsClientSelect').innerHTML = '<option value="">Select client</option>' + clientOptionHtml;
    document.getElementById('imageClientSelect').innerHTML = '<option value="">Select client</option>' + clientOptionHtml;

    const tbody = document.getElementById('clientsTable');
    if (clients.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="color:var(--text-muted);">No clients.</td></tr>';
    } else {
      tbody.innerHTML = clients.map(c => `
        <tr>
          <td>${escapeHtml(c.name)}</td>
          <td>${escapeHtml(c.email)}</td>
          <td>
            <select onchange="toggleClientStatus(${c.id}, this.value)" style="background:var(--black);color:var(--text);border:1px solid var(--border);padding:0.2rem 0.5rem;border-radius:0.3rem;font-size:0.85rem;">
              <option value="active" ${c.status === 'active' ? 'selected' : ''}>Active</option>
              <option value="suspended" ${c.status === 'suspended' ? 'selected' : ''}>Suspended</option>
            </select>
          </td>
          <td>${new Date(c.created_at).toLocaleDateString()}</td>
          <td>
            <button class="btn btn-danger" onclick="deleteClient(${c.id})" style="padding:0.3rem 0.7rem;font-size:0.85rem;">Delete</button>
          </td>
        </tr>
      `).join('');
    }
  } catch (e) {
    console.error(e);
  }
}

async function addClient(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = { name: fd.get('name'), email: fd.get('email'), password: fd.get('password') };
  try {
    await fetchJson('/api/admin/clients', { method: 'POST', body: JSON.stringify(body) });
    showAlert('alert', 'Client added successfully.', 'success');
    e.target.reset();
    loadClients();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

async function toggleClientStatus(id, status) {
  try {
    await fetchJson('/api/admin/clients/' + id, { method: 'PUT', body: JSON.stringify({ status }) });
    loadClients();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

async function deleteClient(id) {
  if (!confirm('Delete this client and all their data?')) return;
  try {
    await fetchJson('/api/admin/clients/' + id, { method: 'DELETE' });
    loadClients();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

// ---------- Admins ----------
async function loadAdmins() {
  if (myRole !== 'super_admin') return;
  try {
    const res = await fetchJson('/api/admin/admins');
    const admins = res.admins || [];
    const tbody = document.getElementById('adminsTable');
    if (admins.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="color:var(--text-muted);">No admins.</td></tr>';
    } else {
      tbody.innerHTML = admins.map(a => `
        <tr>
          <td>${escapeHtml(a.name)}</td>
          <td>${escapeHtml(a.email)}</td>
          <td>
            <select onchange="updateAdminRole(${a.id}, this.value)" style="background:var(--black);color:var(--text);border:1px solid var(--border);padding:0.2rem 0.5rem;border-radius:0.3rem;font-size:0.85rem;">
              <option value="super_admin" ${a.role === 'super_admin' ? 'selected' : ''}>Super Admin</option>
              <option value="admin" ${a.role === 'admin' ? 'selected' : ''}>Admin</option>
              <option value="manager" ${a.role === 'manager' ? 'selected' : ''}>Manager</option>
              <option value="viewer" ${a.role === 'viewer' ? 'selected' : ''}>Viewer</option>
            </select>
          </td>
          <td>
            <select onchange="updateAdminStatus(${a.id}, this.value)" style="background:var(--black);color:var(--text);border:1px solid var(--border);padding:0.2rem 0.5rem;border-radius:0.3rem;font-size:0.85rem;">
              <option value="active" ${a.status === 'active' ? 'selected' : ''}>Active</option>
              <option value="suspended" ${a.status === 'suspended' ? 'selected' : ''}>Suspended</option>
            </select>
          </td>
          <td>${new Date(a.created_at).toLocaleDateString()}</td>
          <td>
            ${a.id == myId ? '<span style="color:var(--text-muted);font-size:0.85rem;">You</span>' : `<button class="btn btn-danger" onclick="deleteAdmin(${a.id})" style="padding:0.3rem 0.7rem;font-size:0.85rem;">Remove</button>`}
          </td>
        </tr>
      `).join('');
    }
  } catch (e) {
    console.error(e);
  }
}

async function addAdmin(e) {
  e.preventDefault();
  if (myRole !== 'super_admin') return;
  const fd = new FormData(e.target);
  const body = { name: fd.get('name'), email: fd.get('email'), password: fd.get('password'), role: fd.get('role') };
  try {
    await fetchJson('/api/admin/admins', { method: 'POST', body: JSON.stringify(body) });
    showAlert('alert', 'Admin added successfully.', 'success');
    e.target.reset();
    loadAdmins();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

async function updateAdminRole(id, role) {
  if (myRole !== 'super_admin') return;
  try {
    await fetchJson('/api/admin/admins/' + id, { method: 'PUT', body: JSON.stringify({ role }) });
    loadAdmins();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
    loadAdmins();
  }
}

async function updateAdminStatus(id, status) {
  if (myRole !== 'super_admin') return;
  try {
    await fetchJson('/api/admin/admins/' + id, { method: 'PUT', body: JSON.stringify({ status }) });
    loadAdmins();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
    loadAdmins();
  }
}

async function deleteAdmin(id) {
  if (myRole !== 'super_admin') return;
  if (!confirm('Remove this admin?')) return;
  try {
    await fetchJson('/api/admin/admins/' + id, { method: 'DELETE' });
    loadAdmins();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

// ---------- Analytics ----------
async function loadAnalytics() {
  try {
    const res = await fetchJson('/api/admin/analytics');
    const rows = res.analytics || [];
    const tbody = document.getElementById('analyticsTable');
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="color:var(--text-muted);">No analytics entries.</td></tr>';
    } else {
      tbody.innerHTML = rows.map(a => `
        <tr>
          <td>${escapeHtml(a.client_name)}</td>
          <td>${escapeHtml(a.metric)}</td>
          <td>${escapeHtml(a.value)}</td>
          <td><span class="badge ${a.category === 'gained' ? 'badge-gained' : 'badge-maintaining'}">${a.category}</span></td>
          <td>${new Date(a.date).toLocaleDateString()}</td>
          <td>
            <button class="btn btn-danger" onclick="deleteAnalytics(${a.id})" style="padding:0.3rem 0.7rem;font-size:0.85rem;">Delete</button>
          </td>
        </tr>
      `).join('');
    }
  } catch (e) {
    console.error(e);
  }
}

async function addAnalytics(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = { client_id: parseInt(fd.get('client_id'), 10), metric: fd.get('metric'), value: fd.get('value'), category: fd.get('category') };
  try {
    await fetchJson('/api/admin/analytics', { method: 'POST', body: JSON.stringify(body) });
    e.target.reset();
    loadAnalytics();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

async function deleteAnalytics(id) {
  if (!confirm('Delete this analytics entry?')) return;
  try {
    await fetchJson('/api/admin/analytics/' + id, { method: 'DELETE' });
    loadAnalytics();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

// ---------- Images ----------
async function loadImages() {
  try {
    const clientsRes = await fetchJson('/api/admin/clients');
    const clients = clientsRes.clients || [];
    const sel = document.getElementById('imageClientSelect');
    sel.innerHTML = '<option value="">Select client</option>' +
      clients.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');

    const container = document.getElementById('imagesList');
    let html = '';
    let any = false;
    for (const c of clients) {
      const imgRes = await fetchJson('/api/admin/images/' + c.id);
      const imgs = imgRes.images || [];
      if (imgs.length === 0) continue;
      any = true;
      html += `<div style="margin-bottom:1.5rem;"><h4 style="color:var(--text);margin-bottom:0.5rem;">${escapeHtml(c.name)}</h4>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:0.75rem;">`;
      for (const img of imgs) {
        html += `
          <div class="image-card">
            <img src="/uploads/${encodeURIComponent(img.filename)}" alt="${escapeHtml(img.original_name)}"
                 onerror="this.parentElement.innerHTML='<div style=height:160px;display:flex;align-items:center;justify-content:center;color:var(--text-muted);border:1px dashed var(--border);>Unavailable</div>'">
            <div class="caption">${escapeHtml(img.caption || 'No caption')} &bull; ${new Date(img.uploaded_at).toLocaleDateString()}</div>
            <button class="btn btn-danger" style="font-size:0.75rem;padding:0.2rem 0.5rem;margin-top:0.5rem;width:100%;" onclick="deleteImage(${img.id})">Remove</button>
          </div>`;
      }
      html += `</div></div>`;
    }
    container.innerHTML = html || '<p style="color:var(--text-muted);">No growth images uploaded yet.</p>';
  } catch (e) {
    console.error(e);
  }
}

async function uploadImage(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  try {
    await fetch('/api/admin/upload-image', { method: 'POST', body: fd });
    showAlert('alert', 'Image uploaded successfully.', 'success');
    e.target.reset();
    loadImages();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

async function deleteImage(id) {
  if (!confirm('Remove this image?')) return;
  try {
    await fetchJson('/api/admin/images/' + id, { method: 'DELETE' });
    loadImages();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

// ---------- Messages ----------
async function loadMessages() {
  try {
    const [clientsRes, messagesRes] = await Promise.all([
      fetchJson('/api/admin/clients'),
      fetchJson('/api/admin/messages')
    ]);
    const clients = clientsRes.clients || [];
    const messages = messagesRes.messages || [];

    const sel = document.querySelector('#sendMessageForm select[name=recipient_id]');
    sel.innerHTML = '<option value="">All Clients</option>' +
      clients.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');

    const container = document.getElementById('messagesList');
    if (messages.length === 0) {
      container.innerHTML = '<p style="color:var(--text-muted);">No messages sent.</p>';
    } else {
      container.innerHTML = messages.map(m => `
        <div class="message-item ${!m.is_read ? 'unread' : ''}">
          <div class="meta">
            <span>${escapeHtml(m.recipient_name || 'All Clients')}</span>
            <span>${new Date(m.created_at).toLocaleString()}</span>
          </div>
          <div>${escapeHtml(m.content)}</div>
        </div>
      `).join('');
    }
  } catch (e) {
    console.error(e);
  }
}

async function sendMessage(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = { content: fd.get('content'), recipient_id: fd.get('recipient_id') || null };
  try {
    await fetchJson('/api/admin/message', { method: 'POST', body: JSON.stringify(body) });
    showAlert('alert', 'Message sent successfully.', 'success');
    e.target.reset();
    loadMessages();
    loadDashboard();
  } catch (err) {
    showAlert('alert', err.message, 'error');
  }
}

// ---------- Reports ----------
async function loadReports() {
  try {
    const r = await fetchJson('/api/admin/reports');
    document.getElementById('reportStats').innerHTML = `
      <div class="stat-card"><div class="value">${r.clients || 0}</div><div class="label">Total Clients</div></div>
      <div class="stat-card"><div class="value">${r.admins || 0}</div><div class="label">Admins</div></div>
      <div class="stat-card"><div class="value">${r.analytics || 0}</div><div class="label">Analytics Entries</div></div>
      <div class="stat-card"><div class="value">${r.gained || 0}</div><div class="label">Gained</div></div>
      <div class="stat-card"><div class="value">${r.maintaining || 0}</div><div class="label">Maintaining</div></div>
      <div class="stat-card"><div class="value">${r.images || 0}</div><div class="label">Images</div></div>
      <div class="stat-card"><div class="value">${r.messages || 0}</div><div class="label">Messages</div></div>
    `;
  } catch (e) {
    console.error(e);
  }
}

// ---------- Activity Logs ----------
async function loadActivity() {
  try {
    const res = await fetchJson('/api/admin/activity-logs');
    const logs = res.logs || [];
    const tbody = document.getElementById('activityLogs');
    if (logs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="color:var(--text-muted);">No activity logged.</td></tr>';
    } else {
      tbody.innerHTML = logs.map(l => `
        <tr>
          <td>${escapeHtml(l.admin_name || 'System')}</td>
          <td>${escapeHtml(l.action)}</td>
          <td>${escapeHtml(l.details || '')}</td>
          <td>${new Date(l.created_at).toLocaleString()}</td>
        </tr>
      `).join('');
    }
  } catch (e) {
    console.error(e);
  }
}

// ---------- Profile ----------
async function loadProfile() {
  try {
    const res = await fetchJson('/api/admin/profile');
    const u = res.user;
    document.getElementById('profileName').value = u.name || '';
    document.getElementById('profileEmail').value = u.email || '';
    document.getElementById('profileRole').value = u.role ? u.role.replace('_', ' ').toUpperCase() : '';
    document.getElementById('profileAlert').innerHTML = '';
  } catch (e) {
    console.error(e);
  }
}

async function updateProfile(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const body = {};
  if (fd.get('name')) body.name = fd.get('name');
  if (fd.get('email')) body.email = fd.get('email');
  if (fd.get('current_password') || fd.get('new_password')) {
    body.current_password = fd.get('current_password');
    body.new_password = fd.get('new_password');
  }
  if (Object.keys(body).length === 0) return;
  try {
    await fetchJson('/api/admin/profile', { method: 'PUT', body: JSON.stringify(body) });
    const alertEl = document.getElementById('profileAlert');
    alertEl.innerHTML = '<div class="alert alert-success">Profile updated successfully.</div>';
    setTimeout(() => { alertEl.innerHTML = ''; }, 4000);
    loadProfile();
  } catch (err) {
    const alertEl = document.getElementById('profileAlert');
    alertEl.innerHTML = '<div class="alert alert-error">' + escapeHtml(err.message) + '</div>';
  }
}

// ---------- Export ----------
function exportData() {
  window.location.href = '/api/admin/export';
}

// ---------- util ----------
function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

init();
