// Ultra-lightweight Server-Sent Events hub (~1KB RAM per connection)

const shopChannels = new Map(); // shopId -> Set<{ res, channel }>
const orderChannels = new Map(); // orderCode -> Set<res>

export function registerShopSse(shopId, channel, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, channel })}\n\n`);

  const key = String(shopId);
  if (!shopChannels.has(key)) shopChannels.set(key, new Set());
  const client = { res, channel };
  shopChannels.get(key).add(client);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      cleanup();
    }
  }, 25000);

  function cleanup() {
    clearInterval(heartbeat);
    const set = shopChannels.get(key);
    if (set) {
      set.delete(client);
      if (set.size === 0) shopChannels.delete(key);
    }
  }

  res.on('close', cleanup);
  res.on('error', cleanup);
}

export function registerOrderSse(orderCode, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, orderCode })}\n\n`);

  if (!orderChannels.has(orderCode)) orderChannels.set(orderCode, new Set());
  orderChannels.get(orderCode).add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      cleanup();
    }
  }, 25000);

  function cleanup() {
    clearInterval(heartbeat);
    const set = orderChannels.get(orderCode);
    if (set) {
      set.delete(res);
      if (set.size === 0) orderChannels.delete(orderCode);
    }
  }

  res.on('close', cleanup);
  res.on('error', cleanup);
}

export function emitShopEvent(shopId, eventName, payload) {
  const set = shopChannels.get(String(shopId));
  if (!set || set.size === 0) return;
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of set) {
    try {
      client.res.write(msg);
    } catch {
      set.delete(client);
    }
  }
}

export function emitOrderEvent(orderCode, eventName, payload) {
  const set = orderChannels.get(orderCode);
  if (!set || set.size === 0) return;
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    try {
      res.write(msg);
    } catch {
      set.delete(res);
    }
  }
}
