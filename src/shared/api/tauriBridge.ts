// The desktop bridge, backed by Cloudy's Rust shell.
//
// The renderer used to receive this object from an Electron preload script. It
// is the same object with the same methods and events; only the transport
// changed, so every screen and feature keeps working untouched.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Bridge, MiniAction, MiniState, UpdateStatus } from './bridge';

const call = <T>(command: string, args?: Record<string, unknown>) => invoke<T>(command, args);

/** Subscribe to a shell event; the unsubscribe works even if it lands late. */
function subscribe<T>(event: string, handler: (payload: T) => void): () => void {
  let off: (() => void) | null = null;
  let disposed = false;
  void listen<T>(event, (message) => handler(message.payload)).then((unlisten) => {
    if (disposed) unlisten();
    else off = unlisten;
  });
  return () => {
    disposed = true;
    off?.();
  };
}

function createBridge(): Bridge {
  return {
    window: {
      minimize: () => call('window_minimize').then(() => undefined),
      toggleMaximize: () => call<boolean>('window_toggle_maximize'),
      close: () => call('window_close').then(() => undefined),
      quit: () => call('window_quit').then(() => undefined),
      isMaximized: () => call<boolean>('window_is_maximized'),
      onState: (cb) => subscribe<{ maximized: boolean }>('window:state', cb),
    },
    library: {
      all: (sort) => call('library_all', { sort }),
      search: (query) => call('library_search', { query }),
      add: (track) => call('library_add', { track }),
      remove: (id) => call('library_remove', { id }),
      has: (id) => call('library_has', { id }),
      markPlayed: (id, seconds) => call('library_mark_played', { id, seconds }),
      recent: (limit) => call('library_recent', { limit }),
      mostPlayed: (limit) => call('library_most_played', { limit }),
    },
    favorites: {
      ids: () => call('favorites_ids'),
      all: () => call('favorites_all'),
      has: (id) => call('favorites_has', { id }),
      add: (track) => call('favorites_add', { track }),
      remove: (id) => call('favorites_remove', { id }),
      artists: () => call('favorites_artists'),
      artistIds: () => call('favorites_artist_ids'),
      addArtist: (artist) => call('favorites_add_artist', { artist }),
      removeArtist: (id) => call('favorites_remove_artist', { id }),
      albums: () => call('favorites_albums'),
      albumIds: () => call('favorites_album_ids'),
      addAlbum: (album) => call('favorites_add_album', { album }),
      removeAlbum: (id) => call('favorites_remove_album', { id }),
    },
    playlists: {
      all: () => call('playlists_all'),
      create: (name, description, source) => call('playlists_create', { name, description, source }),
      rename: (id, name) => call('playlists_rename', { id, name }),
      remove: (id) => call('playlists_remove', { id }),
      addTrack: (id, track) => call('playlists_add_track', { id, track }),
      removeTrack: (id, trackId) => call('playlists_remove_track', { id, trackId }),
      moveTrack: (id, trackId, toIndex) => call('playlists_move_track', { id, trackId, toIndex }),
      tracks: (id) => call('playlists_tracks', { id }),
      cover: (id) => call('playlists_cover', { id }),
    },
    settings: {
      all: () => call('settings_all'),
      set: (key, value) => call('settings_set', { key, value }),
    },
    queue: {
      save: (payload) => call('queue_save', { payload }),
      load: () => call('queue_load'),
    },
    cache: {
      track: (videoId, streamUrl) => call('cache_track', { videoId, streamUrl }),
      path: (videoId) => call('cache_path', { videoId }),
      stats: () => call('cache_stats'),
      clear: () => call('cache_clear'),
      remove: (videoId) => call('cache_remove', { videoId }),
    },
    presence: {
      update: (payload) => call('presence_update', { payload }),
      clear: () => call('presence_clear'),
      setEnabled: (value) => call('presence_enabled', { value }),
      status: () => call('presence_status'),
      setClientId: (clientId) => call('presence_config', { clientId }),
    },
    shell: {
      openExternal: (url) => call('shell_open_external', { url }),
    },
    app: {
      info: () => call('app_info'),
      apiOrigin: () => call('app_api_origin'),
      dbStats: () => call('db_stats'),
      openDataFolder: () => call('app_open_data_folder'),
      thumbar: (playing) => call('media_thumbar', { playing }),
    },
    mini: {
      publish: (state: MiniState) => call('mini_publish', { value: state }),
      ready: () => call('mini_ready'),
      onState: (cb) => subscribe<MiniState>('mini:state', cb),
      command: (action: MiniAction) => call('mini_command', { action }),
      restore: () => call('mini_restore'),
    },
    events: {
      onMediaAction: (cb) => subscribe<string>('media:action', cb),
      onDeeplink: (cb) => subscribe<string>('deeplink', cb),
    },
    updates: {
      state: () => call('update_state'),
      check: (quiet) => call('update_check', { quiet }),
      install: () => call('update_install'),
      onState: (cb) => subscribe<UpdateStatus>('update:state', cb),
    },
    isElectron: true,
  };
}

// Only inside the desktop shell; a plain browser keeps its own fallback bridge.
if (typeof window !== 'undefined' && !window.cloudy && '__TAURI_INTERNALS__' in window) {
  window.cloudy = createBridge();
}
