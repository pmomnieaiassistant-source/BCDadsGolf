// The club admin screen talks to this port. Invitations go through the `invite` server function (it emails the
// link); everything else is a database function that checks the caller is an admin (or the owner, for roles).
import { RpcError, type Rpc } from './rpc';

export interface AdminMember { id: string; name: string; role: 'owner' | 'admin' | 'member'; status: 'active' | 'suspended'; joinedAt: string }
export interface AdminInvitation { id: string; email: string; name: string | null; state: 'pending' | 'redeemed' | 'revoked' | 'expired'; issuedAt: string; expiresAt: string; resent: number }
export interface InviteRequest { id: string; guestName: string; email: string; note: string | null; requestedBy: string; at: string }

export interface AdminPort {
  members(): Promise<AdminMember[]>;
  invitations(): Promise<AdminInvitation[]>;
  requests(): Promise<InviteRequest[]>;
  invite(email: string, name: string | null): Promise<{ emailed: boolean }>;
  resend(invitationId: string): Promise<{ emailed: boolean }>;
  revoke(invitationId: string): Promise<void>;
  closeRequest(id: string, state: 'invited' | 'declined'): Promise<void>;
  setStatus(memberId: string, status: 'active' | 'suspended'): Promise<void>;
  setRole(memberId: string, role: 'admin' | 'member'): Promise<void>;
  /** The owner's key test for the AI service: whether the server has it switched on, and how many tries are left today. */
  aiCheckStatus(): Promise<AiCheckStatus>;
  /** One tiny request through the `ai` server function; the server checks the owner and its switches again. */
  aiCheck(): Promise<void>;
}

/** `unreachable`: the `ai` function is not deployed yet, or there is no signal. */
export type AiCheckStatus = { state: 'off' | 'on' | 'unreachable'; left: number };

