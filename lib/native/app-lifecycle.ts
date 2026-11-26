import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { App } from '@capacitor/app';

/**
 * Initializes native mobile features:
 * - Status bar styling & safe overlay
 * - Native Splash screen dismissal
 * - Android hardware back button handler
 * - App foreground/background listener
 */
export async function initializeNativeAppLifecycle(params?: {
  onBackPress?: () => boolean; // return true if handled, false to allow default
  onResume?: () => void;
}) {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    // 1. Status Bar Configuration
    await StatusBar.setStyle({ style: Style.Light }).catch(() => {});
    if (Capacitor.getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#FFFFFF' }).catch(() => {});
      await StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    }

    // 2. Hide Splash Screen after React has mounted and hydrated
    setTimeout(async () => {
      await SplashScreen.hide({
        fadeOutDuration: 400,
      }).catch(() => {});
    }, 350);

    // 3. Android Back Button handling
    App.addListener('backButton', ({ canGoBack }) => {
      if (params?.onBackPress) {
        const handled = params.onBackPress();
        if (handled) return;
      }
      if (canGoBack) {
        window.history.back();
      } else {
        App.minimizeApp().catch(() => {});
      }
    });

    // 4. App Resume listener (when app comes to foreground)
    App.addListener('appStateChange', (state) => {
      if (state.isActive && params?.onResume) {
        params.onResume();
      }
    });
  } catch (err) {
    console.warn('Native lifecycle init warning:', err);
  }
}
