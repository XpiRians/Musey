import { enforceRateLimit } from '@/server/http/rate-limit';
import { apiError, apiOk } from '@/server/http/response';
import { getAuthenticatedContext } from '@/server/supabase/client';

export const dynamic = 'force-dynamic';

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const FALLBACK_STUN_SERVERS: IceServerEntry[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export async function GET(request: Request) {
  const auth = await getAuthenticatedContext(request, { allowUnverified: false });
  if (!auth) {
    return apiError('UNAUTHORIZED', 'Authentication required.');
  }

  const rateError = enforceRateLimit(
    request,
    `calls:ice:${auth.user.id}`,
    30,
    60_000,
  );
  if (rateError) return rateError;

  const iceServers: IceServerEntry[] = [...FALLBACK_STUN_SERVERS];

  // 1) Cloudflare Calls short-lived TURN credentials (recommended)
  const cfTurnKeyId = process.env.CLOUDFLARE_TURN_TOKEN_ID?.trim();
  const cfTurnApiToken = process.env.CLOUDFLARE_TURN_API_TOKEN?.trim();
  if (cfTurnKeyId && cfTurnApiToken) {
    try {
      const cfRes = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfTurnKeyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfTurnApiToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: 3600 }),
          cache: 'no-store',
        },
      );
      if (cfRes.ok) {
        const payload = (await cfRes.json()) as {
          iceServers?: IceServerEntry[] | IceServerEntry;
        };
        const cfList = Array.isArray(payload.iceServers)
          ? payload.iceServers
          : payload.iceServers
            ? [payload.iceServers]
            : [];
        if (cfList.length > 0) {
          iceServers.unshift(...cfList);
        }
      }
    } catch {
      // Fallback to static TURN / STUN below.
    }
  }

  // 2) Metered.ca API dynamic ephemeral credentials
  const meteredDomain = process.env.METERED_TURN_DOMAIN?.trim();
  const meteredApiKey = process.env.METERED_TURN_SECRET?.trim();
  if (meteredDomain && meteredApiKey) {
    try {
      const meteredRes = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`,
        { cache: 'no-store' },
      );
      if (meteredRes.ok) {
        const list = (await meteredRes.json()) as IceServerEntry[];
        if (Array.isArray(list) && list.length > 0) {
          iceServers.unshift(...list);
        }
      }
    } catch {
      // Ignore Metered transient fetch error.
    }
  }

  // 3) Static TURN credentials via server or NEXT_PUBLIC_* env vars
  const turnUrl =
    process.env.TURN_URL?.trim() || process.env.NEXT_PUBLIC_TURN_URL?.trim();
  const turnUser =
    process.env.TURN_USERNAME?.trim() ||
    process.env.NEXT_PUBLIC_TURN_USERNAME?.trim();
  const turnCred =
    process.env.TURN_CREDENTIAL?.trim() ||
    process.env.NEXT_PUBLIC_TURN_CREDENTIAL?.trim();

  if (turnUrl && turnUser && turnCred) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      iceServers.unshift({
        urls: urls.length === 1 ? urls[0] : urls,
        username: turnUser,
        credential: turnCred,
      });
    }
  }

  return apiOk({ iceServers });
}
