// API da página BP & Clariens (Vercel Serverless Function, Node 18+).
// Banco: MySQL bp_clariens no RDS da Master. Variáveis: BP_DB_HOST, BP_DB_PORT, BP_DB_USER, BP_DB_PASS, BP_DB_NAME, BP_JWT_SECRET.
const crypto = require('crypto');
const mysql = require('mysql2/promise');

let pool;
function db() {
  if (!pool) pool = mysql.createPool({
    host: process.env.BP_DB_HOST, port: Number(process.env.BP_DB_PORT || 3306),
    user: process.env.BP_DB_USER, password: process.env.BP_DB_PASS, database: process.env.BP_DB_NAME || 'bp_clariens',
    connectionLimit: 3, charset: 'utf8mb4', supportBigNumbers: true,
  });
  return pool;
}

const MAX_FILE = 4 * 1024 * 1024; // limite de corpo da Vercel ~4,5 MB
const b64u = b => Buffer.from(b).toString('base64url');
function sign(payload) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64u(JSON.stringify(payload));
  return `${h}.${p}.${crypto.createHmac('sha256', process.env.BP_JWT_SECRET).update(`${h}.${p}`).digest('base64url')}`;
}
function verify(token) {
  const [h, p, s] = String(token || '').split('.');
  if (!h || !p || !s) return null;
  const exp = crypto.createHmac('sha256', process.env.BP_JWT_SECRET).update(`${h}.${p}`).digest('base64url');
  if (s.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(exp))) return null;
  try { const v = JSON.parse(Buffer.from(p, 'base64url')); return v.exp > Date.now() / 1000 ? v : null; } catch { return null; }
}
function hashPass(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${crypto.scryptSync(pw, salt, 64).toString('base64')}`;
}
function checkPass(pw, stored) {
  const [k, salt, hash] = String(stored || '').split('$');
  if (k !== 'scrypt') return false;
  const a = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), 64), b = Buffer.from(hash, 'base64');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const send = (res, code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on('end', () => size > limit ? reject(Object.assign(Error('too_large'), { status: 413 })) : resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function jsonBody(req) {
  const b = await readBody(req, 6 * 1024 * 1024);
  return JSON.parse(b.toString('utf8') || '{}');
}
const cleanEmail = e => String(e || '').trim().toLowerCase();
const tokenFor = u => ({ token: sign({ email: u.email, name: u.name || '', exp: Math.floor(Date.now() / 1000) + 30 * 24 * 3600 }), email: u.email, name: u.name || '' });

module.exports = async (req, res) => {
  try {
    if (!process.env.BP_JWT_SECRET || !process.env.BP_DB_HOST) return send(res, 500, { error: 'API sem configuração de banco.' });
    const url = new URL(req.url, 'http://x'), action = url.searchParams.get('a') || '';

    // ---- Sem login ----
    if (action === 'login' || action === 'setup') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Método inválido.' });
      const { email, password } = await jsonBody(req), e = cleanEmail(email);
      if (!e || typeof password !== 'string' || password.length < 8) return send(res, 400, { error: 'Informe o e-mail e uma senha com pelo menos 8 caracteres.' });
      const [[u]] = await db().query('SELECT email, name, pass_hash FROM bp_users WHERE email = ?', [e]);
      if (!u) return send(res, 403, { error: 'Este e-mail ainda não foi liberado. Peça a liberação para a administradora do projeto.' });
      if (action === 'setup') {
        if (u.pass_hash) return send(res, 409, { error: 'Este e-mail já tem senha. Use Entrar.' });
        const [r] = await db().query('UPDATE bp_users SET pass_hash = ?, last_login = NOW(3) WHERE email = ? AND pass_hash IS NULL', [hashPass(password), e]);
        if (!r.affectedRows) return send(res, 409, { error: 'Este e-mail já tem senha. Use Entrar.' });
        return send(res, 200, tokenFor(u));
      }
      if (!u.pass_hash) return send(res, 409, { error: 'Primeiro acesso: clique em “Criar senha”.' });
      if (!checkPass(password, u.pass_hash)) return send(res, 401, { error: 'E-mail ou senha incorretos.' });
      await db().query('UPDATE bp_users SET last_login = NOW(3) WHERE email = ?', [e]);
      return send(res, 200, tokenFor(u));
    }

    // ---- Com login ----
    const auth = verify((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    if (!auth) return send(res, 401, { error: 'Sessão expirada. Entre novamente.' });
    const [[me]] = await db().query('SELECT email, name FROM bp_users WHERE email = ?', [auth.email]);
    if (!me) return send(res, 403, { error: 'Acesso removido.' });

    if (action === 'me') return send(res, 200, { email: me.email, name: me.name });
    if (action === 'rev') { const [[r]] = await db().query("SELECT rev FROM bp_state WHERE id = 'main'"); return send(res, 200, { rev: r ? r.rev : null }); }
    if (action === 'state' && req.method === 'GET') {
      const [[r]] = await db().query("SELECT json, rev, updated_by FROM bp_state WHERE id = 'main'");
      return send(res, 200, r ? { json: r.json, rev: r.rev, updated_by: r.updated_by } : { json: null, rev: null });
    }
    if (action === 'state' && req.method === 'PUT') {
      const { json, rev, baseRev, by } = await jsonBody(req);
      if (typeof json !== 'string' || !json || typeof rev !== 'string' || !rev) return send(res, 400, { error: 'Dados inválidos.' });
      try { JSON.parse(json); } catch { return send(res, 400, { error: 'Dados inválidos.' }); }
      const who = String(by || me.name || me.email).slice(0, 200);
      let ok;
      if (baseRev == null) { const [r] = await db().query("INSERT IGNORE INTO bp_state (id, json, rev, updated_by) VALUES ('main', ?, ?, ?)", [json, rev, who]); ok = r.affectedRows === 1; }
      else { const [r] = await db().query("UPDATE bp_state SET json = ?, rev = ?, updated_by = ?, updated_at = NOW(3) WHERE id = 'main' AND rev = ?", [json, rev, who, baseRev]); ok = r.affectedRows === 1; }
      if (ok) return send(res, 200, { rev });
      const [[cur]] = await db().query("SELECT json, rev, updated_by FROM bp_state WHERE id = 'main'");
      return send(res, 409, { conflict: true, json: cur?.json ?? null, rev: cur?.rev ?? null, updated_by: cur?.updated_by ?? '' });
    }
    if (action === 'audit' && req.method === 'GET') {
      const [rows] = await db().query('SELECT id, events FROM bp_audit');
      return send(res, 200, { rows: rows.map(r => ({ id: r.id, events: (() => { try { return JSON.parse(r.events); } catch { return []; } })() })) });
    }
    if (action === 'audit' && req.method === 'PUT') {
      const { id, events, by } = await jsonBody(req);
      if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id) || !Array.isArray(events)) return send(res, 400, { error: 'Dados inválidos.' });
      await db().query('INSERT INTO bp_audit (id, events, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE events = VALUES(events), updated_by = VALUES(updated_by), updated_at = NOW(3)',
        [id, JSON.stringify(events), String(by || me.email).slice(0, 200)]);
      return send(res, 200, { ok: true });
    }
    if (action === 'file' && req.method === 'POST') {
      const body = await readBody(req, MAX_FILE);
      const buf = body;
      if (!buf.length) return send(res, 400, { error: 'Arquivo vazio.' });
      const id = crypto.randomUUID();
      const name = decodeURIComponent(String(req.headers['x-file-name'] || 'arquivo')).slice(0, 500);
      const type = String(req.headers['content-type'] || 'application/octet-stream').slice(0, 200);
      await db().query('INSERT INTO bp_files (id, name, type, size, data, created_by) VALUES (?, ?, ?, ?, ?, ?)', [id, name, type, buf.length, buf, me.email]);
      return send(res, 200, { id, size: buf.length });
    }
    if (action === 'file' && req.method === 'GET') {
      const [[f]] = await db().query('SELECT name, type, data FROM bp_files WHERE id = ?', [url.searchParams.get('id') || '']);
      if (!f) return send(res, 404, { error: 'Arquivo não encontrado.' });
      res.statusCode = 200; res.setHeader('Content-Type', f.type || 'application/octet-stream'); res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`); return res.end(f.data);
    }
    return send(res, 404, { error: 'Ação desconhecida.' });
  } catch (e) {
    if (e.status === 413 || e.message === 'too_large') return send(res, 413, { error: 'Arquivo acima de 4 MB. Use “Adicionar link” para arquivos maiores.' });
    console.error(e);
    return send(res, 500, { error: 'Erro no servidor. Tente de novo.' });
  }
};
