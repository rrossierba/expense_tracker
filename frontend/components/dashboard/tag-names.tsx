import type { Tag } from "../../types/category";

/** Tags of a transaction in a list, e.g. `#Travel #Work`; nothing without tags. */
export function TagNames({ tags }: { tags: Tag[] | undefined }) {
  if (!tags?.length) return null;
  return (
    <span className="block text-sm font-normal text-muted">
      {tags.map((tag) => `#${tag.name}`).join(" ")}
    </span>
  );
}
