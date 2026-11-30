import { fireEvent, render, screen, within } from "@testing-library/react";
import { QUEUE_DEEP_LINK_NOT_FOUND } from "../lib/use-queue-deep-link";
import { SalesQueueDeepLinkNotice } from "./sales-queue-deep-link-notice";

describe("SalesQueueDeepLinkNotice", () => {
  it("keeps the message in role=status and the dismiss control outside it", () => {
    const onDismiss = jest.fn();
    render(<SalesQueueDeepLinkNotice message={QUEUE_DEEP_LINK_NOT_FOUND} onDismiss={onDismiss} />);
    const statuses = screen.getAllByRole("status");
    const noticeStatus = statuses.find((node) =>
      node.textContent?.includes(QUEUE_DEEP_LINK_NOT_FOUND),
    );
    expect(noticeStatus).toBeDefined();
    expect(within(noticeStatus!).queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    fireEvent.click(dismiss);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});