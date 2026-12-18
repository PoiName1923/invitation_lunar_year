import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const invitation = new URL('./index.html', import.meta.url);
const databasePath = process.env.RSVP_DB || fileURLToPath(new URL('./attendees.sqlite', import.meta.url));
const database = new DatabaseSync(databasePath);
database.exec(`
  CREATE TABLE IF NOT EXISTS attendees (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE
  )
`);
const addName = database.prepare('INSERT INTO attendees (name, name_key) VALUES (?, ?) ON CONFLICT(name_key) DO NOTHING');
const listNames = database.prepare('SELECT name FROM attendees ORDER BY id DESC');
const viewers = new Set();

function guestList() {
  return listNames.all().map(row => row.name);
}

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

function subscribe(response) {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'X-Accel-Buffering': 'no',
    'Cache-Control': 'no-cache, no-transform',
  });
  response.write('data: ' + JSON.stringify(guestList()) + '\n\n');
  viewers.add(response);
  response.on('close', () => viewers.delete(response));
}

// Keep idle streams alive between confirmations.
setInterval(() => {
  for (const viewer of viewers) viewer.write(': keep-alive\n\n');
}, 20000).unref();

async function confirmAttendance(request, response) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    return sendJson(response, 415, { error: 'Dữ liệu gửi lên chưa đúng định dạng.' });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024) return sendJson(response, 413, { error: 'Tên quá dài.' });
    chunks.push(chunk);
  }
  let name;
  try {
    name = JSON.parse(Buffer.concat(chunks).toString('utf8'))?.name;
  } catch {
    return sendJson(response, 400, { error: 'Vui lòng gửi lại tên.' });
  }
  name = typeof name === 'string' ? name.normalize('NFC').trim().replace(/\s+/gu, ' ') : '';
  if (name.length > 80 || !/^\p{L}[\p{L}\p{M}\p{N} .’'()-]*$/u.test(name)) {
    return sendJson(response, 400, { error: 'Nhập tên bắt đầu bằng chữ cái, tối đa 80 ký tự.' });
  }
  const result = addName.run(name, name.toLocaleLowerCase('vi'));
  const names = guestList();
  if (result.changes) {
    const message = 'data: ' + JSON.stringify(names) + '\n\n';
    for (const viewer of viewers) viewer.write(message);
  }
  sendJson(response, result.changes ? 201 : 200, { added: Boolean(result.changes), names });
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  const path = request.url.split('?')[0];
  try {
    if (request.method === 'GET' && (path === '/' || path === '/index.html')) {
      const html = await readFile(invitation);
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
    } else if (request.method === 'GET' && path === '/api/attendees/events') {
      subscribe(response);
    } else if (request.method === 'POST' && path === '/api/attendees') {
      await confirmAttendance(request, response);
    } else {
      response.writeHead(404).end();
    }
  } catch (error) {
    console.error(error);
    if (!response.headersSent) sendJson(response, 500, { error: 'Có lỗi khi xử lý. Vui lòng thử lại.' });
    else response.end();
  }
});

server.listen(port, host, () => {
  console.log('Club Cây Me đang chạy tại http://' + host + ':' + server.address().port);
});
