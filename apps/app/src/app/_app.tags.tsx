"use client";

import { createFileRoute } from "@tanstack/react-router";
import { PencilIcon, PlusIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BulkAssignFeedsToTagsDialog,
  EditContentCategoryDialog,
} from "~/components/AddContentCategoryDialog";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { useDialogStore } from "~/components/feed/dialogStore";
import { FeedManagementTabs } from "~/components/feed/FeedManagementTabs";
import {
  BulkActionButton,
  BulkDeleteButton,
  ManageBulkBar,
} from "~/components/feed/manage/ManageBulkBar";
import {
  MANAGE_CARD_PREVIEW_LIMIT,
  ManageCard,
  ManageCardBadges,
  ManageCardList,
  useManageCards,
} from "~/components/feed/manage/ManageCard";
import { ManageToolbar } from "~/components/feed/manage/ManageToolbar";
import { sortedNames } from "~/components/feed/manage/useFeedMaps";
import { SelectableManagementRow } from "~/components/feed/SelectableManagementRow";
import { useFeedManagementShortcuts } from "~/components/feed/useManagementShortcuts";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { ControlledResponsiveDialog } from "~/components/ui/responsive-dropdown";
import { useContentCategories } from "~/lib/data/content-categories";
import {
  useDeleteContentCategoryMutation,
  useUpdateContentCategoryMutation,
} from "~/lib/data/content-categories/mutations";
import { useFeedCategories } from "~/lib/data/feed-categories";
import { useFeeds } from "~/lib/data/feeds";
import { useViews } from "~/lib/data/views";
import { UNCATEGORIZED_VIEW_ID } from "~/lib/data/views/constants";
import { useShiftSelect } from "~/lib/hooks/useShiftSelect";
import { useShortcut } from "~/lib/hooks/useShortcut";
import { OfflineMutationBoundary } from "~/components/OfflineMutationBoundary";
import { useCanMutate } from "~/lib/data/offline-mutations";

export const Route = createFileRoute("/_app/tags")({
  component: ManageTagsPage,
});

function ManageTagsPage() {
  return (
    <OfflineMutationBoundary>
      <ManageTagsPageContent />
    </OfflineMutationBoundary>
  );
}

