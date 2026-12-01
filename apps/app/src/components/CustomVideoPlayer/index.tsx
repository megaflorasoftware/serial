/* eslint-disable */
"use client";

import clsx from "clsx";
import {
  ALargeSmallIcon,
  CaptionsIcon,
  CaptionsOffIcon,
  FullscreenIcon,
  LanguagesIcon,
  MaximizeIcon,
  MinimizeIcon,
  Settings2Icon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import YouTube from "react-youtube";
import { youtubeThumbnailUrls } from "@serial/bookmark-capture";
import { useView } from "~/components/feed/watch/[id]/useView";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Tooltip, TooltipTrigger, TooltipContent } from "../ui/tooltip";
import {
  CustomVideoPlayerProvider,
  useCustomVideoPlayerContext,
} from "./CustomVideoPlayerProvider";
import {
  YOUTUBE_CAPTION_SIZES,
  YOUTUBE_PLAYER_DEFAULT_ERROR_MESSAGE,
  YOUTUBE_PLAYER_ERROR_MESSAGES,
  YOUTUBE_PLAYER_STATES,
} from "./constants";
import {
  useVideoShortcuts,
  VIDEO_PLAYER_ROOT_PROPS,
} from "./useVideoShortcuts";
import { useRef, useEffect } from "react";
import { useSaveProgress } from "~/lib/hooks/useSaveProgress";
import { useFeedItemValue } from "~/lib/data/store";
import { useBookmarkValue } from "~/lib/data/bookmarks";
import { useSaveBookmarkVideoProgress } from "~/lib/hooks/useSaveBookmarkVideoProgress";
import { VideoPlayerErrorOverlay } from "./VideoPlayerErrorOverlay";
import {
  PlaybackSpeedRail,
  VideoControlBar,
  VideoControlButton,
  VideoPlayToggle,
  VideoPoster,
  VideoTimestamps,
} from "./VideoPlayerChrome";
import { getOriginActionLabel } from "~/lib/content/capabilities";

interface IResponsiveVideoProps {
  videoID?: string;
  feedItemId?: string;
  bookmarkId?: string;
  videoSrc?: string;
  originalUrl?: string;
  orientation: "vertical" | "horizontal";
  isInactive: boolean;
  isEmbed?: boolean;
}

