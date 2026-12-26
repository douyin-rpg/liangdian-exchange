import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

const ADMIN_PASSWORD = 'SupportAssistAdmin9!';

test('support assistant — AI settings, connection test and safe rule fallback', async (t) => {
  const app = createApp({
    dbPath: ':memory:',
    tickMs: 0,
    liveData: false,
    legacyFixtures: true,
    adminInitialPassword: ADMIN_PASSWORD,
  });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  t.after(() => app.close());

  async function request(path, { method = 'GET', body, cookie } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await res.json().catch(() => ({}));
    const setCookieRaw = res.headers.get('set-cookie') || '';
    return { status: res.status, payload, cookie: setCookieRaw ? setCookieRaw.split(';')[0] : cookie };
  }

  const login = await request('/api/admin/auth/login', {
    method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
  });
  assert.equal(login.status, 200);
  const adminCookie = login.cookie;
  const demo = await request('/api/auth/demo', { method: 'POST' });
  assert.equal(demo.status, 200);
  const userCookie = demo.cookie;

  let aiCalls = 0;
  let lastAuthorization = '';
  const mockAi = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || '{}');
    aiCalls += 1;
    lastAuthorization = req.headers.authorization || '';
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(body.model, 'lumen-test-model');
    // Connection tests send one user probe; real conversations also include the system prompt.
    assert.ok(Array.isArray(body.messages) && body.messages.length > 0);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: '您好，这是来自测试模型的客服回复。' } }] }));
  });
  await new Promise((resolve) => mockAi.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mockAi.close(resolve)));
  const mockPort = mockAi.address().port;
  const endpoint = `http://127.0.0.1:${mockPort}/v1`;

  await t.test('admin AI settings validate input and never return the secret key', async () => {
    const initial = await request('/api/admin/support/ai-settings', { cookie: adminCookie });
    assert.equal(initial.status, 200);
    assert.equal(initial.payload.data.enabled, false);
    assert.equal(initial.payload.data.hasApiKey, false);
    assert.equal('apiKey' in initial.payload.data, false);

    const invalid = await request('/api/admin/support/ai-settings', {
      method: 'PUT', cookie: adminCookie,
      body: { endpoint: 'file:///tmp/not-http', model: 'x', apiKey: 'sk-test-secret', enabled: false },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.payload.error.code, 'AI_CONFIG_INVALID');

    const incomplete = await request('/api/admin/support/ai-settings', {
      method: 'PUT', cookie: adminCookie, body: { enabled: true },
    });
    assert.equal(incomplete.status, 400);
    assert.equal(incomplete.payload.error.code, 'AI_CONFIG_INCOMPLETE');

    const saved = await request('/api/admin/support/ai-settings', {
      method: 'PUT', cookie: adminCookie,
      body: { endpoint, model: 'lumen-test-model', apiKey: 'sk-test-secret', enabled: false, systemPrompt: '只用中文简洁回答。' },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.payload.data.hasApiKey, true);
    assert.equal(JSON.stringify(saved.payload).includes('sk-test-secret'), false);
    assert.equal(saved.payload.data.systemPrompt, '只用中文简洁回答。');

    const anonymous = await request('/api/admin/support/ai-settings');
    assert.equal(anonymous.status, 401);
  });

  await t.test('connection test reaches the configured OpenAI-compatible endpoint', async () => {
    const tested = await request('/api/admin/support/ai-settings/test', {
      method: 'POST', cookie: adminCookie, body: {},
    });
    assert.equal(tested.status, 200);
    assert.equal(tested.payload.data.ok, true);
    assert.match(tested.payload.data.preview, /测试模型/);
    assert.equal(aiCalls, 1);
    assert.equal(lastAuthorization, 'Bearer sk-test-secret');
  });

  await t.test('enabled AI answers bot-mode chats and failed calls fall back to rules', async () => {
    const enabled = await request('/api/admin/support/ai-settings', {
      method: 'PUT', cookie: adminCookie, body: { enabled: true },
    });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.payload.data.enabled, true);

    const created = await request('/api/support/conversations', {
      method: 'POST', cookie: userCookie, body: { topic: 'general' },
    });
    assert.equal(created.status, 201);
    const id = created.payload.data.conversation.id;

    const sent = await request(`/api/support/conversations/${id}/messages`, {
      method: 'POST', cookie: userCookie, body: { body: '你好，我想了解充值地址。' },
    });
    assert.equal(sent.status, 201);
    assert.equal(sent.payload.data.messages.at(-1).sender, 'bot');
    assert.equal(sent.payload.data.messages.at(-1).body, '您好，这是来自测试模型的客服回复。');
    assert.equal(sent.payload.data.messages.at(-1).meta.generatedBy, 'ai');
    assert.equal(aiCalls, 2);

    await new Promise((resolve) => mockAi.close(resolve));
    const fallback = await request(`/api/support/conversations/${id}/messages`, {
      method: 'POST', cookie: userCookie, body: { body: '充值没有到账怎么办？' },
    });
    assert.equal(fallback.status, 201);
    const reply = fallback.payload.data.messages.at(-1);
    assert.equal(reply.sender, 'bot');
    assert.equal(reply.meta.generatedBy, 'rules');
    assert.equal(reply.meta.aiFallback, true);
    assert.match(reply.body, /充值/);
  });

  await t.test('quick replies can be created, edited, sorted and deleted through the admin API', async () => {
    const initial = await request('/api/admin/support/quick-replies', { cookie: adminCookie });
    assert.equal(initial.status, 200);
    assert.ok(initial.payload.data.items.length >= 6);
    const beforeCount = initial.payload.data.items.length;

    const created = await request('/api/admin/support/quick-replies', {
      method: 'POST', cookie: adminCookie, body: { title: '测试话术', content: '请提供您的提现编号，我们马上查询。', sortOrder: 999 },
    });
    assert.equal(created.status, 201);
    const id = created.payload.data.id;
    assert.equal(created.payload.data.title, '测试话术');

    const updated = await request(`/api/admin/support/quick-replies/${id}`, {
      method: 'PATCH', cookie: adminCookie, body: { content: '已更新：请提供提现编号。', enabled: false },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.payload.data.content, '已更新：请提供提现编号。');
    assert.equal(updated.payload.data.enabled, false);

    const list = await request('/api/admin/support/quick-replies', { cookie: adminCookie });
    assert.equal(list.payload.data.items.at(-1).id, id);
    assert.equal(list.payload.data.items.at(-1).sortOrder, 999);

    const invalid = await request('/api/admin/support/quick-replies', {
      method: 'POST', cookie: adminCookie, body: { title: '', content: '' },
    });
    assert.equal(invalid.status, 400);

    const removed = await request(`/api/admin/support/quick-replies/${id}`, { method: 'DELETE', cookie: adminCookie });
    assert.equal(removed.status, 200);
    const after = await request('/api/admin/support/quick-replies', { cookie: adminCookie });
    assert.equal(after.payload.data.items.length, beforeCount);
  });
});
