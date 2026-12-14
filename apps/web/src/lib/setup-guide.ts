/**
 * The owner's setup guide (Epic OB1 #428, E3), linked from every help panel. One section per
 * stage of setting up a pharmacy, in the order Get started walks through them.
 */

export type GuideSection = {
  id: string;
  title: string;
  paragraphs: string[];
  links?: { href: string; label: string }[];
};

export const SETUP_GUIDE: GuideSection[] = [
  {
    id: "pharmacy",
    title: "1. Your pharmacy and first branch",
    paragraphs: [
      "The first sign-in asks for the pharmacy's name, the first branch, its licence and the pharmacist in charge, how you take payment and how many counters you have. All of it can be changed later in Settings.",
      "Every new branch gets its own Get started list, and a new branch can't sell until its go-live check passes.",
    ],
    links: [{ href: "/get-started", label: "Get started" }],
  },
  {
    id: "data",
    title: "2. Bring your lists across",
    paragraphs: [
      "Products: upload your current list with opening stock, or pick medicines from the NMRA register. Suppliers and customers: upload a CSV or Excel file. Phone numbers keep their leading 0.",
      "A customer's amount owed becomes an opening balance, recorded in the audit log. Supplier and customer imports can be undone for 7 days.",
    ],
    links: [
      { href: "/products/import", label: "Import products" },
      { href: "/suppliers/import", label: "Import suppliers" },
      { href: "/customers/import", label: "Import customers" },
    ],
  },
  {
    id: "team",
    title: "3. Invite your team",
    paragraphs: [
      "Invite each person with their name, phone number and email, and choose their role. They sign in with their email. People you invite see their own first steps on the dashboard.",
      "If you run the pharmacy alone, say so on the team step and it stops asking.",
    ],
    links: [{ href: "/get-started/team", label: "Team step" }],
  },
  {
    id: "selling",
    title: "4. Check how you sell",
    paragraphs: [
      "Go through approvals, receipts, ways to pay and offline selling once, so the counters start with your rules rather than ours. Loyalty and alerts are optional and can wait.",
    ],
    links: [
      { href: "/get-started/how-you-sell", label: "How you sell" },
      { href: "/get-started/extras", label: "Make it yours" },
    ],
  },
  {
    id: "counters",
    title: "5. Set up each counter",
    paragraphs: [
      "Install PharmaCeylon POS on each counter PC and enrol it to the branch. The app then runs a short test: a test receipt on the printer, the cash drawer, the barcode scanner and whether this counter keeps selling offline.",
    ],
    links: [{ href: "/settings/desktop-pos", label: "Desktop POS settings" }],
  },
  {
    id: "practice",
    title: "6. Practise before it's real",
    paragraphs: [
      "The practice pharmacy is a separate copy with sample stock, customers and suppliers. Your team can try selling, receiving and returns there without touching real stock or reports. The owner can reset it or delete it at any time.",
    ],
    links: [{ href: "/practice", label: "Practice pharmacy" }],
  },
  {
    id: "go-live",
    title: "7. Go live",
    paragraphs: [
      "The go-live check reads everything from the system: setup steps, opening stock, enrolled counters, a test receipt, staff and a registered pharmacist. When the must-pass rows are green the owner switches the branch live and its counters start real sales.",
      "If something goes wrong afterwards, the owner can pause the branch back from Settings › Desktop POS. Both steps are in the audit log.",
    ],
    links: [{ href: "/get-started/go-live", label: "Go-live check" }],
  },
];
