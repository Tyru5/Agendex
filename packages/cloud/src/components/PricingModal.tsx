import { useState } from 'react';
import { useSubscription } from '../hooks/useSubscription';
import { FREE_FEATURES, HOSTED_FEATURES } from './settings/constants';

interface PricingModalProps {
  onClose?: () => void;
}

function ArrowRight() {
  return (
    <svg
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12h14M12 5l7 7-7 7" />
    </svg>
  );
}

export function PricingModal({ onClose }: PricingModalProps) {
  const [billingPeriod, setBillingPeriod] = useState<'monthly' | 'yearly'>('monthly');
  const [loading, setLoading] = useState(false);
  const { createCheckout } = useSubscription();

  const monthlyPrice = 7;
  const yearlyPrice = 69;
  const yearlySavings = Math.round(((monthlyPrice * 12 - yearlyPrice) / (monthlyPrice * 12)) * 100);

  async function handleCheckout() {
    setLoading(true);
    try {
      await createCheckout(billingPeriod);
    } catch {
      setLoading(false);
    }
  }

  return (
    <div
      className="pricing-overlay"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onClose) onClose();
      }}
    >
      <div className="pricing-modal">
        {onClose && (
          <button
            type="button"
            className="pricing-modal-close"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        )}

        <div className="pricing-modal-header">
          <h2 className="pricing-modal-title">Run it your way.</h2>
          <p className="pricing-modal-subtitle">
            Every feature is free and open source. Pay only if you want us to host it.
          </p>
        </div>

        <div className="pricing-toggle-wrap">
          <div className="pricing-toggle">
            <div className="pricing-toggle-pill" data-active={billingPeriod} />
            <button
              className="pricing-toggle-btn"
              data-selected={billingPeriod === 'monthly' ? 'true' : 'false'}
              onClick={() => setBillingPeriod('monthly')}
              type="button"
            >
              Monthly
            </button>
            <button
              className="pricing-toggle-btn"
              data-selected={billingPeriod === 'yearly' ? 'true' : 'false'}
              onClick={() => setBillingPeriod('yearly')}
              type="button"
            >
              Yearly
              <span className="pricing-toggle-save">-{yearlySavings}%</span>
            </button>
          </div>
        </div>

        <div className="pricing-cards">
          {/* Free tier */}
          <div className="pricing-card">
            <span className="pricing-card-badge">Free</span>
            <h3 className="pricing-card-name">Open source</h3>
            <div className="pricing-card-price">
              <span className="pricing-card-amount">$0</span>
              <span className="pricing-card-period">/forever</span>
            </div>
            <div className="pricing-card-annual-note" />
            <p className="pricing-card-desc">
              Run it on your machine or your own server. Full control over your data.
            </p>
            <ul className="pricing-card-features">
              {FREE_FEATURES.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <a
              href="https://github.com/Tyru5/agendex"
              target="_blank"
              rel="noopener noreferrer"
              className="pricing-card-cta pricing-card-cta-ghost"
            >
              GitHub
            </a>
          </div>

          {/* Hosted tier */}
          <div className="pricing-card pricing-card-pro">
            <span className="pricing-card-badge pricing-card-badge-accent">Hosted</span>
            <h3 className="pricing-card-name">Hosted cloud</h3>
            <div className="pricing-card-price">
              <span className="pricing-card-amount">
                ${billingPeriod === 'monthly' ? monthlyPrice : yearlyPrice}
              </span>
              <span className="pricing-card-period">
                /{billingPeriod === 'monthly' ? 'mo' : 'yr'}
              </span>
            </div>
            <div className="pricing-card-annual-note">
              {billingPeriod === 'yearly'
                ? `$${(yearlyPrice / 12).toFixed(2)}/mo billed annually`
                : '\u00A0'}
            </div>
            <p className="pricing-card-desc">
              No setup, no servers. We run the cloud; you install the CLI and sync.
            </p>
            <ul className="pricing-card-features">
              {HOSTED_FEATURES.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <button
              className="pricing-card-cta pricing-card-cta-primary"
              onClick={handleCheckout}
              disabled={loading}
              type="button"
            >
              {loading ? 'Redirecting…' : 'Get Started'}
              {!loading && <ArrowRight />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
