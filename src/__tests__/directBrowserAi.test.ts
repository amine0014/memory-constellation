import { afterEach, describe, expect, it } from 'vitest';
import {
  chatDirectBrowser,
  clearDirectBrowserConfig,
  detectProviderFromKey,
  getDirectBrowserStatus,
  setDirectBrowserConfig,
} from '../services/directBrowserAi';

afterEach(() => {
  clearDirectBrowserConfig();
  window.localStorage.clear();
});

describe('detectProviderFromKey', () => {
  it('auto-detects Gemini, Claude, OpenRouter, Groq, and OpenAI key prefixes', () => {
    expect(detectProviderFromKey('AIzaSyExampleKey123')?.provider).toBe('gemini');
    expect(detectProviderFromKey('sk-ant-api03-example')?.provider).toBe('anthropic');
    expect(detectProviderFromKey('sk-or-v1-example')?.baseUrl).toContain('openrouter.ai');
    expect(detectProviderFromKey('gsk_exampleKey123')?.baseUrl).toContain('groq.com');
    expect(detectProviderFromKey('sk-proj-example123')?.provider).toBe('openai');
    expect(detectProviderFromKey('random-text')).toBeNull();
  });
});

describe('directBrowserAi session-only storage', () => {
  it('stores API keys only in RAM and never writes them to localStorage', () => {
    const status = setDirectBrowserConfig({
      provider: 'gemini',
      apiKey: 'AIzaSySecretKey9999',
    });

    expect(status.available).toBe(true);
    expect(status.directBrowser).toBe(true);
    expect(status.maskedKey).toContain('••••');
    expect(JSON.stringify(status)).not.toContain('AIzaSySecretKey9999');
    expect(window.localStorage.length).toBe(0);

    clearDirectBrowserConfig();
    expect(getDirectBrowserStatus().available).toBe(false);
  });

  it('triggers crisis safetyStop before attempting any direct API call', async () => {
    setDirectBrowserConfig({
      provider: 'gemini',
      apiKey: 'AIzaSyDummyKey',
    });

    const res = await chatDirectBrowser({
      messages: [{ role: 'user', content: 'I want to hurt myself tonight.' }],
      nodes: [],
      links: [],
      allowReadMap: false,
      allowFillMap: true,
    });
    expect(res.safetyStop).toBe(true);
  });
});
