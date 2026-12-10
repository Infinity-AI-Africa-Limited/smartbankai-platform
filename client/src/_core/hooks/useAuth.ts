import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};
type Actor = {
  id: number;
  role: string;
  tenantId: number | null;
  isActive?: boolean;
};
export function authScopeKey(user: Actor | null | undefined) {
  return user
    ? JSON.stringify([user.id, user.role, user.tenantId, user.isActive])
    : "anonymous";
}

/** Scope zero is only the existing tenantless owner/admin customer preview. */
export function ownsCustomerSupport(
  user: Actor | null | undefined,
  request: { customerUserId: number; tenantId: number; kind: string }
) {
  if (
    !user ||
    user.isActive === false ||
    request.kind !== "support" ||
    request.customerUserId !== user.id
  )
    return false;
  const tenantId =
    user.tenantId ??
    (["platform_owner", "admin"].includes(user.role) ? 0 : undefined);
  return tenantId !== undefined && request.tenantId === tenantId;
}

type ScopeBoundary = {
  scope: string;
  epoch: number;
  cleaned: number;
  commands: Map<string, unknown>;
};
// Shared by all useAuth consumers of one client, not shared between clients/SSR requests.
const boundaries = new WeakMap<QueryClient, ScopeBoundary>();

export function useAuth(options?: UseAuthOptions) {
  const { redirectOnUnauthenticated = false, redirectPath = getLoginUrl() } =
    options ?? {};
  const utils = trpc.useUtils();
  const queryClient = useQueryClient();
  const meQuery = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const scope = authScopeKey(meQuery.data);
  let boundary = boundaries.get(queryClient);
  if (!boundary) {
    boundary = { scope, epoch: 0, cleaned: -1, commands: new Map() };
    boundaries.set(queryClient, boundary);
  } else if (boundary.scope !== scope) {
    // Only a small local fence changes during render. No cache writes or notifications.
    boundary.scope = scope;
    boundary.epoch += 1;
    boundary.commands.clear();
  }
  const epoch = boundary.epoch;
  const [acceptedEpoch, setAcceptedEpoch] = useState(-1);
  // Do not render sensitive children even for the render BEFORE cleanup effects run.
  const scopeReady = acceptedEpoch === epoch && boundary.cleaned === epoch;
  const scopeKey = `${scope}:${epoch}`;
  useEffect(() => {
    if (boundary.scope !== scope || boundary.epoch !== epoch) return;
    if (boundary.cleaned !== epoch) {
      for (const queryKey of [
        getQueryKey(trpc.servicing),
        getQueryKey(trpc.banking),
      ]) {
        // cancelQueries cancels synchronously; removal detaches old in-flight reads.
        void queryClient.cancelQueries({ queryKey });
        queryClient.removeQueries({ queryKey });
      }
      boundary.cleaned = epoch;
    }
    setAcceptedEpoch(epoch);
  }, [queryClient, boundary, scope, epoch]);
  useEffect(() => {
    // Existing payment controls have hook-level cache callbacks that outlive their
    // unmounted view. Retract mismatched case projections at the cache boundary;
    // no payment command, signing decision, deadline or retry semantics change.
    return queryClient.getQueryCache().subscribe(event => {
      if (event.type !== "updated") return;
      const path = event.query.queryKey[0];
      if (!Array.isArray(path) || path.join(".") !== "banking.case") return;
      const data = event.query.state.data as
        | { userId?: number; tenantId?: number }
        | undefined;
      if (!data) return;
      const actor = utils.auth.me.getData();
      const tenantId =
        actor?.tenantId ??
        (actor && ["platform_owner", "admin"].includes(actor.role)
          ? 0
          : undefined);
      if (
        !actor ||
        actor.isActive === false ||
        data.userId !== actor.id ||
        data.tenantId !== tenantId
      )
        queryClient.removeQueries({
          queryKey: event.query.queryKey,
          exact: true,
        });
    });
  }, [queryClient, utils]);
  const isCurrentScope = useCallback(
    () =>
      boundary.epoch === epoch &&
      boundary.scope === scope &&
      authScopeKey(utils.auth.me.getData()) === scope,
    [boundary, epoch, scope, utils]
  );

  const logoutMutation = trpc.auth.logout.useMutation({
    // Logout must fail promptly offline, never wait for automatic replay.
    networkMode: "always",
    retry: false,
  });

  const logout = useCallback(async () => {
    try {
      await logoutMutation.mutateAsync();
    } catch (error: unknown) {
      if (
        error instanceof TRPCClientError &&
        error.data?.code === "UNAUTHORIZED"
      )
        return;
      throw error;
    } finally {
      // A late logout response must not clear a newer actor's auth snapshot.
      if (isCurrentScope()) {
        utils.auth.me.setData(undefined, null);
        await utils.auth.me.invalidate();
      }
    }
  }, [logoutMutation, utils, isCurrentScope]);

  useEffect(() => {
    try {
      // Do not leave authenticated display/profile data in persistent browser storage.
      localStorage.removeItem("manus-runtime-user-info");
    } catch {
      // Blocked optional storage must not gate server-derived authentication.
    }
  }, [meQuery.data]);

  const state = useMemo(
    () => ({
      user: meQuery.data ?? null,
      loading: meQuery.isLoading || logoutMutation.isPending || !scopeReady,
      error: meQuery.error ?? logoutMutation.error ?? null,
      isAuthenticated: Boolean(meQuery.data),
    }),
    [
      meQuery.data,
      meQuery.error,
      meQuery.isLoading,
      logoutMutation.error,
      logoutMutation.isPending,
      scopeReady,
    ]
  );

  useEffect(() => {
    if (!redirectOnUnauthenticated) return;
    if (meQuery.isLoading || logoutMutation.isPending || !scopeReady) return;
    if (state.user) return;
    if (typeof window === "undefined") return;
    if (window.location.pathname === redirectPath) return;
    window.location.href = redirectPath;
  }, [
    redirectOnUnauthenticated,
    redirectPath,
    logoutMutation.isPending,
    meQuery.isLoading,
    state.user,
    scopeReady,
  ]);

  return {
    ...state,
    scopeKey,
    scopeReady,
    scopeCommands: boundary.commands,
    isCurrentScope,
    refresh: () => meQuery.refetch(),
    logout,
  };
}
