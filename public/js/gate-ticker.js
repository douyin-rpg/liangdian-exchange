/**
 * Lightweight Gate.io spot ticker feed for the active trading pair.
 *
 * Gate pushes a ticker update on every trade / best-quote change. The view
 * turns those ticks into the last K-line's high / low / close, so wicks form
 * continuously instead of waiting for the REST candle refresh.
 */

const GATE_WS_URL = 'wss://api.gateio.ws/ws/v4/';
const MAX_RETRY_MS = 15_000;

function seconds() {
  return Math.floor(Date.now() / 1000);
}

export function openGateTicker(pair, { onTick, onStatus } = {}) {
  let currentPair = String(pair || '').trim();
  let socket = null;
  let closed = false;
  let retry = 0;
  let retryTimer = 0;
  let pingTimer = 0;

  const notify = (status) => {
    try { onStatus?.(status); } catch { /* status is optional */ }
  };

  function send(payload) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  function subscribe(target) {
    if (!target) return;
    send({ time: seconds(), channel: 'spot.tickers', event: 'subscribe', payload: [target] });
  }

  function unsubscribe(target) {
    if (!target) return;
    send({ time: seconds(), channel: 'spot.tickers', event: 'unsubscribe', payload: [target] });
  }

  function scheduleReconnect() {
    if (closed || retryTimer) return;
    const delay = Math.min(MAX_RETRY_MS, 1000 * (2 ** Math.min(retry, 4)));
    retry += 1;
    retryTimer = window.setTimeout(() => {
      retryTimer = 0;
      connect();
    }, delay);
  }

  function connect() {
    if (closed) return;
    notify(retry ? 'reconnecting' : 'connecting');
    let ws;
    try {
      ws = new WebSocket(GATE_WS_URL);
    } catch {
      scheduleReconnect();
      return;
    }
    socket = ws;

    ws.addEventListener('open', () => {
      if (closed || socket !== ws) return;
      retry = 0;
      notify('live');
      subscribe(currentPair);
      window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        send({ time: seconds(), channel: 'spot.ping' });
      }, 10_000);
    });

    ws.addEventListener('message', (event) => {
      if (closed || socket !== ws) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message?.channel !== 'spot.tickers') return;
      if (message.event === 'update') {
        const tick = message.result;
        if (tick && typeof tick === 'object') {
          try { onTick?.(tick); } catch (error) { console.error('[gate ticker]', error); }
        }
      } else if (message.event === 'subscribe' && message.error) {
        notify('error');
      }
    });

    const lost = () => {
      if (socket !== ws) return;
      socket = null;
      window.clearInterval(pingTimer);
      pingTimer = 0;
      if (closed) return;
      notify('reconnecting');
      scheduleReconnect();
    };
    ws.addEventListener('close', lost);
    ws.addEventListener('error', () => {
      // The close event follows; reconnect is handled there.
    });
  }

  function setPair(next) {
    const value = String(next || '').trim();
    if (value === currentPair) return;
    if (socket?.readyState === WebSocket.OPEN) unsubscribe(currentPair);
    currentPair = value;
    if (socket?.readyState === WebSocket.OPEN) subscribe(currentPair);
  }

  function close() {
    closed = true;
    window.clearTimeout(retryTimer);
    window.clearInterval(pingTimer);
    retryTimer = 0;
    pingTimer = 0;
    const ws = socket;
    socket = null;
    if (ws) {
      try { ws.close(); } catch { /* already closed */ }
    }
  }

  connect();
  return { setPair, close };
}
