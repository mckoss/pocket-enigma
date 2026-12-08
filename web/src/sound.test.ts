import { afterEach, describe, expect, it, vi } from 'vitest';

function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
  const items = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  });
  return items;
}

describe('the sound effects setting', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('is on until it is turned off, and that is remembered', async () => {
    const items = stubStorage();
    const sound = await import('./sound');
    expect(sound.soundEnabled()).toBe(true);

    sound.setSoundEnabled(false);
    expect(sound.soundEnabled()).toBe(false);
    expect(items.get('pocket-enigma.sound')).toBe('off');

    sound.setSoundEnabled(true);
    expect(sound.soundEnabled()).toBe(true);
    expect(items.size).toBe(0);
  });

  it('starts off if it was turned off before', async () => {
    stubStorage({ 'pocket-enigma.sound': 'off' });
    const sound = await import('./sound');
    expect(sound.soundEnabled()).toBe(false);
  });
});