export function remoteAdmin(rpc: Rpc, cfg: { url: string; publishableKey: string; token(): Promise<string | null>; fetch?: typeof fetch }): AdminPort {
  const fn = async (body: Record<string, unknown>): Promise<{ emailed: boolean }> => {
    let res: Response;
    try {
      res = await (cfg.fetch ?? fetch)(`${cfg.url.replace(/\/$/, '')}/functions/v1/invite`, { method: 'POST', headers: { apikey: cfg.publishableKey, authorization: `Bearer ${(await cfg.token()) ?? ''}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new RpcError('network', 'No signal. Try again when you are connected.', true); }
    const j = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string }; emailed?: boolean };
    if (res.ok) return { emailed: !!j.emailed };
    throw new RpcError(j.error?.code === 'forbidden' ? 'forbidden' : res.status >= 500 ? 'server' : 'invalid', j.error?.message ?? 'That was not accepted.', res.status >= 500);
  };
  const ai = async (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    let res: Response;
    try {
      res = await (cfg.fetch ?? fetch)(`${cfg.url.replace(/\/$/, '')}/functions/v1/ai`, { method: 'POST', headers: { apikey: cfg.publishableKey, authorization: `Bearer ${(await cfg.token()) ?? ''}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new RpcError('network', 'The AI service could not be reached. It may not be set up yet, or there is no signal.', true); }
    const j = (await res.json().catch(() => ({}))) as { error?: { code: string; message: string } } & Record<string, unknown>;
    if (res.ok) return j;
    if (res.status === 404 && !j.error) throw new RpcError('network', 'The AI service is not set up yet.', false);
    throw new RpcError(j.error?.code === 'forbidden' ? 'forbidden' : res.status >= 500 ? 'server' : 'invalid', j.error?.message ?? 'That was not accepted.', res.status >= 500);
  };
  return {
    aiCheckStatus: async () => {
      try {
        const j = await ai({ action: 'status' }) as { tasks?: Array<{ id: string; on: boolean; left: number }> };
        const t = j.tasks?.find((x) => x.id === 'check');
        return t ? { state: t.on ? 'on' : 'off', left: t.left } : { state: 'off', left: 0 };
      } catch (e) { if (e instanceof RpcError && e.code === 'network') return { state: 'unreachable', left: 0 }; throw e; }
    },
    aiCheck: async () => { await ai({ action: 'run', task: 'check', input: {} }); },
    members: () => rpc.call('admin_members'),
    invitations: () => rpc.call('admin_invitations'),
    requests: () => rpc.call('admin_invite_requests'),
    invite: (email, name) => fn({ action: 'issue', email, name }),
    resend: (id) => fn({ action: 'resend', invitationId: id }),
    revoke: async (id) => { await rpc.call('revoke_invitation', { p_invitation: id }); },
    closeRequest: async (id, state) => { await rpc.call('close_invite_request', { p_request: id, p_state: state }); },
    setStatus: async (id, status) => { await rpc.call('set_member_status', { p_member: id, p_status: status }); },
    setRole: async (id, role) => { await rpc.call('set_member_role', { p_member: id, p_role: role }); },
  };
}

/** In-memory stand-in for the design lab: the owner of a small made-up club. */
export class FakeAdmin implements AdminPort {
  private ms: AdminMember[] = [
    { id: 'lab-me', name: 'Alex Fairway', role: 'owner', status: 'active', joinedAt: '2026-01-02T10:00:00Z' },
    { id: 'kev', name: 'Kev Links', role: 'admin', status: 'active', joinedAt: '2026-01-05T10:00:00Z' },
    { id: 'sam', name: 'Sam Bunker', role: 'member', status: 'active', joinedAt: '2026-02-01T10:00:00Z' },
    { id: 'pat', name: 'Pat Green', role: 'member', status: 'suspended', joinedAt: '2026-02-11T10:00:00Z' },
  ];
  private inv: AdminInvitation[] = [
    { id: 'i1', email: 'lou@example.test', name: 'Lou Birdie', state: 'pending', issuedAt: '2026-11-30T10:00:00Z', expiresAt: '2026-12-07T10:00:00Z', resent: 0 },
    { id: 'i2', email: 'max@example.test', name: null, state: 'expired', issuedAt: '2026-11-01T10:00:00Z', expiresAt: '2026-11-08T10:00:00Z', resent: 1 },
  ];
  private req: InviteRequest[] = [{ id: 'q1', guestName: 'Robin Green', email: 'robin@example.test', note: 'Plays Thursdays with us', requestedBy: 'Sam Bunker', at: '2026-12-01T10:00:00Z' }];
  members() { return Promise.resolve(this.ms.map((m) => ({ ...m }))); }
  invitations() { return Promise.resolve(this.inv.map((x) => ({ ...x }))); }
  requests() { return Promise.resolve(this.req.map((x) => ({ ...x }))); }
  async invite(email: string, name: string | null) {
    const e = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new RpcError('invalid', 'That email address does not look right.', false);
    if (this.inv.some((x) => x.email === e && x.state === 'pending')) throw new RpcError('invalid', 'That email already has an open invitation. Resend it instead.', false);
    this.inv.unshift({ id: crypto.randomUUID(), email: e, name, state: 'pending', issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 864e5).toISOString(), resent: 0 });
    return { emailed: true };
  }
  async resend(id: string) { const x = this.inv.find((i) => i.id === id); if (!x || (x.state !== 'pending' && x.state !== 'expired')) throw new RpcError('invalid', 'Only an open invitation can be resent.', false); Object.assign(x, { state: 'pending', resent: x.resent + 1, expiresAt: new Date(Date.now() + 7 * 864e5).toISOString() }); return { emailed: true }; }
  async revoke(id: string) { const x = this.inv.find((i) => i.id === id); if (!x || x.state !== 'pending') throw new RpcError('invalid', 'Only an open invitation can be revoked.', false); x.state = 'revoked'; }
  async closeRequest(id: string) { this.req = this.req.filter((r) => r.id !== id); }
  async setStatus(id: string, status: 'active' | 'suspended') { const m = this.ms.find((x) => x.id === id)!; if (m.role === 'owner') throw new RpcError('invalid', 'The owner cannot be suspended.', false); m.status = status; }
  async setRole(id: string, role: 'admin' | 'member') { this.ms.find((x) => x.id === id)!.role = role; }
  private aiLeft = 5;
  async aiCheckStatus(): Promise<AiCheckStatus> { return { state: 'on', left: this.aiLeft }; }
  async aiCheck() { if (this.aiLeft <= 0) throw new RpcError('invalid', 'That is all for today. Try again tomorrow.', false); this.aiLeft -= 1; }
}
