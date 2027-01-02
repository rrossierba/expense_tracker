import { queryOptions } from "@tanstack/react-query";
import type { Category, CategoryCreatePayload, CategoryType } from "../types/category";
import { api } from "./api-client";
import type { Messages } from "./i18n/messages";

/**
 * Categories of the user, archived ones included: their transactions stay in
 * the lists, and need their name and color. Invalidated together with
 * `["categories"]`.
 */
export const allCategoriesQuery = queryOptions({
  queryKey: ["categories", { includeArchived: true }],
  queryFn: () => api.get<Category[]>("/categories", { params: { include_archived: true } }),
});

/**
 * Categories of a type to choose from in a form: an archived one only if it is
 * `currentId`, the one already used by what is being edited.
 */
export function selectableCategories(
  categories: Category[],
  type: CategoryType,
  currentId?: string | null
): Category[] {
  return categories.filter(
    (category) =>
      category.type === type && (!category.is_archived || category.id === currentId)
  );
}

/** Categories to start from, created on request, with names in the language of `t`. */
export function baseCategories(t: Messages): CategoryCreatePayload[] {
  const names = t.categories.baseNames;
  return [
    { name: names.groceries, type: "EXPENSE", color: "#2f7355" },
    { name: names.home, type: "EXPENSE", color: "#8a5a00" },
    { name: names.transport, type: "EXPENSE", color: "#23479a" },
    { name: names.eatingOut, type: "EXPENSE", color: "#b0472a" },
    { name: names.health, type: "EXPENSE", color: "#1f6f78" },
    { name: names.leisure, type: "EXPENSE", color: "#8a4f8f" },
    { name: names.salary, type: "INCOME", color: "#2f7355" },
    { name: names.otherIncome, type: "INCOME", color: "#5b6b2f" },
  ];
}
