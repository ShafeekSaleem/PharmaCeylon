/**
 * Page help for the "?" panel (Epic OB1 #428, E2). Each entry is the help for one area of the
 * back office, picked by the longest path prefix that matches the page. English only (OB1
 * decision 6). Keep each topic to what the app does today: the panel is read by owners setting
 * a pharmacy up, and a promise the app doesn't keep is worse than no help.
 */

export type HelpTopic = {
  title: string;
  summary: string;
  /** Paragraphs shown when the topic is opened. */
  body: string[];
  /** Optional page that does what the topic describes. */
  link?: { href: string; label: string };
};

export type PageHelp = {
  /** Shown after "Help ·" in the panel's heading. */
  page: string;
  topics: HelpTopic[];
};

export const SETUP_GUIDE_HREF = "/help/setup-guide";

const PRACTICE_TOPIC: HelpTopic = {
  title: "Trying things without real data",
  summary: "The practice pharmacy is a separate copy with sample stock.",
  body: [
    "The owner can create a practice pharmacy from Get started. It has its own sample products, customers and suppliers, and nothing done there reaches your real stock, sales or reports.",
    "Anyone on your team can switch to it from the practice page, and come back with the purple bar at the top.",
  ],
  link: { href: "/practice", label: "Open the practice pharmacy" },
};

