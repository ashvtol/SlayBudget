import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/app';
import { SearchPage } from './features/search/search-page';
import { createMemoryIpc, ipc, setIpc } from './lib/ipc';
import { createTauriIpc, isTauri } from './lib/tauri-ipc';
import { sampleSeed } from './lib/sample-data';
import { benchSeed } from './lib/bench-seed';
import { MONTH_START_SETTING } from './lib/cycle';
import { applyPlatform, isMac } from './lib/platform';
import { useThemeStore } from './lib/stores/theme-store';
import { installNoAutocorrect } from './lib/no-autocorrect';
import '@fontsource-variable/figtree';
import './app/styles.css';

// No macOS autocorrect bubbles on names, amounts and searches (they swallowed the first click).
installNoAutocorrect(document);

// Outside Tauri (plain browser) the app runs on sample data so every screen has content.
// The web preview: sample data, or generated data at a benchmark size with ?bench=S|M|L (npm run bench:screen).
const bench = new URLSearchParams(location.search).get('bench');
setIpc(isTauri() ? createTauriIpc() : createMemoryIpc(bench === 'S' || bench === 'M' || bench === 'L' ? benchSeed(bench) : sampleSeed()));
// ?start=15 starts the preview's months on payday ("Month starts on"), for the pay-cycle benchmarks.
const start = new URLSearchParams(location.search).get('start');
if (start && !isTauri()) void ipc().setSetting(MONTH_START_SETTING, start);
applyPlatform(document.documentElement, { tauri: isTauri(), mac: isMac() });

// Secondary windows load the same bundle with ?view=… and render a single view.
const view = new URLSearchParams(location.search).get('view');
const Root = view === 'search' ? SearchPage : App;
if (view) void useThemeStore.getState().load();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