function CustomVideoPlayerContent(props: IResponsiveVideoProps) {
  const {
    playerRef,
    onStateChange,
    onPlayerReady,
    onPlayerError,
    toggleVideoPlayback,
    manualPlayerState,
    playerErrorCode,
    isPlayerLoading,
    playbackSpeed,
    changeVideoPlaybackSpeed,
    videoDuration,
    isSeeking,
    videoProgress,
    seekToSecond,
    videoType,
    captionsEnabled,
    captionsAvailable,
    captionsModuleLoaded,
    toggleCaptions,
    captionSize,
    setCaptionSize,
    captionTracks,
    currentCaptionTrack,
    setCaptionTrack,
    isNativeFullscreen,
    toggleNativeFullscreen,
    videoContainerRef,
    isMuted,
    toggleMute,
  } = useCustomVideoPlayerContext();

  // --- Progress save/restore ---
  const savedFeedItem = useFeedItemValue(props.feedItemId ?? "");
  const savedBookmark = useBookmarkValue(props.bookmarkId ?? "");

  const feedProgress = useSaveProgress({
    contentId: props.feedItemId ?? "",
    getProgress: () => ({
      progress: Math.floor(videoProgress * 1000),
      duration: Math.floor(videoDuration * 1000),
    }),
    enabled:
      Boolean(props.feedItemId) &&
      manualPlayerState === YOUTUBE_PLAYER_STATES.PLAYING,
  });
  const bookmarkProgress = useSaveBookmarkVideoProgress({
    bookmarkId: props.bookmarkId ?? "",
    getProgress: () => ({
      progress: Math.floor(videoProgress * 1000),
      duration: Math.floor(videoDuration * 1000),
    }),
    enabled:
      Boolean(props.bookmarkId) &&
      manualPlayerState === YOUTUBE_PLAYER_STATES.PLAYING,
  });
  const saveNow = props.bookmarkId
    ? bookmarkProgress.saveNow
    : feedProgress.saveNow;

  // Save progress on pause
  const prevPlayerStateRef = useRef(manualPlayerState);
  useEffect(() => {
    const wasPaused =
      prevPlayerStateRef.current === YOUTUBE_PLAYER_STATES.PLAYING &&
      manualPlayerState !== YOUTUBE_PLAYER_STATES.PLAYING;
    prevPlayerStateRef.current = manualPlayerState;
    if (wasPaused) {
      saveNow();
    }
  }, [manualPlayerState, saveNow]);

  // Restore progress on first play
  const hasRestoredRef = useRef(false);
  useEffect(() => {
    if (hasRestoredRef.current) return;
    if (manualPlayerState !== YOUTUBE_PLAYER_STATES.PLAYING) return;

    hasRestoredRef.current = true;
    const savedProgress = savedBookmark?.progress ?? savedFeedItem?.progress;
    if (savedProgress && savedProgress > 0) {
      seekToSecond(savedProgress / 1000);
    }
  }, [
    manualPlayerState,
    savedBookmark?.progress,
    savedFeedItem?.progress,
    seekToSecond,
  ]);

  const { view, setView, toggleView } = useView();

  // Wrap toggleNativeFullscreen to exit windowed fullscreen first
  const handleNativeFullscreen = () => {
    if (view === "fullscreen") {
      setView("windowed"); // Exit windowed fullscreen
    }
    toggleNativeFullscreen();
  };

  // Wrap toggleView to exit native fullscreen first
  const handleWindowedFullscreen = () => {
    if (isNativeFullscreen) {
      document.exitFullscreen();
    }
    toggleView();
  };

  useVideoShortcuts(
    {
      progress: videoProgress,
      duration: videoDuration,
      speed: playbackSpeed,
      togglePlayback: toggleVideoPlayback,
      seekTo: seekToSecond,
      changeSpeed: changeVideoPlaybackSpeed,
      toggleMute,
      toggleFullscreen: handleNativeFullscreen,
      toggleWindowedFullscreen: handleWindowedFullscreen,
      captions: { loaded: captionsModuleLoaded, toggle: toggleCaptions },
    },
    {
      disabled: playerErrorCode !== null,
      articlePlayerRef: props.isEmbed ? videoContainerRef : undefined,
    },
  );

  const player = playerRef?.current;
  const originalVideoUrl =
    props.originalUrl ??
    savedBookmark?.sourceUrl ??
    savedFeedItem?.url ??
    (props.videoID
      ? `https://www.youtube.com/watch?v=${props.videoID}`
      : undefined);
  const originActionLabel = getOriginActionLabel(
    savedBookmark ??
      savedFeedItem ?? { platform: "youtube", contentType: "video" },
  );
  const playerErrorMessage =
    playerErrorCode === null
      ? null
      : (YOUTUBE_PLAYER_ERROR_MESSAGES[
          playerErrorCode as keyof typeof YOUTUBE_PLAYER_ERROR_MESSAGES
        ] ?? YOUTUBE_PLAYER_DEFAULT_ERROR_MESSAGE);
  const hasYouTubePlayerError = playerErrorMessage !== null;

  const shouldShowVideoTimestamps = videoType === "video";
  const shouldShowLiveTimestamps =
    videoType === "live" && videoProgress < videoDuration;
  const shouldShowTimestamps =
    shouldShowVideoTimestamps || shouldShowLiveTimestamps;
  const shouldShowVideoThumbnail =
    manualPlayerState !== YOUTUBE_PLAYER_STATES.PLAYING &&
    manualPlayerState !== YOUTUBE_PLAYER_STATES.HELD &&
    !isSeeking;
  const shouldShowLoadingSpinner = shouldShowVideoThumbnail && isPlayerLoading;

  return (
    <div
      ref={videoContainerRef}
      {...VIDEO_PLAYER_ROOT_PROPS}
      // Its own stacking context, so the chrome's layers never rise over
      // the page around it (the sticky header's buttons, say).
      className="relative isolate h-full w-full bg-black"
    >
      {props.videoID && (
        <>
          {!hasYouTubePlayerError && (
            <YouTube
              ref={playerRef}
              videoId={props.videoID}
              className="pointer-events-none h-full w-full select-none"
              iframeClassName="w-full h-full border-none select-none pointer-events-none"
              opts={{
                host: "https://www.youtube-nocookie.com",
                playerVars: {
                  rel: 0,
                  controls: 0,
                  cc_load_policy: 1,
                  disablekb: 0,
                  playsinline: 0,
                },
              }}
              onStateChange={onStateChange}
              onReady={onPlayerReady}
              onError={onPlayerError}
              loading="eager"
            />
          )}
          <div className="group">
            {!hasYouTubePlayerError && (
              <>
                <VideoPoster
                  sources={youtubeThumbnailUrls(props.videoID)}
                  visible={shouldShowVideoThumbnail}
                  cover={props.orientation === "vertical"}
                />
                <VideoPlayToggle
                  label={
                    shouldShowLoadingSpinner ? "Video loading" : "Play video"
                  }
                  loading={shouldShowLoadingSpinner}
                  faceVisible={shouldShowVideoThumbnail}
                  isInactive={props.isInactive}
                  onClick={toggleVideoPlayback}
                />
              </>
            )}
            <PlaybackSpeedRail
              speed={playbackSpeed}
              onSpeedChange={changeVideoPlaybackSpeed}
              isInactive={props.isInactive}
            />
            <VideoControlBar
              isInactive={props.isInactive}
              progress={videoProgress}
              duration={videoDuration}
              seekStep={1}
              onSeek={seekToSecond}
              start={
                <>
                  {videoType === "live" && (
                    <Button
                      size="sm"
                      variant="link"
                      className="-ml-3 flex w-max flex-row items-center gap-2 font-sans text-sm font-bold"
                      onClick={() => {
                        const location = Math.max(
                          videoDuration + 160,
                          videoProgress,
                        );
                        player?.internalPlayer?.seekTo(location);
                      }}
                    >
                      <span className="inline-block size-2 rounded-full bg-red-600 dark:bg-red-500" />{" "}
                      {videoProgress >= videoDuration - 5 ? "Live" : "Go Live"}
                    </Button>
                  )}
                  {shouldShowTimestamps && (
                    <VideoTimestamps
                      progress={videoProgress}
                      duration={videoDuration}
                    />
                  )}
                </>
              }
              end={
                <>
                  <VideoControlButton
                    shortcut="m"
                    label="Toggle mute"
                    onClick={toggleMute}
                  >
                    {isMuted ? (
                      <VolumeXIcon size={16} />
                    ) : (
                      <Volume2Icon size={16} />
                    )}
                  </VideoControlButton>
                  {captionsEnabled &&
                    captionsModuleLoaded &&
                    captionsAvailable && (
                      <DropdownMenu>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <DropdownMenuTrigger asChild>
                              <Button size="icon" variant="ghost">
                                <Settings2Icon size={16} />
                              </Button>
                            </DropdownMenuTrigger>
                          </TooltipTrigger>
                          <TooltipContent>Caption options</TooltipContent>
                        </Tooltip>
                        <DropdownMenuContent>
                          {captionTracks.length > 0 && (
                            <>
                              <DropdownMenuSub>
                                <DropdownMenuSubTrigger>
                                  <LanguagesIcon size={14} className="mr-2" />
                                  Language
                                </DropdownMenuSubTrigger>
                                <DropdownMenuSubContent>
                                  <DropdownMenuRadioGroup
                                    value={
                                      currentCaptionTrack?.languageCode ?? ""
                                    }
                                    onValueChange={(value) => {
                                      const track = captionTracks.find(
                                        (t) => t.languageCode === value,
                                      );
                                      if (track) setCaptionTrack(track);
                                    }}
                                  >
                                    {captionTracks.map((track) => (
                                      <DropdownMenuRadioItem
                                        key={track.languageCode}
                                        value={track.languageCode}
                                      >
                                        {track.displayName ||
                                          track.languageName ||
                                          track.languageCode}
                                      </DropdownMenuRadioItem>
                                    ))}
                                  </DropdownMenuRadioGroup>
                                </DropdownMenuSubContent>
                              </DropdownMenuSub>
                              <DropdownMenuSeparator />
                            </>
                          )}
                          <DropdownMenuSub>
                            <DropdownMenuSubTrigger>
                              <ALargeSmallIcon size={14} className="mr-2" />
                              Size
                            </DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                              <DropdownMenuRadioGroup
                                value={captionSize.toString()}
                                onValueChange={(value) =>
                                  setCaptionSize(parseInt(value))
                                }
                              >
                                {YOUTUBE_CAPTION_SIZES.map((size) => (
                                  <DropdownMenuRadioItem
                                    key={size.value}
                                    value={size.value.toString()}
                                  >
                                    {size.label}
                                  </DropdownMenuRadioItem>
                                ))}
                              </DropdownMenuRadioGroup>
                            </DropdownMenuSubContent>
                          </DropdownMenuSub>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  <VideoControlButton
                    shortcut="c"
                    label={
                      captionsAvailable
                        ? "Toggle captions"
                        : "Play video to load available captions"
                    }
                    onClick={toggleCaptions}
                    disabled={!captionsAvailable}
                  >
                    {captionsEnabled ? (
                      <CaptionsIcon size={16} />
                    ) : (
                      <CaptionsOffIcon size={16} />
                    )}
                  </VideoControlButton>
                  {!props.isEmbed && (
                    <VideoControlButton
                      shortcut="F"
                      label="Toggle windowed fullscreen"
                      onClick={handleWindowedFullscreen}
                    >
                      {view === "fullscreen" ? (
                        <MinimizeIcon size={16} />
                      ) : (
                        <MaximizeIcon size={16} />
                      )}
                    </VideoControlButton>
                  )}
                  <VideoControlButton
                    shortcut="f"
                    label="Toggle fullscreen"
                    onClick={handleNativeFullscreen}
                  >
                    <FullscreenIcon size={16} />
                  </VideoControlButton>
                </>
              }
            />
            {hasYouTubePlayerError && (
              <VideoPlayerErrorOverlay
                errorMessage={playerErrorMessage}
                isInactive={props.isInactive}
                originActionLabel={originActionLabel}
                originUrl={originalVideoUrl}
              />
            )}
          </div>
        </>
      )}

      {props.videoSrc && (
        <video width="1600" height="900" controls>
          <source src={props.videoSrc} type="video/mp4" />
        </video>
      )}
    </div>
  );
}

export function CustomVideoPlayer(props: IResponsiveVideoProps) {
  return (
    <CustomVideoPlayerProvider key={props.videoID ?? props.videoSrc}>
      <CustomVideoPlayerContent {...props} />
    </CustomVideoPlayerProvider>
  );
}
