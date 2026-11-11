/**
 * Purpose: /admin/pretzel-api/artifacts/<id>/file: GET streams an artifact of the partner's own orders (an image, a
 *          clip, a pitch page under its closed policy); `?download=1` saves it. artifact-file.ts says what is refused.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import { handleArtifactFile } from "@/features/admin/pretzel/artifact-file";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return handleArtifactFile(request, (await params).id, ROUTE_DEPS);
}
