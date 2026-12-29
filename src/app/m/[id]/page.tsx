import { notFound } from "next/navigation";
import { moduleById } from "@/modules/registry";
import { ModuleHost } from "./ModuleHost";

export default async function ModulePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const m = moduleById(id);
  if (!m) notFound();
  return <ModuleHost id={m.id} />;
}
