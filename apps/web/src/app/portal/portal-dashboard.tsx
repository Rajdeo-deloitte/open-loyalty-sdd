'use client';

import { useCallback, useEffect, useState } from 'react';
import { signOutAction } from '../actions';
import { RewardsHub } from './rewards-hub';

interface MemberData {
  id: string;
  email: string | null;
  tier: { name: string; earnMultiplier: string } | null;
  wallet: { availableBalance: number; lifetimeEarned: number; lifetimeSpent: number } | null;
}

interface LedgerEntry {
  id: string;
  type: string;
  direction: string;
  amount: number;
  createdAt: string;
  expiresAt: string | null;
}

interface Reward {
  id: string;
  title: string;
  description: string | null;
  pointsCost: number;
  stockCount: number | null;
  available: boolean;
}

interface Voucher {
  id: string;
  code: string;
  reward: string;
  status: string;
  expiresAt: string | null;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, {
    ...init,
    headers: { ...(init?.headers ?? {}) },
    cache: 'no-store',
  });
  const result = await response.json() as T | { error?: { message?: string } };
  if (!response.ok) {
    const message = typeof result === 'object' && result !== null && 'error' in result
      ? result.error?.message
      : undefined;
    throw new Error(message ?? `Request failed (${response.status})`);
  }
  return result as T;
}

export function PortalDashboard({ email }: { email: string }) {
  const [member, setMember] = useState<MemberData | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [profile, ledgerResult, rewardResult, voucherResult] = await Promise.all([
        requestJson<MemberData>('members/me'),
        requestJson<{ items: LedgerEntry[] }>('members/me/ledger'),
        requestJson<Reward[]>('rewards'),
        requestJson<Voucher[]>('members/me/vouchers'),
      ]);
      setMember(profile);
      setLedger(ledgerResult.items);
      setRewards(rewardResult);
      setVouchers(voucherResult);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load member data');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function redeem(rewardId: string): Promise<void> {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await requestJson<{ voucherCode: string; pointsSpent: number }>(`rewards/${rewardId}/redeem`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      setMessage(`Redeemed successfully. Voucher: ${result.voucherCode}`);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Redemption failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header>
        <div>
          <h1>Member portal</h1>
          <p>Signed in as {email}</p>
        </div>
        <nav className="toolbar">
          <a href="/admin">Program admin</a>
          <form action={signOutAction}><button type="submit">Sign out</button></form>
        </nav>
      </header>
      <div aria-live="polite">
        {message && <p className="notice">{message}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <section>
        <h2>Wallet</h2>
        {member ? (
          <div className="grid">
            <div><span className="balance">{member.wallet?.availableBalance ?? 0}</span><p>Available points</p></div>
            <div><strong>{member.tier?.name ?? 'Base'}</strong><p>Current tier</p></div>
            <div><strong>{member.wallet?.lifetimeEarned ?? 0}</strong><p>Lifetime earned</p></div>
          </div>
        ) : <p>Loading wallet…</p>}
      </section>
      <section>
        <h2>Rewards</h2>
        <div className="grid">
          {rewards.map((reward) => (
            <article className="card" key={reward.id}>
              <h3>{reward.title}</h3>
              <p>{reward.description}</p>
              <p>{reward.pointsCost} points · {reward.stockCount === null ? 'In stock' : `${reward.stockCount} available`}</p>
              <button
                type="button"
                disabled={busy || !reward.available || (member?.wallet?.availableBalance ?? 0) < reward.pointsCost}
                onClick={() => void redeem(reward.id)}
              >
                Redeem
              </button>
            </article>
          ))}
          {rewards.length === 0 && <p>No rewards are currently available.</p>}
        </div>
      </section>
      <RewardsHub />
      <section>
        <h2>Vouchers</h2>
        {vouchers.length ? (
          <ul>{vouchers.map((voucher) => (
            <li key={voucher.id}>{voucher.reward}: <code>{voucher.code}</code> — {voucher.status}</li>
          ))}</ul>
        ) : <p>No vouchers yet.</p>}
      </section>
      <section>
        <h2>Recent ledger activity</h2>
        <table>
          <thead><tr><th>Type</th><th>Points</th><th>Created</th><th>Expires</th></tr></thead>
          <tbody>{ledger.map((entry) => (
            <tr key={entry.id}>
              <td>{entry.type}</td>
              <td>{entry.direction === 'DEBIT' ? '-' : '+'}{entry.amount}</td>
              <td>{new Date(entry.createdAt).toLocaleString()}</td>
              <td>{entry.expiresAt ? new Date(entry.expiresAt).toLocaleDateString() : 'Never'}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      <button type="button" onClick={() => void refresh()}>Refresh</button>
    </main>
  );
}
