import { Breadcrumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import { PendingInvitations } from "../components/slices/PendingInvitations";

// InvitationsPage shows pending organization invitations for the signed-in user
// and any agents they co-own, with accept and decline actions.
export function InvitationsPage() {
  return (
    <section className="mx-auto w-full max-w-5xl">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={[
              { label: "Home", to: "/" },
              { label: "Notifications", to: "/notifications" },
              { label: "Invitations" }
            ]}
          />
        }
        title={
          <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
            Invitations
          </h1>
        }
      />
      <div className="mt-2 grid gap-8">
        <PendingInvitations showEmpty />
      </div>
    </section>
  );
}
