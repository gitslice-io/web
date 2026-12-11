import { useNavigate, useParams } from "@tanstack/react-router";
import { useEffect } from "react";

import { SliceLoadingBlock } from "../components/slices/SlicePageParts";

// Backwards-compatible redirect: account secrets now live in the Secrets tab
// of AccountPage (/accounts/$account?tab=secrets).
export function AccountSecretsPage() {
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { account?: string };
  const account = params.account ?? "";

  useEffect(() => {
    if (!account) {
      return;
    }
    void navigate({
      params: { account },
      replace: true,
      search: { tab: "secrets" },
      to: "/accounts/$account"
    });
  }, [account, navigate]);

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <SliceLoadingBlock />
    </section>
  );
}
