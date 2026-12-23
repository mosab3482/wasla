import { Types } from "mongoose";
import type { Rule } from "../../../shared/types.ts";
import { Link } from "../db/models.ts";

/** A public link owned by nobody, used by the X-ray on the home page. */
export const SHOWCASE_SLUG = "source";
const OWNER = new Types.ObjectId("000000000000000000000001");
const REPOSITORY = "https://github.com/mosab3482/wasla";
const RULES: Rule[] = [
  { id: "arabic", label: "العربية", when: [{ kind: "language", in: ["ar"] }], to: `${REPOSITORY}/blob/main/README.ar.md` },
];

export async function ensureShowcase(): Promise<void> {
  await Link.updateOne(
    { slug: SHOWCASE_SLUG },
    {
      $set: { workspaceId: OWNER, destination: REPOSITORY, title: "Source code", rules: RULES, paused: false, deletedAt: null },
      $setOnInsert: { slug: SHOWCASE_SLUG },
    },
    { upsert: true },
  );
}
