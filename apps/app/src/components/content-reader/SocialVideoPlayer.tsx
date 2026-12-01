"use client";

import { FullscreenIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { ReaderSocialVideo } from "@serial/standard-site";
import {
  useVideoShortcuts,
  VIDEO_PLAYER_ROOT_PROPS,
} from "~/components/CustomVideoPlayer/useVideoShortcuts";
import {
  PlaybackSpeedRail,
  VideoControlBar,
  VideoControlButton,
  VideoPlayToggle,
  VideoPoster,
  VideoTimestamps,
} from "~/components/CustomVideoPlayer/VideoPlayerChrome";
import { VideoPlayerErrorOverlay } from "~/components/CustomVideoPlayer/VideoPlayerErrorOverlay";

type HlsInstance = { destroy: () => void };

/**
 * Attaches an HLS stream the way Bluesky's own web client does: through
 * hls.js wherever media source extensions exist, and only otherwise as a
 * plain source for the browser to play itself. Browsers that claim native
 * HLS support are not trusted for it; Chrome reports "maybe" and then fails
 * on the first segment. hls.js loads only on first play so readers who
 * never press play never pay for it.
 */
async function attachStream(
  video: HTMLVideoElement,
  playlistUrl: string,
): Promise<HlsInstance | null> {
  const { default: Hls } = await import("hls.js/light");
  if (Hls.isSupported()) {
    const hls = new Hls({ enableWorker: true });
    hls.loadSource(playlistUrl);
    hls.attachMedia(video);
    return hls;
  }
  video.src = playlistUrl;
  await video.play();
  return null;
}

/** Calls back as the element crosses half-visible, without re-rendering the player. */
function useInView(
  ref: React.RefObject<HTMLElement | null>,
  onChange: (inView: boolean) => void,
  enabled: boolean,
) {
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof IntersectionObserver === "undefined")
      return;
    const observer = new IntersectionObserver(
      (entries) =>
        onChangeRef.current(entries.some((entry) => entry.isIntersecting)),
      { threshold: 0.5 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, ref]);
}

/** The chrome over a started video: speed rail, timestamps, mute, fullscreen and scrubber. */
function VideoControls({
  speed,
  progress,
  duration,
  muted,
  onSpeedChange,
  onSeek,
  onToggleMute,
  onToggleFullscreen,
}: {
  speed: number;
  progress: number;
  duration: number;
  muted: boolean;
  onSpeedChange: (speed: number) => void;
  onSeek: (seconds: number) => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
}) {
  return (
    <>
      <PlaybackSpeedRail speed={speed} onSpeedChange={onSpeedChange} />
      <VideoControlBar
        progress={progress}
        duration={duration}
        seekStep={0.1}
        onSeek={onSeek}
        start={<VideoTimestamps progress={progress} duration={duration} />}
        end={
          <>
            <VideoControlButton
              shortcut="m"
              label="Toggle mute"
              onClick={onToggleMute}
            >
              {muted ? <VolumeXIcon size={16} /> : <Volume2Icon size={16} />}
            </VideoControlButton>
            <VideoControlButton
              shortcut="f"
              label="Toggle fullscreen"
              onClick={onToggleFullscreen}
            >
              <FullscreenIcon size={16} />
            </VideoControlButton>
          </>
        }
      />
    </>
  );
}

/** The player's state as its `data-social-post-video-state` reports it. */
function playerState(failed: boolean, playing: boolean, started: boolean) {
  if (failed) return "failed";
  if (playing) return "playing";
  return started ? "paused" : "poster";
}

function toggleLabel(loading: boolean, playing: boolean) {
  if (loading) return "Video loading";
  return playing ? "Pause video" : "Play video";
}

/**
 * A Bluesky video inside a social card, drawn with the custom player's
 * chrome and shortcuts: poster and play button until first play, then the
 * speed rail, mute, fullscreen, timestamps and scrubber over the stream. A
 * gif-style video instead loops silently while it is on screen, like Bluesky.
 */
