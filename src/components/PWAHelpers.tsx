import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Copy, Download, Globe, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { buildBookmarkletCode } from '../utils/browserRecipeImport';
import { WavyDivider } from './Doodles';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return { isInstallable: Boolean(deferredPrompt), isInstalled, isIOS, install };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  return isOnline;
}

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-5 left-4 right-4 md:left-auto md:right-5 z-50 flex items-center gap-2.5 rounded-2xl bg-ink text-cream px-4 py-2.5 text-xs font-medium shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0 text-ochre" />
      <span>Offline mode — viewing your cached cookbook.</span>
    </div>
  );
};

export const ShareSetupModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copied, setCopied] = useState(false);
  const [copiedPaste, setCopiedPaste] = useState(false);
  const [copiedBookmarklet, setCopiedBookmarklet] = useState(false);
  const bookmarkletRef = useRef<HTMLAnchorElement | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const shortcutUrlTemplate = `${origin}/?import=`;
  const pasteShortcutUrl = `${origin}/?paste=1`;
  const bookmarkletCode = origin ? buildBookmarkletCode(origin) : '';

  // Attach javascript: URL directly to the DOM node so React doesn't block/warn on it
  useEffect(() => {
    if (open && bookmarkletRef.current && bookmarkletCode) {
      bookmarkletRef.current.setAttribute('href', bookmarkletCode);
    }
  }, [open, bookmarkletCode]);

  if (!open) return null;

  const copyText = async (value: string, setFlag: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(value);
      setFlag(true);
      setTimeout(() => setFlag(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleCopy = () => void copyText(shortcutUrlTemplate, setCopied);
  const handleCopyPaste = () => void copyText(pasteShortcutUrl, setCopiedPaste);
  const handleCopyBookmarklet = () => void copyText(bookmarkletCode, setCopiedBookmarklet);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-ink/45 backdrop-blur-[2px] p-0 md:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl md:rounded-3xl bg-cream border-2 border-ink shadow-xl max-h-[88vh] overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-parchment mx-auto mb-4 md:hidden" />
        <div className="flex items-start justify-between gap-4 mb-3">
          <div>
            <h2 className="text-2xl font-semibold text-ink">iPhone & Share Setup</h2>
            <p className="text-sm text-walnut mt-0.5">
              Put ChefRot on your Home Screen and send Reels straight from Instagram.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close setup guide"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-walnut hover:bg-linen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <WavyDivider className="my-4" />

        {/* Install App section */}
        <section className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Smartphone className="w-4 h-4 text-terracotta" />
            <h3 className="text-lg font-semibold text-ink">1. Add to Home Screen</h3>
          </div>
          {isInstalled ? (
            <p className="text-sm text-sage font-medium">
              Already installed on this device!
            </p>
          ) : isInstallable ? (
            <div className="space-y-3">
              <p className="text-sm text-walnut leading-relaxed">
                Install ChefRot so it opens full-screen and caches your recipes for the grocery aisle.
              </p>
              <button
                onClick={install}
                className="sketch-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold min-h-[44px]"
              >
                <Download className="w-4 h-4" />
                Install ChefRot
              </button>
            </div>
          ) : (
            <ol className="text-sm text-walnut space-y-2 leading-relaxed list-decimal list-inside">
              <li>
                Open ChefRot in <strong className="text-ink">Safari</strong> on your iPhone{isIOS ? ' (you are on iOS)' : ''}.
              </li>
              <li>
                Tap the <strong className="text-ink inline-flex items-center gap-1"><Share className="w-3.5 h-3.5" /> Share</strong> icon in the toolbar.
              </li>
              <li>
                Scroll down and tap <strong className="text-ink">Add to Home Screen</strong>.
              </li>
            </ol>
          )}
        </section>

        <WavyDivider className="my-4" />

        {/* Instagram Share section */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Share className="w-4 h-4 text-salt" />
            <h3 className="text-lg font-semibold text-ink">2. Import Reels from Instagram</h3>
          </div>

          {/* Easiest zero-setup way */}
          <div className="sketch-card-warm rounded-2xl p-4 space-y-1.5">
            <p className="text-xs font-semibold text-terracotta uppercase tracking-wide">
              Easiest way (no setup)
            </p>
            <p className="text-sm text-ink leading-relaxed">
              On Instagram, tap <strong>Share → Copy link</strong>. Open ChefRot, tap <strong>+</strong>, and paste it into the link box.
            </p>
          </div>

          {/* Optional 1-action Shortcut */}
          <div className="space-y-3 pt-1">
            <p className="text-sm font-semibold text-ink">
              Optional: Add &ldquo;Send to ChefRot&rdquo; to your Share menu
            </p>
            <p className="text-xs text-walnut leading-relaxed">
              Because iPhones don&rsquo;t let websites sit inside Instagram&rsquo;s Share menu, you can add a tiny <strong>1-step</strong> Apple Shortcut once:
            </p>

            <ol className="text-sm text-walnut space-y-2.5 leading-relaxed">
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  1
                </span>
                <span>
                  Open the <strong className="text-ink">Shortcuts</strong> app and tap <strong className="text-ink">+</strong>.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  2
                </span>
                <span>
                  Tap <strong className="text-ink">(i)</strong> at the bottom, turn ON <strong className="text-ink">Show in Share Sheet</strong>, then tap <strong className="text-ink">Done</strong>.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  3
                </span>
                <span>
                  Tap <strong className="text-ink">Add Action</strong>, search for <strong className="text-ink">Open URLs</strong>, and add it.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  4
                </span>
                <span className="space-y-2 block">
                  <span>
                    Copy this address, paste it into the <strong className="text-ink">URL</strong> box, then tap <strong className="text-ink">Shortcut Input</strong> (right after the <code className="text-xs bg-linen px-1 rounded">=</code> sign):
                  </span>
                  <span className="flex items-center gap-2">
                    <code className="text-xs text-ink bg-white border border-parchment rounded-xl px-3 py-2 break-all flex-1 select-all">
                      {shortcutUrlTemplate}
                    </code>
                    <button
                      onClick={handleCopy}
                      className="sketch-btn-primary shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold min-h-[38px]"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </span>
                </span>
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  5
                </span>
                <span>
                  Rename it <strong className="text-ink">Send to ChefRot</strong> and tap <strong className="text-ink">Done</strong>.
                </span>
              </li>
            </ol>

            {/* Single-line preview */}
            <div className="rounded-2xl bg-linen/70 border border-parchment px-3.5 py-2.5 text-xs text-ink break-all">
              <span className="block text-[11px] font-semibold text-walnut mb-1">
                What that single action should look like:
              </span>
              Open{' '}
              <span className="text-walnut">{shortcutUrlTemplate}</span>
              <span className="inline-block bg-salt-light text-salt font-semibold px-1.5 py-0.5 rounded-md">
                Shortcut Input
              </span>
            </div>

            <p className="text-xs text-walnut leading-relaxed">
              Then on any Reel, tap <strong className="text-ink">Share → Share to… → Send to ChefRot</strong>. ChefRot opens and automatically pulls the recipe into preview so you can tap Save.
            </p>
            <p className="text-xs text-walnut leading-relaxed">
              <strong className="text-ink">Quick check:</strong> Make sure there is no space after <code className="text-[11px] bg-linen px-1 rounded">/?import=</code>, and copy this address from the same ChefRot link you installed on your iPhone.
            </p>
          </div>
        </section>

        <WavyDivider className="my-5" />

        {/* Website 403 Bypass section (Option 1: Browser Bookmarklet + iPhone Safari Shortcut) */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-sage" />
            <h3 className="text-lg font-semibold text-ink">3. Skip &ldquo;HTTP 403&rdquo; on recipe websites</h3>
          </div>
          <p className="text-xs text-walnut leading-relaxed">
            Some big food sites block automatic fetchers, even though they load fine in your own browser. Let your browser hand the recipe straight to ChefRot:
          </p>

          {/* Desktop Bookmarklet */}
          <div className="sketch-card-warm rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-terracotta uppercase tracking-wide">
              <Bookmark className="w-3.5 h-3.5" />
              Desktop browser bookmarklet
            </div>
            <p className="text-xs text-walnut leading-relaxed">
              Drag this button to your bookmarks bar (Chrome, Safari, Firefox, Edge). When viewing any recipe page, click it to pull the recipe straight into ChefRot.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                ref={bookmarkletRef}
                onClick={(e) => {
                  e.preventDefault();
                  handleCopyBookmarklet();
                }}
                draggable
                title="Drag to your bookmarks bar"
                className="sketch-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[40px] cursor-grab active:cursor-grabbing select-none"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Send to ChefRot
              </a>
              <button
                type="button"
                onClick={handleCopyBookmarklet}
                className="sketch-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold min-h-[40px]"
              >
                {copiedBookmarklet ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedBookmarklet ? 'Code copied' : 'Copy bookmarklet code'}
              </button>
            </div>
          </div>

          {/* iPhone Safari Shortcut */}
          <div className="space-y-2.5 pt-1">
            <p className="text-sm font-semibold text-ink">
              iPhone Safari Shortcut (for blocked websites)
            </p>
            <ol className="text-sm text-walnut space-y-2 leading-relaxed">
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  1
                </span>
                <span>
                  Create a new Shortcut, tap <strong className="text-ink">(i)</strong>, turn ON <strong className="text-ink">Show in Share Sheet</strong>, and accept <strong className="text-ink">Safari web pages</strong>.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  2
                </span>
                <span>
                  Add <strong className="text-ink">Get Text from Input</strong> (reads the page text right on your iPhone).
                </span>
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  3
                </span>
                <span>
                  Add <strong className="text-ink">Copy to Clipboard</strong>.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-linen border border-parchment text-xs font-bold text-ink flex items-center justify-center mt-0.5 tabular-nums">
                  4
                </span>
                <span className="space-y-2 block flex-1">
                  <span>
                    Add <strong className="text-ink">Open URLs</strong> and paste this exact link:
                  </span>
                  <span className="flex items-center gap-2">
                    <code className="text-xs text-ink bg-white border border-parchment rounded-xl px-3 py-2 break-all flex-1 select-all">
                      {pasteShortcutUrl}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyPaste}
                      className="sketch-btn-primary shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold min-h-[38px]"
                    >
                      {copiedPaste ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedPaste ? 'Copied' : 'Copy'}
                    </button>
                  </span>
                </span>
              </li>
            </ol>
            <p className="text-xs text-walnut leading-relaxed">
              When you share a blocked website from Safari to this Shortcut, ChefRot opens straight to the <strong className="text-ink">Paste from clipboard</strong> button—one tap imports the full recipe.
            </p>
          </div>
        </section>

        <button
          onClick={onClose}
          className="sketch-btn-secondary w-full mt-6 py-3 rounded-xl text-sm font-semibold min-h-[44px]"
        >
          Done
        </button>
      </div>
    </div>
  );
};
