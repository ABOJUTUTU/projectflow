import { ArrowLeft, ArrowRight, Check, CheckCircle2, Layers3, LockKeyhole, Zap } from "lucide-react";
import { chatGPTSignInPath, getChatGPTUser } from "./chatgpt-auth";
import { ThemeSwitch } from "./theme-switch";
import "./marketing.css";

function safeAppReturn(value?: string): string {
  if (!value?.startsWith("/") || value.startsWith("//")) return "/app";
  try {
    const url = new URL(value, "https://projectflow.local");
    if (url.origin !== "https://projectflow.local" || url.pathname !== "/app") return "/app";
    const invite = url.searchParams.get("invite");
    return invite ? `/app?invite=${encodeURIComponent(invite)}` : "/app";
  } catch { return "/app"; }
}

export default async function AuthScreen({ mode, next }: { mode: "login" | "signup"; next?: string }) {
  const user = await getChatGPTUser();
  const target = safeAppReturn(next);
  const signup = mode === "signup";
  const alternate = `${signup ? "/login" : "/signup"}?next=${encodeURIComponent(target)}`;
  return <main className="marketing-page auth-page">
    <section className="auth-story">
      <a href="/" className="pf-wordmark"><span><Zap size={21} fill="currentColor" /></span>ProjectFlow</a>
      <div className="auth-story-main"><span className="m-eyebrow">A CLEARER WAY TO WORK, TOGETHER</span><h1>Good work <br />starts with <br /><em>a little flow.</em></h1><p>Bring your team’s projects, conversations and next steps into one shared space.</p>
        <div className="auth-note-card"><span className="auth-note-top"><Layers3 size={16} /> Your next chapter</span><strong>From “who’s doing what?”<br />to “look what we made.”</strong><div><span><Check size={13} /></span> A plan everyone can follow</div><div><span><Check size={13} /></span> A place for every next step</div><div><span><Check size={13} /></span> A clearer picture of progress</div></div>
      </div><p className="auth-story-footer">Less scattered work. More shared momentum.</p>
    </section>
    <section className="auth-form-side"><div className="auth-top"><a href="/" className="m-back"><ArrowLeft size={15} /> Back to home</a><ThemeSwitch compact /></div>
      <div className="auth-form-content"><span className="auth-form-icon"><Zap size={26} fill="currentColor" /></span><span className="m-eyebrow">{signup ? "MAKE ROOM FOR GREAT WORK" : "YOUR WORK, WAITING FOR YOU"}</span><h2>{signup ? "Find your team’s flow." : "Welcome back."}</h2><p>{signup ? "Create your ProjectFlow profile and give your next big idea a home." : "Pick up where you left off. Your team’s next chapter is already in motion."}</p>
      {user ? <><div className="auth-signed-in"><CheckCircle2 size={19} /><div><strong>You’re signed in</strong><span>{user.email}</span></div></div><a className="m-button m-primary auth-continue" href={target}>Continue to workspace <ArrowRight size={17} /></a></> : <><a className="m-button m-primary auth-continue" href={chatGPTSignInPath(target)} target="_top"><span className="auth-chatgpt-symbol" aria-hidden="true">✳</span> Continue with ChatGPT <ArrowRight size={17} /></a><p className="auth-signin-note"><LockKeyhole size={13} /> Secure sign-in with your ChatGPT account.</p></>}
      <div className="auth-separator"><span />{signup ? "ONE ACCOUNT. YOUR OWN WORKSPACE." : "A LITTLE LESS FRICTION."}<span /></div>
      <ul className="auth-benefits"><li><Check size={15} />{signup ? "Set up your name and first workspace after sign-in" : "Access your personal dashboard and assigned work"}</li><li><Check size={15} />{signup ? "Start fresh or bring a Linear or ClickUp export" : "Switch between your team workspaces"}</li><li><Check size={15} />{signup ? "Invite teammates with the right permissions" : "Keep every conversation close to the task"}</li></ul>
      <p className="auth-alternate">{signup ? "Already have a workspace?" : "New to ProjectFlow?"} <a href={alternate}>{signup ? "Log in" : "Create an account"} <ArrowRight size={13} /></a></p>
      </div><p className="auth-bottom-note">ProjectFlow uses ChatGPT sign-in. Your project data is protected by workspace membership.</p>
    </section>
  </main>;
}