export function SocialVideoPlayer({
  video,
  platform,
  postUrl,
  style,
}: {
  video: ReaderSocialVideo;
  platform: string;
  postUrl: string;
  style?: CSSProperties;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<HlsInstance | null>(null);
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(video.gif);
  const [speed, setSpeed] = useState(1);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const startedRef = useRef(false);

  const fail = useCallback((error: unknown) => {
    // Attaching a source aborts the sourceless first request; playback continues.
    if (error instanceof DOMException && error.name === "AbortError") return;
    // Activation lapsed before the stream attached: the poster stays and the
    // next press plays directly.
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      setLoading(false);
      return;
    }
    setFailed(true);
    setLoading(false);
  }, []);

  // Play is requested inside the gesture so browsers that gate playback on
  // user activation honour it; hls.js loads and attaches the stream
  // underneath the pending request.
  const start = useCallback(() => {
    const element = videoRef.current;
    if (!element || startedRef.current) return;
    startedRef.current = true;
    setStarted(true);
    setLoading(true);
    element.play().catch(fail);
    void attachStream(element, video.playlistUrl)
      .then((hls) => {
        hlsRef.current = hls;
      })
      .catch(fail);
  }, [fail, video.playlistUrl]);

  // A gif plays itself while on screen and pauses off screen.
  useInView(
    containerRef,
    (inView) => {
      const element = videoRef.current;
      if (!element) return;
      if (inView) {
        if (!startedRef.current) start();
        else void element.play().catch(() => {});
      } else if (startedRef.current) {
        element.pause();
      }
    },
    video.gif,
  );

  useEffect(() => {
    return () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
  }, []);

  const toggle = () => {
    const element = videoRef.current;
    if (!element) return;
    if (!started) {
      start();
      return;
    }
    if (element.paused) void element.play().catch(() => {});
    else element.pause();
  };

  const toggleMute = () => {
    const element = videoRef.current;
    if (!element) return;
    element.muted = !element.muted;
    setMuted(element.muted);
  };

  // Speed and seek wait for the stream; attaching it would reset both.
  const changeSpeed = (value: number) => {
    const element = videoRef.current;
    if (!element || !startedRef.current) return;
    setSpeed(value);
    element.playbackRate = value;
  };

  const seek = (seconds: number) => {
    const element = videoRef.current;
    if (!element || !startedRef.current) return;
    const clamped = Math.min(Math.max(seconds, 0), element.duration || 0);
    element.currentTime = clamped;
    setProgress(clamped);
  };

  const toggleFullscreen = () => {
    const element = containerRef.current;
    if (!element) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void element.requestFullscreen?.();
  };

  useVideoShortcuts(
    {
      progress,
      duration,
      speed,
      togglePlayback: toggle,
      seekTo: seek,
      changeSpeed,
      toggleMute,
      toggleFullscreen,
    },
    { disabled: video.gif || failed, articlePlayerRef: containerRef },
  );

  const showPoster = !started || (!playing && !loading && progress === 0);

  return (
    <div
      ref={containerRef}
      {...(video.gif ? {} : VIDEO_PLAYER_ROOT_PROPS)}
      data-social-post-video-player={video.gif ? "gif" : "video"}
      data-social-post-video-state={playerState(failed, playing, started)}
      // Its own stacking context, so the chrome's layers never rise over
      // the page around it (the sticky header's buttons, say).
      className="group relative isolate w-full overflow-hidden rounded bg-black"
      style={style}
    >
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        playsInline
        loop={video.gif}
        muted={muted}
        preload="none"
        aria-label={video.alt || `Video from the post on ${platform}`}
        onPlaying={() => {
          setPlaying(true);
          setLoading(false);
        }}
        onWaiting={() => setLoading(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onDurationChange={(event) =>
          setDuration(event.currentTarget.duration || 0)
        }
        onTimeUpdate={(event) => setProgress(event.currentTarget.currentTime)}
        onError={() => fail(null)}
      >
        {/* The first, sourceless track satisfies the caption rule the way the
            app's other players do; the record's own captions follow it. */}
        <track kind="captions" />
        {video.captions.map((caption) => (
          <track
            key={caption.url}
            kind="captions"
            srcLang={caption.lang}
            src={caption.url}
          />
        ))}
      </video>
      <VideoPoster sources={[video.thumbnailUrl]} visible={showPoster} />
      {!video.gif && !failed && (
        <VideoPlayToggle
          data-social-post-video-toggle=""
          label={toggleLabel(loading, playing)}
          loading={loading}
          faceVisible={!playing || loading}
          onClick={toggle}
        />
      )}
      {failed && (
        <VideoPlayerErrorOverlay
          errorMessage={`Video from the post on ${platform} could not be played.`}
          originActionLabel={`View on ${platform}`}
          originUrl={postUrl}
        />
      )}
      {started && !failed && !video.gif && (
        <VideoControls
          speed={speed}
          progress={progress}
          duration={duration}
          muted={muted}
          onSpeedChange={changeSpeed}
          onSeek={seek}
          onToggleMute={toggleMute}
          onToggleFullscreen={toggleFullscreen}
        />
      )}
    </div>
  );
}
