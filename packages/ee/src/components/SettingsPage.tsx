import { startViewTransition } from '@agendex/web';
import { api } from '@convex/_generated/api';
import { useAction, useMutation } from 'convex/react';
import { useEffect, useState } from 'react';
import { Redirect, useLocation } from 'wouter';
import { useAuth } from '../hooks/useAuth';
import { getDesktopBridgeIdentity, isDesktop } from '../lib/desktop.ts';
import { useDaemonStatus } from '../hooks/useDaemonStatus';
import { useSubscription } from '../hooks/useSubscription';
import { useSubscriptionView } from '../hooks/useSubscriptionView';
import { authClient } from '../lib/auth-client';
import { PricingModal } from './PricingModal';
import { AccountTab } from './settings/AccountTab';
import { SettingsSidebar } from './settings/SettingsSidebar';
import { SettingsTabs } from './settings/SettingsTabs';
import { TeamTab } from './settings/TeamTab';
import { UpdateTab } from './settings/UpdateTab';
import { WindowsEnvTab } from './settings/WindowsEnvTab';
import { SETTINGS_TABS, type SettingsTabId } from './settings/constants';

const DASHBOARD_PATH = '/dashboard';

function BackArrow() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 12H5M12 19l-7-7 7-7" />
    </svg>
  );
}

export function SettingsPage() {
  const { user, isAuthenticated, isLoading, signOut } = useAuth();
  const {
    subscription,
    billingEnabled,
    isActive,
    canManageBilling,
    isTrialing,
    trialDaysLeft,
    createPortal,
  } = useSubscription();
  const { devices } = useDaemonStatus();
  const [, navigate] = useLocation();
  const [showPricing, setShowPricing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [provider, setProvider] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SettingsTabId>('account');
  const [showRuntimeTab, setShowRuntimeTab] = useState(false);

  const deleteAccountAction = useAction(api.account.deleteAccount);
  const removeDaemonMutation = useMutation(api.cli.removeDaemon);

  const subView = useSubscriptionView(subscription, isActive, isTrialing, trialDaysLeft);

  const settingsTabs = SETTINGS_TABS.filter((tab) => tab.id !== 'runtime' || showRuntimeTab);

  useEffect(() => {
    authClient.listAccounts().then(({ data }) => {
      if (data && data.length > 0) {
        setProvider(data[0]?.providerId ?? null);
      }
    });
  }, []);

  useEffect(() => {
    const bridge = getDesktopBridgeIdentity();
    if (!bridge?.getWindowsEnv || !bridge.getBuildInfo) {
      setShowRuntimeTab(false);
      return;
    }
    let mounted = true;
    void bridge.getBuildInfo().then((info) => {
      if (!mounted) return;
      setShowRuntimeTab(info.platform === 'win32');
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!showRuntimeTab && activeTab === 'runtime') setActiveTab('account');
  }, [showRuntimeTab, activeTab]);

  if (isLoading) return null;
  // Desktop can be `isAuthenticated` (stored cloud token) while `user` is null
  // if the bearer-backed session fetch failed or the session was revoked. Its
  // signed-out UX lives in DashboardRoute's sign-in gate, and the web /login
  // form can't complete OAuth inside the embedded window, so bail to the
  // dashboard there instead.
  if (!isAuthenticated || !user) {
    return <Redirect to={isDesktop() ? DASHBOARD_PATH : '/login'} />;
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    try {
      await deleteAccountAction();
      try {
        await signOut();
      } catch {
        // The auth session may already be gone after server-side deletion.
      }
      if (!isDesktop()) {
        startViewTransition(() => navigate('/'));
      }
    } catch (err) {
      console.error('Delete account error:', err);
      setDeleting(false);
    }
  }

  async function handleSignOut() {
    try {
      await signOut();
    } catch {
      // ignore
    } finally {
      if (!isDesktop()) {
        startViewTransition(() => navigate('/'));
      }
    }
  }

  return (
    <div className="agendex-app-shell min-h-screen">
      {/* Header */}
      <header className="agendex-topbar sticky top-0 z-20 border-b border-border">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between px-4 lg:px-6">
          <button
            type="button"
            onClick={() => startViewTransition(() => navigate(DASHBOARD_PATH))}
            className="agendex-topbar-button flex items-center gap-2 p-1.5 -ml-1.5 rounded-default border border-transparent cursor-pointer"
            aria-label="Back to dashboard"
          >
            <BackArrow />
            <span className="text-[13px] font-medium">Back to dashboard</span>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="agendex-topbar-button text-[13px] px-3.5 py-1.5 rounded-default border border-border cursor-pointer font-medium"
          >
            Sign out
          </button>
        </div>
      </header>

      {/* Body */}
      <main className="mx-auto max-w-[1400px] px-4 py-8 lg:px-6">
        <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* Left Sidebar */}
          <SettingsSidebar
            user={user}
            provider={provider}
            billingEnabled={billingEnabled}
            statusLabel={subView.statusLabel}
            isActive={isActive}
            isTrialing={isTrialing}
            trialDaysLeft={trialDaysLeft}
            renewalDate={subView.renewalDate}
            cadence={subView.cadence}
          />

          {/* Right Content */}
          <section className="min-w-0">
            <SettingsTabs activeTab={activeTab} onChange={setActiveTab} tabs={settingsTabs} />

            <div key={activeTab} className="settings-tab-content">
              {activeTab === 'account' && (
                <AccountTab
                  user={user}
                  subscription={subscription}
                  billingEnabled={billingEnabled}
                  isActive={isActive}
                  canManageBilling={canManageBilling}
                  isTrialing={isTrialing}
                  trialDaysLeft={trialDaysLeft}
                  devices={devices}
                  createPortal={createPortal}
                  onUpgrade={() => setShowPricing(true)}
                  onDeleteDevice={async (deviceId) => {
                    await removeDaemonMutation({ deviceId });
                  }}
                  onDeleteAccount={handleDeleteAccount}
                  deleting={deleting}
                />
              )}

              {activeTab === 'team' && <TeamTab isActive={isActive} />}

              {activeTab === 'runtime' && showRuntimeTab && <WindowsEnvTab />}

              {activeTab === 'updates' && <UpdateTab />}
            </div>
          </section>
        </div>
      </main>

      {showPricing && <PricingModal onClose={() => setShowPricing(false)} />}
    </div>
  );
}
