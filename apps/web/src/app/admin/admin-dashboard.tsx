'use client';

import { useCallback, useEffect, useState } from 'react';
import { signOutAction } from '../actions';

interface Program { id: string; name: string; status: string; currencyName: string }
interface Member { id: string; email: string | null; externalId: string | null; tier: string | null; availableBalance: number }
interface Campaign { id: string; name: string; triggerEvent: string; rewardType: string; rewardValue: string; isActive: boolean }
interface Tier { id: string; name: string; minPointsThreshold: number; earnMultiplier: string }
interface Reward { id: string; title: string; pointsCost: number; stockCount: number | null; isActive: boolean }
interface Audit { id: string; action: string; targetType: string; createdAt: string; actorSubject: string }
interface Segment { id: string; code: string; name: string; businessUnits: string[]; memberCount: number; isActive: boolean }
interface GameCampaign {
  id: string;
  name: string;
  objective: string;
  businessUnits: string[];
  mechanic: string;
  triggerEvent: string;
  qualificationThreshold: number;
  qualificationFrom: string;
  qualificationTo: string;
  playWindowDays: number;
  cohortMode: string;
  status: string;
  version: number;
  segments: Array<{ id: string; name: string }>;
  prizes: Array<{ label: string; outcomeType: string; pointsAmount: number | null; weightBasisPoints: number }>;
}

async function postJson<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'idempotency-key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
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

function localDateTime(value: Date): string {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, { cache: 'no-store' });
  const result = await response.json() as T | { error?: { message?: string } };
  if (!response.ok) {
    const message = typeof result === 'object' && result !== null && 'error' in result
      ? result.error?.message
      : undefined;
    throw new Error(message || `Request failed (${response.status})`);
  }
  return result as T;
}

