import {
  IconCalendar,
  IconCreditCard,
  IconGrid,
  IconPackage,
  IconTarget,
  IconTruck,
} from "@/components/icons";
import { iconForTitle } from "./widget-title-icon";

describe("iconForTitle", () => {
  it("picks an icon from the words of the widget title", () => {
    expect(iconForTitle("Deliveries this week")).toBe(IconTruck);
    expect(iconForTitle("Supplier payments")).toBe(IconTruck);
    expect(iconForTitle("Payment Mix")).toBe(IconCreditCard);
    expect(iconForTitle("Branch Sales vs Target")).toBe(IconTarget);
    expect(iconForTitle("Stock health")).toBe(IconPackage);
    expect(iconForTitle("Expiring soon")).toBe(IconCalendar);
  });

  it("falls back to a neutral icon so no title goes without one", () => {
    expect(iconForTitle("Something new")).toBe(IconGrid);
  });
});
