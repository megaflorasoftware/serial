"use client";

import { createFileRoute, Link } from "@tanstack/react-router";
import { ItemGroup } from "@serial/ui";
import { ImportIcon, PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { useDialogStore } from "~/components/feed/dialogStore";
import { FeedListItem, FeedMedia } from "~/components/feed/FeedListItem";
import { FeedManagementTabs } from "~/components/feed/FeedManagementTabs";
import { useFeedManagementShortcuts } from "~/components/feed/useManagementShortcuts";
import { ActiveFeedLimitStatus } from "~/components/feed/manage/ActiveFeedLimitStatus";
import {
  FeedActiveSwitch,
  FeedRowBadges,
} from "~/components/feed/manage/FeedRowControls";
import {
  BulkActionButton,
  BulkDeleteButton,
  ManageBulkBar,
} from "~/components/feed/manage/ManageBulkBar";
import {
  ManageCard,
  ManageCardBadges,
  ManageCardList,
  useManageCards,
} from "~/components/feed/manage/ManageCard";
import {
  DeleteFeedsDialog,
  EditFeedsDialog,
} from "~/components/feed/manage/ManageFeedsDialogs";
import { ManageToolbar } from "~/components/feed/manage/ManageToolbar";
import { useBulkFeedEditing } from "~/components/feed/manage/useBulkFeedEditing";
import {
  filterFeeds,
  sortedNames,
  sortIdsByName,
  useFeedMaps,
} from "~/components/feed/manage/useFeedMaps";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { useFeeds } from "~/lib/data/feeds";
import { useSetFeedActiveMutation } from "~/lib/data/feeds/mutations";
import { useSubscription } from "~/lib/data/subscription";
import { useScrollEdgeState } from "~/lib/hooks/useScrollEdgeState";
import { useShiftSelect } from "~/lib/hooks/useShiftSelect";
import { OfflineMutationBoundary } from "~/components/OfflineMutationBoundary";
import { useCanMutate } from "~/lib/data/offline-mutations";

export const Route = createFileRoute("/_app/feeds")({
  component: ManageFeedsPage,
});

function ManageFeedsPage() {
  return (
    <OfflineMutationBoundary>
      <ManageFeedsPageContent />
    </OfflineMutationBoundary>
  );
}

function ManageFeedsPageContent() {
  const canMutate = useCanMutate();
  const { feeds } = useFeeds();
  const { launchDialog } = useDialogStore();
  const { billingEnabled, activeFeeds, maxActiveFeeds, planName } =
    useSubscription();
  const { mutate: setFeedActive, isPending: isTogglingActive } =
    useSetFeedActiveMutation();

  const [selectedFeedIds, setSelectedFeedIds] = useState<Set<number>>(
    new Set(),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const { headerRef, bottomRef, isScrolled, isAtBottom } = useScrollEdgeState();
  const showCards = useManageCards();

  const {
    feedCategoriesMap,
    feedViewsMap,
    categoryNamesMap,
    viewNamesMap,
    customViewOptions,
  } = useFeedMaps();

  const filteredFeeds = useMemo(
    () =>
      filterFeeds(feeds, searchQuery, {
        feedCategoriesMap,
        feedViewsMap,
        categoryNamesMap,
        viewNamesMap,
      }),
    [
      feeds,
      searchQuery,
      feedCategoriesMap,
      feedViewsMap,
      categoryNamesMap,
      viewNamesMap,
    ],
  );

  const filteredFeedIds = useMemo(
    () => filteredFeeds.map((f) => f.id),
    [filteredFeeds],
  );
  const handleFeedSelect = useShiftSelect(filteredFeedIds, setSelectedFeedIds);

  const selectedCount = selectedFeedIds.size;
  const allSelected =
    filteredFeeds.length > 0 && selectedCount === filteredFeeds.length;

  const selectAll = () => {
    setSelectedFeedIds(new Set(filteredFeeds.map((f) => f.id)));
  };

  const deselectAll = () => {
    setSelectedFeedIds(new Set());
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      deselectAll();
    } else {
      selectAll();
    }
  };

  const {
    showDeleteDialog,
    setShowDeleteDialog,
    showEditDialog,
    setShowEditDialog,
    selectedCategoryIds,
    setSelectedCategoryIds,
    selectedViewIds,
    setSelectedViewIds,
    bulkActiveState,
    setBulkActiveState,
    isDeletingFeeds,
    isSavingEdit,
    isClearing,
    isRevalidating,
    handleDelete,
    openEditDialog,
    handleClear,
    handleRevalidate,
    handleEditSave,
  } = useBulkFeedEditing({
    canMutate,
    feeds,
    selectedFeedIds,
    setSelectedFeedIds,
    feedCategoriesMap,
    feedViewsMap,
    activeFeeds,
    maxActiveFeeds,
    launchDialog,
  });

  useFeedManagementShortcuts({
    onEscape: deselectAll,
    onSelectAll: toggleSelectAll,
    onEdit: openEditDialog,
    onClear: handleClear,
    onDelete: () => setShowDeleteDialog(true),
    onRevalidate: handleRevalidate,
    isDialogOpen: showDeleteDialog || showEditDialog,
    hasSelection: selectedCount > 0,
  });

  if (!feeds.length) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="flex items-center justify-between">
          <FeedManagementTabs value="feeds" />
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon md:default" asChild>
              <Link to="/import" aria-label="Bulk Import">
                <ImportIcon size={16} />
                <span className="hidden md:block">Bulk Import</span>
              </Link>
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => launchDialog("add-feed")}
            >
              <PlusIcon size={16} />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const feedItems = filteredFeeds.map((feed) => {
    const isSelected = selectedFeedIds.has(feed.id);
    const feedCategoryIds = sortIdsByName(
      feedCategoriesMap.get(feed.id) ?? [],
      categoryNamesMap,
    );
    const feedViewIds = sortIdsByName(
      feedViewsMap.get(feed.id) ?? [],
      viewNamesMap,
    );
    const activeSwitch = (
      <FeedActiveSwitch
        feed={feed}
        isTogglingActive={isTogglingActive}
        setFeedActive={setFeedActive}
        activeFeeds={activeFeeds}
        maxActiveFeeds={maxActiveFeeds}
      />
    );

    if (showCards) {
      return (
        <ManageCard
          key={feed.id}
          title={feed.name}
          selectionLabel={feed.name}
          selected={isSelected}
          inactive={!feed.isActive}
          media={
            <FeedMedia
              imageUrl={feed.imageUrl}
              title={feed.name}
              platform={feed.platform}
            />
          }
          action={activeSwitch}
          onSelect={(e) => handleFeedSelect(feed.id, e)}
        >
          <ManageCardBadges
            label="Tags"
            names={sortedNames(feedCategoryIds, categoryNamesMap)}
            variant="outline"
          />
          <ManageCardBadges
            label="Views"
            names={sortedNames(feedViewIds, viewNamesMap)}
            variant="secondary"
          />
        </ManageCard>
      );
    }

    return (
      <FeedListItem
        key={feed.id}
        title={feed.name}
        platform={feed.platform}
        imageUrl={feed.imageUrl}
        interactive
        inactive={!feed.isActive}
        onClick={(e) => handleFeedSelect(feed.id, e)}
        leading={
          <Checkbox
            id={`feed-${feed.id}`}
            checked={isSelected}
            onCheckedChange={() => handleFeedSelect(feed.id)}
            onClick={(e) => e.stopPropagation()}
          />
        }
        details={
          <>
            <FeedRowBadges
              ids={feedCategoryIds}
              namesMap={categoryNamesMap}
              variant="outline"
              keyPrefix="cat"
            />
            <FeedRowBadges
              ids={feedViewIds}
              namesMap={viewNamesMap}
              variant="secondary"
              keyPrefix="view"
            />
          </>
        }
        actions={activeSwitch}
      />
    );
  });

  return (
    <div>
      <div ref={headerRef} className="mx-auto max-w-3xl px-6 pt-6">
        <div className="flex items-center justify-between">
          <div>
            <FeedManagementTabs value="feeds" />
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon md:default" asChild>
              <Link to="/import" aria-label="Bulk Import">
                <ImportIcon size={16} />
                <span className="hidden md:block">Bulk Import</span>
              </Link>
            </Button>
            <ButtonWithShortcut
              variant="outline"
              size="icon"
              onClick={() => launchDialog("add-feed")}
              shortcut="a"
            >
              <PlusIcon size={16} />
            </ButtonWithShortcut>
          </div>
        </div>
        <ActiveFeedLimitStatus
          billingEnabled={billingEnabled}
          activeFeeds={activeFeeds}
          maxActiveFeeds={maxActiveFeeds}
          planName={planName}
          launchDialog={launchDialog}
        />
      </div>

      <ManageToolbar
        placeholder="Search feeds..."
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
          <ManageCardList>{feedItems}</ManageCardList>
        ) : (
          <ItemGroup className="-mx-3 gap-0">{feedItems}</ItemGroup>
        )}
        {filteredFeeds.length === 0 && searchQuery && (
          <p className="text-muted-foreground py-8 text-center">
            No feeds match &quot;{searchQuery}&quot;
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
            <>
              <BulkActionButton
                variant="outline"
                onClick={openEditDialog}
                disabled={isSavingEdit}
                shortcut="e"
              >
                Edit
              </BulkActionButton>
              <BulkActionButton
                variant="outline"
                onClick={handleRevalidate}
                disabled={isRevalidating}
                shortcut="r"
              >
                Revalidate
              </BulkActionButton>
            </>
          }
          trailing={
            <>
              <BulkActionButton
                variant="outline"
                onClick={handleClear}
                disabled={isClearing}
                shortcut="c"
              >
                Clear
              </BulkActionButton>
              <BulkDeleteButton
                selectedCount={selectedCount}
                onClick={() => setShowDeleteDialog(true)}
                disabled={isDeletingFeeds}
              />
            </>
          }
        />
      )}

      <DeleteFeedsDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        selectedCount={selectedCount}
        canMutate={canMutate}
        isDeletingFeeds={isDeletingFeeds}
        onDelete={handleDelete}
      />

      <EditFeedsDialog
        open={showEditDialog}
        onOpenChange={setShowEditDialog}
        selectedCount={selectedCount}
        bulkActiveState={bulkActiveState}
        setBulkActiveState={setBulkActiveState}
        canMutate={canMutate}
        isSaving={isSavingEdit}
        onSave={handleEditSave}
        customViewOptions={customViewOptions}
        selectedViewIds={selectedViewIds}
        setSelectedViewIds={setSelectedViewIds}
        selectedCategoryIds={selectedCategoryIds}
        setSelectedCategoryIds={setSelectedCategoryIds}
      />
    </div>
  );
}
