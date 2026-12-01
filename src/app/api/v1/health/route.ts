import { apiOk, parseClientPlatform } from '@/server/http/response';
import { getHealthStatus } from '@/server/services/health.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const platform = parseClientPlatform(request.headers);
  const status = getHealthStatus();

  return apiOk({
    ...status,
    requestPlatform: platform,
  });
}
