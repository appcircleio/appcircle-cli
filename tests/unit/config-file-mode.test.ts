import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

// Real conf, real files (test-setup.ts mocks fs/path/os, so the actual modules are used here): the
// config file holds the access token, so only its owner may read or write it.
const fs = await vi.importActual<typeof import('fs')>('fs');
const path = await vi.importActual<typeof import('path')>('path');
const os = await vi.importActual<typeof import('os')>('os');

const configFile = (home: string) => {
  const dir = path.join('@appcircle', 'cli-nodejs');
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Preferences', dir, 'config.json');
  }
  return path.join(home, '.config', dir, 'config.json');
};

const modeOf = (file: string) => (fs.statSync(file).mode & 0o777).toString(8);

// env-paths reads the home directory once, when it is first loaded, and vi.resetModules() does not
// reload a dependency, so every test in this file uses the same home and starts without a config.
let home: string;

const withConfig = async (
  umask: number,
  prepare: (file: string) => void,
  run: (config: typeof import('../../src/config'), file: string) => void,
) => {
  const file = configFile(home);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  const previousUmask = process.umask(umask);
  try {
    prepare(file);
    vi.resetModules();
    vi.doUnmock('conf');
    const config = await import('../../src/config');
    expect(fs.realpathSync(config.getConfigFilePath())).toBe(fs.realpathSync(file));
    run(config, file);
  } finally {
    process.umask(previousUmask);
  }
};

const noFile = () => {};

const writeToken = (config: typeof import('../../src/config'), value: string) => {
  config.writeEnviromentConfigVariable(config.EnvironmentVariables.AC_ACCESS_TOKEN, value);
};

describe.skipIf(process.platform === 'win32')('config file mode', () => {
  beforeAll(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-cli-mode-'));
    vi.stubEnv('HOME', home);
    vi.stubEnv('XDG_CONFIG_HOME', '');
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('creates config.json with mode 0600 under umask 022', async () => {
    await withConfig(0o022, noFile, (config, file) => {
      writeToken(config, 'e2e-test-value-not-a-real-token');

      expect(modeOf(file)).toBe('600');
    });
  });

  it('creates config.json with mode 0600 under umask 002', async () => {
    await withConfig(0o002, noFile, (config, file) => {
      writeToken(config, 'e2e-test-value-not-a-real-token');

      expect(modeOf(file)).toBe('600');
    });
  });

  // Without a file mode, umask 077 also gives 0600, so this test guards against a regression only.
  it('creates config.json with mode 0600 under umask 077', async () => {
    await withConfig(0o077, noFile, (config, file) => {
      writeToken(config, 'e2e-test-value-not-a-real-token');

      expect(modeOf(file)).toBe('600');
    });
  });

  it('sets a 0666 config.json left by 2.x to 0600 on the next write', async () => {
    const legacy = (file: string) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        JSON.stringify({ current: 'default', envs: { default: { AC_ACCESS_TOKEN: 'old' } } }),
      );
      fs.chmodSync(file, 0o666);
    };
    await withConfig(0o022, legacy, (config, file) => {
      writeToken(config, 'e2e-test-value-not-a-real-token');

      expect(modeOf(file)).toBe('600');
      expect(config.readEnviromentConfigVariable(config.EnvironmentVariables.AC_ACCESS_TOKEN)).toBe(
        'e2e-test-value-not-a-real-token',
      );
    });
  });

  it('keeps the mode 0600 across repeated writes', async () => {
    await withConfig(0o022, noFile, (config, file) => {
      writeToken(config, 'first');
      config.writeEnviromentConfigVariable(config.EnvironmentVariables.API_HOSTNAME, 'https://api.example.test');
      config.addNewConfigVariable('second');
      config.setCurrentConfigVariable('default');
      writeToken(config, '');

      expect(modeOf(file)).toBe('600');
    });
  });
});
