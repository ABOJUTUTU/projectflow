import { redirect } from "next/navigation";
import { migrationDestination, type MigrationQuery } from "../../lib/migration-redirect";
export const dynamic = "force-dynamic";
export default async function LoginPage({ searchParams }: { searchParams: Promise<MigrationQuery> }) {
  redirect(migrationDestination("/login", await searchParams));
}
