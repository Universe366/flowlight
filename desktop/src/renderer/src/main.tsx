import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';
import './styles/modern.css';
import './companion.css';
import './styles/liquid-glass.css';
import './styles/affordance.css';

const PetWindow = lazy(() =>
  import('./PetWindow').then((module) => ({ default: module.PetWindow }))
);
const CompanionWindow = lazy(() =>
  import('./CompanionWindow').then((module) => ({ default: module.CompanionWindow }))
);
const ShotOverlay = lazy(() =>
  import('./ShotOverlay').then((module) => ({ default: module.ShotOverlay }))
);
const TransferWindow = lazy(() =>
  import('./TransferWindow').then((module) => ({ default: module.TransferWindow }))
);
const ToolboxWindow = lazy(() =>
  import('./ToolboxWindow').then((module) => ({ default: module.ToolboxWindow }))
);
const IslandWindow = lazy(() =>
  import('./IslandWindow').then((module) => ({ default: module.IslandWindow }))
);
const WhiteboardWindow = lazy(() =>
  import('./WhiteboardWindow').then((module) => ({ default: module.WhiteboardWindow }))
);
const SettingsWindow = lazy(() =>
  import('./SettingsWindow').then((module) => ({ default: module.SettingsWindow }))
);
const root = document.getElementById('root');
if (!root) throw new Error('找不到 #root');

// 默认实色渲染：玻璃与多层渐变在深色下容易发浑，也拖慢低配机器。
// 仍保留 data-ui-glass 的开关能力，需要时可在设置里恢复。
document.documentElement.dataset.uiGlass = 'off';

const windowKind = new URLSearchParams(window.location.search).get('window');
if (windowKind === 'pet') document.documentElement.classList.add('is-pet-window');
if (windowKind === 'companion') document.documentElement.classList.add('is-companion-window');
if (windowKind === 'shot') document.documentElement.classList.add('is-shot-window');
if (windowKind === 'transfer') document.documentElement.classList.add('is-transfer-window');
if (windowKind === 'toolbox') document.documentElement.classList.add('is-toolbox-window');
if (windowKind === 'island') document.documentElement.classList.add('is-island-window');
if (windowKind === 'whiteboard') document.documentElement.classList.add('is-whiteboard-window');
if (windowKind === 'settings') document.documentElement.classList.add('is-settings-window');

createRoot(root).render(
  <React.StrictMode>
    {windowKind === 'pet' ? (
      <ErrorBoundary label="桌宠">
        <Suspense fallback={null}>
          <PetWindow />
        </Suspense>
      </ErrorBoundary>
    ) : windowKind === 'companion' ? (
      <ErrorBoundary label="随身窗口">
        <Suspense fallback={null}>
          <CompanionWindow />
        </Suspense>
      </ErrorBoundary>
    ) : windowKind === 'shot' ? (
      <ErrorBoundary label="截图">
        <Suspense fallback={null}>
          <ShotOverlay />
        </Suspense>
      </ErrorBoundary>
    ) : windowKind === 'transfer' ? (
      <ErrorBoundary label="文件中转站">
        <Suspense fallback={null}>
          <TransferWindow />
        </Suspense>
      </ErrorBoundary>
    ) : windowKind === 'toolbox' ? (
      <ErrorBoundary label="小工具">
        <Suspense fallback={null}>
          <ToolboxWindow />
        </Suspense>
      </ErrorBoundary>
    ) : windowKind === 'island' ? (
      <ErrorBoundary label="随身灵动岛">
        <Suspense fallback={null}>
          <IslandWindow />
        </Suspense>
      </ErrorBoundary>
    ) : windowKind === 'whiteboard' ? (
      <ErrorBoundary label="白板">
        <Suspense fallback={null}>
          <WhiteboardWindow />
        </Suspense>
      </ErrorBoundary>
    ) : windowKind === 'settings' ? (
      <ErrorBoundary label="设置">
        <Suspense fallback={null}>
          <SettingsWindow />
        </Suspense>
      </ErrorBoundary>
    ) : (
      <ErrorBoundary label="主界面">
        <App />
      </ErrorBoundary>
    )}
  </React.StrictMode>
);
