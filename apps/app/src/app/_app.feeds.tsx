"use client";

import { createFileRoute, Link } from "@tanstack/react-router";
import { ItemGroup } from "@serial/ui";
import { ImportIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { ButtonWithShortcut } from "~/components/ButtonWithShortcut";
import { useDialogStore } from "~/components/feed/dialogStore";
import { FeedListItem } from "~/components/feed/FeedListItem";
import { FeedManagementTabs } from "~/components/feed/FeedManagementTabs";
import { useFeedManagementShortcuts } from "~/components/feed/useManagementShortcuts";
import { ActiveFeedLimitStatus } from "~/components/feed/manage/ActiveFeedLimitStatus";
import {
  FeedActiveSwitch,
  FeedRowBadges,
} from "~/components/feed/manage/FeedRowControls";
import {
  DeleteFeedsDialog,
  EditFeedsDialog,
} from "~/components/feed/manage/ManageFeedsDialogs";
import {
  ManagementDetailsSection,
  ManagementDetailsSheet,
  useManagementRowDetails,
} from "~/components/feed/manage/ManagementDetailsSheet";
import {
  ManagementBulkActions,
  ManagementBulkBar,
  ManagementToolbar,
} from "~/components/feed/manage/ManagementListChrome";
import {
  ManagementRowSummary,
  ManagementSelectionCheckbox,
} from "~/components/feed/manage/ManagementRowControls";
import { summarizeCounts } from "~/components/feed/manage/summarizeCounts";
import { useBulkFeedEditing } from "~/components/feed/manage/useBulkFeedEditing";
import {
  filterFeeds,
  sortIdsByName,
  useFeedMaps,
} from "~/components/feed/manage/useFeedMaps";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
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
  const {
    detailsItem: detailsFeed,
    isDetailsOpen,
    closeDetails,
    pressRow,
  } = useManagementRowDetails(feeds, handleFeedSelect);
  const getFeedAttachments = (feedId: number) => {
    const categoryIds = sortIdsByName(
      feedCategoriesMap.get(feedId) ?? [],
      categoryNamesMap,
    );
    const viewIds = sortIdsByName(feedViewsMap.get(feedId) ?? [], viewNamesMap);
    const summary = summarizeCounts([
      [categoryIds.length, "tag"],
      [viewIds.length, "view"],
    ]);
    return { categoryIds, viewIds, summary };
  };
  const detailsAttachments = detailsFeed && getFeedAttachments(detailsFeed.id);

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
    isDialogOpen: showDeleteDialog || showEditDialog || isDetailsOpen,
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

      <ManagementToolbar
        isScrolled={isScrolled}
        searchPlaceholder="Search feeds..."
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        allSelected={allSelected}
        selectedCount={selectedCount}
        onSelectAll={selectAll}
        onDeselectAll={deselectAll}
      />

      <div className="mx-auto max-w-3xl px-6">
        <ItemGroup className="-mx-3 gap-0 max-md:w-auto">
          {filteredFeeds.map((feed) => {
            const isSelected = selectedFeedIds.has(feed.id);
            const attachments = getFeedAttachments(feed.id);

            return (
              <FeedListItem
                key={feed.id}
                title={feed.name}
                platform={feed.platform}
                imageUrl={feed.imageUrl}
                interactive
                inactive={!feed.isActive}
                className="max-md:py-2"
                onClick={(e) => pressRow(feed.id, e)}
                leading={
                  <ManagementSelectionCheckbox
                    id={`feed-${feed.id}`}
                    aria-label={`Select feed ${feed.name}`}
                    checked={isSelected}
                    onCheckedChange={() => handleFeedSelect(feed.id)}
                  />
                }
                summary={
                  <ManagementRowSummary>
                    {feed.isActive ? attachments.summary : "Inactive"}
                  </ManagementRowSummary>
                }
                details={
                  <>
                    <FeedRowBadges
                      ids={attachments.categoryIds}
                      namesMap={categoryNamesMap}
                      variant="outline"
                      keyPrefix="cat"
                    />
                    <FeedRowBadges
                      ids={attachments.viewIds}
                      namesMap={viewNamesMap}
                      variant="secondary"
                      keyPrefix="view"
                    />
                  </>
                }
                actions={
                  <FeedActiveSwitch
                    feed={feed}
                    isTogglingActive={isTogglingActive}
                    setFeedActive={setFeedActive}
                    activeFeeds={activeFeeds}
                    maxActiveFeeds={maxActiveFeeds}
                  />
                }
              />
            );
          })}

          {filteredFeeds.length === 0 && searchQuery && (
            <p className="text-muted-foreground py-8 text-center">
              No feeds match &quot;{searchQuery}&quot;
            </p>
          )}
          <div ref={bottomRef} />
        </ItemGroup>
      </div>

      <ManagementBulkBar
        isAtBottom={isAtBottom}
        selectedCount={selectedCount}
        onDeselectAll={deselectAll}
      >
        <ManagementBulkActions>
          <ButtonWithShortcut
            variant="outline"
            onClick={openEditDialog}
            disabled={isSavingEdit}
            shortcut="e"
          >
            Edit
          </ButtonWithShortcut>
          <ButtonWithShortcut
            variant="outline"
            onClick={handleRevalidate}
            disabled={isRevalidating}
            shortcut="r"
          >
            Revalidate
          </ButtonWithShortcut>
        </ManagementBulkActions>
        <ManagementBulkActions>
          <ButtonWithShortcut
            variant="outline"
            onClick={handleClear}
            disabled={isClearing}
            shortcut="c"
          >
            Clear
          </ButtonWithShortcut>
          <ButtonWithShortcut
            variant="destructive"
            onClick={() => setShowDeleteDialog(true)}
            disabled={isDeletingFeeds}
            shortcut="d"
          >
            <Trash2Icon size={16} className="mr-2" />
            Delete ({selectedCount})
          </ButtonWithShortcut>
        </ManagementBulkActions>
      </ManagementBulkBar>

      {detailsFeed && detailsAttachments && (
        <ManagementDetailsSheet
          open={isDetailsOpen}
          onClose={closeDetails}
          title={detailsFeed.name}
          description={[
            !detailsFeed.isActive && "Inactive",
            detailsAttachments.summary || "No tags or views",
          ]
            .filter(Boolean)
            .join(" · ")}
          onEdit={() => {
            closeDetails();
            launchDialog("edit-feed", { selectedFeedId: detailsFeed.id });
          }}
        >
          <Label className="flex items-center justify-between">
            Active
            <FeedActiveSwitch
              feed={detailsFeed}
              isTogglingActive={isTogglingActive}
              setFeedActive={setFeedActive}
              activeFeeds={activeFeeds}
              maxActiveFeeds={maxActiveFeeds}
            />
          </Label>
          <ManagementDetailsSection
            label="Tags"
            ids={detailsAttachments.categoryIds}
            namesMap={categoryNamesMap}
            variant="outline"
          />
          <ManagementDetailsSection
            label="Views"
            ids={detailsAttachments.viewIds}
            namesMap={viewNamesMap}
            variant="secondary"
          />
        </ManagementDetailsSheet>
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
