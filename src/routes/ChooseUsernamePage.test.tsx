import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  checkUsernameAvailable: vi.fn(),
  chooseUsername: vi.fn()
}));
const signOut = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ signOut })
}));
vi.mock("../components/ThemeToggle", () => ({
  ThemeToggle: () => <button type="button">Theme</button>
}));

import { ChooseUsernamePage } from "./ChooseUsernamePage";

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <ChooseUsernamePage />
      </QueryClientProvider>
    )
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("ChooseUsernamePage", () => {
  it("debounces availability checks, shows normalized availability, and submits username", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.checkUsernameAvailable.mockResolvedValue({
      available: true,
      normalized: "alex-dev"
    });
    api.chooseUsername.mockResolvedValue({});

    const { queryClient } = renderPage();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const input = screen.getByLabelText(/Username/i);
    const submitBtn = screen.getByRole("button", { name: "Continue" });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(input, { target: { value: "Alex-Dev" } });
    expect(screen.getByText("Checking…")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(450);
    });

    await waitFor(() => {
      expect(
        screen.getByText("Alex-Dev is available and will be saved as alex-dev.")
      ).toBeInTheDocument();
    });
    expect(submitBtn).toBeEnabled();

    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(api.chooseUsername).toHaveBeenCalledWith({ username: "Alex-Dev" });
    });
    expect(invalidateSpy).toHaveBeenCalled();
  });

  it("shows unavailable reason and keeps Continue disabled when username is taken", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.checkUsernameAvailable.mockResolvedValue({
      available: false,
      reason: "That username is already taken."
    });

    renderPage();
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: "taken-user" } });

    await act(async () => {
      vi.advanceTimersByTime(450);
    });

    await waitFor(() => {
      expect(screen.getByText("That username is already taken.")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("shows submit error when chooseUsername rejects and allows signing out", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.checkUsernameAvailable.mockResolvedValue({
      available: true,
      normalized: "new-user"
    });
    api.chooseUsername.mockRejectedValue(new Error("Reserved namespace"));

    renderPage();
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: "new-user" } });

    await act(async () => {
      vi.advanceTimersByTime(450);
    });
    await waitFor(() => {
      expect(screen.getByText("new-user is available.")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => {
      expect(screen.getByText("Reserved namespace")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Wrong account? Sign out" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
