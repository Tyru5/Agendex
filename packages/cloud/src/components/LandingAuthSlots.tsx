import { startViewTransition, useLandingContext } from '@agendex/web';
import { useLocation } from 'wouter';

// Plain-type words styled by the landing page's .intent-page CSS: .word in the nav and hero, .cta in pricing.

export function EENavbarAuth() {
  const [, navigate] = useLocation();

  return (
    <button
      type="button"
      onClick={() => startViewTransition(() => navigate('/login'))}
      className="word"
    >
      Sign in
    </button>
  );
}

export function EEHeroCta() {
  const { activeTab, showLogin } = useLandingContext();
  const [, navigate] = useLocation();

  return (
    <button
      type="button"
      onClick={
        activeTab === 'cloud' ? () => startViewTransition(() => navigate('/signup')) : showLogin
      }
      className="word"
    >
      {activeTab === 'cloud' ? 'Sign up' : 'Connect a running dashboard'}
    </button>
  );
}

export function EEPricingCta() {
  const [, navigate] = useLocation();

  return (
    <button
      type="button"
      onClick={() => startViewTransition(() => navigate('/signup'))}
      className="cta"
    >
      Sign up for the hosted cloud
    </button>
  );
}
