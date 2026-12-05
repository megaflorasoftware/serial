import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon } from "lucide-react";
import type { AtprotoStorageStep } from "~/components/connections/AtprotoConnection";
import {
  AtprotoStorageDataPane,
  AtprotoStorageLocationPane,
  ConnectedAtmospherePane,
} from "~/components/connections/AtprotoConnection";
import { Button } from "~/components/ui/button";
import { ATPROTO_STORAGE_STEP_DESCRIPTIONS } from "~/lib/auth/atproto-storage";
import {
  advanceOnboarding,
  advanceSavedOnboardingStep,
} from "~/lib/onboarding/store";
import { orpc } from "~/lib/orpc";

export function OnboardingSyncSlide({
  run,
  userId,
}: {
  run: number;
  userId: string;
}) {
  const statusOptions = orpc.atproto.getConnectionStatus.queryOptions();
  const status = useQuery({
    ...statusOptions,
    queryKey: [...statusOptions.queryKey, userId],
    refetchOnMount: "always",
  });
  const [hasFreshStatus, setHasFreshStatus] = useState(false);
  const [storageStep, setStorageStep] = useState<AtprotoStorageStep | null>(
    null,
  );
  const receivedFreshStatus =
    !!status.data &&
    status.isFetchedAfterMount &&
    !status.isFetching &&
    !status.isError;
  if (receivedFreshStatus && !hasFreshStatus) setHasFreshStatus(true);
  useEffect(() => {
    if (status.data && receivedFreshStatus) {
      if (!status.data.isConnected && !status.data.needsReconnect)
        advanceOnboarding("next-steps");
    }
  }, [receivedFreshStatus, status.data]);
  if (status.isError && !hasFreshStatus)
    return (
      <div className="grid gap-4">
        <p>Couldn&apos;t load your Atmosphere connection.</p>
        <Button onClick={() => void status.refetch()}>Retry</Button>
      </div>
    );
  if (!status.data || !hasFreshStatus) return <p>Loading your connection...</p>;
  if (storageStep)
    return <StorageSteps step={storageStep} onStepChange={setStorageStep} />;
  return (
    <ConnectedAtmospherePane
      status={status.data}
      onboarding
      onSaved={() =>
        advanceSavedOnboardingStep(run, "atmosphere-sync-setup", "next-steps")
      }
      onOpenStorage={() => setStorageStep("location")}
    />
  );
}

/** The step Back returns to. From the first, Back leaves the steps. */
const PREVIOUS_STORAGE_STEP: Record<
  AtprotoStorageStep,
  AtprotoStorageStep | null
> = { location: null, data: "location" };

/**
 * The Data storage steps inside the slide. Connections shows each in its own
 * dialog pane; the slide is not a dialog, so it carries Back and the step's
 * description itself.
 */
function StorageSteps({
  step,
  onStepChange,
}: {
  step: AtprotoStorageStep;
  onStepChange: (step: AtprotoStorageStep | null) => void;
}) {
  return (
    <div className="grid gap-4">
      <button
        type="button"
        onClick={() => onStepChange(PREVIOUS_STORAGE_STEP[step])}
        className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm transition-colors"
      >
        <ArrowLeftIcon size={16} />
        <span>Back</span>
      </button>
      <p className="text-muted-foreground text-sm">
        {ATPROTO_STORAGE_STEP_DESCRIPTIONS[step]}
      </p>
      {step === "location" ? (
        <AtprotoStorageLocationPane onContinue={() => onStepChange("data")} />
      ) : (
        <AtprotoStorageDataPane onChanged={() => onStepChange(null)} />
      )}
    </div>
  );
}
