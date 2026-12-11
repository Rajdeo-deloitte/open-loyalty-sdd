'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MobileSpinExperience } from './components/spin-experience';

interface CampaignCard {
  id: string;
  name: string;
  objective: string;
  businessUnits: string[];
  mechanic: 'SPIN_WHEEL' | 'SCRATCH_CARD';
  triggerEvent: string;
  status: string;
  progress: number;
  threshold: number;
  remaining: number;
  qualificationFrom: string;
  qualificationTo: string;
  timezone: string;
  playWindowDays: number;
  possibleOutcomes: Array<{ label: string; outcomeType: string; pointsAmount: number | null }>;
  state: 'LOCKED' | 'UNLOCKED' | 'COMPLETED';
}

interface GameActivity {
  id: string;
  campaignId: string;
  campaignName: string;
  mechanic: 'SPIN_WHEEL' | 'SCRATCH_CARD';
  businessUnits: string[];
  status: 'PENDING' | 'COMPLETED' | 'EXPIRED';
  fulfillmentStatus: string;
  qualifiedAt: string;
  playExpiresAt: string;
  playedAt: string | null;
  redemptionExpiresAt: string | null;
  outcome: { label?: string; outcomeType?: string; pointsAmount?: number | null } | null;
  prize: { label: string; outcomeType: string; pointsAmount: number | null } | null;
}

interface ActivitiesResponse {
  campaigns: CampaignCard[];
  activities: GameActivity[];
}

interface PlayResult {
  entitlementId: string;
  campaignName: string;
  mechanic: 'SPIN_WHEEL' | 'SCRATCH_CARD';
  status: string;
  outcome: { type: string; label: string; pointsAwarded: number };
  fulfillmentStatus: string;
  playedAt: string;
  redemptionExpiresAt: string | null;
  newBalance: number | null;
  pointName: string;
}

const categories = ['ALL', 'LPG', 'LUBES', 'RETAIL', 'EV'];
const mobileSpinDurationMs = 8_500;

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