const HELP: { prefix: string; help: PageHelp }[] = [
  {
    prefix: "/customers",
    help: {
      page: "Customers",
      topics: [
        {
          title: "Who counts as a customer",
          summary:
            "Anyone named at the counter. Walk-in sales need no customer.",
          body: [
            "A sale only needs a customer when you want to give credit, collect points or attach a prescription. Everything else can be a walk-in sale.",
            "A customer is found by phone number at the counter, so keep one record per phone number.",
          ],
        },
        {
          title: "Credit: letting people pay later",
          summary: "Limits, what they owe and recording a payment.",
          body: [
            "Give a customer a credit limit on their page, and the counter can put a sale on their account up to that limit.",
            "What they owe is the total of their unpaid credit sales plus any opening balance. Record a payment on the customer's page when they settle.",
          ],
        },
        {
          title: "Rewards points",
          summary: "Points need the customer's agreement first.",
          body: [
            "Points are only collected once the customer has agreed to join rewards. Points brought across from another system wait until then too.",
          ],
          link: { href: "/settings/loyalty", label: "Rewards settings" },
        },
        {
          title: "Bringing customers from another system",
          summary: "File layout, opening balances and undo.",
          body: [
            "Import a CSV or Excel file with one customer per row. A row whose phone number is already here fills in blanks on that customer instead of making a copy.",
            "An amount owed in the file becomes an opening balance, recorded in the audit log. You can undo a whole import for 7 days.",
          ],
          link: { href: "/customers/import", label: "Import customers" },
        },
        {
          title: "Prescriptions on a customer",
          summary: "Repeats, expiry and what the pharmacist checks.",
          body: [
            "A prescription is kept on the customer it belongs to, with its doctor and end date. The Prescriptions page lists every one at the branch you have open; open one to see what was sold on it.",
          ],
          link: { href: "/prescriptions", label: "Prescriptions" },
        },
      ],
    },
  },
  {
    prefix: "/suppliers",
    help: {
      page: "Suppliers",
      topics: [
        {
          title: "Adding suppliers",
          summary: "By hand, or from a file of your current list.",
          body: [
            "A supplier needs a name; phone, email and address help when you order. Import a CSV or Excel file to bring a whole list across. A supplier already here is filled in, not copied, and the import can be undone for 7 days.",
          ],
          link: { href: "/suppliers/import", label: "Import suppliers" },
        },
        {
          title: "What you owe a supplier",
          summary: "Deliveries, invoices, payments and returns.",
          body: [
            "A delivery shows as owed straight away. When the supplier's own invoice arrives, record it against the delivery and the amount moves onto it.",
            "Payments are recorded against invoices. Returning goods raises a debit note that counts like a payment.",
          ],
        },
        {
          title: "Supplier prices",
          summary: "The price an order starts from, and the last price paid.",
          body: [
            "Each supplier can have an agreed price per product. Orders start from it, and receiving a delivery records the last price you actually paid beside it, so a creeping price is easy to see.",
          ],
        },
      ],
    },
  },
  {
    prefix: "/products",
    help: {
      page: "Products",
      topics: [
        {
          title: "My products and the reference catalog",
          summary: "What you sell, and the NMRA register to pick from.",
          body: [
            "My products is what this pharmacy sells. The reference catalog is the NMRA register: pick a medicine from it to add it to your products with its registration details filled in.",
            "A product joins My products on its own the first time stock of it arrives.",
          ],
        },
        {
          title: "Packs and units",
          summary: "Buy in packs, count and sell in units.",
          body: [
            "Set how many units are in a pack on the product. Orders and deliveries can then be entered in packs, while stock is always counted in units.",
          ],
        },
        {
          title: "Bringing your product list across",
          summary: "Upload your list with opening stock.",
          body: [
            "Upload a CSV or Excel file and match its columns to ours. Rows can carry opening stock with a batch number and expiry date.",
          ],
          link: { href: "/products/import", label: "Import products" },
        },
        {
          title: "Controlled medicines",
          summary: "Need a registered pharmacist at the counter.",
          body: [
            "A product marked controlled can only be sold when a pharmacist, manager or owner with a current SLMC registration approves the sale.",
          ],
        },
      ],
    },
  },
  {
    prefix: "/inventory",
    help: {
      page: "Stock",
      topics: [
        {
          title: "On hand and available",
          summary: "Why the two numbers can differ.",
          body: [
            "On hand is every unit on the shelf. Available leaves out units held back for a problem, units promised to another branch, and anything expired.",
            "Low and out of stock are worked out from available.",
          ],
        },
        {
          title: "Holding stock back",
          summary: "Quarantine part or all of a batch.",
          body: [
            "Put a batch on hold when it is damaged or under question. Held units stay on hand but can't be sold or sent until they are released.",
          ],
        },
        {
          title: "Counting stock",
          summary: "Stocktakes put the numbers right.",
          body: [
            "A stocktake compares what you count with what the system expects, and posts the difference once it is approved.",
          ],
          link: { href: "/stocktakes", label: "Stocktakes" },
        },
      ],
    },
  },
  {
    prefix: "/purchasing",
    help: {
      page: "Purchasing",
      topics: [
        {
          title: "Ordering and receiving",
          summary: "One delivery at a time against an order.",
          body: [
            "Raise an order to a supplier, then book each delivery in as it arrives. What is still to come stays on the order.",
          ],
        },
        {
          title: "Free goods and damage",
          summary: "Both are recorded, neither is lost.",
          body: [
            "Free units are received at no charge and lower the batch's cost. Damaged units are received and held back straight away, ready for a supplier credit.",
          ],
        },
        {
          title: "When a delivery doesn't match",
          summary: "Extra units and higher prices need approval.",
          body: [
            "A little more than ordered, or a price slightly above the order, is accepted up to the limits in settings. Beyond them, someone allowed to approve purchases has to accept it.",
          ],
        },
      ],
    },
  },
  {
    prefix: "/sales",
    help: {
      page: "Sales history",
      topics: [
        {
          title: "Where sales happen",
          summary: "On the PharmaCeylon POS desktop app at each counter.",
          body: [
            "Selling happens at the counter in the desktop app. This page lists every sale from every counter for looking back, printing and refunds.",
          ],
          link: {
            href: "/settings/desktop-pos",
            label: "Desktop POS settings",
          },
        },
        {
          title: "Refunds and returns",
          summary: "Start from the sale.",
          body: [
            "Open the sale and choose what is coming back. Larger refunds may need an approval, depending on your settings.",
          ],
        },
      ],
    },
  },
  {
    prefix: "/get-started",
    help: {
      page: "Get started",
      topics: [
        {
          title: "What has to be done before selling",
          summary: "Required steps, then the go-live check.",
          body: [
            "Each branch has a list of steps. The required ones must be done before the go-live check lets the branch sell. The rest make the pharmacy yours and can wait.",
          ],
        },
        {
          title: "Who does what",
          summary: "Some steps belong to a manager or pharmacist.",
          body: [
            "The owner sees every step. People you invite get their own short list of first steps on their dashboard.",
          ],
        },
        PRACTICE_TOPIC,
      ],
    },
  },
  {
    prefix: "/practice",
    help: { page: "Practice pharmacy", topics: [PRACTICE_TOPIC] },
  },
  {
    prefix: "/settings/desktop-pos",
    help: {
      page: "Desktop POS",
      topics: [
        {
          title: "Setting up a counter",
          summary: "Install the app, then enrol it to a branch.",
          body: [
            "Install PharmaCeylon POS on the counter PC, sign in as a manager or owner, and choose the branch and counter. The app then walks through a test of the counter.",
          ],
        },
        {
          title: "Going live",
          summary: "Run the go-live check first.",
          body: [
            "A branch sells for real once the owner switches it live. The go-live check on Get started reads everything it needs from the system.",
          ],
          link: { href: "/get-started/go-live", label: "Go-live check" },
        },
      ],
    },
  },
];

const DEFAULT_HELP: PageHelp = {
  page: "PharmaCeylon",
  topics: [
    {
      title: "Getting around",
      summary: "The menu on the left, search at the top.",
      body: [
        "Use the menu on the left to move between areas, and the search box at the top to find a product, customer, supplier or sale from any page.",
        "The branch switch at the top sets which branch you are looking at.",
      ],
    },
    PRACTICE_TOPIC,
  ],
};

/** Help for a page, by the longest matching path prefix. */
export function helpForPath(pathname: string | null | undefined): PageHelp {
  const path = (pathname ?? "/").split("?")[0] ?? "/";
  const match = HELP.filter(
    (h) => path === h.prefix || path.startsWith(`${h.prefix}/`),
  ).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  return match?.help ?? DEFAULT_HELP;
}

/** True when a key press is the "?" shortcut and the person isn't typing somewhere. */
export function isHelpShortcut(event: KeyboardEvent): boolean {
  if (event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  const target = event.target as HTMLElement | null;
  if (!target) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
  return !target.isContentEditable;
}
