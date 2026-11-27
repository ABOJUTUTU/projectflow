import { flowContext, member, FlowError, response } from "../../../lib/flow";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const ctx = await flowContext(request), workspaceId = new URL(request.url).searchParams.get("workspace");
    if (!workspaceId || workspaceId.length > 100) throw new FlowError(400,"Choose a workspace.");
    await member(ctx,workspaceId);
    const encoder=new TextEncoder(); let timer:ReturnType<typeof setTimeout>|undefined;let closed=false;let revision=-1;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const close=()=>{if(closed)return;closed=true;if(timer)clearTimeout(timer);try{controller.close();}catch{/* already closed */}};
        request.signal.addEventListener("abort",close,{once:true});
        const started=Date.now();
        const tick=async()=>{
          if(closed)return;
          try {
            await member(ctx,workspaceId);
            const row=await ctx.db.prepare("SELECT revision FROM flow_workspaces WHERE id=?").bind(workspaceId).first<{revision:number}>();
            if(closed)return;
            if(row && row.revision!==revision){revision=row.revision;controller.enqueue(encoder.encode(`event: change\ndata: ${JSON.stringify({revision})}\n\n`));}
            else controller.enqueue(encoder.encode(": heartbeat\n\n"));
            if(Date.now()-started>55000){close();return;}
            timer=setTimeout(tick,3000);
          } catch { if(!closed){try{controller.enqueue(encoder.encode("event: revoked\ndata: {}\n\n"));}catch{/* closed */}close();} }
        };
        void tick();
      },
      cancel(){closed=true;if(timer)clearTimeout(timer);},
    });
    return new Response(stream,{headers:{"Content-Type":"text/event-stream","Cache-Control":"private, no-store","Connection":"keep-alive","X-Accel-Buffering":"no"}});
  } catch(error) { return response(async()=>{throw error;}); }
}
