import type { Rule } from "../../shared/types.ts";

/**
 * The routing example on the home page: a restaurant's menu link. Closing time comes first so the hour
 * always matters, and the rules cover every visitor on offer, so nobody is left without a line on the sign.
 */
export const EXAMPLE: { destination: string; rules: Rule[] } = {
  destination: "https://example.com/menu",
  rules: [
    { id: "closed", label: "", when: [{ kind: "time", from: "22:00", to: "07:00", days: [0, 1, 2, 3, 4, 5, 6], timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }], to: "https://example.com/closed-now" },
    { id: "iphone", label: "", when: [{ kind: "os", in: ["ios"] }], to: "https://example.com/app-store" },
    { id: "android", label: "", when: [{ kind: "os", in: ["android"] }], to: "https://example.com/google-play" },
    { id: "arabic", label: "", when: [{ kind: "language", in: ["ar"] }, { kind: "device", in: ["desktop"] }], to: "https://example.com/ar/menu" },
    { id: "computer", label: "", when: [{ kind: "device", in: ["desktop"] }], to: "https://example.com/menu" },
  ],
};