export function AdminDashboard() {
  const [program, setProgram] = useState<Program | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [gameCampaigns, setGameCampaigns] = useState<GameCampaign[]>([]);
  const [error, setError] = useState('');
  const [memberId, setMemberId] = useState('');
  const [amount, setAmount] = useState('10');
  const [reason, setReason] = useState('Local demo adjustment');
  const [notice, setNotice] = useState('');
  const [previewMemberId, setPreviewMemberId] = useState('');
  const [previewResult, setPreviewResult] = useState('');
  const [qualifyFrom, setQualifyFrom] = useState(() => localDateTime(new Date(Date.now() + 60_000)));
  const [qualifyTo, setQualifyTo] = useState(() => localDateTime(new Date(Date.now() + 30 * 86_400_000)));
  const [campaignTimezone, setCampaignTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [programResult, memberResult, campaignResult, tierResult, rewardResult, auditResult, segmentResult, gameCampaignResult] = await Promise.all([
        getJson<Program>('admin/program'),
        getJson<{ items: Member[] }>('admin/members'),
        getJson<Campaign[]>('admin/campaigns'),
        getJson<Tier[]>('admin/tiers'),
        getJson<Reward[]>('admin/rewards'),
        getJson<{ items: Audit[] }>('admin/audit'),
        getJson<Segment[]>('admin/gamification/segments'),
        getJson<GameCampaign[]>('admin/gamification/campaigns'),
      ]);
      setProgram(programResult);
      setMembers(memberResult.items);
      setCampaigns(campaignResult);
      setTiers(tierResult);
      setRewards(rewardResult);
      setAudit(auditResult.items);
      setSegments(segmentResult);
      setGameCampaigns(gameCampaignResult);
      setPreviewMemberId((current) => current || memberResult.items[0]?.id || '');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load program data');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function adjust(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setNotice('');
    setError('');
    try {
      const response = await fetch(`/api/backend/admin/members/${encodeURIComponent(memberId)}/wallet-adjustments`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': crypto.randomUUID(),
        },
        body: JSON.stringify({ amount: Number(amount), direction: 'CREDIT', reason }),
      });
      const data = await response.json() as { error?: { message?: string }; newBalance?: number };
      if (!response.ok) throw new Error(data.error?.message ?? `Adjustment failed (${response.status})`);
      setNotice(`Adjustment recorded. New balance: ${data.newBalance ?? 'updated'}`);
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Adjustment failed');
    }
  }

    async function createSegment(event: React.FormEvent<HTMLFormElement>): Promise<void> {
      event.preventDefault();
      setError('');
      setNotice('');
      const formElement = event.currentTarget;
      const form = new FormData(event.currentTarget);
      const businessUnits = form.getAll('businessUnits').map(String);
      if (businessUnits.length === 0) {
        setError('Select at least one business unit for this segment.');
        return;
      }
      try {
        const segment = await postJson<{ name: string }>('admin/gamification/segments', {
          code: String(form.get('code') ?? '').trim().toUpperCase(),
          name: String(form.get('name') ?? '').trim(),
          businessUnits,
        });
        setNotice(`Audience segment "${segment.name}" created.`);
        formElement.reset();
        await refresh();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Unable to create audience segment');
      }
    }

    async function updateMemberSegment(event: React.FormEvent<HTMLFormElement>): Promise<void> {
      event.preventDefault();
      setError('');
      setNotice('');
      const form = new FormData(event.currentTarget);
      const targetMemberId = String(form.get('memberId') ?? '');
      try {
        await postJson(`admin/gamification/members/${encodeURIComponent(targetMemberId)}/segments`, {
          segmentId: String(form.get('segmentId') ?? ''),
          action: String(form.get('action') ?? 'ASSIGN'),
        });
        setNotice('Member audience assignment updated.');
        await refresh();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Unable to update member audience');
      }
    }

    async function createGameCampaign(event: React.FormEvent<HTMLFormElement>): Promise<void> {
      event.preventDefault();
      setError('');
      setNotice('');
      const formElement = event.currentTarget;
      const form = new FormData(event.currentTarget);
      const triggerEvent = String(form.get('triggerEvent') ?? '').trim();
      const participationLimit = Number(form.get('participationLimit'));
      const exclusiveGroup = String(form.get('exclusiveGroup') ?? '').trim();
      const prizeWeights = [Number(form.get('noPrizeWeight')), Number(form.get('pointsWeight'))];
      const businessUnits = form.getAll('businessUnits').map(String);
      const attributeKey = String(form.get('attributeKey') ?? '').trim();
      const attributeValue = String(form.get('attributeValue') ?? '');
      if (businessUnits.length === 0) {
        setError('Select at least one business unit for this campaign.');
        return;
      }
      if (attributeKey && !attributeValue) {
        setError('Enter an attribute value or clear the optional event attribute key.');
        return;
      }
      if (prizeWeights.some((weight) => !Number.isInteger(weight) || weight < 1 || weight > 10_000)) {
        setError('Enter positive integer weights. Together, all outcome weights must total exactly 10,000 basis points.');
        return;
      }
      if (prizeWeights.reduce((total, weight) => total + weight, 0) !== 10_000) {
        setError('All outcome weights must total exactly 10,000 basis points.');
        return;
      }
      try {
        await postJson('admin/gamification/campaigns', {
          name: String(form.get('name') ?? '').trim(),
          objective: String(form.get('objective') ?? '').trim(),
          conversionEvent: String(form.get('conversionEvent') ?? '').trim(),
          businessUnits,
          mechanic: String(form.get('mechanic') ?? ''),
          triggerEvent,
          conditionsJson: {
            all: [
              { path: 'eventType', op: 'eq', value: triggerEvent },
              ...(attributeKey ? [{ path: `attributes.${attributeKey}`, op: 'eq', value: attributeValue }] : []),
            ],
          },
          qualificationThreshold: Number(form.get('qualificationThreshold')),
          qualificationFrom: new Date(qualifyFrom).toISOString(),
          qualificationTo: new Date(qualifyTo).toISOString(),
          timezone: campaignTimezone,
          includePriorEvents: form.get('includePriorEvents') === 'on',
          cohortMode: String(form.get('cohortMode') ?? 'DYNAMIC'),
          playWindowDays: Number(form.get('playWindowDays')),
          priority: Number(form.get('priority')),
          exclusiveGroup: exclusiveGroup || undefined,
          allowEventReuse: form.get('allowEventReuse') === 'on',
          repeatable: form.get('repeatable') === 'on',
          participationLimit,
          segmentIds: form.getAll('segmentIds').map(String),
          prizes: [
            {
              label: String(form.get('noPrizeLabel') ?? '').trim(),
              outcomeType: 'NO_PRIZE',
              weightBasisPoints: prizeWeights[0],
            },
            {
              label: String(form.get('pointsLabel') ?? '').trim(),
              outcomeType: 'POINTS',
              pointsAmount: Number(form.get('pointsAmount')),
              weightBasisPoints: prizeWeights[1],
            },
          ],
        });
        setNotice('Gamification campaign saved as Draft. Review and approve it to enable qualification.');
        formElement.reset();
        await refresh();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Unable to create gamification campaign');
      }
    }

    async function campaignAction(campaign: GameCampaign, action: 'APPROVE' | 'PAUSE' | 'RESUME' | 'CLOSE'): Promise<void> {
      setError('');
      setNotice('');
      try {
        const updated = await postJson<{ id: string; status: string; version: number }>(
          `admin/gamification/campaigns/${campaign.id}/action`,
          { action, version: campaign.version },
        );
        setGameCampaigns((current) => current.map((item) =>
          item.id === updated.id ? { ...item, status: updated.status, version: updated.version } : item,
        ));
        setNotice(`Campaign ${action.toLowerCase()} action saved.`);
        await refresh();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Unable to update campaign status');
      }
    }

    async function previewCampaign(campaign: GameCampaign): Promise<void> {
      setError('');
      setPreviewResult('');
      if (!previewMemberId) {
        setError('Select a member to preview eligibility.');
        return;
      }
      try {
        const result = await postJson<Record<string, unknown>>(
          `admin/gamification/campaigns/${campaign.id}/preview`,
          {
            memberId: previewMemberId,
            eventType: campaign.triggerEvent,
            occurredAt: new Date().toISOString(),
            amount: '1.00',
            currency: 'USD',
            attributes: {},
          },
        );
        setPreviewResult(JSON.stringify(result, null, 2));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Unable to preview campaign');
      }
    }
  return (
    <main>
      <header>
        <div>
          <h1>Program administration</h1>
          <p>{program?.name ?? 'Loading program…'}</p>
        </div>
        <nav className="toolbar">
          <a href="/portal">Member portal</a>
          <form action={signOutAction}><button type="submit">Sign out</button></form>
        </nav>
      </header>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p aria-live="polite" className="notice">{notice}</p>}
      <div className="grid">
        <section><h2>Members</h2><p>{members.length} shown</p>
          <ul>{members.map((member) => <li key={member.id}>
            {member.email ?? member.externalId ?? member.id} — {member.tier ?? 'No tier'} — {member.availableBalance} points
          </li>)}</ul>
        </section>
        <section><h2>Campaigns</h2>
          <ul>{campaigns.map((campaign) => <li key={campaign.id}>
            {campaign.name}: {campaign.rewardType} {campaign.rewardValue} ({campaign.isActive ? 'active' : 'inactive'})
          </li>)}</ul>
        </section>
        <section><h2>Tiers</h2>
          <ul>{tiers.map((tier) => <li key={tier.id}>
            {tier.name}: {tier.minPointsThreshold} points · {tier.earnMultiplier}×
          </li>)}</ul>
        </section>
        <section><h2>Rewards</h2>
          <ul>{rewards.map((reward) => <li key={reward.id}>
            {reward.title}: {reward.pointsCost} points · {reward.stockCount ?? 'unlimited'} stock
          </li>)}</ul>
        </section>
      </div>
      <section className="game-admin-panel" aria-labelledby="gamification-admin-title">
        <div className="admin-panel-heading">
          <div>
            <p className="eyebrow">HELLOBPCL CAMPAIGNS</p>
            <h2 id="gamification-admin-title">Gamification campaign management</h2>
            <p>Configure audience, qualification, play validity and outcome weights. New campaigns remain Draft until approved.</p>
          </div>
          <span className="status-pill status-locked">API enforced · program scoped</span>
        </div>

        <div className="admin-segment-grid">
          <form className="admin-form-card" onSubmit={(event) => void createSegment(event)}>
            <h3>Create audience segment</h3>
            <label>Segment code
              <input name="code" required maxLength={40} placeholder="LPG_DOMESTIC" />
            </label>
            <label>Display name
              <input name="name" required maxLength={120} placeholder="LPG domestic customers" />
            </label>
            <fieldset>
              <legend>Business units</legend>
              <div className="checkbox-row">
                {['LPG', 'LUBES', 'RETAIL', 'EV'].map((unit) => (
                  <label key={unit}><input type="checkbox" name="businessUnits" value={unit} /> {unit}</label>
                ))}
              </div>
            </fieldset>
            <button type="submit">Save segment</button>
          </form>

          <form className="admin-form-card" onSubmit={(event) => void updateMemberSegment(event)}>
            <h3>Assign a member to a segment</h3>
            <label>Member
              <select name="memberId" required defaultValue="">
                <option value="" disabled>Select member</option>
                {members.map((member) => <option key={member.id} value={member.id}>{member.email ?? member.externalId ?? member.id}</option>)}
              </select>
            </label>
            <label>Audience segment
              <select name="segmentId" required defaultValue="">
                <option value="" disabled>Select segment</option>
                {segments.map((segment) => <option key={segment.id} value={segment.id}>{segment.name} ({segment.code})</option>)}
              </select>
            </label>
            <label>Assignment
              <select name="action" defaultValue="ASSIGN">
                <option value="ASSIGN">Add member</option>
                <option value="REMOVE">Remove member</option>
              </select>
            </label>
            <button type="submit" disabled={!segments.length || !members.length}>Update audience</button>
          </form>
        </div>

        <form className="admin-form-card campaign-builder" onSubmit={(event) => void createGameCampaign(event)}>
          <h3>Build a campaign draft</h3>
          <div className="admin-fields-grid">
            <label>Campaign name
              <input name="name" required maxLength={120} placeholder="e.g. Summer UFill repeat use" />
            </label>
            <label>Business objective
              <input name="objective" required maxLength={500} placeholder="What customer/business outcome should this support?" />
            </label>
            <label>Conversion event
              <input name="conversionEvent" required maxLength={100} placeholder="e.g. ufill.purchase.redeemed" />
            </label>
            <label>Qualifying event
              <input name="triggerEvent" required maxLength={100} placeholder="e.g. ufill.purchase.success" />
            </label>
            <label>Action threshold
              <input name="qualificationThreshold" type="number" min="1" max="100000" required defaultValue="1" />
            </label>
            <label>Game mechanic
              <select name="mechanic" defaultValue="SPIN_WHEEL">
                <option value="SPIN_WHEEL">Spin the Wheel</option>
                <option value="SCRATCH_CARD">Scratch Card</option>
              </select>
            </label>
            <label>Audience cohort
              <select name="cohortMode" defaultValue="DYNAMIC">
                <option value="DYNAMIC">Dynamic: current segment membership</option>
                <option value="FIXED">Fixed: snapshot on approval</option>
              </select>
            </label>
            <label>Play validity (days)
              <input name="playWindowDays" type="number" min="1" max="3650" required defaultValue="30" />
            </label>
            <label>Qualification starts
              <input type="datetime-local" required value={qualifyFrom} onChange={(event) => setQualifyFrom(event.target.value)} />
            </label>
            <label>Qualification ends
              <input type="datetime-local" required value={qualifyTo} onChange={(event) => setQualifyTo(event.target.value)} />
            </label>
            <label>Campaign timezone
              <input required value={campaignTimezone} maxLength={80} onChange={(event) => setCampaignTimezone(event.target.value)} />
            </label>
            <label>Campaign priority
              <input name="priority" type="number" min="-1000000" max="1000000" required defaultValue="0" />
            </label>
            <label>Exclusive group (optional)
              <input name="exclusiveGroup" maxLength={80} placeholder="e.g. RETAIL_SPRING_2026" />
            </label>
            <label>Member participation limit
              <input name="participationLimit" type="number" min="1" max="100000" required defaultValue="1" />
            </label>
          </div>
          <fieldset>
            <legend>Target business units</legend>
            <div className="checkbox-row">
              {['LPG', 'LUBES', 'RETAIL', 'EV'].map((unit) => (
                <label key={unit}><input type="checkbox" name="businessUnits" value={unit} /> {unit}</label>
              ))}
            </div>
            <small>Select at least one unit. The selected segment must overlap these units.</small>
          </fieldset>
          <label>Eligible audience segments
            <select name="segmentIds" multiple required size={Math.min(4, Math.max(2, segments.length))}>
              {segments.filter((segment) => segment.isActive !== false).map((segment) => (
                <option key={segment.id} value={segment.id}>{segment.name} — {segment.businessUnits.join(', ')}</option>
              ))}
            </select>
          </label>
          <label>Optional event attribute condition
            <div className="inline-inputs">
              <input name="attributeKey" maxLength={120} placeholder="Attribute key, e.g. productSku" />
              <input name="attributeValue" maxLength={120} placeholder="Required exact value" />
            </div>
          </label>
          <div className="admin-checks">
            <label><input type="checkbox" name="includePriorEvents" /> Count eligible activity from before campaign approval</label>
            <label><input type="checkbox" name="repeatable" /> Allow repeat threshold cycles</label>
            <label><input type="checkbox" name="allowEventReuse" /> Allow event reuse inside the exclusive group</label>
          </div>
          <fieldset className="outcome-config">
            <legend>Possible outcomes and backend draw weights</legend>
            <p>Enter positive integer weights that total exactly 10,000 basis points. These are campaign settings, not suggested odds.</p>
            <div className="admin-fields-grid">
              <label>No-prize outcome label
                <input name="noPrizeLabel" required maxLength={120} placeholder="Better luck next time" />
              </label>
              <label>No-prize weight (basis points)
                <input name="noPrizeWeight" type="number" min="1" max="10000" required placeholder="e.g. 8500" />
              </label>
              <label>Point prize label
                <input name="pointsLabel" required maxLength={120} placeholder="Bonus points" />
              </label>
              <label>Point prize amount
                <input name="pointsAmount" type="number" min="1" max="2000000000" required placeholder="Points" />
              </label>
              <label>Point prize weight (basis points)
                <input name="pointsWeight" type="number" min="1" max="10000" required placeholder="e.g. 1500" />
              </label>
            </div>
          </fieldset>
          <div className="admin-form-actions">
            <button type="submit" disabled={!segments.length}>Save as Draft</button>
            {!segments.length && <span>Create at least one audience segment first.</span>}
          </div>
        </form>

        <div className="admin-campaign-list">
          <div className="section-title-row">
            <div><h3>Configured gamification campaigns</h3><p>{gameCampaigns.length} campaigns · {segments.length} audience segments</p></div>
            <label>Preview member
              <select value={previewMemberId} onChange={(event) => setPreviewMemberId(event.target.value)}>
                {members.map((member) => <option key={member.id} value={member.id}>{member.email ?? member.externalId ?? member.id}</option>)}
              </select>
            </label>
          </div>
          {gameCampaigns.length ? gameCampaigns.map((campaign) => (
            <article className="admin-campaign-card" key={campaign.id}>
              <div className="admin-campaign-topline">
                <div>
                  <span className={`status-pill status-${campaign.status.toLowerCase()}`}>{campaign.status}</span>
                  <h4>{campaign.name}</h4>
                  <p>{campaign.mechanic.replaceAll('_', ' ')} · {campaign.businessUnits.join(', ')} · {campaign.cohortMode.toLowerCase()} cohort</p>
                </div>
                <button type="button" className="button-secondary" onClick={() => void previewCampaign(campaign)}>Preview eligibility</button>
              </div>
              <div className="campaign-admin-details">
                <span>Trigger: {campaign.qualificationThreshold} × {campaign.triggerEvent}</span>
                <span>Qualify: {new Date(campaign.qualificationFrom).toLocaleDateString()}–{new Date(campaign.qualificationTo).toLocaleDateString()}</span>
                <span>Play validity: {campaign.playWindowDays} days</span>
                <span>Segments: {campaign.segments.map((segment) => segment.name).join(', ')}</span>
              </div>
              <div className="admin-outcomes">
                {campaign.prizes.map((prize) => (
                  <span key={prize.label}>{prize.label}: {prize.weightBasisPoints} bp{prize.pointsAmount ? ` · ${prize.pointsAmount} points` : ''}</span>
                ))}
              </div>
              <div className="admin-campaign-actions">
                {campaign.status === 'DRAFT' && <button type="button" onClick={() => void campaignAction(campaign, 'APPROVE')}>Approve</button>}
                {['LIVE', 'SCHEDULED'].includes(campaign.status) && <button type="button" className="button-secondary" onClick={() => void campaignAction(campaign, 'PAUSE')}>Pause</button>}
                {campaign.status === 'PAUSED' && <button type="button" onClick={() => void campaignAction(campaign, 'RESUME')}>Resume</button>}
                {!['CLOSED', 'ENDED'].includes(campaign.status) && <button type="button" className="button-danger" onClick={() => void campaignAction(campaign, 'CLOSE')}>Close</button>}
              </div>
            </article>
          )) : <p>No gamification campaigns yet. Create a segment and save a campaign draft to begin.</p>}
          {previewResult && <pre className="preview-result" aria-live="polite">{previewResult}</pre>}
        </div>
      </section>
      <section>
        <h2>Manual point adjustment</h2>
        <form className="toolbar" onSubmit={(event) => void adjust(event)}>
          <label>Member ID <input required value={memberId} onChange={(event) => setMemberId(event.target.value)} /></label>
          <label>Points <input required type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label>Reason <input required value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <button type="submit">Credit points</button>
        </form>
      </section>
      <section>
        <h2>Recent audit activity</h2>
        <ul>{audit.map((entry) => <li key={entry.id}>
          {entry.action} — {entry.targetType} — {new Date(entry.createdAt).toLocaleString()}
        </li>)}</ul>
      </section>
      <button type="button" onClick={() => void refresh()}>Refresh</button>
    </main>
  );
}
