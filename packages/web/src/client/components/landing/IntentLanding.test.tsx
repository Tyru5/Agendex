import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { closeOtherDetails, Faq } from './Faq.tsx';
import { billingPlan, FAQ_ITEMS } from './intent-data.ts';
import { cssTimeMs } from './IntentHero.tsx';
import { LoginDialog, TOKEN_REQUIRED_ERROR, validateToken } from './LoginDialog.tsx';
import { ProTier } from './Pricing.tsx';

const noop = () => {};

describe('hero timing tokens', () => {
  test('reads minified seconds as milliseconds', () => {
    // Production CSS ships `--hero-in: .52s` for source `520ms`.
    expect(cssTimeMs('.52s')).toBe(520);
    expect(cssTimeMs(' 1.1s')).toBe(1100);
    expect(cssTimeMs('2.1s')).toBe(2100);
  });

  test('reads milliseconds and bare numbers as milliseconds', () => {
    expect(cssTimeMs('520ms')).toBe(520);
    expect(cssTimeMs(' 320ms ')).toBe(320);
    expect(cssTimeMs('640')).toBe(640);
  });

  test('an unset or invalid token is zero', () => {
    expect(cssTimeMs('')).toBe(0);
    expect(cssTimeMs('auto')).toBe(0);
  });
});

describe('landing billing toggle', () => {
  test('maps each billing period to its price and period line', () => {
    expect(billingPlan(false)).toEqual({ price: '$7', period: 'a month to share.' });
    expect(billingPlan(true)).toEqual({ price: '$69', period: 'a year to share.' });
  });

  test('monthly renders $7 a month with Monthly pressed', () => {
    const html = renderToStaticMarkup(<ProTier yearly={false} onYearlyChange={noop} cta={null} />);
    expect(html).toContain('>$7<');
    expect(html).toContain('a month to share.');
    expect(html).toContain('data-billing="monthly" aria-pressed="true"');
    expect(html).toContain('data-billing="yearly" aria-pressed="false"');
    expect(html).toContain('Save 17%');
  });

  test('yearly renders $69 a year with Yearly pressed', () => {
    const html = renderToStaticMarkup(<ProTier yearly onYearlyChange={noop} cta={null} />);
    expect(html).toContain('>$69<');
    expect(html).toContain('a year to share.');
    expect(html).not.toContain('a month to share.');
    expect(html).toContain('data-billing="yearly" aria-pressed="true"');
    expect(html).toContain('data-billing="monthly" aria-pressed="false"');
  });

  test('never promises a free trial', () => {
    const html = renderToStaticMarkup(<ProTier yearly={false} onYearlyChange={noop} cta="x" />);
    expect(html.toLowerCase()).not.toContain('free trial');
  });
});

describe('landing FAQ', () => {
  test('every question is a native exclusive details element', () => {
    const html = renderToStaticMarkup(<Faq />);
    expect(html.match(/<details name="faq"/g)?.length).toBe(FAQ_ITEMS.length);
    expect(html).toContain('<code>agendex add-dir</code>');
  });

  test('opening one answer closes the others', () => {
    const items = [{ open: true }, { open: false }, { open: true }];
    const opened = items[1];
    if (!opened) throw new Error('missing item');
    opened.open = true;
    closeOtherDetails(items, opened);
    expect(items.map((i) => i.open)).toEqual([false, true, false]);
  });
});

describe('landing login dialog', () => {
  test('rejects an empty or blank token with the CLI hint', () => {
    expect(validateToken('')).toEqual({ error: TOKEN_REQUIRED_ERROR });
    expect(validateToken('   ')).toEqual({ error: TOKEN_REQUIRED_ERROR });
    expect(TOKEN_REQUIRED_ERROR).toBe(
      'Paste the token printed by the Agendex CLI before connecting.',
    );
  });

  test('trims a pasted token', () => {
    expect(validateToken('  agx_123 \n')).toEqual({ token: 'agx_123' });
  });

  test('shows the error as an alert and marks the input invalid', () => {
    const html = renderToStaticMarkup(
      <LoginDialog
        open={false}
        token=""
        error={TOKEN_REQUIRED_ERROR}
        onTokenChange={noop}
        onError={noop}
        onConnect={noop}
        onClose={noop}
      />,
    );
    expect(html).toContain(`role="alert">${TOKEN_REQUIRED_ERROR}</p>`);
    expect(html).toContain('aria-invalid="true"');
  });
});
