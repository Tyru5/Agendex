import {
  GitHubIcon,
  GoogleIcon,
  Skeleton,
  startViewTransition,
  ThemePickerList,
  ThemeSwatch,
  TOUR_TARGET,
  useTheme,
} from '@agendex/web';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { useAuth } from '../hooks/useAuth.ts';
import { useSubscription } from '../hooks/useSubscription';
import { APP_URL } from '../lib/auth-client.ts';
import { externalAuthUrl, shouldOpenAuthExternally } from '../lib/auth-navigation.ts';
import { AUTH_PROVIDERS } from '../lib/auth-providers.ts';
import { PricingModal } from './PricingModal';
import { UserAvatar } from './UserAvatar.tsx';

const DASHBOARD_PATH = '/dashboard';

function ChevronRightIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0 text-tertiary"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function ChevronLeftIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function SignOutIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 17l5-5-5-5" />
      <path d="M15 12H3" />
      <path d="M21 19V5a2 2 0 0 0-2-2h-5" />
      <path d="M14 21h5a2 2 0 0 0 2-2" />
    </svg>
  );
}

function MenuItem({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full py-2 px-3 border-none bg-transparent text-[13px] text-text text-left cursor-pointer transition-colors duration-150 hover:bg-hover"
    >
      {children}
    </button>
  );
}

