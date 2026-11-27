const PROJECTFLOW_ORIGIN = "https://projectflow-psi-blush.vercel.app";

export type MigrationQuery = { invite?: string | string[]; next?: string | string[] };
type MigrationRoute = "/" | "/login" | "/signup" | "/app";

function inviteValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= 200 ? value : undefined;
}

function appReturn(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return;
  try {
    const url = new URL(value, PROJECTFLOW_ORIGIN);
    if (url.origin !== PROJECTFLOW_ORIGIN || url.pathname !== "/app") return;
    const invite = inviteValue(url.searchParams.get("invite"));
    return invite ? `/app?invite=${encodeURIComponent(invite)}` : "/app";
  } catch { return; }
}

/** Retire the previous app entry points while keeping invitation intent. */
export function migrationDestination(route: MigrationRoute, query: MigrationQuery = {}): string {
  const invite = inviteValue(query.invite);
  const destination = new URL(route === "/" && invite ? "/app" : route, PROJECTFLOW_ORIGIN);
  if (destination.pathname === "/app" && invite) destination.searchParams.set("invite", invite);
  if (route === "/login" || route === "/signup") {
    const next = appReturn(query.next) ?? (invite ? `/app?invite=${encodeURIComponent(invite)}` : undefined);
    if (next) destination.searchParams.set("next", next);
  }
  return destination.toString();
}
