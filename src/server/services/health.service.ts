import type { HealthStatusDto } from '@/contracts';
import { getPublicSupabaseConfig } from '@/server/env';

export function getHealthStatus(): HealthStatusDto {
  const supabase = getPublicSupabaseConfig();

  return {
    service: 'musey-api',
    version: '1.1.0',
    stage: 6,
    status: 'healthy',
    timestamp: new Date().toISOString(),
    supabaseConfigured: Boolean(supabase),
    capabilities: {
      auth: true,
      profiles: true,
      messaging: true,
      attachments: true,
      groupsAndChannels: true,
      notifications: true,
      callsAndStories: false,
    },
  };
}
