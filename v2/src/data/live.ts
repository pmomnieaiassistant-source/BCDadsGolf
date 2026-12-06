// Live "this round changed" pings from Supabase Realtime, over one WebSocket and no client library.
// The ping carries only a version number. The phone answers it by fetching the round the ordinary way, so what a
// golfer may see is still decided by the server. If this connection cannot be made (no signal, not allowed, the
// service is down) nothing breaks: the app keeps checking every few seconds, as it always did.
export interface LiveConfig {
  url: string; publishableKey: string;
  token(): Promise<string | null>;
  /** For tests. */
  socket?: (url: string) => LiveSocket;
  retryMs?: number; heartbeatMs?: number;
}
export interface LiveSocket {
  onopen: (() => void) | null; onmessage: ((e: { data: unknown }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null;
  send(data: string): void; close(): void;
}
export type LiveStarter = (roundId: string, onPing: (revision: number | null) => void, onState?: (connected: boolean) => void) => () => void;

export function liveRounds(cfg: LiveConfig): LiveStarter {
  const wsUrl = `${cfg.url.replace(/\/$/, '').replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.publishableKey)}&vsn=1.0.0`;
  const open = cfg.socket ?? ((u: string) => new WebSocket(u) as unknown as LiveSocket);
  return (roundId, onPing, onState) => {
    const topic = `realtime:press-round:${roundId}`;
    let stopped = false, ws: LiveSocket | null = null, beat: ReturnType<typeof setInterval> | null = null, retry: ReturnType<typeof setTimeout> | null = null;
    let ref = 0, joinRef = '', connected = false, wait = cfg.retryMs ?? 2000;
    const set = (c: boolean) => { if (c !== connected) { connected = c; onState?.(c); } };
    const send = (topic: string, event: string, payload: unknown) => { try { ws?.send(JSON.stringify({ topic, event, payload, ref: String(++ref), join_ref: joinRef || undefined })); } catch { /* closed: the reconnect handles it */ } };

    const connect = async () => {
      if (stopped) return;
      const token = await cfg.token().catch(() => null);
      if (stopped || !token) { schedule(); return; }
      let s: LiveSocket;
      try { s = open(wsUrl); } catch { schedule(); return; }
      ws = s;
      s.onopen = () => {
        joinRef = String(ref + 1);
        send(topic, 'phx_join', { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: true }, access_token: token });
        beat = setInterval(() => send('phoenix', 'heartbeat', {}), cfg.heartbeatMs ?? 25000);
      };
      s.onmessage = (e) => {
        let m: { topic?: string; event?: string; payload?: { status?: string; event?: string; payload?: { revision?: unknown } } };
        try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m.topic !== topic) return;
        if (m.event === 'phx_reply') {
          if (m.payload?.status === 'ok') { wait = cfg.retryMs ?? 2000; set(true); onPing(null); } // joined: catch up on anything missed while away
          else { set(false); s.close(); }
        } else if (m.event === 'broadcast' && m.payload?.event === 'revision') {
          const r = Number(m.payload.payload?.revision);
          onPing(Number.isFinite(r) ? r : null);
        } else if (m.event === 'phx_error' || m.event === 'phx_close') { set(false); s.close(); }
      };
      s.onclose = () => { if (beat) clearInterval(beat); beat = null; set(false); if (ws === s) ws = null; schedule(); };
      s.onerror = () => { try { s.close(); } catch { /* already closed */ } };
    };
    const schedule = () => {
      if (stopped || retry) return;
      retry = setTimeout(() => { retry = null; void connect(); }, wait);
      wait = Math.min(wait * 2, 60000);
    };
    void connect();
    return () => {
      stopped = true;
      if (beat) clearInterval(beat);
      if (retry) clearTimeout(retry);
      const s = ws; ws = null; set(false);
      if (s) { s.onclose = null; try { s.close(); } catch { /* already closed */ } }
    };
  };
}
