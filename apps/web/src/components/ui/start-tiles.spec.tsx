import { fireEvent, render, screen } from "@testing-library/react";
import { DataTable } from "./data-table";
import { StartTiles } from "./start-tiles";

it("renders links and buttons as tiles", () => {
  const onAdd = jest.fn();
  render(
    <StartTiles
      label="Ways to add customers"
      tiles={[
        {
          key: "import",
          icon: null,
          title: "Import customers",
          description: "From a file",
          href: "/customers/import",
        },
        {
          key: "add",
          icon: null,
          title: "Add one by hand",
          description: "Name and phone",
          onClick: onAdd,
        },
      ]}
    />,
  );
  expect(
    screen.getByRole("group", { name: "Ways to add customers" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /Import customers/ }),
  ).toHaveAttribute("href", "/customers/import");
  fireEvent.click(screen.getByRole("button", { name: /Add one by hand/ }));
  expect(onAdd).toHaveBeenCalled();
});

it("shows nothing without tiles", () => {
  const { container } = render(<StartTiles label="None" tiles={[]} />);
  expect(container).toBeEmptyDOMElement();
});

it("puts the tiles in an empty table, under the description", () => {
  render(
    <DataTable
      columns={[{ key: "name", header: "Name", render: () => null }]}
      data={[]}
      rowKey={() => "x"}
      emptyTitle="No customers yet"
      emptyDescription="Customers appear here."
      emptyActions={
        <StartTiles
          label="Ways"
          tiles={[
            {
              key: "a",
              icon: null,
              title: "Tile",
              description: "d",
              href: "/x",
            },
          ]}
        />
      }
    />,
  );
  expect(screen.getByText("No customers yet")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Tile/ })).toBeInTheDocument();
});
