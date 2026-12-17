const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const sqljs = require('sql.js');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

const dbFile = path.join(__dirname, 'database.sqlite');
let db;

// ---------- Database helpers (sql.js step/getAsObject API) ----------
function q(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function qOne(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let row = null;
  if (stmt.step()) row = stmt.getAsObject();
  stmt.free();
  return row;
}

function run(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const result = stmt.run();
  stmt.free();
  saveDb();
  return { lastInsertRowid: result.lastInsertRowid, changes: result.changes };
}

function saveDb() {
  try {
    fs.writeFileSync(dbFile, Buffer.from(db.export()));
  } catch (e) {
    console.error('Failed to save database:', e.message);
  }
}

function logActivity(adminId, action, details = '') {
  try {
    run(
      'INSERT INTO activity_logs (admin_id, action, details) VALUES (?, ?, ?)',
      [adminId, action, details]
    );
  } catch (e) {
    console.error('Activity log failed:', e.message);
  }
}

// ---------- Initialize sql.js then start server ----------
sqljs().then(function (SQL) {
  if (fs.existsSync(dbFile)) {
    db = new SQL.Database(fs.readFileSync(dbFile));
  } else {
    db = new SQL.Database();
  }
  db.exec('PRAGMA foreign_keys = ON;');

  // ---------- Schema ----------
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('super_admin','admin','manager','viewer','client')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS analytics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      metric TEXT NOT NULL,
      value TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('gained','maintaining')),
      date DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS growth_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      caption TEXT,
      uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL,
      recipient_id INTEGER,
      content TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER,
      action TEXT NOT NULL,
      details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  // Seed default super_admin if none exists
  try {
    const existing = qOne('SELECT id FROM users WHERE email = ?', ['admin@lahastudios.com']);
    if (!existing) {
      const hash = bcrypt.hashSync('admin123', 10);
      run('INSERT INTO users (name, email, password, role, status) VALUES (?, ?, ?, ?, ?)', [
        'Laha Super Admin', 'admin@lahastudios.com', hash, 'super_admin', 'active'
      ]);
      console.log('[Seed] Default super_admin created: admin@lahastudios.com / admin123');
    } else {
      console.log('[Seed] Admin already exists: admin@lahastudios.com');
    }
  } catch (e) {
    console.error('[Seed] Seed skipped:', e.message);
  }

  // ---------- Middleware ----------
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(session({
    secret: 'laha-studios-secret-change-in-production',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 }
  }));
  app.use(express.static(path.join(__dirname, 'public')));

  const uploadsDir = path.join(__dirname, 'public', 'uploads');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => {
      const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
      const ext = path.extname(file.originalname);
      cb(null, unique + ext);
    }
  });
  const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

  // ---------- Role helpers ----------
  const rolesHierarchy = { super_admin: 4, admin: 3, manager: 2, viewer: 1, client: 0 };
  const can = (userRole, minRole) =>
    (rolesHierarchy[userRole] || 0) >= (rolesHierarchy[minRole] || 0);

  const requireAuth = (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ error: 'Not logged in' });
    next();
  };
  const requireAdmin = (req, res, next) => {
    const u = req.session.user;
    if (!u || u.role === 'client') return res.status(403).json({ error: 'Admin only' });
    next();
  };
  const requireSuperAdmin = (req, res, next) => {
    const u = req.session.user;
    if (!u || u.role !== 'super_admin') return res.status(403).json({ error: 'Super Admin only' });
    next();
  };
  const requireClient = (req, res, next) => {
    const u = req.session.user;
    if (!u || u.role !== 'client') return res.status(403).json({ error: 'Client only' });
    next();
  };

  // ---------- Auth ----------
  app.post('/api/auth/login', (req, res) => {
    const { email, password, role } = req.body;
    const user = qOne('SELECT * FROM users WHERE email = ? AND role = ?', [email, role]);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (user.status !== 'active') return res.status(403).json({ error: 'Account suspended' });
    const match = bcrypt.compareSync(password, user.password);
    if (!match) return res.status(401).json({ error: 'Invalid credentials' });
    req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role, status: user.status };
    res.json({ user: req.session.user });
  });

  app.post('/api/auth/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
  });
  app.get('/api/auth/me', (req, res) => {
    if (!req.session.user) return res.status(401).json({ error: 'Not logged in' });
    res.json({ user: req.session.user });
  });

  // ---------- Admin: Clients ----------
  app.get('/api/admin/clients', requireAdmin, (req, res) => {
    const clients = q(
      `SELECT id, name, email, status, created_at FROM users WHERE role = 'client' ORDER BY created_at DESC`
    );
    res.json({ clients });
  });

  app.post('/api/admin/clients', requireAdmin, (req, res) => {
    const { name, email, password } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'All fields required' });
    const hash = bcrypt.hashSync(password, 10);
    try {
      const info = run(
        'INSERT INTO users (name, email, password, role, status) VALUES (?, ?, ?, ?, ?)',
        [name, email, hash, 'client', 'active']
      );
      logActivity(req.session.user.id, 'create_client', `Created client ${email}`);
      res.json({ ok: true, clientId: info.lastInsertRowid });
    } catch (e) {
      res.status(400).json({ error: 'Email already exists' });
    }
  });

  app.put('/api/admin/clients/:id', requireAdmin, (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { status } = req.body;
    if (!status || !['active', 'suspended'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    run('UPDATE users SET status = ? WHERE id = ? AND role = ?', [status, id, 'client']);
    logActivity(req.session.user.id, 'update_client_status', `Client ${id} -> ${status}`);
    res.json({ ok: true });
  });

  app.delete('/api/admin/clients/:id', requireAdmin, (req, res) => {
    const id = parseInt(req.params.id, 10);
    run('DELETE FROM messages WHERE recipient_id = ?', [id]);
    run('DELETE FROM growth_images WHERE client_id = ?', [id]);
    run('DELETE FROM analytics WHERE client_id = ?', [id]);
    run('DELETE FROM users WHERE id = ? AND role = ?', [id, 'client']);
    logActivity(req.session.user.id, 'delete_client', `Deleted client ${id}`);
    res.json({ ok: true });
  });

  // ---------- Admin: Admins (manage other admins) ----------
  app.get('/api/admin/admins', requireSuperAdmin, (req, res) => {
    const admins = q(
      `SELECT id, name, email, role, status, created_at FROM users WHERE role != 'client' ORDER BY created_at DESC`
    );
    res.json({ admins });
  });

  app.post('/api/admin/admins', requireSuperAdmin, (req, res) => {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password || !role) return res.status(400).json({ error: 'All fields required' });
    if (!['super_admin', 'admin', 'manager', 'viewer'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
    const hash = bcrypt.hashSync(password, 10);
    try {
      const info = run(
        'INSERT INTO users (name, email, password, role, status) VALUES (?, ?, ?, ?, ?)',
        [name, email, hash, role, 'active']
      );
      logActivity(req.session.user.id, 'create_admin', `Created ${role} ${email}`);
      res.json({ ok: true, adminId: info.lastInsertRowid });
    } catch (e) {
      res.status(400).json({ error: 'Email already exists' });
    }
  });

  app.put('/api/admin/admins/:id', requireSuperAdmin, (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { role, status } = req.body;
    const current = qOne('SELECT id, role FROM users WHERE id = ?', [id]);
    if (!current) return res.status(404).json({ error: 'Admin not found' });
    if (current.role === 'super_admin' && role !== 'super_admin') {
      return res.status(400).json({ error: 'Cannot change role of another super_admin' });
    }
    if (id === req.session.user.id && role !== req.session.user.role) {
      return res.status(400).json({ error: 'Cannot change your own role' });
    }
    const updates = [];
    const vals = [];
    if (role) { updates.push('role = ?'); vals.push(role); }
    if (status) { updates.push('status = ?'); vals.push(status); }
    if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update' });
    vals.push(id);
    run(`UPDATE users SET ${updates.join(', ')} WHERE id = ? AND role != 'client'`, vals);
    logActivity(req.session.user.id, 'update_admin', `Admin ${id} updated`);
    res.json({ ok: true });
  });

  app.delete('/api/admin/admins/:id', requireSuperAdmin, (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (id === req.session.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });
    const current = qOne('SELECT role FROM users WHERE id = ?', [id]);
    if (!current || current.role === 'client') return res.status(404).json({ error: 'Admin not found' });
    run('DELETE FROM users WHERE id = ? AND role != ? AND role != ?', [id, 'super_admin', 'client']);
    logActivity(req.session.user.id, 'delete_admin', `Deleted admin ${id}`);
    res.json({ ok: true });
  });

  // ---------- Admin: Analytics ----------
  app.get('/api/admin/analytics', requireAdmin, (req, res) => {
    const rows = q(
      `SELECT a.id, a.client_id, u.name AS client_name, a.metric, a.value, a.category, a.date
       FROM analytics a JOIN users u ON u.id = a.client_id ORDER BY a.date DESC`
    );
    res.json({ analytics: rows });
  });

  app.post('/api/admin/analytics', requireAdmin, (req, res) => {
    const { client_id, metric, value, category } = req.body;
    if (!client_id || !metric || !value || !category) return res.status(400).json({ error: 'All fields required' });
    const info = run(
      'INSERT INTO analytics (client_id, metric, value, category) VALUES (?, ?, ?, ?)',
      [client_id, metric, value, category]
    );
    logActivity(req.session.user.id, 'add_analytics', `Client ${client_id}: ${metric}`);
    res.json({ ok: true, id: info.lastInsertRowid });
  });

  app.delete('/api/admin/analytics/:id', requireAdmin, (req, res) => {
    run('DELETE FROM analytics WHERE id = ?', [parseInt(req.params.id, 10)]);
    logActivity(req.session.user.id, 'delete_analytics', `Deleted analytics ${req.params.id}`);
    res.json({ ok: true });
  });

  // ---------- Admin: Growth Images ----------
  app.post('/api/admin/upload-image', requireAdmin, upload.single('image'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const { client_id, caption } = req.body;
    if (!client_id) return res.status(400).json({ error: 'Client required' });
    const info = run(
      'INSERT INTO growth_images (client_id, filename, original_name, caption) VALUES (?, ?, ?, ?)',
      [client_id, req.file.filename, req.file.originalname, caption || '']
    );
    logActivity(req.session.user.id, 'upload_image', `Client ${client_id}: ${req.file.originalname}`);
    res.json({ ok: true, id: info.lastInsertRowid, filename: req.file.filename });
  });

  app.get('/api/admin/images/:clientId', requireAdmin, (req, res) => {
    const rows = q(
      'SELECT * FROM growth_images WHERE client_id = ? ORDER BY uploaded_at DESC',
      [req.params.clientId]
    );
    res.json({ images: rows });
  });

  app.delete('/api/admin/images/:id', requireAdmin, (req, res) => {
    const row = qOne('SELECT filename FROM growth_images WHERE id = ?', [parseInt(req.params.id, 10)]);
    if (row) {
      try { fs.unlinkSync(path.join(uploadsDir, row.filename)); } catch (e) {}
    }
    run('DELETE FROM growth_images WHERE id = ?', [parseInt(req.params.id, 10)]);
    logActivity(req.session.user.id, 'delete_image', `Deleted image ${req.params.id}`);
    res.json({ ok: true });
  });

  // ---------- Admin: Messages ----------
  app.post('/api/admin/message', requireAdmin, (req, res) => {
    const { content, recipient_id } = req.body;
    if (!content) return res.status(400).json({ error: 'Content required' });
    const rid = recipient_id ? parseInt(recipient_id, 10) : null;
    run(
      'INSERT INTO messages (sender_id, recipient_id, content) VALUES (?, ?, ?)',
      [req.session.user.id, rid, content]
    );
    logActivity(req.session.user.id, 'send_message', rid ? `to client ${rid}` : 'broadcast');
    res.json({ ok: true });
  });

  app.get('/api/admin/messages', requireAdmin, (req, res) => {
    const rows = q(
      `SELECT m.id, m.content, m.is_read, m.created_at, u.name AS recipient_name
       FROM messages m LEFT JOIN users u ON u.id = m.recipient_id
       WHERE m.sender_id = ? ORDER BY m.created_at DESC`,
      [req.session.user.id]
    );
    res.json({ messages: rows });
  });

  // ---------- Admin: Profile / Change credentials ----------
  app.get('/api/admin/profile', requireAdmin, (req, res) => {
    const u = qOne('SELECT id, name, email, role, status, created_at FROM users WHERE id = ?', [req.session.user.id]);
    res.json({ user: u });
  });

  app.put('/api/admin/profile', requireAdmin, (req, res) => {
    const { name, email, current_password, new_password } = req.body;
    const user = qOne('SELECT * FROM users WHERE id = ?', [req.session.user.id]);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (email && email !== user.email) {
      const exists = qOne('SELECT id FROM users WHERE email = ? AND id != ?', [email, user.id]);
      if (exists) return res.status(400).json({ error: 'Email already in use' });
    }

    const updates = [];
    const vals = [];
    if (name) { updates.push('name = ?'); vals.push(name); }
    if (email) { updates.push('email = ?'); vals.push(email); }

    if (new_password) {
      if (!current_password) return res.status(400).json({ error: 'Current password required' });
      if (!bcrypt.compareSync(current_password, user.password)) return res.status(401).json({ error: 'Current password incorrect' });
      updates.push('password = ?');
      vals.push(bcrypt.hashSync(new_password, 10));
    }

    if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update' });
    vals.push(user.id);
    run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, vals);
    logActivity(req.session.user.id, 'update_profile', 'Updated own profile');
    res.json({ ok: true });
  });

  // ---------- Admin: Activity Logs ----------
  app.get('/api/admin/activity-logs', requireAdmin, (req, res) => {
    const rows = q(
      `SELECT al.id, al.action, al.details, al.created_at, u.name AS admin_name
       FROM activity_logs al LEFT JOIN users u ON u.id = al.admin_id
       ORDER BY al.created_at DESC LIMIT 200`
    );
    res.json({ logs: rows });
  });

  // ---------- Admin: Reports ----------
  app.get('/api/admin/reports', requireAdmin, (req, res) => {
    const clientCount = qOne("SELECT COUNT(*) AS c FROM users WHERE role = 'client'").c;
    const adminCount = qOne("SELECT COUNT(*) AS c FROM users WHERE role != 'client'").c;
    const analyticsCount = qOne('SELECT COUNT(*) AS c FROM analytics').c;
    const imageCount = qOne('SELECT COUNT(*) AS c FROM growth_images').c;
    const messageCount = qOne('SELECT COUNT(*) AS c FROM messages').c;
    const gained = qOne("SELECT COUNT(*) AS c FROM analytics WHERE category = 'gained'").c;
    const maintaining = qOne("SELECT COUNT(*) AS c FROM analytics WHERE category = 'maintaining'").c;
    res.json({
      clients: clientCount,
      admins: adminCount,
      analytics: analyticsCount,
      images: imageCount,
      messages: messageCount,
      gained,
      maintaining
    });
  });

  // ---------- Admin: Export ----------
  app.get('/api/admin/export', requireSuperAdmin, (req, res) => {
    const data = {
      users: q('SELECT id, name, email, role, status, created_at FROM users'),
      analytics: q('SELECT * FROM analytics'),
      images: q('SELECT * FROM growth_images'),
      messages: q('SELECT * FROM messages'),
      logs: q('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 500')
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename=laha-studios-export.json');
    res.send(JSON.stringify(data, null, 2));
  });

  // ---------- Client routes ----------
  app.get('/api/client/me', requireClient, (req, res) => {
    res.json({ user: req.session.user });
  });

  app.get('/api/client/analytics', requireClient, (req, res) => {
    const rows = q('SELECT * FROM analytics WHERE client_id = ? ORDER BY date DESC', [req.session.user.id]);
    res.json({
      analytics: rows,
      gained: rows.filter(r => r.category === 'gained'),
      maintaining: rows.filter(r => r.category === 'maintaining')
    });
  });

  app.get('/api/client/images', requireClient, (req, res) => {
    const rows = q('SELECT * FROM growth_images WHERE client_id = ? ORDER BY uploaded_at DESC', [req.session.user.id]);
    res.json({ images: rows });
  });

  app.get('/api/client/messages', requireClient, (req, res) => {
    const rows = q(
      `SELECT m.id, m.content, m.is_read, m.created_at
       FROM messages m
       WHERE m.recipient_id IS NULL OR m.recipient_id = ?
       ORDER BY m.created_at DESC`,
      [req.session.user.id]
    );
    res.json({ messages: rows });
  });

  app.post('/api/client/messages/:id/read', requireClient, (req, res) => {
    run(
      'UPDATE messages SET is_read = 1 WHERE id = ? AND (recipient_id IS NULL OR recipient_id = ?)',
      [parseInt(req.params.id, 10), req.session.user.id]
    );
    res.json({ ok: true });
  });

  // ---------- Views ----------
  app.get('/admin', requireAdmin, (req, res) => res.sendFile(path.join(__dirname, 'views', 'admin.html')));
  app.get('/admin/login', (req, res) => {
    if (req.session.user && req.session.user.role !== 'client') return res.redirect('/admin');
    res.sendFile(path.join(__dirname, 'views', 'admin-login.html'));
  });
  app.get('/client', requireClient, (req, res) => res.sendFile(path.join(__dirname, 'views', 'client.html')));
  app.get('/client/login', (req, res) => {
    if (req.session.user && req.session.user.role === 'client') return res.redirect('/client');
    res.sendFile(path.join(__dirname, 'views', 'client-login.html'));
  });
  app.get('/', (req, res) => res.redirect('/admin/login'));

  app.listen(PORT, () => console.log(`Laha Studios Dashboard running on http://localhost:${PORT}`));
}).catch(err => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});
