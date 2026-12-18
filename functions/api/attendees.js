export async function onRequest({ request, env }) {
  const headers = { "Cache-Control": "no-store" };
  const json = (data, status = 200) => Response.json(data, { status, headers });
  const list = async () => {
    const { results } = await env.DB.prepare("SELECT name FROM attendees ORDER BY id DESC").all();
    return results.map(row => row.name);
  };

  try {
    if (request.method === "GET") return json({ names: await list() });
    if (request.method !== "POST") return json({ error: "Phương thức không hợp lệ." }, 405);
    if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
      return json({ error: "Dữ liệu không hợp lệ." }, 415);
    }
    const reader = request.body?.getReader();
    if (!reader) return json({ error: "Vui lòng nhập tên." }, 400);
    const decoder = new TextDecoder();
    let body = "";
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1024) {
          await reader.cancel();
          return json({ error: "Tên quá dài." }, 413);
        }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    let name;
    try {
      name = JSON.parse(body)?.name;
    } catch {
      return json({ error: "Dữ liệu không hợp lệ." }, 400);
    }
    name = typeof name === "string" ? name.normalize("NFC").trim().replace(/\s+/gu, " ") : "";
    if (name.length > 80 || !/^\p{L}[\p{L}\p{M}\p{N} .’'()-]*$/u.test(name)) {
      return json({ error: "Nhập tên bắt đầu bằng chữ cái, tối đa 80 ký tự." }, 400);
    }
    const result = await env.DB.prepare(
      "INSERT INTO attendees (name, name_key) VALUES (?, ?) ON CONFLICT(name_key) DO NOTHING"
    ).bind(name, name.toLocaleLowerCase("vi")).run();
    const added = result.meta.changes > 0;
    return json({ added, names: await list() }, added ? 201 : 200);
  } catch (error) {
    console.error(error);
    return json({ error: "Chưa kết nối được cơ sở dữ liệu. Vui lòng thử lại." }, 500);
  }
}
