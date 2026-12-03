import { screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";

/** Waits (real timers) for the reading screen's View items button to be enabled, then presses it. */
export async function viewItems(user: { click: (element: Element) => Promise<void> }): Promise<void> {
  await waitFor(() => expect((screen.getByRole("button", { name: "View items" }) as HTMLButtonElement).disabled).toBe(false), {
    timeout: 6000,
  });
  await user.click(screen.getByRole("button", { name: "View items" }));
}

/** Test helper: from the sleeve, press Open it, wait for the reading screen, then View items. */
export async function openToDesk(user: { click: (element: Element) => Promise<void> }): Promise<void> {
  await user.click(await screen.findByRole("button", { name: "Open it" }));
  await viewItems(user);
}
