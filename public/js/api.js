export class ApiError extends Error {
 constructor(message, code = 'REQUEST_FAILED', status = 0) {
 super(message);
 this.name = 'ApiError';
 this.code = code;
 this.status = status;
 }
}

/**
 * Small fetch wrapper for the same-origin JSON API.
 * Session cookies are HttpOnly, so JavaScript never reads or stores a token.
 */
export async function api(path, { method = 'GET', body, timeoutMs = 15000 } = {}) {
 const init = {
 method,
 credentials: 'same-origin',
 headers: { Accept: 'application/json' },
 };
 if (body !== undefined) {
 init.headers['Content-Type'] = 'application/json';
 init.body = JSON.stringify(body);
 }

 const controller = new AbortController();
 const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 15000));
 init.signal = controller.signal;

 let res;
 try {
 res = await fetch(path.startsWith('/api/') ? path : `/api${path}`, init);
 } catch (error) {
 if (error?.name === 'AbortError') {
 throw new ApiError('请求超时，请检查网络后重试', 'TIMEOUT', 0);
 }
 throw new ApiError('无法连接服务，请确认网络与后端服务状态', 'NETWORK_ERROR', 0);
 } finally {
 clearTimeout(timer);
 }

 let payload = null;
 try {
 payload = await res.json();
 } catch {
 throw new ApiError('后端返回了无法识别的内容', 'BAD_RESPONSE', res.status);
 }
 if (!res.ok || !payload || payload.ok !== true) {
 throw new ApiError(
 payload?.error?.message || `请求失败（HTTP ${res.status}）`,
 payload?.error?.code || 'REQUEST_FAILED',
 res.status,
 );
 }
 return payload.data;
}
