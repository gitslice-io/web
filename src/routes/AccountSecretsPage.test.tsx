import "@testing-library/jest-dom/vitest";

import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const routerState = vi.hoisted(() => ({
  navigate: vi.fn(),
  params: { account: "acme" } as { account?: string }
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => routerState.navigate,
  useParams: () => routerState.params
}));

import { AccountSecretsPage } from "./AccountSecretsPage";

afterEach(() => {
  cleanup();
  routerState.params = { account: "acme" };
  routerState.navigate.mockReset();
});

describe("AccountSecretsPage", () => {
  it("redirects legacy /accounts/$account/secrets visits to AccountPage Secrets tab", async () => {
    render(<AccountSecretsPage />);

    await waitFor(() => {
      expect(routerState.navigate).toHaveBeenCalledWith({
        params: { account: "acme" },
        replace: true,
        search: { tab: "secrets" },
        to: "/accounts/$account"
      });
    });
  });

  it("does not navigate when account param is missing", () => {
    routerState.params = {};
    render(<AccountSecretsPage />);
    expect(routerState.navigate).not.toHaveBeenCalled();
  });
});
