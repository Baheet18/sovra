import { TtlCache } from './cache';

export type CoinGeckoPlan = 'pro' | 'demo';

const cache = new TtlCache<unknown>(30_000);
let detectedPlanOverride: CoinGeckoPlan | null = null;

function getCoinGeckoConfig() {
  const apiKey = (process.env.COINGECKO_API_KEY || '').trim();
  const configuredPlan: CoinGeckoPlan =
    process.env.COINGECKO_PLAN?.toLowerCase() === 'demo' ? 'demo' : 'pro';
  const plan = detectedPlanOverride ?? configuredPlan;
  const hasRealKey = Boolean(apiKey && apiKey !== 'your_key_here');

  return { apiKey, plan, hasRealKey };
}

export function getActiveCoinGeckoPlan(): string {
  const { plan, hasRealKey } = getCoinGeckoConfig();
  return hasRealKey ? plan : 'keyless-fallback';
}

async function requestCoinGecko(
  path: string,
  plan: CoinGeckoPlan,
  apiKey: string
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const url =
    plan === 'pro'
      ? `https://pro-api.coingecko.com/api/v3${path}`
      : `https://api.coingecko.com/api/v3${path}`;

  headers[plan === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = apiKey;
  return fetch(url, { headers });
}

/**
 * Performs a GET request against CoinGecko (Pro, Demo with automatic 401/403
 * fallback from Pro to Demo, or keyless fallback) with 30s TTL caching.
 */
export async function fetchCoinGecko<T>(path: string): Promise<T> {
  const cached = cache.get(path) as T | undefined;
  if (cached !== undefined) {
    return cached;
  }

  const { apiKey, plan, hasRealKey } = getCoinGeckoConfig();

  let response: Response;
  if (hasRealKey) {
    response = await requestCoinGecko(path, plan, apiKey);
    if ((response.status === 401 || response.status === 403) && plan === 'pro') {
      const demoResponse = await requestCoinGecko(path, 'demo', apiKey);
      if (demoResponse.ok) {
        detectedPlanOverride = 'demo';
        response = demoResponse;
      }
    }
  } else if (path.startsWith('/onchain/')) {
    response = await fetch(
      `https://api.geckoterminal.com/api/v2${path.replace(/^\/onchain/, '')}`,
      { headers: { Accept: 'application/json' } }
    );
  } else {
    response = await fetch(`https://api.coingecko.com/api/v3${path}`, {
      headers: { Accept: 'application/json' },
    });
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(
      `CoinGecko API error (${response.status} ${response.statusText}): ${body.slice(0, 200)}`
    );
  }

  const data = (await response.json()) as T;
  cache.set(path, data);
  return data;
}
