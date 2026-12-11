'use client';

import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { SpinWheel } from './spin-wheel';

type SpinPhase = 'READY' | 'SPINNING' | 'RESULT';

interface SpinActivity {
  campaignName: string;
  businessUnits: string[];
  playExpiresAt: string;
}

interface SpinResult {
  outcome: { type: string; label: string; pointsAwarded: number };
  redemptionExpiresAt: string | null;
  pointName: string;
}

interface MobileSpinExperienceProps {
  activity: SpinActivity;
  phase: SpinPhase;
  result: SpinResult | null;
  error: string;
  onSpin: () => void;
  onBack: () => void;
}

function formatDeadline(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });
}

function QualificationSummary({ activity }: { activity: SpinActivity }) {
  return (
    <section className="spin-qualification" aria-labelledby="spin-qualified-title">
      <span className="spin-qualified-icon" aria-hidden="true">✓</span>
      <p className="spin-eyebrow">CAMPAIGN QUALIFIED</p>
      <h2 id="spin-qualified-title">{activity.campaignName}</h2>
      <p>You have one lucky spin ready to play.</p>
      <dl className="spin-qualification-details">
        <div>
          <dt>Business unit</dt>
          <dd>{activity.businessUnits.join(' · ')}</dd>
        </div>
        <div>
          <dt>Play by</dt>
          <dd>{formatDeadline(activity.playExpiresAt)}</dd>
        </div>
      </dl>
    </section>
  );
}

function OutcomeCard({ result }: { result: SpinResult }) {
  const wonPoints = result.outcome.type === 'POINTS' && result.outcome.pointsAwarded > 0;

  return (
    <article className="spin-outcome-card">
      <p className="spin-outcome-brand">HELLOBPCL REWARDS</p>
      <p className="spin-eyebrow">{wonPoints ? 'REWARD UNLOCKED' : 'PARTICIPATION RESULT'}</p>
      <h2>{wonPoints ? result.outcome.label : 'Try next time'}</h2>
      {wonPoints ? (
        <>
          <strong className="spin-points-awarded">
            +{result.outcome.pointsAwarded} {result.pointName}
          </strong>
          <p>Added to your wallet.</p>
        </>
      ) : (
        <p>{result.outcome.label}. Your participation has been saved.</p>
      )}
      {result.redemptionExpiresAt && (
        <p className="spin-validity">Valid till {formatDeadline(result.redemptionExpiresAt)}</p>
      )}
    </article>
  );
}

export function MobileSpinExperience({
  activity,
  phase,
  result,
  error,
  onSpin,
  onBack,
}: MobileSpinExperienceProps) {
  const rootRef = useRef<HTMLElement>(null);
  const phaseHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    phaseHeadingRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
      else document.getElementById('rewards-hub-title')?.focus();
    };
  }, []);

  useEffect(() => {
    phaseHeadingRef.current?.focus();
  }, [phase]);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === 'Escape' && phase !== 'SPINNING') {
      event.preventDefault();
      onBack();
      return;
    }

    if (event.key !== 'Tab' || !rootRef.current) return;
    const focusable = Array.from(rootRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    )).filter((element) => !element.closest('[inert]') && element.getClientRects().length > 0);
    if (!focusable.length) {
      event.preventDefault();
      rootRef.current.focus();
      return;
    }

    const first = focusable.at(0);
    const last = focusable.at(-1);
    if (!first || !last) return;

    const activeIndex = focusable.findIndex((element) => element === document.activeElement);
    if (activeIndex === -1) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && activeIndex === 0) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && activeIndex === focusable.length - 1) {
      event.preventDefault();
      first.focus();
    }
  }

  const isResult = phase === 'RESULT' && result !== null;

  return (
    <section
      ref={rootRef}
      className="mobile-spin-experience"
      role="dialog"
      aria-modal="true"
      aria-labelledby={isResult ? 'spin-result-title' : phase === 'SPINNING' ? 'spin-progress-title' : 'spin-screen-title'}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
    >
      <div className="spin-ready-screen" aria-hidden={phase !== 'READY'} inert={phase !== 'READY'}>
        <header className="spin-screen-header">
          <button type="button" className="spin-back-link" onClick={onBack}>
            <span aria-hidden="true">‹</span>
            <span>Rewards Hub</span>
          </button>
        </header>

        <main className="spin-play-area">
          <div className="spin-marquee" aria-hidden="true">
            <span>SPIN THE WHEEL</span>
          </div>
          <h1 id="spin-screen-title" ref={phaseHeadingRef} tabIndex={-1} className="spin-prompt">
            YOU HAVE ONE LUCKY SPIN!
          </h1>
          <SpinWheel />
          <button type="button" className="spin-primary-button" onClick={onSpin}>
            Spin
          </button>
        </main>

        <QualificationSummary activity={activity} />
      </div>

      {phase === 'SPINNING' && (
        <div className="spin-transition-overlay" role="status" aria-live="polite">
          <h1 ref={phaseHeadingRef} id="spin-progress-title" tabIndex={-1} className="visually-hidden">
            Your spin is in progress
          </h1>
          <SpinWheel spinning />
        </div>
      )}

      {isResult && (
        <div className="spin-result-overlay">
          <div className="spin-result-rays" aria-hidden="true" />
          <h1 ref={phaseHeadingRef} id="spin-result-title" tabIndex={-1} className="visually-hidden">
            {result.outcome.type === 'POINTS' ? 'Reward result' : 'Try next time'}
          </h1>
          <OutcomeCard result={result} />
          <button type="button" className="spin-primary-button spin-dashboard-button" onClick={onBack}>
            Back to Dashboard
          </button>
        </div>
      )}

      {error && phase !== 'SPINNING' && (
        <p className="spin-play-error" role="alert">{error}</p>
      )}
    </section>
  );
}
