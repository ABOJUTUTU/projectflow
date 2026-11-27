import { FlowError, flowContext, member, object, readPayload, response, string } from "../../../lib/flow";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return response(async () => {
    const ctx = await flowContext(request, true);
    const payload = object(await readPayload(request));
    const workspaceId = string(payload.workspaceId, "Workspace", 100);
    const projectId = string(payload.projectId, "Project", 100);
    await member(ctx, workspaceId, true);
    const project = await ctx.db.prepare("SELECT id FROM flow_projects WHERE id=? AND workspace_id=?").bind(projectId, workspaceId).first();
    if (!project) throw new FlowError(400, "Choose a project in this workspace.");
    const prompt = string(payload.prompt, "Planning brief", 8000);
    if (prompt.length < 15) throw new FlowError(400, "Add a little more detail to your planning brief.");
    throw new FlowError(503, "AI planning is not connected yet. Ask your workspace owner to finish setup. You can create tasks or import a plan in the meantime. Your brief has not been sent anywhere.");
  });
}
