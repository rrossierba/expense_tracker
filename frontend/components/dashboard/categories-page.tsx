"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  CircleDollarSign,
  Hash,
  Pencil,
  Plus,
  Tags,
  Trash2,
} from "lucide-react";
import { api } from "../../lib/api-client";
import { allCategoriesQuery, baseCategories } from "../../lib/categories";
import { DEFAULT_COLOR } from "../../lib/colors";
import type {
  Category,
  CategoryCreatePayload,
  CategoryType,
  CategoryUpdatePayload,
  Tag,
  TagCreatePayload,
  TagUpdatePayload,
} from "../../types/category";
import { useI18n } from "../providers/i18n-provider";
import { useNotify } from "../providers/notice-provider";
import { PageHeader } from "../shared/page-header";
import { Modal } from "../shared/modal";
import { useConfirm } from "../shared/use-confirm";
import { EmptyState, ErrorState, LoadingState } from "../shared/async-state";
import {
  Field,
  FormError,
  SelectInput,
  TextInput,
  primaryButtonClass,
  secondaryButtonClass,
} from "../shared/form-controls";

const DEFAULT_TAG_COLOR = "#6366f1";

/** The user's categories, to add, edit, archive and restore, and their tags, to
 * add, edit and delete. */
export default function CategoriesPage() {
  const queryClient = useQueryClient();
  const { t, errorMessage } = useI18n();
  const { confirm, confirmDialog } = useConfirm();
  const notify = useNotify();
  const [categoryModal, setCategoryModal] = useState(false);
  // Category in the form, or null for a new one
  const [editing, setEditing] = useState<Category | null>(null);
  const [tagModal, setTagModal] = useState(false);
  // Tag in the form, or null for a new one
  const [editingTag, setEditingTag] = useState<Tag | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [categoryType, setCategoryType] = useState<CategoryType>("EXPENSE");
  const [categoryColor, setCategoryColor] = useState(DEFAULT_COLOR);
  const [tagName, setTagName] = useState("");
  const [tagColor, setTagColor] = useState(DEFAULT_TAG_COLOR);

  const categoriesQuery = useQuery(allCategoriesQuery);
  const categories = categoriesQuery.data?.filter((category) => !category.is_archived) ?? [];
  const archived = categoriesQuery.data?.filter((category) => category.is_archived) ?? [];
  const tagsQuery = useQuery<Tag[]>({
    queryKey: ["tags"],
    queryFn: () => api.get<Tag[]>("/tags"),
  });

  const refreshCategories = () => queryClient.invalidateQueries({ queryKey: ["categories"] });
  const closeCategoryForm = async () => {
    await refreshCategories();
    setCategoryModal(false);
    notify(t.notices.categorySaved);
  };
  const createCategory = useMutation({
    mutationFn: (payload: CategoryCreatePayload) =>
      api.post<Category>("/categories", payload),
    onSuccess: closeCategoryForm,
  });
  const updateCategory = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: CategoryUpdatePayload }) =>
      api.patch<Category>(`/categories/${id}`, changes),
    onSuccess: closeCategoryForm,
  });
  const saveCategory = editing ? updateCategory : createCategory;
  const createBase = useMutation({
    // A second click waits for the first, then finds nothing left to create
    scope: { id: "base-categories" },
    mutationFn: async () => {
      // Only the missing ones: an earlier attempt may have stopped halfway
      const existing = await queryClient.fetchQuery({ ...allCategoriesQuery, staleTime: 0 });
      const names = new Set(existing.map((category) => category.name));
      for (const category of baseCategories(t)) {
        if (!names.has(category.name)) await api.post<Category>("/categories", category);
      }
    },
    onSuccess: () => notify(t.notices.categoriesCreated),
    onSettled: refreshCategories,
  });
  const restoreCategory = useMutation({
    mutationFn: (id: string) => api.patch<Category>(`/categories/${id}`, { is_archived: false }),
    onSuccess: async () => {
      await refreshCategories();
      notify(t.notices.categoryRestored);
    },
  });
  const archiveCategory = useMutation({
    mutationFn: (id: string) => api.delete<Category>(`/categories/${id}`),
    onSuccess: async () => {
      await refreshCategories();
      notify(t.notices.categoryArchived);
    },
  });
  // The lists of transactions show their tags
  const refreshTags = () =>
    Promise.all(
      [["tags"], ["transactions"], ["recent-transactions"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey })
      )
    );
  const closeTagForm = async () => {
    await refreshTags();
    setTagModal(false);
    notify(t.notices.tagSaved);
  };
  const createTag = useMutation({
    mutationFn: (payload: TagCreatePayload) => api.post<Tag>("/tags", payload),
    onSuccess: closeTagForm,
  });
  const updateTag = useMutation({
    mutationFn: ({ id, changes }: { id: string; changes: TagUpdatePayload }) =>
      api.patch<Tag>(`/tags/${id}`, changes),
    onSuccess: closeTagForm,
  });
  const saveTag = editingTag ? updateTag : createTag;
  const deleteTag = useMutation({
    mutationFn: (id: string) => api.delete(`/tags/${id}`),
    onSuccess: async () => {
      await refreshTags();
      notify(t.notices.tagDeleted);
    },
  });

  const openCategoryForm = (category: Category | null) => {
    setEditing(category);
    setCategoryName(category?.name ?? "");
    setCategoryType(category?.type ?? "EXPENSE");
    setCategoryColor(category?.color ?? DEFAULT_COLOR);
    createCategory.reset();
    updateCategory.reset();
    setCategoryModal(true);
  };
  const openTagForm = (tag: Tag | null) => {
    setEditingTag(tag);
    setTagName(tag?.name ?? "");
    setTagColor(tag?.color ?? DEFAULT_TAG_COLOR);
    createTag.reset();
    updateTag.reset();
    setTagModal(true);
  };

  const submitCategory = (event: FormEvent) => {
    event.preventDefault();
    if (editing) {
      const changes = { name: categoryName.trim(), color: categoryColor };
      updateCategory.mutate({ id: editing.id, changes });
      return;
    }
    createCategory.mutate({
      name: categoryName.trim(),
      type: categoryType,
      color: categoryColor,
    });
  };
  const submitTag = (event: FormEvent) => {
    event.preventDefault();
    const values = { name: tagName.trim(), color: tagColor };
    if (editingTag) updateTag.mutate({ id: editingTag.id, changes: values });
    else createTag.mutate(values);
  };

  const askArchiveCategory = (category: Category) =>
    confirm({
      title: t.categories.archiveTitle,
      message: t.categories.archiveMessage(category.name),
      confirmLabel: t.categories.archiveConfirm,
      onConfirm: () => archiveCategory.mutateAsync(category.id),
    });
  const askDeleteTag = (tag: Tag) =>
    confirm({
      title: t.categories.deleteTagTitle,
      message: t.categories.deleteTagMessage(tag.name),
      confirmLabel: t.categories.deleteTagConfirm,
      danger: true,
      onConfirm: () => deleteTag.mutateAsync(tag.id),
    });

  const baseButton = (
    <button
      type="button"
      className={secondaryButtonClass}
      disabled={createBase.isPending}
      onClick={() => createBase.mutate()}
    >
      {createBase.isPending ? t.common.saving : t.categories.createBase}
    </button>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title={t.categories.title}
        description={t.categories.description}
      />

      <div className="grid gap-x-14 gap-y-11 xl:grid-cols-[1.7fr_1fr]">
        <section>
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">{t.categories.categories}</h2>
              <p className="mt-1 text-[15px] text-muted">{t.categories.categoriesHint}</p>
            </div>
            <button className={primaryButtonClass} onClick={() => openCategoryForm(null)}>
              <Plus className="h-4 w-4" /> {t.categories.addCategory}
            </button>
          </div>
          {createBase.isError && (
            <div className="mb-4 space-y-3">
              <FormError message={errorMessage(createBase.error)} />
              {categories.length > 0 && baseButton}
            </div>
          )}
          {categoriesQuery.isLoading ? (
            <LoadingState />
          ) : categoriesQuery.isError ? (
            <ErrorState message={errorMessage(categoriesQuery.error)} />
          ) : !categories.length ? (
            <EmptyState
              icon={CircleDollarSign}
              title={t.categories.emptyTitle}
              description={t.categories.emptyDescription}
            >
              {!archived.length && baseButton}
            </EmptyState>
          ) : (
            <ul className="grid gap-x-10 border-t border-line sm:grid-cols-2">
              {categories.map((category) => (
                <li
                  key={category.id}
                  className="flex min-h-15 items-center gap-3 border-b border-line py-2"
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-xs"
                    style={{ backgroundColor: category.color || "var(--control)" }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold wrap-anywhere">{category.name}</p>
                    <p className="text-sm text-muted">
                      {t.transactionTypes[category.type]} ·{" "}
                      {category.user_id === null ? t.categories.system : t.categories.personal}
                    </p>
                  </div>
                  {category.user_id !== null && (
                    <span className="flex">
                      <button
                        type="button"
                        aria-label={t.categories.editNamed(category.name)}
                        title={t.categories.edit}
                        onClick={() => openCategoryForm(category)}
                        className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel hover:text-ink"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t.categories.archiveNamed(category.name)}
                        title={t.categories.archive}
                        onClick={() => askArchiveCategory(category)}
                        className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel hover:text-ink"
                      >
                        <Archive className="h-4 w-4" />
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {archived.length > 0 && (
            <div className="mt-8">
              <h3 className="text-xl font-bold">{t.categories.archivedTitle}</h3>
              <p className="mt-1 text-[15px] text-muted">{t.categories.archivedHint}</p>
              <div className="mt-3">
                <FormError
                  message={restoreCategory.isError ? errorMessage(restoreCategory.error) : null}
                />
              </div>
              <ul className="mt-3 divide-y divide-line border-y border-line">
                {archived.map((category) => (
                  <li key={category.id} className="flex items-center justify-between gap-4 py-2">
                    <span className="min-w-0 wrap-anywhere">
                      <span className="font-semibold">{category.name}</span>
                      <span className="block text-sm text-muted">
                        {t.transactionTypes[category.type]}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={t.common.restoreNamed(category.name)}
                      disabled={restoreCategory.isPending}
                      onClick={() => restoreCategory.mutate(category.id)}
                      className={secondaryButtonClass}
                    >
                      <ArchiveRestore className="h-4 w-4" /> {t.common.restore}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">{t.categories.tags}</h2>
              <p className="mt-1 text-[15px] text-muted">{t.categories.tagsHint}</p>
            </div>
            <button className={secondaryButtonClass} onClick={() => openTagForm(null)}>
              <Plus className="h-4 w-4" /> {t.categories.addTag}
            </button>
          </div>
          {tagsQuery.isLoading ? (
            <LoadingState />
          ) : tagsQuery.isError ? (
            <ErrorState message={errorMessage(tagsQuery.error)} />
          ) : !tagsQuery.data?.length ? (
            <EmptyState icon={Tags} title={t.categories.noTagsTitle} description={t.categories.noTagsDescription} />
          ) : (
            <div className="flex flex-wrap gap-2">
              {tagsQuery.data.map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-2 rounded-md bg-panel pl-3 text-[15px] font-medium"
                >
                  <Hash className="h-3.5 w-3.5" style={{ color: tag.color || "var(--muted)" }} />
                  {tag.name}
                  <span className="flex">
                    <button
                      type="button"
                      aria-label={t.categories.editTagNamed(tag.name)}
                      title={t.categories.edit}
                      onClick={() => openTagForm(tag)}
                      className="flex h-11 w-10 items-center justify-center rounded-md text-muted transition-colors hover:text-ink"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={t.categories.deleteTagNamed(tag.name)}
                      title={t.categories.deleteTagConfirm}
                      onClick={() => askDeleteTag(tag)}
                      className="flex h-11 w-10 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal open={categoryModal} onClose={() => setCategoryModal(false)} title={editing ? t.categories.editTitle : t.categories.newCategory}>
        <form className="space-y-5" onSubmit={submitCategory}>
          <Field label={t.common.name} htmlFor="category-name">
            <TextInput id="category-name" required maxLength={100} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder={t.categories.namePlaceholder} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t.common.type}
              htmlFor="category-type"
              hint={editing ? t.categories.typeHint : undefined}
            >
              <SelectInput id="category-type" disabled={!!editing} value={categoryType} onChange={(event) => setCategoryType(event.target.value as CategoryType)}>
                <option value="EXPENSE">{t.transactionTypes.EXPENSE}</option>
                <option value="INCOME">{t.transactionTypes.INCOME}</option>
              </SelectInput>
            </Field>
            <Field label={t.common.color} htmlFor="category-color">
              <TextInput id="category-color" type="color" value={categoryColor} onChange={(event) => setCategoryColor(event.target.value)} className="h-[42px] p-1.5" />
            </Field>
          </div>
          <FormError message={saveCategory.isError ? errorMessage(saveCategory.error) : null} />
          <div className="flex justify-end gap-3">
            <button type="button" className={secondaryButtonClass} onClick={() => setCategoryModal(false)}>{t.common.cancel}</button>
            <button type="submit" className={primaryButtonClass} disabled={saveCategory.isPending}>{editing ? t.common.save : t.categories.create}</button>
          </div>
        </form>
      </Modal>

      <Modal open={tagModal} onClose={() => setTagModal(false)} title={editingTag ? t.categories.editTag : t.categories.newTag}>
        <form className="space-y-5" onSubmit={submitTag}>
          <Field label={t.common.name} htmlFor="tag-name">
            <TextInput id="tag-name" required maxLength={50} value={tagName} onChange={(event) => setTagName(event.target.value)} placeholder={t.categories.tagPlaceholder} />
          </Field>
          <Field label={t.common.color} htmlFor="tag-color">
            <TextInput id="tag-color" type="color" value={tagColor} onChange={(event) => setTagColor(event.target.value)} className="h-[42px] p-1.5" />
          </Field>
          <FormError message={saveTag.isError ? errorMessage(saveTag.error) : null} />
          <div className="flex justify-end gap-3">
            <button type="button" className={secondaryButtonClass} onClick={() => setTagModal(false)}>{t.common.cancel}</button>
            <button type="submit" className={primaryButtonClass} disabled={saveTag.isPending}>{editingTag ? t.common.save : t.categories.createTag}</button>
          </div>
        </form>
      </Modal>

      {confirmDialog}
    </div>
  );
}
