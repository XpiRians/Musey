import { apiOk } from '@/server/http/response';
import { MUSEY_STAGE_ROADMAP } from '@/server/services/roadmap.service';

export async function GET() {
  return apiOk({
    currentStage: 3,
    stages: MUSEY_STAGE_ROADMAP,
  });
}
