import { type Language, setCurrentLanguage } from "../i18n/words";
import { decidedTitle } from "./decided";
import { KIND_WORDS, methodWords, NoLongerWaitingError, purposeText } from "./decisions";
import {
  APPROVAL_CHIPS,
  decisionErrorMessage,
  rejectReasonLabel,
  rejectReasonText,
  webOnlyText,
} from "./presentation";

/** Runs `check` with the phone set to `language`, then back to English. */
function inLanguage(language: Language, check: () => void) {
  setCurrentLanguage(language);
  try {
    check();
  } finally {
    setCurrentLanguage("en");
  }
}

describe("decision words in Sinhala and Tamil (phone plan Phase 4 item 1)", () => {
  it("reads each kind's words in the language on screen", () => {
    expect(KIND_WORDS["sale_refund.approve"].label).toBe("Refund");
    inLanguage("ta", () => {
      expect(KIND_WORDS["sale_refund.approve"].label).toBe("பணம் திருப்பல்");
      expect(APPROVAL_CHIPS[0]?.label).toBe("அனைத்தும்");
    });
    inLanguage("si", () => {
      expect(KIND_WORDS["purchase_order.approve"].chip).toBe("මිලදී ගැනීමේ ඇණවුම්");
      expect(decidedTitle({ kind: "transfer.approve", outcome: "approved" })).toBe(
        "මාරු කිරීම අනුමත කළා",
      );
    });
    expect(decidedTitle({ kind: "transfer.approve", outcome: "sent back" })).toBe(
      "Transfer sent back",
    );
    // The icon is not a word.
    expect(KIND_WORDS["transfer.approve"].icon).toBe("repeat");
  });

  it("shows reject reasons translated but sends them in English", () => {
    inLanguage("si", () => {
      expect(rejectReasonLabel("Not needed")).toBe("අවශ්‍ය නැත");
      expect(rejectReasonText("Not needed", "")).toBe("Not needed");
    });
  });

  it("translates the phone's own messages and leaves the server's", () => {
    inLanguage("ta", () => {
      expect(new NoLongerWaitingError().message).toMatch(/^இது இனி/);
      expect(decisionErrorMessage(new Error("From the server"))).toBe("From the server");
      expect(webOnlyText(2)).toMatch(/^மேலும் 2 அனுமதிகள்/);
      expect(methodWords("cash")).toBe("ரொக்கம்");
      expect(purposeText("other", "Clinic order")).toBe("Clinic order");
    });
    expect(methodWords("mobile_wallet")).toBe("Mobile wallet");
  });
});
