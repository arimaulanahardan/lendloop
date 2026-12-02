"use client";

import { useCategories } from "@/lib/queries";

/**
 * The category filter, used by both the public board and the signed-in one.
 *
 * It only offers categories that actually have something available, so nobody
 * clicks through to an empty list.
 */
export function CategoryFilter({
  selected,
  onSelect,
}: {
  selected: string | null;
  onSelect: (category: string | null) => void;
}) {
  const categories = useCategories();

  if (categories === undefined || categories.length === 0) return null;

  return (
    <div
      role="group"
      aria-label="Filter by category"
      className="flex flex-wrap gap-2"
    >
      <FilterButton
        active={selected === null}
        onClick={() => onSelect(null)}
        label="All"
      />
      {categories.map((category) => (
        <FilterButton
          key={category.name}
          active={selected === category.name}
          onClick={() => onSelect(category.name)}
          label={`${category.name} (${category.count})`}
        />
      ))}
    </div>
  );
}

function FilterButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-xs transition-opacity hover:opacity-80 ${
        active
          ? "border-accent bg-accent text-accent-text"
          : "border-border text-muted"
      }`}
    >
      {label}
    </button>
  );
}
