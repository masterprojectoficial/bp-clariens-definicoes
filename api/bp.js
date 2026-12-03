// API da página BP & Clariens (Vercel Serverless Function, Node 18+).
// Banco: MySQL bp_clariens no RDS da Master. Variáveis: BP_DB_HOST, BP_DB_PORT, BP_DB_USER, BP_DB_PASS, BP_DB_NAME.
// Acesso aberto: quem tem o link lê e edita (decisão do projeto para o paliativo).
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


module.exports = async (req, res) => {
  try {
    if (!process.env.BP_DB_HOST) return send(res, 500, { error: 'API sem configuração de banco.' });
    const url = new URL(req.url, 'http://x'), action = url.searchParams.get('a') || '';

    // Cadastro de usuários da tela de login da v28 (e-mail, perfil e verificador de senha PBKDF2; nunca a senha).
    if (action === 'accounts' && req.method === 'GET') {
      const [[r]] = await db().query("SELECT json FROM bp_state WHERE id = 'accounts'");
      return send(res, 200, { json: r ? r.json : null });
    }
    if (action === 'accounts' && req.method === 'PUT') {
      const { json } = await jsonBody(req);
      let list; try { list = JSON.parse(json); } catch { return send(res, 400, { error: 'Dados inválidos.' }); }
      const okRec = u => u && typeof u.email === 'string' && /^[^\s@]+@[^\s@]+$/.test(u.email) && ['admin', 'user'].includes(u.role)
        && /^[0-9a-f]{32}$/.test(u.salt) && /^[0-9a-f]{64}$/.test(u.hash) && Number.isInteger(u.iterations) && u.iterations >= 100000;
      if (!Array.isArray(list) || !list.length || list.length > 500 || !list.every(okRec)) return send(res, 400, { error: 'Cadastro inválido.' });
      await db().query("INSERT INTO bp_state (id, json, rev, updated_by) VALUES ('accounts', ?, ?, '') ON DUPLICATE KEY UPDATE json = VALUES(json), rev = VALUES(rev), updated_at = NOW(3)",
        [json, crypto.randomUUID()]);
      return send(res, 200, { ok: true });
    }
    if (action === 'rev') { const [[r]] = await db().query("SELECT rev FROM bp_state WHERE id = 'main'"); return send(res, 200, { rev: r ? r.rev : null }); }
    if (action === 'state' && req.method === 'GET') {
      const [[r]] = await db().query("SELECT json, rev, updated_by FROM bp_state WHERE id = 'main'");
      return send(res, 200, r ? { json: r.json, rev: r.rev, updated_by: r.updated_by } : { json: null, rev: null });
    }
    if (action === 'state' && req.method === 'PUT') {
      const { json, rev, baseRev, by } = await jsonBody(req);
      if (typeof json !== 'string' || !json || typeof rev !== 'string' || !rev) return send(res, 400, { error: 'Dados inválidos.' });
      try { JSON.parse(json); } catch { return send(res, 400, { error: 'Dados inválidos.' }); }
      const who = String(by || '').slice(0, 200);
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
        [id, JSON.stringify(events), String(by || '').slice(0, 200)]);
      return send(res, 200, { ok: true });
    }
    if (action === 'file' && req.method === 'POST') {
      const body = await readBody(req, MAX_FILE);
      const buf = body;
      if (!buf.length) return send(res, 400, { error: 'Arquivo vazio.' });
      const id = crypto.randomUUID();
      const name = decodeURIComponent(String(req.headers['x-file-name'] || 'arquivo')).slice(0, 500);
      const type = String(req.headers['content-type'] || 'application/octet-stream').slice(0, 200);
      await db().query('INSERT INTO bp_files (id, name, type, size, data, created_by) VALUES (?, ?, ?, ?, ?, ?)', [id, name, type, buf.length, buf, String(req.headers['x-by'] || '').slice(0, 255)]);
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
