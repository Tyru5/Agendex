import { setToken } from '../../lib/api.ts';

export { setToken };

export const CLI_INSTALL_OPTIONS = [
  { id: 'installer', label: 'curl', cmd: 'curl -fsSL https://agendex.dev/install.sh | bash' },
  { id: 'powershell', label: 'PowerShell', cmd: 'irm https://agendex.dev/install.ps1 | iex' },
  { id: 'bun', label: 'bun', cmd: 'bun install -g agendex-cli' },
  { id: 'npm', label: 'npm', cmd: 'npm install -g agendex-cli' },
  { id: 'yarn', label: 'yarn', cmd: 'yarn global add agendex-cli' },
  { id: 'pnpm', label: 'pnpm', cmd: 'pnpm add -g agendex-cli' },
] as const;
