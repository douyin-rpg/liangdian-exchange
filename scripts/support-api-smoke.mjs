import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = 'http://127.0.0.1:4317';
const out = fileURLToPath(new URL('../artifacts/support/', import.meta.url));
mkdirSync(out, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 500) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 260) : ''}`);
}
function jarClient() {
  const jar = new Map();
  return async function call(path, { method = 'GET', body } = {}) {
    const headers = {};
    if (jar.size) headers.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of res.headers.getSetCookie?.() || []) {
      const first = line.split(';')[0];
      const i = first.indexOf('=');
      if (i > 0) jar.set(first.slice(0, i), first.slice(i + 1));
    }
    let json = null;
    try { json = await res.json(); } catch { /* not JSON */ }
    return { status: res.status, json };
  };
}

const user = jarClient();
const admin = jarClient();
const suffix = Date.now().toString(36);
const shortSuffix = suffix.slice(-6);
const username = `sp_${shortSuffix}`;
const password = 'SupportPass123!';

try {
  let r = await user('/api/auth/register', { method: 'POST', body: { username, displayName: 'Support Smoke', password } });
  check('register support test user', r.status === 201, `${r.status} ${JSON.stringify(r.json).slice(0, 120)}`);

  r = await user('/api/support');
  check('empty support overview', r.status === 200 && r.json?.data?.conversations?.length === 0 && r.json.data.quickTopics.length === 7, String(JSON.stringify(r.json?.data)).slice(0, 220));

  r = await user('/api/support/conversations', { method: 'POST', body: { topic: 'deposit' } });
  const first = r.json?.data;
  const cid = first?.conversation?.id;
  check('create support conversation', r.status === 201 && cid && first.conversation.status === 'bot', JSON.stringify(first?.conversation).slice(0, 280));
  check('conversation starts with bot greeting', first?.messages?.length === 1 && first.messages[0].sender === 'bot' && first.messages[0].body.includes('智能客服'), first?.messages?.[0]?.body?.slice(0, 90));

  r = await user(`/api/support/conversations/${cid}/messages`, { method: 'POST', body: { body: '我的充值还没有到账，怎么办？' } });
  let data = r.json?.data;
  check('bot deposit intent reply', r.status === 201 && data?.messages?.some((m) => m.sender === 'bot' && m.body.includes('交易哈希')), data?.messages?.map((m) => m.sender).join(','));
  check('bot suggestions remain available', data?.messages?.[2]?.meta?.suggestions?.includes('转人工客服'), JSON.stringify(data?.messages?.[2]?.meta));

  r = await user(`/api/support/conversations/${cid}/messages`, { method: 'POST', body: { body: '我要转人工客服' } });
  data = r.json?.data;
  check('human escalation sets waiting', r.status === 201 && data?.conversation?.status === 'waiting' && data?.conversation?.unreadAdmin >= 1, `${data?.conversation?.status} unread=${data?.conversation?.unreadAdmin}`);
  check('escalation adds system hint', data?.messages?.some((m) => m.sender === 'system' && m.body.includes('转接请求')), data?.messages?.at(-1)?.body?.slice(0, 100));

  r = await admin('/api/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'Admin1234!' } });
  check('admin login', r.status === 200 && r.json?.ok, `${r.status} ${JSON.stringify(r.json?.error || '')}`);

  r = await admin('/api/admin/support?status=waiting');
  data = r.json?.data;
  check('admin sees waiting conversation', r.status === 200 && data?.items?.some((x) => x.id === cid && x.unreadAdmin >= 1) && data?.stats?.waiting === 1 && data?.stats?.unreadOpen === 1, JSON.stringify(data?.stats));
  check('admin support search by username', (await admin(`/api/admin/support?search=${encodeURIComponent(username)}`)).json?.data?.total === 1);
  check('admin support status filter works', (await admin('/api/admin/support?status=closed')).json?.data?.total === 0);

  r = await admin(`/api/admin/support/conversations/${cid}`);
  check('admin opens conversation and marks read', r.status === 200 && r.json?.data?.messages?.length >= 5 && r.json?.data?.conversation?.unreadAdmin === 0, `messages=${r.json?.data?.messages?.length} unread=${r.json?.data?.conversation?.unreadAdmin}`);

  r = await admin(`/api/admin/support/conversations/${cid}/reply`, { method: 'POST', body: { body: '您好，请提供 TxID、转账网络和金额，我们马上为您核对。' } });
  data = r.json?.data;
  check('admin reply assigns and answers', r.status === 200 && data?.conversation?.status === 'assigned' && data?.conversation?.firstResponseAt && data?.messages?.some((m) => m.sender === 'agent'), `${data?.conversation?.status} first=${!!data?.conversation?.firstResponseAt}`);

  r = await user(`/api/support/conversations/${cid}`);
  check('user sees agent reply', r.status === 200 && r.json?.data?.messages?.some((m) => m.sender === 'agent' && m.body.includes('TxID')), r.json?.data?.messages?.at(-1)?.body?.slice(0, 120));

  r = await user(`/api/support/conversations/${cid}/messages`, { method: 'POST', body: { body: '已补充：TRC20，金额 100 USDT。' } });
  check('user follow-up keeps assigned', r.status === 201 && r.json?.data?.conversation?.status === 'assigned' && r.json.data.conversation.unreadAdmin >= 1, `${r.json?.data?.conversation?.status} unread=${r.json?.data?.conversation?.unreadAdmin}`);

  r = await admin(`/api/admin/support/conversations/${cid}/priority`, { method: 'PATCH', body: { priority: 'urgent' } });
  check('admin can set urgent priority', r.status === 200 && r.json?.data?.conversation?.priority === 'urgent', JSON.stringify(r.json?.data?.conversation?.priority));

  r = await admin(`/api/admin/support/conversations/${cid}/close`, { method: 'POST', body: {} });
  check('admin can close conversation', r.status === 200 && r.json?.data?.conversation?.status === 'closed', r.json?.data?.conversation?.status);

  r = await user(`/api/support/conversations/${cid}/messages`, { method: 'POST', body: { body: '关闭后还能发吗？' } });
  check('closed conversation rejects new message', r.status === 409 && r.json?.error?.code === 'SUPPORT_CONVERSATION_CLOSED', `${r.status} ${JSON.stringify(r.json?.error)}`);

  r = await user(`/api/support/conversations/${cid}/rating`, { method: 'POST', body: { rating: 0 } });
  check('invalid rating rejected', r.status === 400, `${r.status} ${JSON.stringify(r.json?.error).slice(0, 100)}`);
  r = await user(`/api/support/conversations/${cid}/rating`, { method: 'POST', body: { rating: 5, comment: '回复很及时' } });
  check('closed conversation can be rated', r.status === 200 && r.json?.data?.conversation?.rating === 5 && r.json?.data?.conversation?.ratingComment === '回复很及时', JSON.stringify(r.json?.data?.conversation?.rating));

  r = await user(`/api/support/conversations/${cid}/reopen`, { method: 'POST', body: {} });
  check('user can reopen closed conversation', r.status === 200 && r.json?.data?.conversation?.status === 'waiting', r.json?.data?.conversation?.status);

  r = await admin('/api/admin/audit-logs?action=support.reply&pageSize=10');
  check('support reply is audited', r.status === 200 && r.json?.data?.items?.some((x) => x.action === 'support.reply' && x.summary.includes(`#${cid}`)), JSON.stringify(r.json?.data?.items?.slice(0, 1)).slice(0, 200));

  r = await admin('/api/admin/support?status=priority');
  check('priority filter finds reopened urgent case', r.json?.data?.items?.some((x) => x.id === cid), `total=${r.json?.data?.total}`);

  // Ownership must be enforced: another ordinary user cannot read this conversation.
  const other = jarClient();
  const otherName = `so_${shortSuffix}`;
  await other('/api/auth/register', { method: 'POST', body: { username: otherName, displayName: 'Other User', password } });
  r = await other(`/api/support/conversations/${cid}`);
  check('conversation ownership enforced', r.status === 404, `${r.status} ${JSON.stringify(r.json?.error).slice(0, 100)}`);
} catch (error) {
  check('uncaught support API test error', false, error.stack || error.message);
}

const failed = checks.filter((c) => !c.ok);
const report = { ok: failed.length === 0, checks, failed, username, cid: null, completedAt: new Date().toISOString() };
writeFileSync(out + 'api-report.json', JSON.stringify(report, null, 2));
console.log(`SUPPORT_API ${checks.length - failed.length}/${checks.length} pass`);
if (failed.length) process.exitCode = 1;
