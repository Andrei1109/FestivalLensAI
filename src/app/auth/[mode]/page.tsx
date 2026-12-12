import { notFound } from "next/navigation";
import { AuthForm } from "@/ui/auth";

export default async function AuthPage({
  params,
  searchParams,
}: {
  params: Promise<{ mode: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { mode } = await params;
  if (mode !== "login" && mode !== "register" && mode !== "recover" && mode !== "reset-password") notFound();
  return <AuthForm mode={mode} next={(await searchParams).next ?? null} />;
}