function formatDeadline(value: string): string {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function RewardsHub() {
  const [data, setData] = useState<ActivitiesResponse>({ campaigns: [], activities: [] });
  const [history, setHistory] = useState<GameActivity[]>([]);
  const [category, setCategory] = useState('ALL');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [playKeys, setPlayKeys] = useState<Record<string, string>>({});
  const [result, setResult] = useState<PlayResult | null>(null);
  const [activeSpin, setActiveSpin] = useState<GameActivity | null>(null);
  const [spinPhase, setSpinPhase] = useState<'READY' | 'SPINNING' | 'RESULT'>('READY');
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    const viewport = window.matchMedia('(max-width: 640px)');
    const updateViewport = () => setIsMobileViewport(viewport.matches);
    updateViewport();
    viewport.addEventListener('change', updateViewport);
    return () => viewport.removeEventListener('change', updateViewport);
  }, []);

  useEffect(() => {
    if (!isMobileViewport && activeSpin) {
      setActiveSpin(null);
      setSpinPhase('READY');
    }
  }, [activeSpin, isMobileViewport]);

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [activityResult, historyResult] = await Promise.all([
        requestJson<ActivitiesResponse>('gamification/me/activities'),
        requestJson<GameActivity[]>('gamification/me/history'),
      ]);
      setData(activityResult);
      setHistory(historyResult);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load Rewards Hub');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const visibleCampaigns = useMemo(() => category === 'ALL'
    ? data.campaigns
    : data.campaigns.filter((campaign) => campaign.businessUnits.includes(category)), [category, data.campaigns]);
  const pending = data.activities.filter((activity) => activity.status === 'PENDING');

  async function play(activity: GameActivity, showMobileSpin = false): Promise<void> {
    const startedAt = Date.now();
    setBusyId(activity.id);
    setError('');
    setNotice('');
    if (showMobileSpin) setSpinPhase('SPINNING');
    try {
      const key = playKeys[activity.id] ?? crypto.randomUUID();
      if (!playKeys[activity.id]) setPlayKeys((current) => ({ ...current, [activity.id]: key }));
      const playResult = await requestJson<PlayResult>(`gamification/me/entitlements/${activity.id}/play`, {
        method: 'POST',
        headers: { 'idempotency-key': key },
      });
      if (showMobileSpin && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const remainingAnimation = mobileSpinDurationMs - (Date.now() - startedAt);
        if (remainingAnimation > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, remainingAnimation));
        }
      }
      setResult(playResult);
      setNotice('Your result is saved to Rewards History.');
      if (showMobileSpin) setSpinPhase('RESULT');
      setPlayKeys((current) => {
        const next = { ...current };
        delete next[activity.id];
        return next;
      });
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to complete this activity. Retry to recover its saved result.');
      if (showMobileSpin) setSpinPhase('READY');
    } finally {
      setBusyId('');
    }
  }

  function openActivity(activity: GameActivity): void {
    setResult(null);
    setNotice('');
    if (isMobileViewport && activity.mechanic === 'SPIN_WHEEL') {
      setError('');
      setActiveSpin(activity);
      setSpinPhase('READY');
      return;
    }
    void play(activity);
  }

  function closeMobileSpin(): void {
    setActiveSpin(null);
    setSpinPhase('READY');
    setResult(null);
    setError('');
    setNotice('');
  }

  return (
    <section className="rewards-hub" aria-labelledby="rewards-hub-title">
      {isMobileViewport && activeSpin && (
        <MobileSpinExperience
          activity={activeSpin}
          phase={spinPhase}
          result={result}
          error={error}
          onSpin={() => void play(activeSpin, true)}
          onBack={closeMobileSpin}
        />
      )}
      <div className="hub-heading">
        <div>
          <p className="eyebrow">HELLOBPCL REWARDS</p>
          <h2 id="rewards-hub-title" tabIndex={-1}>Your Rewards Hub</h2>
          <p>Campaigns picked for you. Qualify through eligible activities, then play now or come back before your deadline.</p>
        </div>
        <button type="button" className="button-secondary" onClick={() => void refresh()}>Refresh</button>
      </div>

      {error && !activeSpin && <p className="hub-message error" role="alert">{error}</p>}
      {notice && !activeSpin && <p className="hub-message notice" role="status">{notice}</p>}

      {pending.length > 0 && (
        <section className="hub-pending" aria-labelledby="pending-title">
          <div className="section-title-row">
            <div>
              <p className="eyebrow">READY WHEN YOU ARE</p>
              <h3 id="pending-title">Activities waiting for you</h3>
            </div>
            <span className="count-pill">{pending.length} pending</span>
          </div>
          <div className="hub-card-grid">
            {pending.map((activity) => {
              const isBusy = busyId === activity.id;
              return (
                <article className="game-card unlocked-card" key={activity.id}>
                  <div className={`game-art ${activity.mechanic === 'SPIN_WHEEL' ? 'wheel-art' : 'scratch-art'} ${isBusy ? 'is-animating' : ''}`} aria-hidden="true">
                    <span>{activity.mechanic === 'SPIN_WHEEL' ? '✦' : 'BPCL'}</span>
                  </div>
                  <div className="game-card-copy">
                    <div className="card-kicker-row">
                      <span className="status-pill status-unlocked">UNLOCKED</span>
                      <span className="category-label">{activity.businessUnits.join(' · ')}</span>
                    </div>
                    <h4>{activity.campaignName}</h4>
                    <p>{activity.mechanic === 'SPIN_WHEEL' ? 'Spin the Wheel' : 'Scratch Card'} · play by {formatDeadline(activity.playExpiresAt)}</p>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openActivity(activity)}
                      aria-label={`${activity.mechanic === 'SPIN_WHEEL' ? 'Spin' : 'Reveal'} ${activity.campaignName}`}
                    >
                      {isBusy ? 'Revealing your result…' : activity.mechanic === 'SPIN_WHEEL' ? 'Spin now' : 'Reveal card'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {result && !activeSpin && (
        <section className="outcome-panel" aria-live="polite">
          <div className="outcome-icon" aria-hidden="true">{result.outcome.type === 'POINTS' ? '★' : '✦'}</div>
          <div>
            <p className="eyebrow">CAMPAIGN RESULT</p>
            <h3>{result.outcome.label}</h3>
            <p>{result.outcome.pointsAwarded > 0
              ? `${result.outcome.pointsAwarded} ${result.pointName} credited to your wallet.`
              : 'Your participation is saved. Check back for another eligible campaign.'}</p>
            {result.redemptionExpiresAt && <p>Use by {formatDeadline(result.redemptionExpiresAt)}</p>}
          </div>
          <button type="button" className="button-secondary" onClick={() => setResult(null)}>Close</button>
        </section>
      )}

      <div className="section-title-row campaigns-heading">
        <div>
          <p className="eyebrow">LIVE CAMPAIGNS</p>
          <h3>Explore your opportunities</h3>
        </div>
      </div>
      <div className="category-tabs" role="group" aria-label="Filter campaigns by business unit">
        {categories.map((item) => (
          <button
            type="button"
            key={item}
            className={category === item ? 'category-tab is-selected' : 'category-tab'}
            aria-pressed={category === item}
            onClick={() => setCategory(item)}
          >
            {item === 'ALL' ? 'All campaigns' : item === 'LUBES' ? 'Lubes' : item === 'RETAIL' ? 'Retail' : item}
          </button>
        ))}
      </div>

      {visibleCampaigns.length ? (
        <div className="hub-card-grid">
          {visibleCampaigns.map((campaign) => (
            <article className="campaign-card" key={campaign.id}>
              <div className="card-kicker-row">
                <span className={`status-pill ${campaign.state === 'UNLOCKED' ? 'status-unlocked' : campaign.state === 'COMPLETED' ? 'status-completed' : 'status-locked'}`}>
                  {campaign.state}
                </span>
                <span className="category-label">{campaign.businessUnits.join(' · ')}</span>
              </div>
              <h4>{campaign.name}</h4>
              <p>{campaign.objective}</p>
              <div className="campaign-requirement">
                <strong>How to qualify</strong>
                <span>{campaign.remaining > 0
                  ? `${campaign.remaining} more eligible ${campaign.triggerEvent.replaceAll('.', ' ')} action${campaign.remaining === 1 ? '' : 's'}`
                  : 'Qualification complete'}</span>
              </div>
              <div className="progress-track" role="progressbar" aria-label={`${campaign.name} progress`} aria-valuemin={0} aria-valuemax={campaign.threshold} aria-valuenow={campaign.progress}>
                <span style={{ width: `${Math.min(100, (campaign.progress / campaign.threshold) * 100)}%` }} />
              </div>
              <p className="progress-caption">{campaign.progress} of {campaign.threshold} qualifying actions</p>
              <div className="outcome-preview">
                <strong>Possible outcomes</strong>
                <span>{campaign.possibleOutcomes.map((outcome) => outcome.label).join(' · ')}</span>
              </div>
              <p className="deadline-copy">Qualify by {formatDeadline(campaign.qualificationTo)} · {campaign.playWindowDays} days to play once unlocked</p>
            </article>
          ))}
        </div>
      ) : (
        <div className="hub-empty">
          <span aria-hidden="true">✦</span>
          <h4>No live campaigns in this category</h4>
          <p>Your earned activities and rewards history stay available here. New opportunities appear when you qualify for an approved campaign.</p>
        </div>
      )}

      <section className="history-section" aria-labelledby="game-history-title">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">YOUR JOURNEY</p>
            <h3 id="game-history-title">Participation history</h3>
          </div>
          <span className="history-count">{history.length} activities</span>
        </div>
        {history.length ? (
          <ul className="history-list">
            {history.map((item) => (
              <li key={item.id}>
                <span className="history-symbol" aria-hidden="true">{item.status === 'COMPLETED' ? '✓' : item.status === 'EXPIRED' ? '–' : '✦'}</span>
                <span className="history-details">
                  <strong>{item.campaignName}</strong>
                  <small>{item.mechanic === 'SPIN_WHEEL' ? 'Spin the Wheel' : 'Scratch Card'} · {formatDeadline(item.qualifiedAt)}</small>
                </span>
                <span className={`status-pill status-${item.status.toLowerCase()}`}>{item.status}</span>
                <span className="history-outcome">{item.outcome?.label ?? item.prize?.label ?? 'Awaiting play'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="history-empty">Your campaign participation will appear here.</p>
        )}
      </section>
      <p className="hub-footnote">Campaign eligibility and outcomes are verified by HelloBPCL. Terms and validity shown above apply to each opportunity.</p>
    </section>
  );
}