function ManageTagsPageContent() {
  const canMutate = useCanMutate();
  const { contentCategories } = useContentCategories();
  const { feedCategories } = useFeedCategories();
  const { feeds } = useFeeds();
  const { views } = useViews();
  const { launchDialog } = useDialogStore();
  useShortcut("a", (event) => {
    if (!canMutate) return;
    event.preventDefault();
    launchDialog("add-content-category");
  });

  const { mutateAsync: updateContentCategory } =
    useUpdateContentCategoryMutation();
  const { mutateAsync: deleteContentCategory, isPending: isDeletingTag } =
    useDeleteContentCategoryMutation();

  const [selectedTagIds, setSelectedTagIds] = useState<Set<number>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [isScrolled, setIsScrolled] = useState(false);
  const [isAtBottom, setIsAtBottom] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showBulkAssignDialog, setShowBulkAssignDialog] = useState(false);
  const [editingTagId, setEditingTagId] = useState<number | null>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const showCards = useManageCards();

  useEffect(() => {
    if (!headerRef.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsScrolled(!entry?.isIntersecting),
      { threshold: 0 },
    );
    observer.observe(headerRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!bottomRef.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsAtBottom(entry?.isIntersecting ?? false),
      { threshold: 0 },
    );
    observer.observe(bottomRef.current);
    return () => observer.disconnect();
  }, []);

  const feedNamesMap = useMemo(() => {
    const map = new Map<number, string>();
    feeds.forEach((f) => map.set(f.id, f.name));
    return map;
  }, [feeds]);

  const tagFeedsMap = useMemo(() => {
    const map = new Map<number, number[]>();
    feedCategories.forEach((fc) => {
      const existing = map.get(fc.categoryId) ?? [];
      existing.push(fc.feedId);
      map.set(fc.categoryId, existing);
    });
    return map;
  }, [feedCategories]);

  const tagViewsMap = useMemo(() => {
    const map = new Map<number, number[]>();
    views.forEach((v) => {
      if (v.id === UNCATEGORIZED_VIEW_ID) return;
      v.categoryIds.forEach((categoryId) => {
        const existing = map.get(categoryId) ?? [];
        existing.push(v.id);
        map.set(categoryId, existing);
      });
    });
    return map;
  }, [views]);

  const viewNamesMap = useMemo(() => {
    const map = new Map<number, string>();
    views
      .filter((v) => v.id !== UNCATEGORIZED_VIEW_ID)
      .forEach((v) => {
        map.set(v.id, v.name);
      });
    return map;
  }, [views]);

  const filteredTags = useMemo(() => {
    const sorted = [...contentCategories].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    if (!searchQuery.trim()) return sorted;
    const q = searchQuery.toLowerCase();
    const matches = (name: string | undefined) =>
      !!name && name.toLowerCase().includes(q);

    return sorted.filter((c) => {
      if (matches(c.name)) return true;

      const feedIds = tagFeedsMap.get(c.id);
      if (feedIds?.some((id) => matches(feedNamesMap.get(id)))) return true;

      const viewIds = tagViewsMap.get(c.id);
      if (viewIds?.some((id) => matches(viewNamesMap.get(id)))) return true;

      return false;
    });
  }, [
    contentCategories,
    searchQuery,
    tagFeedsMap,
    tagViewsMap,
    feedNamesMap,
    viewNamesMap,
  ]);

  const filteredTagIds = useMemo(
    () => filteredTags.map((t) => t.id),
    [filteredTags],
  );
  const handleTagSelect = useShiftSelect(filteredTagIds, setSelectedTagIds);

  const selectedCount = selectedTagIds.size;
  const allSelected =
    filteredTags.length > 0 && selectedCount === filteredTags.length;

  const selectAll = () =>
    setSelectedTagIds(new Set(filteredTags.map((t) => t.id)));
  const deselectAll = () => setSelectedTagIds(new Set());
  const toggleSelectAll = () => (allSelected ? deselectAll() : selectAll());

  const handleClear = () => {
    const ids = Array.from(selectedTagIds);
    const count = ids.length;
    if (count === 0) return;

    const promises = ids.map((id) => {
      const tag = contentCategories.find((c) => c.id === id);
      if (!tag) return Promise.resolve();
      const currentFeedIds = tagFeedsMap.get(id) ?? [];
      if (currentFeedIds.length === 0) return Promise.resolve();
      return updateContentCategory({
        id,
        name: tag.name,
        feedCategorizations: currentFeedIds.map((feedId) => ({
          feedId,
          selected: false,
        })),
      });
    });

    toast.promise(Promise.all(promises), {
      loading: `Clearing ${count} tag${count > 1 ? "s" : ""}...`,
      success: `Cleared ${count} tag${count > 1 ? "s" : ""}!`,
      error: "Failed to clear tags",
    });
  };

  const handleDelete = async () => {
    if (!canMutate) return;
    const ids = Array.from(selectedTagIds);
    const count = ids.length;
    setShowDeleteDialog(false);
    setSelectedTagIds(new Set());

    toast.promise(Promise.all(ids.map((id) => deleteContentCategory({ id }))), {
      loading: `Deleting ${count} tag${count > 1 ? "s" : ""}...`,
      success: `Deleted ${count} tag${count > 1 ? "s" : ""}!`,
      error: "Failed to delete tags",
    });
  };

  useFeedManagementShortcuts({
    onEscape: deselectAll,
    onSelectAll: toggleSelectAll,
    onEdit: () => setShowBulkAssignDialog(true),
    onClear: handleClear,
    onDelete: () => setShowDeleteDialog(true),
    isDialogOpen:
      showDeleteDialog || showBulkAssignDialog || editingTagId !== null,
    hasSelection: selectedCount > 0,
  });

  if (contentCategories.length === 0) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="flex items-center justify-between">
          <FeedManagementTabs value="tags" />
          <Button
            variant="outline"
            size="icon"
            onClick={() => launchDialog("add-content-category")}
          >
            <PlusIcon size={16} />
          </Button>
        </div>
        <p className="text-muted-foreground mt-8 text-center">
          No tags yet. Create one to get started.
        </p>
        <EditContentCategoryDialog
          selectedContentCategoryId={editingTagId}
          onClose={() => setEditingTagId(null)}
        />
      </div>
    );
  }

  const tagItems = filteredTags.map((tag) => {
    const isSelected = selectedTagIds.has(tag.id);
    const feedIds = tagFeedsMap.get(tag.id) ?? [];
    const editButton = (
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Edit ${tag.name}`}
        onClick={(event) => {
          event.stopPropagation();
          setEditingTagId(tag.id);
        }}
      >
        <PencilIcon size={16} />
      </Button>
    );

    if (showCards) {
      return (
        <ManageCard
          key={tag.id}
          title={tag.name}
          selectionLabel={`Select tag ${tag.name}`}
          selected={isSelected}
          action={editButton}
          onSelect={(event) => handleTagSelect(tag.id, event)}
        >
          <ManageCardBadges
            label="Feeds"
            names={sortedNames(feedIds, feedNamesMap)}
            variant="secondary"
            limit={MANAGE_CARD_PREVIEW_LIMIT}
          />
        </ManageCard>
      );
    }

    return (
      <SelectableManagementRow
        key={tag.id}
        title={tag.name}
        selectionLabel={`Select tag ${tag.name}`}
        selected={isSelected}
        onSelect={(event) => handleTagSelect(tag.id, event)}
        leading={
          <Checkbox
            id={`tag-${tag.id}`}
            aria-label={`Select tag ${tag.name}`}
            checked={isSelected}
            onCheckedChange={() => handleTagSelect(tag.id)}
            onClick={(e) => e.stopPropagation()}
          />
        }
        details={
          <div className="flex flex-wrap items-center gap-3">
            {feedIds.length === 1 ? (
              <Badge variant="secondary">
                {feedNamesMap.get(feedIds[0]!) ?? "1 Feed"}
              </Badge>
            ) : feedIds.length > 1 ? (
              <Badge variant="secondary">{feedIds.length} Feeds</Badge>
            ) : null}
          </div>
        }
        action={editButton}
      />
    );
  });

  return (
    <div>
      <div ref={headerRef} className="mx-auto max-w-3xl px-6 pt-6">
        <div className="flex items-center justify-between">
          <FeedManagementTabs value="tags" />
          <ButtonWithShortcut
            variant="outline"
            size="icon"
            onClick={() => launchDialog("add-content-category")}
            shortcut="a"
          >
            <PlusIcon size={16} />
          </ButtonWithShortcut>
        </div>
      </div>

      <ManageToolbar
        placeholder="Search tags..."
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        isScrolled={isScrolled}
        allSelected={allSelected}
        hasSelection={selectedCount > 0}
        onSelectAll={selectAll}
        onDeselectAll={deselectAll}
      />

      <div className="mx-auto max-w-3xl px-6">
        {showCards ? (
          <ManageCardList>{tagItems}</ManageCardList>
        ) : (
          <div className="-mx-3">{tagItems}</div>
        )}
        {filteredTags.length === 0 && searchQuery && (
          <p className="text-muted-foreground py-8 text-center">
            No tags match &quot;{searchQuery}&quot;
          </p>
        )}
        <div ref={bottomRef} />
      </div>

      {selectedCount > 0 && (
        <ManageBulkBar
          selectedCount={selectedCount}
          isAtBottom={isAtBottom}
          onDeselectAll={deselectAll}
          leading={
            <BulkActionButton
              variant="outline"
              onClick={() => setShowBulkAssignDialog(true)}
              shortcut="e"
            >
              Assign Feeds
            </BulkActionButton>
          }
          trailing={
            <>
              <BulkActionButton
                variant="outline"
                onClick={handleClear}
                shortcut="c"
              >
                Clear
              </BulkActionButton>
              <BulkDeleteButton
                selectedCount={selectedCount}
                onClick={() => setShowDeleteDialog(true)}
                disabled={isDeletingTag}
              />
            </>
          }
        />
      )}

      <ControlledResponsiveDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        title="Delete Tags"
        description={`Are you sure you want to delete ${selectedCount} tag${selectedCount > 1 ? "s" : ""}? This action cannot be undone.`}
      >
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="flex-1"
            onClick={() => setShowDeleteDialog(false)}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            className="flex-1"
            onClick={handleDelete}
            disabled={!canMutate || isDeletingTag}
          >
            {isDeletingTag ? "Deleting..." : "Delete"}
          </Button>
        </div>
      </ControlledResponsiveDialog>

      <BulkAssignFeedsToTagsDialog
        selectedTagIds={Array.from(selectedTagIds)}
        open={showBulkAssignDialog}
        onOpenChange={setShowBulkAssignDialog}
      />

      <EditContentCategoryDialog
        selectedContentCategoryId={editingTagId}
        onClose={() => setEditingTagId(null)}
      />
    </div>
  );
}
