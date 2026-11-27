import { redirect } from "next/navigation";
import { migrationDestination, type MigrationQuery } from "../../lib/migration-redirect";

export const dynamic = "force-dynamic";

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<MigrationQuery> }) {
  redirect(migrationDestination("/app", await searchParams));
}
