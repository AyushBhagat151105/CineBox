import type React from 'react';
import { Platform, type ViewProps } from 'react-native';
import { requireOptionalNativeModule, requireNativeViewManager, type EventSubscription } from 'expo-modules-core';

export interface NativeAudioTrack {
  id: string;
  groupIndex: number;
  trackIndex: number;
  language: string;
  label: string;
  channels: number;
  codec: string;
  bitrate: number;
  supported: boolean;
  isSelected: boolean;
}

export interface NativeSubtitleTrack {
  id: string;
  groupIndex: number;
  trackIndex: number;
  language: string;
  label: string;
  mimeType: string;
  supported: boolean;
  isSelected: boolean;
}

export interface NativeProgressEvent {
  positionMs: number;
  durationMs: number;
  bufferedMs: number;
  isPlaying: boolean;
  isSeekable: boolean;
}

export interface NativePlaybackStateEvent extends NativeProgressEvent {
  status: 'idle' | 'buffering' | 'ready' | 'ended' | 'error';
}

export interface NativeTracksChangedEvent {
  audioTracks: NativeAudioTrack[];
  subtitleTracks: NativeSubtitleTrack[];
}

export interface NativeVideoSizeEvent {
  width: number;
  height: number;
}

export interface NativeErrorEvent {
  code: string;
  errorCode: number;
  message: string;
  isCodecError: boolean;
  isNetworkError: boolean;
}

export interface ExternalSubtitleInput {
  url: string;
  mimeType?: string;
  language?: string;
  label?: string;
  name?: string;
}

export type ResizeMode = 'contain' | 'cover' | 'stretch';

export interface CineBoxPlayerViewMethods {
  loadSource(
    url: string,
    headers?: Record<string, string> | null,
    resumeMs?: number,
    subtitles?: ExternalSubtitleInput[] | null,
    preferredLanguage?: string | null,
    isSeekable?: boolean | null
  ): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(positionMs: number): Promise<void>;
  setPlaybackSpeed(speed: number): Promise<void>;
  setResizeMode(mode: ResizeMode): Promise<void>;
  selectAudioTrack(groupIndex: number, trackIndex: Int): Promise<void>;
  selectSubtitleTrack(groupIndex: number, trackIndex: Int): Promise<void>;
  addExternalSubtitle(
    url: string,
    mimeType?: string | null,
    language?: string | null,
    label?: string | null
  ): Promise<void>;
  releasePlayer(): Promise<void>;
}

type Int = number;

export interface CineBoxPlayerViewProps extends ViewProps {
  onProgress?: (event: { nativeEvent: NativeProgressEvent }) => void;
  onPlaybackStateChanged?: (event: { nativeEvent: NativePlaybackStateEvent }) => void;
  onTracksChanged?: (event: { nativeEvent: NativeTracksChangedEvent }) => void;
  onVideoSizeChanged?: (event: { nativeEvent: NativeVideoSizeEvent }) => void;
  onError?: (event: { nativeEvent: NativeErrorEvent }) => void;
}

export interface NativeProbeResult {
  status: number;
  finalUrl: string;
  contentType: string;
  contentLength?: number;
  contentRange: string;
  acceptRanges: string;
  htmlSnippet: string;
  timedOut?: boolean;
  error?: string;
}

export interface NativeVideoDownload {
  downloadVideo?(
    id: string,
    url: string,
    uri: string,
    headers: Record<string, string>,
    resume: string | null
  ): Promise<{ uri: string; headers: Record<string, string>; status: number } | null>;
  stopVideoDownload?(id: string): Promise<void>;
  addListener?(
    name: string,
    callback: (event: { id: string; bytes: number; total: number; received: number; resumeData: string }) => void
  ): { remove(): void };
}

interface CineBoxNativeModuleShape extends NativeVideoDownload {
  setPlayerActiveForPip(
    active: boolean,
    width?: number | null,
    height?: number | null,
    skipSeconds?: number | null
  ): Promise<void>;
  isPictureInPictureSupported(): Promise<boolean>;
  enterPictureInPicture(): Promise<boolean>;
  setKeepScreenOn(enabled: boolean): Promise<boolean>;
  getWindowBrightness(): Promise<number>;
  setWindowBrightness(brightness: number): Promise<boolean>;
  getStreamVolume(): Promise<number>;
  setStreamVolume(volume: number): Promise<boolean>;
  probeStream?(
    url: string,
    headers?: Record<string, string> | null,
    timeoutMs?: number
  ): Promise<NativeProbeResult>;
  fetchText?(
    url: string,
    headers?: Record<string, string> | null,
    timeoutMs?: number,
    maxBytes?: number
  ): Promise<string>;
  addListener?(eventName: string, listener: (event: any) => void): EventSubscription;
}

const NativeCineBoxPlayerModule =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<CineBoxNativeModuleShape>('CineBoxPlayer')
    : null;

const NativeCineBoxPlayerView: React.ComponentType<
  CineBoxPlayerViewProps & { ref?: React.Ref<CineBoxPlayerViewMethods> }
> | null =
  Platform.OS === 'android'
    ? requireNativeViewManager<CineBoxPlayerViewProps>('CineBoxPlayer')
    : null;

export const CineBoxPlayerNative = NativeCineBoxPlayerModule;
export const CineBoxPlayerSurface = NativeCineBoxPlayerView;

if (NativeCineBoxPlayerModule) {
  (globalThis as Record<string, unknown>).__cineBoxNativePlayer = NativeCineBoxPlayerModule;
}

export function isBuiltinPlayerAvailable(): boolean {
  return Platform.OS === 'android' && NativeCineBoxPlayerView != null && NativeCineBoxPlayerModule != null;
}
