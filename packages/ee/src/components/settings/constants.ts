export const FREE_FEATURES = [
  'Every feature, MIT licensed',
  'Local plan indexing, search & receipts',
  'Plan creation, uploads & editing',
  'Tech charts & activity brief',
  'MCP server for your coding agents',
  'Self-host the cloud stack yourself',
  'No account required',
];

export const HOSTED_FEATURES = [
  'The same software, run for you',
  'Cloud sync from the CLI, daemon, or desktop',
  'Shareable plan links with optional password and expiry',
  'Comments, tags, collections & plan history',
  'Up to 5 workspace members',
  'Access from any device',
  'One price for the whole account',
];

export const PRIMARY_RGB_FALLBACK = '139, 92, 246';
export const PRIMARY_CONTRAST_FALLBACK = '#121610';

export const MONTHLY_PRICE = 7;
export const YEARLY_PRICE = 69;

export const SETTINGS_TABS = [
  { id: 'account', label: 'Account', enabled: true },
  { id: 'team', label: 'Team', enabled: true },
  { id: 'runtime', label: 'Plan folders', enabled: true },
  { id: 'updates', label: 'Updates', enabled: true },
] as const;

export type SettingsTabId = (typeof SETTINGS_TABS)[number]['id'];

export type SettingsTab = {
  id: SettingsTabId;
  label: string;
  enabled: boolean;
};
