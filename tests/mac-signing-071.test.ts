import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Regression lock for the macOS "已损坏，无法打开" (damaged) Gatekeeper block.
// Root cause: with no mac.identity set and no Developer ID certificate in CI,
// electron-builder skips signing entirely (no automatic ad-hoc fallback), so
// the bundle keeps Electron's linker signature, which does not seal the
// renamed app/resources. A browser-downloaded (quarantined) copy then fails
// Gatekeeper signature validation and macOS reports it as "damaged".
// Fix per electron-builder v26 docs: mac.identity "-" opts in to ad-hoc
// deep signing; with hardenedRuntime on, the entitlements must include
// disable-library-validation or Electron cannot load its own frameworks.
const root = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

describe('macOS ad-hoc signing config (damaged-app regression)', () => {
  it('opts in to ad-hoc signing instead of skipping signing', () => {
    expect(pkg.build.mac.identity).toBe('-');
  });

  it('keeps hardened runtime with library-validation escape hatch', () => {
    expect(pkg.build.mac.hardenedRuntime).toBe(true);
    const ent = readFileSync(join(root, pkg.build.mac.entitlements), 'utf8');
    expect(ent).toContain('com.apple.security.cs.disable-library-validation');
    expect(ent).toContain('com.apple.security.cs.allow-jit');
    expect(pkg.build.mac.entitlementsInherit).toBe(pkg.build.mac.entitlements);
  });

  it('does not ask Gatekeeper to assess an ad-hoc signature, no notarize', () => {
    expect(pkg.build.mac.gatekeeperAssess).toBe(false);
    expect(pkg.build.mac.notarize).toBe(false);
  });

  it('docs give the xattr workaround for already-downloaded old builds', () => {
    for (const doc of ['README.md', '下载安装说明.md']) {
      const text = readFileSync(join(root, doc), 'utf8');
      expect(text).toContain('xattr -cr "/Applications/菲律宾AI真人口播剪辑.app"');
      expect(text).toContain('已损坏');
    }
  });
});
