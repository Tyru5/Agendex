import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import './LandingPage.css';
import { startViewTransition } from '../lib/view-transition.ts';
import { AgentRoll } from './landing/AgentRoll.tsx';
import { setToken } from './landing/data.ts';
import { Faq } from './landing/Faq.tsx';
import { InstallClose, IntentHeader, SiteFooter } from './landing/IntentChrome.tsx';
import { IntentHero } from './landing/IntentHero.tsx';
import {
  type LandingContextValue,
  LandingContext,
  LANDING_INITIAL,
  landingReducer,
} from './landing/LandingContext.tsx';
import { NavbarAuth, HeroCta, PricingCta } from './landing/LandingSlots.tsx';
import type { SlotRenderFn, SlotComponent } from './landing/LandingSlots.tsx';
import { LoginDialog } from './landing/LoginDialog.tsx';
import { MenuDialog } from './landing/MenuDialog.tsx';
import { FreeTier, ProTier } from './landing/Pricing.tsx';
import type { LandingNavHandlers } from './landing/Toolbar.tsx';
import { useFieldStack, useInitialHashScroll } from './landing/useFieldStack.ts';
import { useLayoutEpoch } from './landing/useLayoutEpoch.ts';
import { useMediaQuery, useReducedMotion } from './landing/useMediaQuery.ts';
import { useProximityType } from './landing/useProximityType.ts';
import { useScrollFallback } from './landing/useScrollFallback.ts';
import { VerbDemos } from './landing/VerbDemos.tsx';

export interface LandingPageProps {
  children?: ReactNode;
  onShowChangelog?: () => void;
  onShowDocs?: () => void;
  onShowDownload?: () => void;
  onShowTools?: () => void;
}

function isSlotComponent(type: unknown): type is SlotComponent {
  return typeof type === 'function' && typeof (type as SlotComponent)._slotName === 'string';
}

function extractSlots(children: ReactNode): Record<string, SlotRenderFn> {
  const slots: Record<string, SlotRenderFn> = {};
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (!isSlotComponent(child.type)) return;
    const props = child.props as Record<string, unknown>;
    if (typeof props.children === 'function') {
      slots[child.type._slotName] = props.children as SlotRenderFn;
    }
  });
  return slots;
}

function useLandingSlots(children: ReactNode) {
  const slots = useMemo(() => extractSlots(children), [children]);
  return {
    navbarAuthNode: slots.NavbarAuth ? slots.NavbarAuth() : undefined,
    heroCtaNode: slots.HeroCta ? slots.HeroCta() : undefined,
    pricingCtaNode: slots.PricingCta ? slots.PricingCta() : undefined,
  };
}

/** One polite live region; re-announces identical messages by clearing first. */
function useAnnouncer() {
  const [message, setMessage] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const announce = useCallback((next: string) => {
    setMessage('');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(next), 30);
  }, []);
  return [message, announce] as const;
}

function LandingPageInner({
  children,
  onShowChangelog,
  onShowDocs,
  onShowDownload,
  onShowTools,
}: LandingPageProps) {
  const [state, dispatch] = useReducer(landingReducer, LANDING_INITIAL);
  const { token, showLogin, yearly, activeTab, signingIn } = state;
  const [tokenError, setTokenError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const motion = !useReducedMotion();
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)');
  const layout = useLayoutEpoch();
  const { headerField, goTo } = useFieldStack(rootRef, { stacked: motion, epoch: layout.epoch });
  useInitialHashScroll(goTo, layout.fontsOk);
  const scrollFallback = useScrollFallback(rootRef, motion);
  useProximityType(rootRef, motion && finePointer);
  const [liveMessage, announce] = useAnnouncer();

  const { navbarAuthNode, heroCtaNode, pricingCtaNode } = useLandingSlots(children);
  const handlers: LandingNavHandlers = { onShowDownload, onShowDocs, onShowChangelog, onShowTools };

  const openLogin = useCallback(() => dispatch({ type: 'SET_SHOW_LOGIN', value: true }), []);
  const showLoginDialog = useCallback(() => startViewTransition(openLogin), [openLogin]);
  const closeLogin = () =>
    startViewTransition(() => {
      setTokenError('');
      dispatch({ type: 'SET_SHOW_LOGIN', value: false });
    });

  const ctxValue = useMemo<LandingContextValue>(
    () => ({
      signingIn,
      activeTab,
      showLogin: showLoginDialog,
      startSigningIn: () => dispatch({ type: 'START_SIGNING_IN' }),
      stopSigningIn: () => dispatch({ type: 'STOP_SIGNING_IN' }),
    }),
    [signingIn, activeTab, showLoginDialog],
  );

  const rootClass = [
    'intent-page',
    'is-stacked',
    scrollFallback && 'is-io',
    layout.fontsOk && 'fonts-ok',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <LandingContext.Provider value={ctxValue}>
      <div ref={rootRef} className={rootClass}>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <IntentHeader
          field={headerField}
          authNode={navbarAuthNode}
          menuOpen={menuOpen}
          onOpenMenu={() => setMenuOpen(true)}
        />

        <main id="main" tabIndex={-1}>
          <IntentHero
            layout={layout}
            motion={motion}
            ctaSlot={heroCtaNode}
            onShowLogin={showLoginDialog}
            handlers={handlers}
            announce={announce}
          />
          <VerbDemos layout={layout} motion={motion} />
          <AgentRoll />
          <FreeTier />
          <ProTier
            yearly={yearly}
            onYearlyChange={(value) => dispatch({ type: 'SET_YEARLY', value })}
            reducedMotion={!motion}
            handlers={handlers}
            cta={
              pricingCtaNode ?? (
                <button type="button" className="cta" onClick={showLoginDialog}>
                  Sign up for the hosted cloud
                </button>
              )
            }
          />
          <Faq onOpenChange={(value) => dispatch({ type: 'SET_OPEN_FAQ', value })} />
          <InstallClose announce={announce} />
        </main>

        <SiteFooter handlers={handlers} />

        <MenuDialog
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          goTo={goTo}
          handlers={handlers}
          authNode={navbarAuthNode}
        />
        <LoginDialog
          open={showLogin}
          token={token}
          error={tokenError}
          onTokenChange={(value) => {
            if (tokenError && value.trim()) setTokenError('');
            dispatch({ type: 'SET_TOKEN', value });
          }}
          onError={setTokenError}
          onConnect={(trimmed) => {
            setToken(trimmed);
            window.location.reload();
          }}
          onClose={closeLogin}
        />
        <p className="sr-only" aria-live="polite">
          {liveMessage}
        </p>
      </div>
    </LandingContext.Provider>
  );
}

export function LandingPage({
  children,
  onShowChangelog,
  onShowDocs,
  onShowDownload,
  onShowTools,
}: LandingPageProps = {}) {
  return (
    <LandingPageInner
      onShowChangelog={onShowChangelog}
      onShowDocs={onShowDocs}
      onShowDownload={onShowDownload}
      onShowTools={onShowTools}
    >
      {children}
    </LandingPageInner>
  );
}

LandingPage.NavbarAuth = NavbarAuth;
LandingPage.HeroCta = HeroCta;
LandingPage.PricingCta = PricingCta;
