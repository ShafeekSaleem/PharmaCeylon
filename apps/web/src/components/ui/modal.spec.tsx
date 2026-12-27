import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Modal } from "./modal";

function dialog(title: string, props: Partial<React.ComponentProps<typeof Modal>> = {}) {
  return (
    <Modal open onClose={jest.fn()} title={title} {...props}>
      <button type="button">In {title}</button>
      <button type="button">Last in {title}</button>
    </Modal>
  );
}

describe("Modal", () => {
  it("leaves an Esc that a dropdown inside has already used", () => {
    const onClose = jest.fn();
    render(dialog("Sale", { onClose }));
    const inside = screen.getByRole("button", { name: "In Sale" });
    const used = (event: Event) => event.preventDefault();
    inside.addEventListener("keydown", used);
    fireEvent.keyDown(inside, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    inside.removeEventListener("keydown", used);
    fireEvent.keyDown(inside, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("takes focus itself when it opens with nothing inside to focus yet", async () => {
    render(<button type="button">Opener</button>);
    screen.getByRole("button", { name: "Opener" }).focus();
    const loading = (content: React.ReactNode) => (
      <Modal open onClose={jest.fn()} title="Refund">
        {content}
      </Modal>
    );
    const view = render(loading(<p>Loading refund…</p>));
    const sheet = screen.getByRole("dialog", { name: "Refund" });
    await waitFor(() => expect(sheet).toHaveFocus());

    // Once it has loaded, Shift+Tab goes round to its last button, not out to the page behind.
    view.rerender(loading(<button type="button">Approve</button>));
    expect(sheet).toHaveFocus();
    fireEvent.keyDown(sheet, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Approve" })).toHaveFocus();
  });

  it("gives focus back when it closes, and when its page stops rendering it", () => {
    render(<button type="button">Opener</button>);
    const opener = screen.getByRole("button", { name: "Opener" });

    opener.focus();
    const view = render(dialog("Sale"));
    screen.getByRole("button", { name: "In Sale" }).focus();
    view.rerender(dialog("Sale", { open: false }));
    expect(opener).toHaveFocus();

    view.rerender(dialog("Sale"));
    screen.getByRole("button", { name: "In Sale" }).focus();
    view.unmount();
    expect(opener).toHaveFocus();
  });

  it("names each of two open dialogs, and leaves Tab to the one on top", () => {
    render(
      <>
        {dialog("Sale")}
        {dialog("Receipt", { elevated: true })}
      </>,
    );
    expect(screen.getByRole("dialog", { name: "Sale" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Receipt" })).toBeInTheDocument();

    const last = screen.getByRole("button", { name: "Last in Receipt" });
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    // Round to the top dialog's first control (its close button), never into the one below.
    expect(screen.getByRole("dialog", { name: "Receipt" })).toContainElement(
      document.activeElement as HTMLElement,
    );
  });
});
