import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

const ADMIN_PASSWORD = 'AnnouncementAdmin9!';

test('platform announcements — public feed, detail views, admin publishing and audit', async (t) => {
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

  await t.test('public list is seeded, searchable and paginated', async () => {
    const list = await request('/api/announcements');
    assert.equal(list.status, 200);
    assert.equal(list.payload.data.total, 5);
    assert.equal(list.payload.data.items.length, 5);
    assert.equal(list.payload.data.items[0].title, 'Lumen Exchange 平台上线公告');
    assert.equal(list.payload.data.items[0].pinned, true);
    assert.equal(list.payload.data.items[0].body, undefined);
    assert.equal(list.payload.data.counts.risk, 1);
    assert.equal(list.payload.data.counts.product, 2);

    const risk = await request('/api/announcements?category=risk&pageSize=2');
    assert.equal(risk.status, 200);
    assert.equal(risk.payload.data.total, 1);
    assert.equal(risk.payload.data.items[0].category, 'risk');

    const search = await request('/api/announcements?search=KYC');
    assert.equal(search.payload.data.total, 1);
    assert.match(search.payload.data.items[0].title, /身份认证/);
  });

  await t.test('public detail increments its view count', async () => {
    const list = await request('/api/announcements');
    const id = list.payload.data.items[1].id;
    const before = list.payload.data.items[1].viewCount;
    const first = await request(`/api/announcements/${id}`);
    assert.equal(first.status, 200);
    assert.equal(first.payload.data.viewCount, before + 1);
    assert.ok(first.payload.data.body.length > 20);
    const second = await request(`/api/announcements/${id}`);
    assert.equal(second.payload.data.viewCount, before + 2);
  });

  let cookie;
  await t.test('admin can create, filter and publish a draft through the API', async () => {
    const anonymous = await request('/api/admin/announcements');
    assert.equal(anonymous.status, 401);
    const login = await request('/api/admin/auth/login', {
      method: 'POST', body: { username: 'admin', password: ADMIN_PASSWORD },
    });
    assert.equal(login.status, 200);
    cookie = login.cookie;

    const before = await request('/api/admin/announcements', { cookie });
    assert.equal(before.payload.data.total, 5);
    assert.equal(before.payload.data.stats.published, 5);

    const draft = await request('/api/admin/announcements', {
      method: 'POST', cookie,
      body: {
        title: '系统维护安排（测试）', body: '本周日凌晨将进行数据库维护，请提前安排相关操作。',
        summary: '维护窗口测试', category: 'maintenance', pinned: true, status: 'draft',
      },
    });
    assert.equal(draft.status, 201);
    assert.equal(draft.payload.data.status, 'draft');
    assert.equal(draft.payload.data.categoryLabel, '维护通知');
    assert.equal(draft.payload.data.pinned, true);

    const drafts = await request('/api/admin/announcements?status=draft', { cookie });
    assert.equal(drafts.payload.data.total, 1);
    assert.equal(drafts.payload.data.items[0].id, draft.payload.data.id);
    assert.equal(drafts.payload.data.items[0].body.length > 10, true);

    const hidden = await request(`/api/announcements/${draft.payload.data.id}`);
    assert.equal(hidden.status, 404);
    const publicAfterDraft = await request('/api/announcements');
    assert.equal(publicAfterDraft.payload.data.total, 5);

    const published = await request(`/api/admin/announcements/${draft.payload.data.id}`, {
      method: 'PATCH', cookie, body: { status: 'published', title: '系统维护安排' },
    });
    assert.equal(published.status, 200);
    assert.equal(published.payload.data.status, 'published');
    assert.equal(published.payload.data.title, '系统维护安排');

    const publicAfterPublish = await request('/api/announcements');
    assert.equal(publicAfterPublish.payload.data.total, 6);
    assert.equal(publicAfterPublish.payload.data.items[0].id, draft.payload.data.id);
    assert.equal(publicAfterPublish.payload.data.items[0].pinned, true);
    const detail = await request(`/api/announcements/${draft.payload.data.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.payload.data.body, '本周日凌晨将进行数据库维护，请提前安排相关操作。');
  });

  await t.test('validation errors are explicit and delete removes the announcement', async () => {
    const invalid = await request('/api/admin/announcements', {
      method: 'POST', cookie, body: { title: 'x', body: 'short' },
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.payload.error.code, 'ANNOUNCEMENT_TITLE');

    const create = await request('/api/admin/announcements', {
      method: 'POST', cookie,
      body: { title: '待删除公告', body: '这是一条用于删除流程验证的公告正文内容。', category: 'rules' },
    });
    const id = create.payload.data.id;
    const removed = await request(`/api/admin/announcements/${id}`, { method: 'DELETE', cookie });
    assert.equal(removed.status, 200);
    assert.equal((await request(`/api/announcements/${id}`)).status, 404);
    assert.equal((await request(`/api/admin/announcements/${id}`, { method: 'DELETE', cookie })).status, 404);
  });
});
