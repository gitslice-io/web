import "@testing-library/jest-dom/vitest";

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Toaster } from "./Toaster";
import { toast } from "./toast";

afterEach(() => {
  toast.dismiss();
  cleanup();
});

describe("Toaster", () => {
  it("renders toast notifications triggered via the shared toast facade", async () => {
    render(<Toaster />);

    await act(async () => {
      toast.success("Secrets allowed for this patchset");
    });

    expect(await screen.findByText("Secrets allowed for this patchset")).toBeInTheDocument();
  });
});
