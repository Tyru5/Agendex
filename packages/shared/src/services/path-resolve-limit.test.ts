import { expect, spyOn, test } from 'bun:test';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearPathResolveCache, resolveCodeFile, warmCodeFileList } from './path-resolve.ts';

test('stops checking after eight valid matches, not eight cached candidates', async () => {
  const temp = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'agendex-resolve-limit-')));
  const root = join(temp, 'workspace');
  try {
    for (let i = 0; i < 11; i++) {
      const dir = join(root, `module-${i}`, 'src');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(join(dir, 'index.ts'), '');
    }
    const [deleted, escaped, ...live] = await warmCodeFileList(root);
    const eighth = live[7];
    const ninth = live[8];
    if (!deleted || !escaped || !eighth || !ninth) throw new Error('Expected eleven candidates');
    fs.unlinkSync(join(root, deleted));
    fs.unlinkSync(join(root, escaped));
    fs.writeFileSync(join(temp, 'secret.ts'), '');
    fs.symlinkSync(join(temp, 'secret.ts'), join(root, escaped));

    const stat = spyOn(fs, 'statSync');
    try {
      for (const input of ['index.ts', 'src/INDEX.ts']) {
        expect(await resolveCodeFile(input, root)).toEqual({
          status: 'ambiguous',
          matches: live.slice(0, 8).map((file) => file.replaceAll('\\', '/')),
        });
      }
      expect(stat).toHaveBeenCalledWith(join(root, eighth));
      expect(stat).not.toHaveBeenCalledWith(join(root, ninth));
    } finally {
      stat.mockRestore();
    }

    for (const file of live.slice(0, 8)) fs.unlinkSync(join(root, file));
    expect(await resolveCodeFile('index.ts', root)).toMatchObject({
      status: 'found',
      relative: ninth.replaceAll('\\', '/'),
    });
    fs.unlinkSync(join(root, ninth));
    expect(await resolveCodeFile('index.ts', root)).toEqual({ status: 'missing' });
  } finally {
    clearPathResolveCache();
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
