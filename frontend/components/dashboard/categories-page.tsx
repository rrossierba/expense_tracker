"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, CircleDollarSign, Hash, Plus, Tags, Trash2 } from "lucide-react";
import { api } from "../../lib/api-client";
import { DEFAULT_COLOR } from "../../lib/colors";
import type {
  Category,
  CategoryCreatePayload,
  CategoryType,
  Tag,
  TagCreatePayload,
} from "../../types/category";
import { useI18n } from "../providers/i18n-provider";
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

/** Management of the user's categories and tags. */
export default function CategoriesPage() {
  const queryClient = useQueryClient();
  const { t, errorMessage } = useI18n();
  const { confirm, confirmDialog } = useConfirm();
  const [categoryModal, setCategoryModal] = useState(false);
  const [tagModal, setTagModal] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [categoryType, setCategoryType] = useState<CategoryType>("EXPENSE");
  const [categoryColor, setCategoryColor] = useState(DEFAULT_COLOR);
  const [tagName, setTagName] = useState("");
  const [tagColor, setTagColor] = useState("#6366f1");

  const categoriesQuery = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories"),
  });
  const tagsQuery = useQuery<Tag[]>({
    queryKey: ["tags"],
    queryFn: () => api.get<Tag[]>("/tags"),
  });

  const createCategory = useMutation({
    mutationFn: (payload: CategoryCreatePayload) =>
      api.post<Category>("/categories", payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      setCategoryModal(false);
      setCategoryName("");
    },
  });
  const archiveCategory = useMutation({
    mutationFn: (id: string) => api.delete<Category>(`/categories/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["categories"] }),
  });
  const createTag = useMutation({
    mutationFn: (payload: TagCreatePayload) => api.post<Tag>("/tags", payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tags"] });
      setTagModal(false);
      setTagName("");
    },
  });
  const deleteTag = useMutation({
    mutationFn: (id: string) => api.delete(`/tags/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["tags"] }),
  });

  const openCategoryForm = () => {
    setCategoryName("");
    setCategoryType("EXPENSE");
    setCategoryColor(DEFAULT_COLOR);
    setCategoryModal(true);
  };
  const openTagForm = () => {
    setTagName("");
    setTagColor("#6366f1");
    setTagModal(true);
  };

  const submitCategory = (event: FormEvent) => {
    event.preventDefault();
    createCategory.mutate({
      name: categoryName.trim(),
      type: categoryType,
      color: categoryColor,
    });
  };
  const submitTag = (event: FormEvent) => {
    event.preventDefault();
    createTag.mutate({ name: tagName.trim(), color: tagColor });
  };

  const askArchiveCategory = (category: Category) =>
    confirm({
      title: t.categories.archiveTitle,
      message: t.categories.archiveMessage(category.name),
      confirmLabel: t.categories.archiveConfirm,
      danger: true,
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
            <button className={primaryButtonClass} onClick={openCategoryForm}>
              <Plus className="h-4 w-4" /> {t.categories.addCategory}
            </button>
          </div>
          {categoriesQuery.isLoading ? (
            <LoadingState />
          ) : categoriesQuery.isError ? (
            <ErrorState message={errorMessage(categoriesQuery.error)} />
          ) : !categoriesQuery.data?.length ? (
            <EmptyState icon={CircleDollarSign} title={t.categories.emptyTitle} description={t.categories.emptyDescription} />
          ) : (
            <ul className="grid gap-x-10 border-t border-line sm:grid-cols-2">
              {categoriesQuery.data.map((category) => (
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
                    <button
                      type="button"
                      aria-label={t.categories.archiveNamed(category.name)}
                      title={t.categories.archive}
                      onClick={() => askArchiveCategory(category)}
                      className="flex h-11 w-11 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <div className="mb-4 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">{t.categories.tags}</h2>
              <p className="mt-1 text-[15px] text-muted">{t.categories.tagsHint}</p>
            </div>
            <button className={secondaryButtonClass} onClick={openTagForm}>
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
                  <button
                    type="button"
                    aria-label={t.categories.deleteTagNamed(tag.name)}
                    onClick={() => askDeleteTag(tag)}
                    className="flex h-11 w-10 items-center justify-center rounded-md text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      <Modal open={categoryModal} onClose={() => setCategoryModal(false)} title={t.categories.newCategory}>
        <form className="space-y-5" onSubmit={submitCategory}>
          <Field label={t.common.name} htmlFor="category-name">
            <TextInput id="category-name" required value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder={t.categories.namePlaceholder} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.common.type} htmlFor="category-type">
              <SelectInput id="category-type" value={categoryType} onChange={(event) => setCategoryType(event.target.value as CategoryType)}>
                <option value="EXPENSE">{t.transactionTypes.EXPENSE}</option>
                <option value="INCOME">{t.transactionTypes.INCOME}</option>
              </SelectInput>
            </Field>
            <Field label={t.common.color} htmlFor="category-color">
              <TextInput id="category-color" type="color" value={categoryColor} onChange={(event) => setCategoryColor(event.target.value)} className="h-[42px] p-1.5" />
            </Field>
          </div>
          <FormError message={createCategory.isError ? errorMessage(createCategory.error) : null} />
          <div className="flex justify-end gap-3">
            <button type="button" className={secondaryButtonClass} onClick={() => setCategoryModal(false)}>{t.common.cancel}</button>
            <button type="submit" className={primaryButtonClass} disabled={createCategory.isPending}>{t.categories.create}</button>
          </div>
        </form>
      </Modal>

      <Modal open={tagModal} onClose={() => setTagModal(false)} title={t.categories.newTag}>
        <form className="space-y-5" onSubmit={submitTag}>
          <Field label={t.common.name} htmlFor="tag-name">
            <TextInput id="tag-name" required value={tagName} onChange={(event) => setTagName(event.target.value)} placeholder={t.categories.tagPlaceholder} />
          </Field>
          <Field label={t.common.color} htmlFor="tag-color">
            <TextInput id="tag-color" type="color" value={tagColor} onChange={(event) => setTagColor(event.target.value)} className="h-[42px] p-1.5" />
          </Field>
          <FormError message={createTag.isError ? errorMessage(createTag.error) : null} />
          <div className="flex justify-end gap-3">
            <button type="button" className={secondaryButtonClass} onClick={() => setTagModal(false)}>{t.common.cancel}</button>
            <button type="submit" className={primaryButtonClass} disabled={createTag.isPending}>{t.categories.createTag}</button>
          </div>
        </form>
      </Modal>

      {confirmDialog}
    </div>
  );
}
