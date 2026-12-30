import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { Changeset } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { toast } from "../../components/ui/toast";
import {
  accountChangesetsListKeyPrefix,
  allChangesetsListKeyPrefix,
  changesetKey,
  changesetsListKeyPrefix,
  stackKey
} from "../../queries/changesets";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { errorMessage, mergeErrorMessage } from "./status";

export function useChangesetActions({
  api,
  changeset,
  changesetId,
  canonicalChangesetId
}: {
  api: ApiClient;
  changeset: Changeset | undefined;
  changesetId: string;
  canonicalChangesetId: string;
}) {
  const queryClient = useQueryClient();
  const [abandonReason, setAbandonReason] = useState("");
  const [actionError, setActionError] = useState("");
  const activeChangesetIdRef = useRef(changesetId);
  activeChangesetIdRef.current = changesetId;

  useEffect(() => {
    setActionError("");
    setAbandonReason("");
  }, [changesetId]);

  const invalidateChangeset = async (
    targetChangesetId: string,
    targetCanonicalId?: string
  ) => {
    const invalidations: Promise<unknown>[] = [
      queryClient.invalidateQueries({
        queryKey: changesetKey(targetChangesetId)
      }),
      queryClient.invalidateQueries({
        queryKey: notificationsKeyPrefix
      })
    ];
    if (targetCanonicalId && targetCanonicalId !== targetChangesetId) {
      invalidations.push(
        queryClient.invalidateQueries({
          queryKey: changesetKey(targetCanonicalId)
        })
      );
    }
    if (changeset?.authoringSlice?.account && changeset?.authoringSlice?.slice) {
      invalidations.push(
        queryClient.invalidateQueries({
          queryKey: changesetsListKeyPrefix(changeset.authoringSlice)
        }),
        queryClient.invalidateQueries({
          queryKey: accountChangesetsListKeyPrefix(changeset.authoringSlice.account)
        }),
        queryClient.invalidateQueries({
          queryKey: allChangesetsListKeyPrefix
        })
      );
    }
    await Promise.all(invalidations);
  };

  const mergeMutation = useMutation({
    mutationFn: async (vars: {
      targetChangesetId: string;
      canonicalId: string;
      patchsetId: string;
    }) => {
      if (!vars.canonicalId) {
        throw new Error("This changeset did not return an id.");
      }
      if (!vars.patchsetId) {
        throw new Error("This changeset has no current patchset to submit.");
      }

      return api.submitChangeset({
        changesetId: vars.canonicalId,
        expectedCurrentPatchsetId: vars.patchsetId
      });
    },
    onError: (error, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError(mergeErrorMessage(error));
      }
    },
    onMutate: () => setActionError(""),
    onSuccess: async (_data, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError("");
      }
      toast.success("Changeset submitted");
      await invalidateChangeset(vars.targetChangesetId, vars.canonicalId);
    }
  });

  const saveInfo = async (title: string, description: string) => {
    const targetChangesetId = changesetId;
    const targetCanonicalId = canonicalChangesetId;
    if (!targetCanonicalId) {
      throw new Error("This changeset did not return an id.");
    }
    await api.updateChangesetInfo({
      changesetId: targetCanonicalId,
      description,
      title
    });
    await invalidateChangeset(targetChangesetId, targetCanonicalId);
  };

  const approveMutation = useMutation({
    mutationFn: async (vars: { targetChangesetId: string; canonicalId: string }) => {
      if (!vars.canonicalId) {
        throw new Error("This changeset did not return an id.");
      }
      return api.approveChangeset({
        changesetId: vars.canonicalId
      });
    },
    onError: (error, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError(errorMessage(error));
      }
    },
    onMutate: () => setActionError(""),
    onSuccess: async (_data, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError("");
      }
      toast.success("Changeset approved");
      await invalidateChangeset(vars.targetChangesetId, vars.canonicalId);
      if (changeset?.stackId) {
        await queryClient.invalidateQueries({ queryKey: stackKey(changeset.stackId) });
      }
    }
  });

  const approveStackMutation = useMutation({
    mutationFn: async (vars: {
      targetChangesetId: string;
      stackId: string;
      changesetIds: string[];
    }) => {
      for (const id of vars.changesetIds) {
        await api.approveChangeset({ changesetId: id });
      }
    },
    onError: (error, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError(errorMessage(error));
      }
    },
    onMutate: () => setActionError(""),
    onSuccess: async (_data, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError("");
      }
      toast.success(`Approved ${vars.changesetIds.length} changesets in stack`);
      await invalidateChangeset(vars.targetChangesetId, canonicalChangesetId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: stackKey(vars.stackId) }),
        ...vars.changesetIds.map((id) =>
          queryClient.invalidateQueries({ queryKey: changesetKey(id) })
        )
      ]);
    }
  });

  const abandonMutation = useMutation({
    mutationFn: async (vars: {
      targetChangesetId: string;
      canonicalId: string;
      reason: string;
    }) => {
      if (!vars.canonicalId) {
        throw new Error("This changeset did not return an id.");
      }

      return api.abandonChangeset({
        changesetId: vars.canonicalId,
        reason: vars.reason
      });
    },
    onError: (error, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError(errorMessage(error));
      }
    },
    onMutate: () => setActionError(""),
    onSuccess: async (_data, vars) => {
      if (activeChangesetIdRef.current === vars.targetChangesetId) {
        setActionError("");
        setAbandonReason("");
      }
      toast.info("Changeset abandoned");
      await invalidateChangeset(vars.targetChangesetId, vars.canonicalId);
    }
  });

  const submitAbandon = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    abandonMutation.mutate({
      targetChangesetId: changesetId,
      canonicalId: canonicalChangesetId,
      reason: abandonReason.trim()
    });
  };

  const mergePending =
    mergeMutation.isPending && mergeMutation.variables?.targetChangesetId === changesetId;
  const approvePending =
    approveMutation.isPending && approveMutation.variables?.targetChangesetId === changesetId;
  const approveStackPending =
    approveStackMutation.isPending && approveStackMutation.variables?.targetChangesetId === changesetId;
  const abandonPending =
    abandonMutation.isPending && abandonMutation.variables?.targetChangesetId === changesetId;

  return {
    abandonReason,
    setAbandonReason,
    actionError,
    dismissActionError: () => setActionError(""),
    actionBusy: mergePending || abandonPending || approvePending || approveStackPending,
    approvePending,
    approveStackPending,
    mergePending,
    abandonPending,
    approve: () =>
      approveMutation.mutate({
        targetChangesetId: changesetId,
        canonicalId: canonicalChangesetId
      }),
    approveStack: (stackId: string, changesetIds: string[]) =>
      approveStackMutation.mutate({
        targetChangesetId: changesetId,
        stackId,
        changesetIds
      }),
    merge: () =>
      mergeMutation.mutate({
        targetChangesetId: changesetId,
        canonicalId: canonicalChangesetId,
        patchsetId: changeset?.currentPatchsetId ?? ""
      }),
    submitAbandon,
    saveInfo
  };
}