export function AuthButton() {
  const { user, isLoading, isAuthenticated, signIn, signOut } = useAuth();
  const { theme, themeDefinition } = useTheme();
  const {
    subscription,
    billingEnabled,
    isActive,
    canManageBilling,
    isTrialing,
    trialDaysLeft,
    createPortal,
    reactivate,
  } = useSubscription({ enabled: isAuthenticated });
  const [open, setOpen] = useState(false);
  const [themeSubmenuOpen, setThemeSubmenuOpen] = useState(false);
  const [showPricing, setShowPricing] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const themeTriggerRef = useRef<HTMLButtonElement>(null);
  const themeBackRef = useRef<HTMLButtonElement>(null);
  const wasThemeSubmenuOpenRef = useRef(false);
  const [, navigate] = useLocation();

  const closeMenu = () => {
    setOpen(false);
    setThemeSubmenuOpen(false);
  };

  useEffect(() => {
    if (!open) {
      wasThemeSubmenuOpenRef.current = false;
      return;
    }
    if (themeSubmenuOpen) {
      themeBackRef.current?.focus();
    } else if (wasThemeSubmenuOpenRef.current) {
      themeTriggerRef.current?.focus();
    }
    wasThemeSubmenuOpenRef.current = themeSubmenuOpen;
  }, [open, themeSubmenuOpen]);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setThemeSubmenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (themeSubmenuOpen) {
          setThemeSubmenuOpen(false);
        } else {
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, themeSubmenuOpen]);

  const themeDisplayName = theme === 'system' ? 'System' : themeDefinition.label;

  function renderThemeTrigger() {
    return (
      <button
        ref={themeTriggerRef}
        type="button"
        onClick={() => setThemeSubmenuOpen(true)}
        className="w-full flex items-center justify-between gap-2 py-2 px-3 border-none bg-transparent text-[13px] text-text text-left cursor-pointer transition-colors duration-150 hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]"
      >
        <span>Theme</span>
        <span className="flex items-center gap-1.5 min-w-0">
          <ThemeSwatch theme={theme === 'system' ? 'system' : themeDefinition} />
          <span className="text-[12px] text-secondary truncate max-w-[104px]">
            {themeDisplayName}
          </span>
          <ChevronRightIcon />
        </span>
      </button>
    );
  }

  function renderThemeSubmenu() {
    return (
      <div className="px-1.5 py-0.5">
        <button
          ref={themeBackRef}
          type="button"
          onClick={() => setThemeSubmenuOpen(false)}
          className="w-full flex items-center gap-1.5 px-2 py-1.5 mb-1 rounded-[7px] border-none bg-transparent text-[12px] font-medium text-secondary hover:text-text hover:bg-hover cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]"
        >
          <ChevronLeftIcon />
          <span>Theme</span>
        </button>
        <div className="mx-1 mb-1 h-px bg-border" />
        <ThemePickerList maxHeightClass="max-h-[320px]" />
      </div>
    );
  }

  if (isLoading) {
    return <Skeleton width="28px" height="28px" borderRadius="50%" />;
  }

  if (!isAuthenticated) {
    return (
      <div className="agendex-topbar-control relative" ref={ref}>
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => {
            if (open) closeMenu();
            else setOpen(true);
          }}
          className="agendex-topbar-button text-[12px] h-[30px] px-2.5 rounded-lg border border-border cursor-pointer font-medium"
        >
          Sign in
        </button>
        {open && (
          <div
            className="agendex-popover agendex-popover--enter absolute top-full right-0 mt-1.5 rounded-default min-w-[228px] z-[1000] py-1"
            role="dialog"
            aria-label={themeSubmenuOpen ? 'Choose theme' : 'Sign in and theme options'}
          >
            {themeSubmenuOpen ? (
              renderThemeSubmenu()
            ) : (
              <>
                {AUTH_PROVIDERS.map((provider) => {
                  const Icon = provider === 'github' ? GitHubIcon : GoogleIcon;
                  const label = provider === 'github' ? 'GitHub' : 'Google';
                  const openExternally = shouldOpenAuthExternally(
                    window.self,
                    window.top,
                    import.meta.env.VITE_AUTH_OPEN_EXTERNALLY === 'true',
                  );
                  const className =
                    'w-full py-2 px-3 border-none bg-transparent text-[13px] text-text text-left cursor-pointer no-underline transition-colors duration-150 hover:bg-hover flex items-center gap-2';

                  if (openExternally) {
                    return (
                      <a
                        key={provider}
                        href={externalAuthUrl(APP_URL, provider)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={closeMenu}
                        className={className}
                      >
                        <Icon size={14} />
                        Continue with {label}
                      </a>
                    );
                  }

                  return (
                    <button
                      key={provider}
                      type="button"
                      onClick={() => {
                        closeMenu();
                        signIn.social({ provider, callbackURL: `${APP_URL}${DASHBOARD_PATH}` });
                      }}
                      className={className}
                    >
                      <Icon size={14} />
                      Continue with {label}
                    </button>
                  );
                })}
                <div className="mx-1 my-1 h-px bg-border" />
                {renderThemeTrigger()}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  const initial = (user?.name || user?.email || '?').charAt(0).toUpperCase();
  const cancelAtPeriodEnd = Boolean(subscription?.cancelAtPeriodEnd);
  const endDate = subscription
    ? new Date(subscription.currentPeriodEnd).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : null;

  return (
    <>
      <div
        className="agendex-topbar-control relative"
        ref={ref}
        data-tour={TOUR_TARGET.accountMenu}
      >
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            if (open) closeMenu();
            else setOpen(true);
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label="Account menu"
          className="size-[30px] rounded-full overflow-hidden cursor-pointer border border-border p-0 bg-transparent flex items-center justify-center transition-[border-color,opacity] duration-150 hover:opacity-90 hover:border-[var(--border-strong)]"
        >
          <UserAvatar
            src={user?.image}
            initial={initial}
            className="size-[30px] rounded-full object-cover"
            fallbackClassName="size-[30px] rounded-full bg-border flex items-center justify-center text-[11px] font-semibold text-secondary"
          />
        </button>

        {open && (
          <div
            className="agendex-popover agendex-popover--enter absolute top-full right-0 mt-1.5 rounded-default min-w-[232px] z-[1000] py-1"
            role="dialog"
            aria-label={themeSubmenuOpen ? 'Choose theme' : 'Account menu'}
          >
            {themeSubmenuOpen ? (
              renderThemeSubmenu()
            ) : (
              <>
                <div className="px-3 py-2 border-b border-border">
                  <div className="text-[12px] font-medium text-text truncate max-w-[190px]">
                    {user?.name || 'Account'}
                  </div>
                  {user?.email && (
                    <div className="text-[11px] text-tertiary truncate max-w-[190px]">
                      {user.email}
                    </div>
                  )}
                  {billingEnabled && (isActive || isTrialing) && (
                    <div className="mt-1.5 text-[11px] text-secondary">
                      {isTrialing
                        ? `Trial · ${trialDaysLeft}d left`
                        : cancelAtPeriodEnd
                          ? `Subscribed until ${endDate}`
                          : 'Subscribed'}
                    </div>
                  )}
                </div>

                <MenuItem
                  onClick={() => {
                    closeMenu();
                    startViewTransition(() => navigate('/settings'));
                  }}
                >
                  Settings
                </MenuItem>

                {canManageBilling && !isTrialing && (
                  <MenuItem
                    onClick={() => {
                      closeMenu();
                      void createPortal();
                    }}
                  >
                    Manage billing
                  </MenuItem>
                )}

                {cancelAtPeriodEnd && (
                  <MenuItem
                    onClick={() => {
                      closeMenu();
                      void reactivate();
                    }}
                  >
                    Reactivate subscription
                  </MenuItem>
                )}

                {(!isActive || isTrialing) && !canManageBilling && (
                  <MenuItem
                    onClick={() => {
                      closeMenu();
                      setShowPricing(true);
                    }}
                  >
                    {isTrialing ? 'Subscribe' : 'View pricing'}
                  </MenuItem>
                )}

                <div className="mx-1 my-1 h-px bg-border" />
                {renderThemeTrigger()}
                <div className="mx-1 my-1 h-px bg-border" />

                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    signOut();
                  }}
                  className="group mx-1 flex w-[calc(100%-8px)] cursor-pointer items-center justify-between gap-3 rounded-[7px] border border-transparent px-2.5 py-2 text-left text-[13px] font-medium text-tertiary transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-[color-mix(in_oklch,var(--danger)_24%,var(--border))] hover:bg-[color-mix(in_oklch,var(--danger)_8%,transparent)] hover:text-[var(--danger)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color-mix(in_oklch,var(--accent)_55%,var(--border))] active:translate-y-px"
                  aria-label="Sign out of Agendex"
                >
                  <span>Sign out</span>
                  <span
                    className="text-secondary transition-colors duration-150 group-hover:text-[var(--danger)]"
                    aria-hidden="true"
                  >
                    <SignOutIcon />
                  </span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {showPricing && <PricingModal onClose={() => setShowPricing(false)} />}
    </>
  );
}
