import { useQuery } from "@tanstack/react-query";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { myInvitationsKey } from "./auth";

// useMyInvitations is the signed-in user's pending invitations to organizations
// (including invitations addressed to agents they co-own). Kept in src/queries
// so TopBar/AccountSwitcher never pull PendingInvitations UI + SlicePageParts
// into the main entry chunk.
export function useMyInvitations() {
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  return useQuery({
    enabled: Boolean(isLoaded && isSignedIn),
    queryKey: myInvitationsKey,
    queryFn: async () => (await api.listMyInvitations({})).invitations ?? [],
    retry: false,
    staleTime: 60_000
  });
}
