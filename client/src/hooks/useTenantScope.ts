import { useAuth } from "@/_core/hooks/useAuth";
import { useSearchParams } from "wouter";
import { resolveTenantScope } from "@/components/operations/model";

/** URL selection is navigation state only; every endpoint independently authorizes it. */
export function useTenantScope() {
  const auth = useAuth();
  const [params] = useSearchParams();
  const scope = resolveTenantScope(
    auth.user,
    params.get("tenantId"),
    auth.loading
  );
  const href = (path: string) => {
    const [pathname, query = ""] = path.split("?");
    const next = new URLSearchParams(query);
    if (scope.tenantId !== undefined)
      next.set("tenantId", String(scope.tenantId));
    return `${pathname}${next.size ? `?${next.toString()}` : ""}`;
  };
  return { ...scope, user: auth.user, href };
}
