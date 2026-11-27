import { flowContext, getState, mutate, readPayload, response } from "../../../lib/flow";
export const dynamic = "force-dynamic";
export async function GET(request: Request) { return response(async () => getState(await flowContext(request), new URL(request.url).searchParams.get("workspace"))); }
export async function POST(request: Request) { return response(async () => mutate(await flowContext(request, true), await readPayload(request))); }
