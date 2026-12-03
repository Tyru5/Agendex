import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { billingPlan } from './intent-data.ts';
import { landingNavClickHandler, type LandingNavHandlers } from './Toolbar.tsx';

export function FreeTier() {
  return (
    <section className="field free" id="pricing" data-field="orange" aria-labelledby="h-pricing">
      <h2 id="h-pricing" className="sr-only">
        Pricing: free and open source everywhere, $7 a month if we host your cloud
      </h2>
      <div className="tier">
        <p className="big" aria-hidden="true">
          <span className="price-num prox">$0</span>
        </p>
        <div className="side">
          <div>
            <h3>Everything. $0, free and open source.</h3>
            <p className="per">on your machine, or your own server.</p>
          </div>
          <div>
            <p className="runon">
              A live local index of every plan, searchable by title, content, path, agent and
              workspace, with receipts from your git history, a brief of plan updates, plans you
              create and edit, technology dependency charts, a read-only MCP server for your agents,
              Agendex Desktop for macOS and Windows, and the whole cloud stack to self-host: sync,
              share links, comments, tags, collections, history and workspace members. MIT licensed,
              no account.
            </p>
            <p>
              <a className="cta" href="#install" data-install>
                Install
              </a>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ProTier({
  yearly,
  onYearlyChange,
  cta,
  handlers = {},
  reducedMotion = false,
}: {
  yearly: boolean;
  onYearlyChange: (yearly: boolean) => void;
  cta: ReactNode;
  handlers?: LandingNavHandlers;
  reducedMotion?: boolean;
}) {
  const plan = billingPlan(yearly);
  const priceRef = useRef<HTMLParagraphElement>(null);
  const shownYearly = useRef(yearly);

  // The new price snaps condensed, then widens back out.
  useLayoutEffect(() => {
    const wrap = priceRef.current;
    if (shownYearly.current === yearly || !wrap) return undefined;
    shownYearly.current = yearly;
    if (reducedMotion) return undefined;
    wrap.classList.add('collapsed');
    void wrap.offsetWidth;
    const raf = requestAnimationFrame(() => wrap.classList.remove('collapsed'));
    return () => cancelAnimationFrame(raf);
  }, [yearly, reducedMotion]);

  return (
    <section className="field pro" data-field="ink" aria-labelledby="h-pro">
      <div className="tier">
        <div>
          <div className="billing" role="group" aria-label="Billing period">
            <button
              type="button"
              className="word"
              data-billing="monthly"
              aria-pressed={!yearly}
              onClick={() => onYearlyChange(false)}
            >
              Monthly
            </button>
            <button
              type="button"
              className="word"
              data-billing="yearly"
              aria-pressed={yearly}
              onClick={() => onYearlyChange(true)}
            >
              Yearly
            </button>
            <span className="save">Save 17%</span>
          </div>
          <p ref={priceRef} className="big price">
            <span className="price-num prox">{plan.price}</span>
          </p>
        </div>
        <div className="side">
          <div>
            <h3 id="h-pro">Hosted cloud.</h3>
            <p className="per">{plan.period}</p>
          </div>
          <div>
            <p className="runon">
              The same software, run for you. We operate the cloud stack so you can sync from the
              CLI, desktop or daemon, open your plans from any device, send share links with an
              optional password and expiry, and collect comments, tags, collections, plan history
              and team reviews with up to five workspace members, without running Convex yourself.
              One price for the whole account; no feature is held back.
            </p>
            <p>{cta}</p>
            <p className="fine">
              14-day money-back guarantee. Billed monthly at $7 or yearly at $69. Prefer to run it
              yourself? Self-hosting is free. Get{' '}
              <a href="/download" onClick={landingNavClickHandler('/download', handlers)}>
                Agendex Desktop
              </a>
              .
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
